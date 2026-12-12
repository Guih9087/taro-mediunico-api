'use strict';
// Adaptador durável, composto pelo bootstrap local após preflight de 16 modelos.
const { createHash, randomUUID } = require('node:crypto');
const { criarEstado, executar, concluirTiragem } = require('./motor');
const { selecionarCatalogo, validarCatalogo } = require('./catalogos');
const p = require('./persistencia');
function falhar(codigo, mensagem) { throw Object.assign(new Error(mensagem), { codigo }); }
function criarServicoPersistente({ prisma, autenticar, catalogoAtual = selecionarCatalogo, agora = () => new Date(), validarExecucao = async () => {} }) {
    if (!prisma?.mesaAstral || !prisma?.operacaoMesaAstral || typeof autenticar !== 'function')
        throw new Error('Client de 16 modelos e autenticação transacional são obrigatórios.');
    async function transacionar(fn) {
        for (let tentativa = 0; ; tentativa++) {
            try { return await prisma.$transaction(fn, { isolationLevel: 'Serializable', maxWait: 5000, timeout: 10000 }); }
            catch (e) { if (e.code !== 'P2034' || tentativa >= 3) throw e; }
        }
    }
    async function autorizar(tx, ctx, idConsulta, escrita = false) {
        if (!Number.isSafeInteger(idConsulta) || idConsulta < 1) falhar('COMANDO_INVALIDO', 'Consulta inválida.');
        const locks = await tx.$queryRaw`SELECT id FROM Consulta WHERE id = ${idConsulta} FOR UPDATE`;
        await validarExecucao(tx);
        if (locks.length !== 1) falhar('ACESSO_NEGADO', 'Consulta indisponível.');
        const identidade = await autenticar(ctx?.token, tx);
        const u = await tx.usuario.findUnique({ where: { id: identidade.id }, include: { perfilTarologo: true } });
        const c = await tx.consulta.findUnique({ where: { id: idConsulta } });
        if (!u?.ativo || u.tipo !== identidade.tipo || !['CLIENTE', 'TAROLOGO'].includes(u.tipo) ||
            u.tipo === 'TAROLOGO' && u.perfilTarologo?.status !== 'APROVADO' ||
            (u.tipo === 'CLIENTE' ? c.idCliente : c.idTarologo) !== u.id) falhar('ACESSO_NEGADO', 'Participação não autorizada.');
        const atendimento = await tx.atendimentoConsulta.findUnique({ where: { idConsulta } });
        const bloqueada = atendimento?.estado === 'ENCERRADO';
        if (escrita && (u.tipo !== 'TAROLOGO' || c.status !== 'EM_ANDAMENTO' || bloqueada))
            falhar('CONSULTA_INATIVA', 'Comando não autorizado neste perfil ou estado da consulta.');
        if (escrita && (typeof ctx?.salaAutorizada !== 'function' || ctx.salaAutorizada(idConsulta) !== true))
            falhar('ACESSO_NEGADO', 'Entre na sala autenticada antes de operar a mesa.');
        return { c, u, bloqueada };
    }
    async function obter(ctx, idConsulta) {
        return transacionar(async tx => {
            const { c, bloqueada } = await autorizar(tx, ctx, idConsulta);
            let s = await p.carregar(tx, idConsulta);
            if (!s && !['FINALIZADO', 'CANCELADO'].includes(c.status) && !bloqueada) {
                const m = criarEstado(idConsulta);
                await tx.mesaAstral.create({ data: { idConsulta, instancia: m.instancia, revisao: 0, eventoId: m.eventoId,
                    acao: m.acao, fase: m.fase, criadoEm: agora(), atualizadoEm: agora() } });
                s = await p.carregar(tx, idConsulta);
            }
            const disponiveis = [];
            let falhaCatalogo;
            for (const { id } of require('./biblioteca').sistemas) {
                try {
                    const atual = validarCatalogo(catalogoAtual(id));
                    if (atual.id === id) disponiveis.push(p.catalogoPublico(atual));
                } catch (e) { falhaCatalogo = e; }
            }
            // Recuperação histórica não depende de edições ainda oferecidas.
            if (!disponiveis.length && !s?.row.catalogo && falhaCatalogo) throw falhaCatalogo;
            return { mesa: s ? p.publico(s.motor, s.row.catalogo, c.status, bloqueada) : null,
                sistemas: s?.row.catalogo ? [p.catalogoPublico(s.row.catalogo)] : disponiveis,
                sistemasDisponiveis: disponiveis };
        });
    }
    async function comandar(ctx, comando) {
        return transacionar(async tx => {
            const { c, u } = await autorizar(tx, ctx, comando?.idConsulta, true);
            const s = await p.carregar(tx, c.id);
            if (!s) falhar('COMANDO_INVALIDO', 'Recupere a mesa antes de enviar comandos.');
            if (!p.uuid(comando.operacaoId) || !p.uuid(comando.instancia) ||
                Object.keys(comando).some(k => !['idConsulta', 'operacaoId', 'instancia', 'revisao', 'acao', 'sistema', 'metodo', 'edicao', 'posicao'].includes(k)))
                falhar('COMANDO_INVALIDO', 'Comando inválido.');
            if (comando.edicao !== undefined && comando.acao !== 'selecionar') falhar('COMANDO_INVALIDO', 'Edição só pode ser selecionada na preparação.');
            const chave = comando.operacaoId.toLowerCase();
            const assinatura = createHash('sha256').update(JSON.stringify([comando.instancia, comando.revisao,
                comando.acao, comando.sistema, comando.metodo, comando.edicao, comando.posicao])).digest('hex');
            const anterior = await tx.operacaoMesaAstral.findUnique({ where: { idConsulta_operacaoId: { idConsulta: c.id, operacaoId: chave } } });
            if (anterior) {
                if (anterior.assinatura !== assinatura) falhar('OPERACAO_REUTILIZADA', 'Identificação de operação reutilizada.');
                return { alterou: false, mesa: p.publico(s.motor, s.row.catalogo, c.status) };
            }
            const catalogo = comando.acao === 'selecionar' ? catalogoAtual(comando.sistema, comando.edicao) : s.row.catalogo;
            if (catalogo) validarCatalogo(catalogo);
            const { edicao, ...canonico } = comando;
            executar(s.motor, u, c, canonico, id => catalogo?.id === id ? catalogo : undefined);
            const instante = agora();
            await p.salvar(tx, s, s.motor, catalogo, instante);
            const mesa = p.publico(s.motor, catalogo, c.status);
            await tx.operacaoMesaAstral.create({ data: { idConsulta: c.id, operacaoId: chave, assinatura,
                revisao: mesa.revisao, eventoId: mesa.eventoId, idAtor: u.id, acao: comando.acao,
                publico: mesa, ocorridoEm: instante, publicadoEm: null } });
            return { alterou: true, mesa };
        });
    }
    async function historico(ctx, idConsulta, { cursor, limite = 20 } = {}) {
        if (!Number.isInteger(limite) || limite < 1 || limite > 50 || cursor !== undefined && !p.uuid(cursor))
            falhar('COMANDO_INVALIDO', 'Paginação inválida.');
        return transacionar(async tx => {
            const { c } = await autorizar(tx, ctx, idConsulta);
            if (cursor) {
                const anterior = await tx.tiragemAstral.findUnique({ where: { id: cursor } });
                if (!anterior || anterior.idConsulta !== idConsulta) falhar('ACESSO_NEGADO', 'Cursor indisponível.');
            }
            const lista = await tx.tiragemAstral.findMany({ where: { idConsulta }, orderBy: [{ criadaEm: 'desc' }, { id: 'desc' }],
                take: limite + 1, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) });
            const tiragens = [];
            for (const t of lista.slice(0, limite)) {
                const ordem = await tx.cartaTiragemAstral.findMany({ where: { idTiragem: t.id }, orderBy: { ordem: 'asc' } });
                const posicoes = await tx.posicaoMesaAstral.findMany({ where: { idTiragem: t.id }, orderBy: { posicao: 'asc' } });
                p.validarTiragem(t, ordem, posicoes);
                tiragens.push({ id: t.id, sistema: t.sistemaId, edicao: t.edicaoId, versaoCatalogo: t.catalogoVersao,
                    versaoArtes: t.artesVersao, arteTemporaria: t.catalogo.arteTemporaria === true, metodo: t.metodoId, fase: t.fase, statusConsulta: c.status, somenteLeitura: true,
                    metodoDetalhes: require('./biblioteca').descreverMetodo(t.catalogo.metodos.find(m => m.id === t.metodoId)),
                    criadaEm: t.criadaEm.toISOString(), encerradaEm: t.encerradaEm?.toISOString() || null,
                    cartas: posicoes.map(k => ({ posicao: k.posicao, rotulo: k.rotulo, revelada: k.revelada,
                        ...(k.revelada ? { carta: p.cartaPublica(t.catalogo.cartas.find(c => c.id === k.cartaId)) } : {}) })) });
            }
            return { tiragens, proximoCursor: lista.length > limite ? tiragens.at(-1).id : null };
        });
    }
    // Hook interno, executado na MESMA transação do encerramento protegido.
    // Não recebe ator/estado do navegador e não escreve nas onze tabelas existentes.
    async function registrarEncerramentoEmTransacao(tx, idConsulta) {
        await tx.$queryRaw`SELECT id FROM Consulta WHERE id = ${idConsulta} FOR UPDATE`;
        await validarExecucao(tx);
        const c = await tx.consulta.findUnique({ where: { id: idConsulta } });
        const a = await tx.atendimentoConsulta.findUnique({ where: { idConsulta } });
        if (!c || !['FINALIZADO', 'CANCELADO'].includes(c.status) && a?.estado !== 'ENCERRADO')
            falhar('CONSULTA_INATIVA', 'Encerramento ainda não confirmado pelo atendimento.');
        const s = await p.carregar(tx, idConsulta);
        if (!s || !['EMBARALHADA', 'DISTRIBUIDA'].includes(s.motor.fase)) return { alterou: false };
        concluirTiragem(s.motor); s.motor.revisao++; s.motor.eventoId = randomUUID(); s.motor.acao = 'consulta_encerrada';
        const instante = agora(); await p.salvar(tx, s, s.motor, s.row.catalogo, instante);
        const mesa = p.publico(s.motor, s.row.catalogo, c.status, true);
        await tx.operacaoMesaAstral.create({ data: { idConsulta, operacaoId: randomUUID(),
            assinatura: createHash('sha256').update(`encerramento:${s.motor.instancia}`).digest('hex'),
            revisao: mesa.revisao, eventoId: mesa.eventoId, idAtor: null, acao: mesa.acao,
            publico: mesa, ocorridoEm: instante, publicadoEm: null } });
        return { alterou: true, mesa };
    }
    return { obter, comandar, historico, registrarEncerramentoEmTransacao };
}
module.exports = { criarServicoPersistente };
