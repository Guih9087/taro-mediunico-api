'use strict';
const { randomUUID } = require('node:crypto');
const { erroHttp, idPositivo } = require('../../utils/validacao');

/** Orquestração sem cálculo financeiro. Locks/CAS e crédito pertencem ao adaptador.
 * Uma instância por processo. A fila ordena sockets locais; não substitui o lock SQL.
 * Não criar em aplicações reais antes da autorização de ativação.
 */
function criarCoordenador({ servico, publicar = () => {}, publicarConsulta = () => {}, aoFalhar = () => {} }) {
    const entradas = new Map(), filas = new Map();
    let destruido = false, timer = null, ciclo = null, cursor = 0, inicializacao = null;
    async function processarUm(idConsulta) {
        return serializar(idConsulta, async () => {
            await servico.comandar({ idConsulta, tipo: 'ATUALIZAR' });
            return concluir(idConsulta);
        });
    }
    async function recuperarObrigatoriamente() {
        let aposId = 0, processados = 0, pendentes = 0;
        for (;;) {
            if (destruido) throw new Error('RECUPERACAO_INTERROMPIDA');
            const lista = await servico.listarTrabalho(aposId, 50);
            for (const { idConsulta } of lista) {
                if (!Number.isSafeInteger(idConsulta) || idConsulta <= aposId) throw new Error('CURSOR_RECUPERACAO_INVALIDO');
                aposId = idConsulta; processados++;
                try {
                    const d = await processarUm(idConsulta);
                    if (d.estadoLiquidacao === 'PENDENTE') pendentes++;
                } catch { pendentes++; }
            }
            if (lista.length < 50) break;
        }
        if (pendentes) throw Object.assign(new Error(`RECUPERACAO_BLOQUEADA: ${pendentes} pendencias em ${processados} atendimentos.`),
            { codigo: 'RECUPERACAO_BLOQUEADA', processados, pendentes });
        return { processados, pendentes };
    }
    function serializar(id, fn) {
        if (destruido) return Promise.reject(erroHttp(503, 'Atendimento indisponível.'));
        const p = (filas.get(id) || Promise.resolve()).catch(() => {}).then(fn);
        filas.set(id, p);
        p.finally(() => { if (filas.get(id) === p) filas.delete(id); }).catch(() => {});
        return p;
    }
    async function concluir(id) {
        let d = await servico.consultar(id);
        if (d.estado === 'ENCERRADO' && d.estadoLiquidacao === 'PENDENTE') {
            try { await servico.liquidar(id); } catch { /* Durável e pendente: o worker retoma. Nunca anunciar crédito. */ }
            d = await servico.consultar(id);
        }
        publicar(d); // somente após commits e leitura de confirmação
        if (d.estadoLiquidacao === 'CONCLUIDA') {
            publicarConsulta({ id, status: d.iniciadoEm ? 'FINALIZADO' : 'CANCELADO' });
        } else if (d.iniciadoEm) publicarConsulta({ id, status: 'EM_ANDAMENTO' });
        return d;
    }
    async function remover(chave) {
        const e = entradas.get(chave);
        if (!e) return;
        entradas.delete(chave);
        await servico.revogarSessao(e.id, e.sessaoId);
        await concluir(e.id);
    }
    return Object.freeze({
        registrarNovaEmTransacao: (...args) => servico.registrarNovaEmTransacao(...args),
        consultar: (...args) => servico.consultar(...args),
        autorizarSalaEmTransacao: (...args) => servico.autorizarSalaEmTransacao(...args),
        async entrar(chave, idConsulta, ator, validarIdentidade) {
            const id = idPositivo(idConsulta);
            // Uma conexão pode estar vinculada a apenas uma consulta; reentrada invalida a geração anterior.
            const antiga = entradas.get(chave);
            if (antiga) await serializar(antiga.id, () => remover(chave));
            return serializar(id, async () => {
                const r = await servico.comandar({ idConsulta: id, tipo: 'ABRIR', ator, validarIdentidade });
                const e = { id, ator, sessaoId: r.sessaoId, sequencia: 0, recebida: 0, geracaoSala: randomUUID(), ultimo: null };
                entradas.set(chave, e);
                const atendimento = await concluir(id);
                return { protecaoAtendimento: true, geracaoSala: e.geracaoSala, atendimento };
            });
        },
        async evento(chave, tipo, dados, validarIdentidade) {
            const e = entradas.get(chave);
            if (!e) throw erroHttp(409, 'Entre novamente na sala.');
            return serializar(e.id, async () => {
                if (entradas.get(chave) !== e || !['PRONTO', 'PRESENCA'].includes(tipo) || !dados ||
                    Object.keys(dados).some(k => !['idConsulta', 'geracaoSala', 'sequencia', ...(tipo === 'PRONTO' ? ['pronto'] : [])].includes(k)) ||
                    dados.idConsulta !== e.id || dados.geracaoSala !== e.geracaoSala || !Number.isSafeInteger(dados.sequencia) || dados.sequencia < 1 ||
                    tipo === 'PRONTO' && typeof dados.pronto !== 'boolean') throw erroHttp(400, 'Evento inválido ou de outra geração.');
                await validarIdentidade();
                const identidade = JSON.stringify([tipo, dados.sequencia, dados.pronto]);
                if (dados.sequencia === e.recebida && identidade === e.ultimo) return servico.consultar(e.id, e.ator, validarIdentidade);
                if (dados.sequencia <= e.recebida) throw erroHttp(409, 'Evento atrasado.');
                try {
                    await servico.comandar({ idConsulta: e.id, tipo, ator: e.ator, validarIdentidade,
                        comando: { sessaoId: e.sessaoId, sequencia: e.sequencia + 1, ...(tipo === 'PRONTO' ? { pronto: dados.pronto } : {}) } });
                    e.sequencia++; e.recebida = dados.sequencia; e.ultimo = identidade;
                    return await concluir(e.id);
                } catch (erro) {
                    // Resultado incerto não autoriza repetir presença. Revogação interna usa a sequência persistida.
                    await remover(chave).catch(() => {});
                    throw erro;
                }
            });
        },
        sair(chave) {
            const e = entradas.get(chave);
            return e ? serializar(e.id, () => remover(chave)) : Promise.resolve();
        },
        alterarStatus(idConsulta, status, ator, revisao, validarIdentidade) {
            const id = idPositivo(idConsulta), tipo = { EM_ANDAMENTO: 'INICIAR', FINALIZADO: 'FINALIZAR', CANCELADO: 'CANCELAR' }[status];
            if (!tipo || !Number.isSafeInteger(revisao) || revisao < 0) return Promise.reject(erroHttp(400, 'Status ou revisão do atendimento inválidos.'));
            return serializar(id, async () => {
                await servico.comandar({ idConsulta: id, tipo, ator, comando: { revisao }, validarIdentidade });
                return concluir(id);
            });
        },
        processar() {
            if (ciclo) return ciclo;
            ciclo = (async () => {
                const lista = await servico.listarTrabalho(cursor, 50), resultados = [];
                for (const { idConsulta } of lista) {
                    cursor = idConsulta;
                    try {
                        const atendimento = await processarUm(idConsulta);
                        resultados.push({ idConsulta, ok: true, atendimento });
                    } catch { resultados.push({ idConsulta, ok: false, motivo: 'PENDENTE_REVISAO' }); }
                }
                if (lista.length < 50) cursor = 0;
                return resultados;
            })().finally(() => { ciclo = null; });
            return ciclo;
        },
        iniciarWorker() {
            if (inicializacao) return inicializacao;
            inicializacao = recuperarObrigatoriamente().then(resumo => {
                if (destruido) throw new Error('RECUPERACAO_INTERROMPIDA');
                timer = setInterval(async () => {
                    try {
                        const resultados = await this.processar();
                        if (resultados.some(r => !r.ok || r.atendimento.estadoLiquidacao === 'PENDENTE')) throw new Error('PROCESSAMENTO_BLOQUEADO');
                    } catch { if (!destruido) { clearInterval(timer); timer = null; destruido = true; aoFalhar(); } }
                }, 1000);
                timer.unref?.(); return resumo;
            });
            return inicializacao;
        },
        dispose() { destruido = true; clearInterval(timer); timer = null; entradas.clear(); }
    });
}
module.exports = { criarCoordenador };
