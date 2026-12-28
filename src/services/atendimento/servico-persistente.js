'use strict';
const { randomUUID } = require('node:crypto');
const { transacaoSegura, excecaoBanco } = require('../../db/helpers');
const { INT_MAX, DATA_MIN, DATA_MAX } = require('../../utils/limites');
const { idPositivo, erroHttp } = require('../../utils/validacao');
const { criarMotorAtendimento } = require('./motor');
const { POLITICA } = require('./motor');
const { hash, validarContrato, paraCheckpoint, salvar, gravarEvento, publico } = require('./persistencia');

const incluir = { presencas: true, intervalos: { orderBy: { ordem: 'asc' } }, eventos: { orderBy: { sequencia: 'asc' } } };
/** Composição protegida. Não importa db/client, não cria PrismaClient nem registra rotas/timers.
 * Injetar o client obtido pelo guardião após preflight e autorização de ativação.
 */
function criarServicoPersistente({ prisma, habilitado = false, inicioPolitica, geracaoProcesso = randomUUID(), agora = Date.now,
    validarExecucao = async () => {}, aoEncerrarEmTransacao = async () => {} } = {}) {
    function conferir() {
        if (habilitado !== true) throw erroHttp(503, 'Proteção persistente ainda não ativada.');
        if (!prisma?.atendimentoConsulta || !prisma?.presencaAtendimento || !prisma?.intervaloAtendimento || !prisma?.eventoAtendimento ||
            !Number.isFinite(new Date(inicioPolitica).getTime()) || !/^[0-9a-f-]{36}$/i.test(geracaoProcesso)) {
            throw erroHttp(503, 'Persistência de atendimento não preparada.');
        }
    }
    function instante() {
        const t = agora();
        if (!Number.isSafeInteger(t) || t < DATA_MIN || t > DATA_MAX) throw new Error('Relógio inválido.');
        return t;
    }
    async function carregar(tx, id) {
        // Ordem única de lock: Consulta -> Atendimento (CAS) -> carteira/movimentos.
        const linhas = await tx.$queryRaw`SELECT id FROM Consulta WHERE id = ${id} FOR UPDATE`;
        await validarExecucao(tx); // Depois do lock da consulta: uma instância antiga não retoma após nova geração.
        if (linhas.length !== 1) throw erroHttp(404, 'Consulta não encontrada.');
        const c = await tx.consulta.findUnique({ where: { id } });
        const r = await tx.atendimentoConsulta.findUnique({ where: { idConsulta: id }, include: incluir });
        if (!r) throw erroHttp(409, 'Consulta sem política de atendimento; revisão de legado necessária.');
        const d = await tx.movimentoCarteira.findUnique({ where: { idConsulta_tipo: { idConsulta: id, tipo: 'DEBITO_CONSULTA' } } });
        const checkpoint = paraCheckpoint(r, c, d);
        const statusEsperado = r.estadoLiquidacao === 'CONCLUIDA' ? (r.iniciadoEm ? 'FINALIZADO' : 'CANCELADO') : r.iniciadoEm ? 'EM_ANDAMENTO' : 'AGENDADO';
        if (c.status !== statusEsperado) throw erroHttp(409, 'Estado da consulta diverge do atendimento; reconciliação necessária.');
        return { c, r, checkpoint };
    }
    async function autorizar(tx, c, ator) {
        if (!ator || Object.keys(ator).some(k => !['id', 'tipo'].includes(k)) ||
            !((ator.tipo === 'CLIENTE' && ator.id === c.idCliente) || (ator.tipo === 'TAROLOGO' && ator.id === c.idTarologo))) {
            throw erroHttp(403, 'Participante não autorizado.');
        }
        const u = await tx.usuario.findUnique({ where: { id: ator.id }, include: { perfilTarologo: true } });
        if (!require('../perfis.service').participa(u, ator.tipo, c)) {
            throw erroHttp(403, 'Conta indisponível para atendimento.');
        }
    }
    async function registrarNovaEmTransacao(tx, c) {
        conferir(); const t = instante();
        await validarExecucao(tx); // A linha nova e o débito pertencem à transação do agendamento.
        if (!(c.criadoEm instanceof Date) || c.criadoEm.getTime() < new Date(inicioPolitica).getTime() ||
            c.criadoEm.getTime() > t || new Date(c.dataHora).getTime() <= t) throw erroHttp(409, 'Registro reservado a novos agendamentos da política.');
        const d = await tx.movimentoCarteira.findUnique({ where: { idConsulta_tipo: { idConsulta: c.id, tipo: 'DEBITO_CONSULTA' } } });
        validarContrato(c, d);
        const existente = await tx.atendimentoConsulta.findUnique({ where: { idConsulta: c.id }, include: incluir });
        if (existente) { paraCheckpoint(existente, c, d); return publico(existente); }
        const motor = criarMotorAtendimento({ consulta: c, debitoOriginalCentavos: -d.valorCentavos, agora: () => t });
        await salvar(tx, c, null, motor.snapshot(), geracaoProcesso);
        return publico(await tx.atendimentoConsulta.findUnique({ where: { idConsulta: c.id } }));
    }
    async function comandar({ idConsulta, tipo, ator, comando = {}, confirmacoes, validarIdentidade }) {
        conferir(); const id = idPositivo(idConsulta), t = instante();
        const metodos = { ABRIR: 'abrirSessao', PRONTO: 'confirmarProntidao', PRESENCA: 'confirmarPresenca', SAIR: 'sair',
            INICIAR: 'iniciar', FINALIZAR: 'finalizar', CANCELAR: 'cancelar', ATUALIZAR: 'atualizar', CHECKPOINT_PRESENCAS: 'confirmarPresencas' };
        const sistema = ['ATUALIZAR', 'CHECKPOINT_PRESENCAS'].includes(tipo);
        if (!Object.hasOwn(metodos, tipo) || !comando || typeof comando !== 'object' || Array.isArray(comando) ||
            (sistema ? ator !== undefined || Object.keys(comando).length > 0 : !ator) ||
            (tipo === 'CHECKPOINT_PRESENCAS' ? !Array.isArray(confirmacoes) || !confirmacoes.length || confirmacoes.length > 8 : confirmacoes !== undefined)) {
            throw erroHttp(400, 'Comando de atendimento inválido.');
        }
        const sessaoId = hash(randomUUID()); // estável durante retries desta chamada; nunca JWT
        return transacaoSegura(prisma, async tx => {
            const { c, r, checkpoint } = await carregar(tx, id);
            if (validarIdentidade) await validarIdentidade(tx);
            if (ator) await autorizar(tx, c, ator);
            if (tipo === 'CHECKPOINT_PRESENCAS') for (const item of confirmacoes) await autorizar(tx, c, item.ator);
            if (r.estadoLiquidacao === 'CONCLUIDA') {
                if (!['ATUALIZAR', 'FINALIZAR', 'CANCELAR'].includes(tipo) || tipo === 'FINALIZAR' && ator.tipo !== 'TAROLOGO') {
                    throw erroHttp(409, 'Atendimento encerrado.');
                }
                if (['FINALIZAR', 'CANCELAR'].includes(tipo) && (Object.keys(comando).some(k => k !== 'revisao') ||
                    !Number.isSafeInteger(comando.revisao) || comando.revisao < 0)) throw erroHttp(400, 'Revisão inválida.');
                return { atendimento: await conferirLiquidada(tx, c, r) };
            }
            const motor = criarMotorAtendimento({ consulta: c, debitoOriginalCentavos: c.valorCentavos, checkpoint,
                reinicio: r.geracaoProcesso !== geracaoProcesso, agora: () => t, criarSessao: () => sessaoId });
            const aplicar = (metodo, ...args) => {
                try { return motor[metodo](...args); }
                catch (e) { throw erroHttp(409, e.message); } // Somente erros síncronos do motor puro, sem IO/dados privados.
            };
            let retorno;
            if (tipo === 'ATUALIZAR') {
                aplicar('atualizar');
                // Revalidação também sem tráfego: contas bloqueadas não mantêm presença faturável.
                if (r.geracaoProcesso === geracaoProcesso) for (const p of r.presencas.filter(p => !p.revogadaEm)) {
                    try { await autorizar(tx, c, { id: p.idUsuario, tipo: p.papel }); }
                    catch (e) {
                        if (e.status !== 403) throw e;
                        if (motor.snapshot().presencas.some(s => s.id === p.id)) aplicar('sair', { id: p.idUsuario, tipo: p.papel }, { sessaoId: p.id, sequencia: Number(p.sequencia) + 1 });
                    }
                }
                retorno = aplicar('atualizar');
            }
            else if (tipo === 'CHECKPOINT_PRESENCAS') retorno = aplicar('confirmarPresencas', confirmacoes);
            else if (tipo === 'ABRIR') {
                if (Object.keys(comando).length) throw erroHttp(400, 'Entrada não aceita payload.');
                retorno = aplicar('abrirSessao', ator);
            } else retorno = aplicar(metodos[tipo], ator, comando);
            const s = motor.snapshot();
            await salvar(tx, c, r, s, geracaoProcesso, ator);
            if (tipo==='PRONTO' && ator.tipo==='TAROLOGO' && comando.pronto && s.estado!=='ENCERRADO')
                await require('../notificacoes').registrar(tx,c.idCliente,'CLIENTE','PRONTO',c.id);
            if (s.estado === 'ENCERRADO') await aoEncerrarEmTransacao(tx, id);
            if (s.iniciadoEm !== null && c.status === 'AGENDADO') {
                const a = await tx.consulta.updateMany({ where: { id, status: 'AGENDADO' }, data: { status: 'EM_ANDAMENTO' } });
                if (a.count !== 1) throw erroHttp(409, 'Estado da consulta alterado.');
            }
            const atual = await tx.atendimentoConsulta.findUnique({ where: { idConsulta: id } });
            return { atendimento: publico(atual), ...(tipo === 'ABRIR' ? { sessaoId: retorno.sessaoId } : {}) };
        });
    }
    async function conferirLiquidada(tx, c, r) {
        const m = await tx.movimentoCarteira.findUnique({ where: { idConsulta_tipo: { idConsulta: c.id, tipo: 'ESTORNO_CONSULTA' } } });
        if (r.estornoCentavos === 0 ? m || r.idMovimentoEstorno !== null :
            !m || m.id !== r.idMovimentoEstorno || m.idUsuario !== c.idCliente || m.valorCentavos !== r.estornoCentavos ||
            m.chaveIdempotencia !== `consulta:${c.id}:estorno`) throw erroHttp(409, 'Liquidação inconsistente; revisão necessária.');
        if (!r.liquidadoEm) throw erroHttp(409, 'Liquidação sem confirmação.');
        return publico(r);
    }
    async function liquidar(idConsulta) {
        conferir(); const id = idPositivo(idConsulta), t = instante();
        try {
            return await transacaoSegura(prisma, async tx => {
                const { c, r } = await carregar(tx, id);
                if (r.estadoLiquidacao === 'CONCLUIDA') return conferirLiquidada(tx, c, r);
                if (r.estado !== 'ENCERRADO' || r.estadoLiquidacao !== 'PENDENTE' || t < r.ultimoProcessadoEm.getTime()) {
                    throw erroHttp(409, 'Liquidação não disponível.');
                }
                const antigo = await tx.movimentoCarteira.findUnique({ where: { idConsulta_tipo: { idConsulta: id, tipo: 'ESTORNO_CONSULTA' } } });
                if (antigo || r.idMovimentoEstorno !== null) throw erroHttp(409, 'Estorno preexistente sem liquidação; revisão necessária.');
                let movimento = null;
                if (r.estornoCentavos > 0) {
                    const saldo = await tx.usuario.updateMany({ where: { id: c.idCliente, tipo: 'CLIENTE',
                        saldoCentavos: { gte: 0, lte: INT_MAX - r.estornoCentavos } }, data: { saldoCentavos: { increment: r.estornoCentavos } } });
                    if (saldo.count !== 1) throw erroHttp(409, 'Limite da carteira impede o estorno.');
                    movimento = await tx.movimentoCarteira.create({ data: { idUsuario: c.idCliente, idConsulta: id,
                        tipo: 'ESTORNO_CONSULTA', valorCentavos: r.estornoCentavos, chaveIdempotencia: `consulta:${id}:estorno` } });
                }
                const a = await tx.atendimentoConsulta.updateMany({ where: { idConsulta: id, revisao: r.revisao, estadoLiquidacao: 'PENDENTE' },
                    data: { estadoLiquidacao: 'CONCLUIDA', liquidadoEm: new Date(t), ultimoProcessadoEm: new Date(t),
                        idMovimentoEstorno: movimento?.id ?? null, revisao: { increment: 1n } } });
                if (a.count !== 1) throw erroHttp(409, 'Liquidação concorrente.');
                await gravarEvento(tx, id, { tipo: 'LIQUIDACAO_CONCLUIDA', em: t, sequencia: Number(r.revisao) + 1,
                    cobradoCentavos: r.cobradoCentavos, estornoCentavos: r.estornoCentavos });
                const alterada = await tx.consulta.updateMany({ where: { id, status: c.status },
                    data: { status: r.iniciadoEm ? 'FINALIZADO' : 'CANCELADO' } });
                if (alterada.count !== 1) throw erroHttp(409, 'Consulta alterada durante a liquidação.');
                await require('../notificacoes').consulta(tx,c,r.iniciadoEm?'FINALIZADO':'CANCELADO');
                await aoEncerrarEmTransacao(tx, id);
                return publico(await tx.atendimentoConsulta.findUnique({ where: { idConsulta: id } }));
            });
        } catch (erro) {
            // Somente leitura de confirmação após falha/ACK perdido; nunca repetir crédito neste catch.
            try {
                const confirmado = await transacaoSegura(prisma, async tx => {
                    const { c, r } = await carregar(tx, id);
                    return r.estadoLiquidacao === 'CONCLUIDA' ? conferirLiquidada(tx, c, r) : null;
                });
                if (confirmado) return confirmado;
            } catch { /* Conservar falha sanitizada; exige reconciliação. */ }
            const classificado = excecaoBanco(erro);
            throw erroHttp(classificado.status || 503, classificado.status ? classificado.message :
                'Não foi possível confirmar a liquidação. Consulte o mesmo atendimento.');
        }
    }
    async function recuperarPendentes(limite = 50, aposId = 0) {
        conferir();
        if (!Number.isInteger(limite) || limite < 1 || limite > 100 || !Number.isInteger(aposId) || aposId < 0 || aposId > INT_MAX) {
            throw erroHttp(400, 'Limite ou cursor inválido.');
        }
        const lista = await prisma.atendimentoConsulta.findMany({ where: { estadoLiquidacao: 'PENDENTE',
            ...(aposId ? { idConsulta: { gt: aposId } } : {}) }, orderBy: { idConsulta: 'asc' },
            take: limite, select: { idConsulta: true } });
        const resultados = [];
        for (const { idConsulta } of lista) {
            try { resultados.push({ idConsulta, ok: true, atendimento: await liquidar(idConsulta) }); }
            catch { resultados.push({ idConsulta, ok: false, motivo: 'PENDENTE_REVISAO' }); }
        }
        return resultados;
    }
    function detalhes(c, r, t) {
        const presencas = ['CLIENTE', 'TAROLOGO'].map(tipo => {
            const lista = (r.presencas || []).filter(p => p.papel === tipo && !p.revogadaEm &&
                t < p.confirmadoEm.getTime() + POLITICA.validadePresencaMs && r.geracaoProcesso === geracaoProcesso);
            return { tipo, presente: lista.length > 0, pronto: lista.some(p => p.pronto) };
        });
        const encerrado = r.estado === 'ENCERRADO';
        return { ...publico(r), servidorEm: new Date(t).toISOString(), fimPrevisto: c.fimPrevisto,
            duracaoContratadaMs: c.duracaoMinutos * 60000,
            tempoRestanteMs: encerrado ? 0 : Math.max(0, Math.min(c.duracaoMinutos * 60000 - r.tempoFaturavelMs, c.fimPrevisto.getTime() - t)),
            presencas, podeIniciar: !encerrado && !r.iniciadoEm && t >= c.dataHora.getTime() &&
                t < Math.min(c.fimPrevisto.getTime(), c.dataHora.getTime() + POLITICA.ausenciaMs) && presencas.every(p => p.pronto),
            podeFinalizar: !encerrado && !!r.iniciadoEm, podeCancelar: !encerrado && !r.iniciadoEm,
            podeEnviar: !encerrado && r.estado === 'EM_ATENDIMENTO' && t < c.fimPrevisto.getTime() && presencas.every(p => p.pronto),
            // Resultado calculado não é um estorno confirmado. Só publicar valores liquidados.
            cobradoCentavos: r.estadoLiquidacao === 'CONCLUIDA' ? r.cobradoCentavos : null,
            estornoCentavos: r.estadoLiquidacao === 'CONCLUIDA' ? r.estornoCentavos : null };
    }
    async function consultar(idConsulta, ator, validarIdentidade) {
        conferir(); const id = idPositivo(idConsulta), t = instante();
        return transacaoSegura(prisma, async tx => {
            const { c, r } = await carregar(tx, id);
            if (validarIdentidade) await validarIdentidade(tx);
            if (ator) await autorizar(tx, c, ator);
            if (r.estadoLiquidacao === 'CONCLUIDA') await conferirLiquidada(tx, c, r);
            return detalhes(c, r, t);
        });
    }
    async function autorizarSalaEmTransacao(tx, idConsulta, ator, escrita = false) {
        conferir(); const { c, r } = await carregar(tx, idPositivo(idConsulta));
        await autorizar(tx, c, ator);
        const d = detalhes(c, r, instante());
        if (r.estado === 'ENCERRADO' || escrita && !d.podeEnviar) throw erroHttp(409, 'Atendimento aguardando, pausado ou encerrado.');
        return c;
    }
    // Interno: permite retirar a presença mesmo depois de bloqueio/expiração do JWT.
    // Não abre sessão, não altera prontidão nem aceita identidade enviada pelo navegador.
    async function revogarSessao(idConsulta, sessaoId) {
        conferir(); const t = instante(), id = idPositivo(idConsulta);
        return transacaoSegura(prisma, async tx => {
            const { c, r, checkpoint } = await carregar(tx, id);
            if (r.estado === 'ENCERRADO') return;
            const p = r.presencas.find(p => p.id === sessaoId && !p.revogadaEm);
            if (!p) return;
            const motor = criarMotorAtendimento({ consulta: c, debitoOriginalCentavos: c.valorCentavos, checkpoint,
                reinicio: r.geracaoProcesso !== geracaoProcesso, agora: () => t });
            // Na recuperação a geração anterior já foi invalidada pelo motor.
            motor.atualizar();
            if (r.geracaoProcesso === geracaoProcesso && motor.snapshot().presencas.some(s => s.id === sessaoId)) {
                motor.sair({ id: p.idUsuario, tipo: p.papel }, { sessaoId, sequencia: Number(p.sequencia) + 1 });
            }
            await salvar(tx, c, r, motor.snapshot(), geracaoProcesso);
            if (motor.snapshot().estado === 'ENCERRADO') await aoEncerrarEmTransacao(tx, id);
        });
    }
    async function listarTrabalho(aposId = 0, limite = 50) {
        conferir();
        await validarExecucao(prisma);
        return prisma.atendimentoConsulta.findMany({ where: { idConsulta: { gt: aposId },
            OR: [{ estado: { not: 'ENCERRADO' } }, { estadoLiquidacao: 'PENDENTE' }] },
            orderBy: { idConsulta: 'asc' }, take: limite, select: { idConsulta: true } });
    }
    return Object.freeze({ registrarNovaEmTransacao, comandar, liquidar, recuperarPendentes, consultar,
        autorizarSalaEmTransacao, revogarSessao, listarTrabalho });
}
module.exports = { criarServicoPersistente };
