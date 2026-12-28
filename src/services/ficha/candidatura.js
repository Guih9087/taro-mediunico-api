'use strict';
const { idPositivo, apenasCampos, erroHttp } = require('../../utils/validacao');
const { Prisma } = require('@prisma/client');
const { versao: protocolar, orientacao } = require('../cadastro/historico');
const { identidade } = require('./conta');
const { pagina, opcao } = require('./filtros');

function perfil(p) {
    if (!p) return null;
    const { nomeProfissional, apresentacao, experiencia, baralhos, especialidade, valorMinutoCentavos, valorConsultaCentavos } = p;
    return { oferta:p.oferta, nomeProfissional, apresentacao, experiencia, baralhos, especialidade, valorMinutoCentavos, valorConsultaCentavos };
}
function publicado(e) {
    return e && { revisao: e.revisao, enviadoEm: e.enviadoEm, perfil: perfil(e.perfil), expurgadoEm: e.expurgadoEm };
}
// Só ENVIADO é imutável antes da migração. Nunca remontar versões decididas ou em edição.
async function legadoEmAnalise(tx, id, origem) {
    if (origem.cadastroProfissional?.estado !== 'ENVIADO') return null;
    const c = await tx.cadastroProfissional.findUnique({ where: { usuarioId: id }, select: {
        usuarioId: true, nomeProfissional: true, apresentacao: true, experiencia: true, baralhos: true,
        assinaturaId: true, revisao: true, usuario: { select: { perfilTarologo: true } },
        arquivos: { where: { hash: { not: null } }, select: { tipo: true, hash: true } }
    } });
    const assinatura = c.assinaturaId && await tx.assinaturaProfissional.findFirst({ where: { usuarioId: id, id: c.assinaturaId } });
    return protocolar({ ...c, assinaturas: assinatura ? [assinatura] : [] }, c.revisao, null);
}
async function buscarEnvio({ tx, id, origem, params, auditoria }) {
    const revisao = auditoria.revisao = idPositivo(params.revisao, 'Revisão');
    let e = await tx.envioProfissional.findUnique({ where: { usuarioId_revisao: { usuarioId: id, revisao } } });
    if (!e && origem.cadastroProfissional?.estado === 'ENVIADO' &&
        !await tx.envioProfissional.count({ where: { usuarioId: id } })) e = await legadoEmAnalise(tx, id, origem);
    if (e?.revisao !== revisao || !e.perfil) throw erroHttp(404, 'Versão indisponível.');
    return e;
}
async function versao(ctx) {
    apenasCampos(ctx.query, []);
    return publicado(await buscarEnvio(ctx));
}
async function profissional({ tx, id, origem, query, revisaoPermitida }) {
    apenasCampos(query, []);
    const c = origem.cadastroProfissional;
    let atual = null;
    if (c?.estado === 'APROVADO' || (!c && origem.perfilTarologo?.status === 'APROVADO')) {
        const u = await tx.usuario.findUnique({ where: { id }, select: { id: true, tipo: true, nome: true, perfilTarologo: true,
            cadastroProfissional: { select: { estado: true, experiencia: true, baralhos: true, nomeProfissional: true } } } });
        const p = u.perfilTarologo;
        atual = { ...perfil({ ...p, ...u.cadastroProfissional, nomeProfissional: identidade(u).nomeProfissional, apresentacao: p.bio }),
            disponivel: p.disponivel, noCatalogo: origem.ativo && p.status === 'APROVADO' };
    }
    if (!revisaoPermitida || !c) return { atual };
    const where = { usuarioId: id };
    const ultimo = await tx.envioProfissional.findFirst({ where, orderBy: { revisao: 'desc' } }) ?? await legadoEmAnalise(tx, id, origem);
    const aprovacao = await tx.eventoProfissional.findFirst({ where: { ...where, acao: 'APROVADO' },
        orderBy: { id: 'desc' }, select: { revisao: true, criadoEm: true } });
    return { atual, ultimo: publicado(ultimo), aprovacao: aprovacao && { revisao: aprovacao.revisao, data: aprovacao.criadoEm } };
}

async function linhaDoTempo({ tx, id, query, revisaoPermitida, origem }) {
    const { skip, take } = pagina(query, ['eventos']);
    const filtro = opcao(query.eventos, ['TODOS','CANDIDATURA']);
    const categoria = filtro === 'CANDIDATURA' ? Prisma.sql`AND e.acao IN ('CORRECAO','APROVADO','RECUSADO')` : Prisma.empty;
    const conta = await tx.usuario.findUnique({ where: { id }, select: { criadoEm: true } });
    const criacao = { acao: 'CONTA', data: conta.criadoEm };
    if (!revisaoPermitida || !origem.cadastroProfissional) return { dados: skip ? [] : [criacao], mais: false };
    // Uma só janela cronológica para os protocolos e ações, inclusive em páginas de transição.
    const eventos = await tx.$queryRaw`
        SELECT * FROM (
          SELECT e.id, e.acao, e.revisao, e.revisorId, e.criadoEm AS data, 2 AS ordem
          FROM EventoProfissional e WHERE e.usuarioId = ${id} ${categoria}
          UNION ALL
          SELECT 0, 'ENVIO', revisao, NULL, enviadoEm, 1
          FROM EnvioProfissional WHERE usuarioId = ${id}
          UNION ALL SELECT 0, 'CONTA', NULL, NULL, criadoEm, 0 FROM Usuario WHERE id = ${id}
        ) t ORDER BY ordem = 0, data DESC, revisao DESC, ordem DESC, id DESC LIMIT ${take + 1} OFFSET ${skip}`;
    const parte = eventos.slice(0, take);
    const pedidos = await tx.orientacaoProfissional.findMany({ where: {
        eventoId: { in: parte.filter(e => e.id).map(e => Number(e.id)) }, evento: { usuarioId: id }
    }, select: { eventoId: true, itens: true, motivo: true } });
    const porId = new Map(pedidos.map(p => [p.eventoId, p]));
    // Uma orientação aberta antes do versionamento só pertence à decisão mais recente.
    if (['CORRECAO','RECUSADO'].includes(origem.cadastroProfissional.estado)) {
        const c = await tx.cadastroProfissional.findUnique({ where: { usuarioId: id }, select: {
            estado: true, item: true, motivo: true, eventos: { orderBy: { id: 'desc' }, take: 1,
                where: { acao: { in: ['CORRECAO','RECUSADO','APROVADO'] } }, select: { id: true, acao: true } }
        } });
        const ultimo = c.eventos[0];
        if (ultimo?.acao === c.estado && !porId.has(ultimo.id)) porId.set(ultimo.id, orientacao(c));
    }
    const primeiro = await tx.envioProfissional.findFirst({ where: { usuarioId: id }, orderBy: { revisao: 'asc' }, select: { revisao: true } });
    const resumos = await tx.envioProfissional.findMany({ where: { usuarioId: id,
        revisao: { in: parte.filter(e => e.acao === 'ENVIO').map(e => Number(e.revisao)) } }, select: { revisao: true, perfil: true } });
    const consultaveis = new Set(resumos.filter(e => e.perfil).map(e => e.revisao));
    return { mais: eventos.length > take, dados: parte.map(e => {
        if (e.acao === 'CONTA') return criacao;
        const o = porId.get(Number(e.id)), revisao = Number(e.revisao);
        return { acao: e.acao === 'ENVIO' && revisao !== primeiro?.revisao ? 'REENVIO' : e.acao, revisao,
            data: e.data, revisorId: e.revisorId === null ? null : Number(e.revisorId),
            itens: o?.itens ?? [], motivo: o?.motivo ?? null, consultavel: e.acao === 'ENVIO' && consultaveis.has(revisao) };
    }) };
}
module.exports = { profissional, linhaDoTempo, versao, buscarEnvio, legadoEmAnalise };
