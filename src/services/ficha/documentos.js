'use strict';
const { Prisma } = require('@prisma/client');
const { hash } = require('../cadastro/termos');
const { evento } = require('../cadastro/fluxo');
const { tipos } = require('../cadastro/arquivos');
const { politica } = require('../cadastro/retencao');
const { pagina, opcao } = require('./filtros');
const { buscarEnvio, legadoEmAnalise } = require('./candidatura');
const { erroHttp, apenasCampos } = require('../../utils/validacao');

// Mesmos marcos de retenção do expurgo. A leitura não aguarda o próximo ciclo de limpeza.
async function retencao(tx, id, origem) {
    const c = origem.cadastroProfissional;
    if (!c || c.legado || (c.estado === 'ENVIADO' && origem.ativo)) return null;
    const { atualizadoEm } = await tx.cadastroProfissional.findUnique({ where: { usuarioId: id }, select: { atualizadoEm: true } });
    const prazos = politica(), p = prazos[c.estado] ?? prazos.ABANDONADO;
    // Em correção, não revelar nem a data da última edição do rascunho.
    return { identidade: +atualizadoEm + p.identidade * 86400000, comprovante: +atualizadoEm + p.comprovante * 86400000, prazos: p };
}
function permitido(tipo, envio, origem, limite) {
    if (!envio.perfil) return false;
    if (tipo === 'comprovante') return envio.assinaturaId && (!limite || Date.now() < limite.comprovante);
    const estado = origem.cadastroProfissional?.estado;
    if (['RASCUNHO','CORRECAO'].includes(estado)) return false;
    if (tipo === 'foto' && estado === 'APROVADO' && origem.ativo) return true;
    return !envio.expurgadoEm && (!limite || Date.now() < limite.identidade);
}
async function listar({ tx, id, origem, query }) {
    const { skip, take } = pagina(query), where = { usuarioId: id };
    const lista = await tx.envioProfissional.findMany({ where, skip, take: take + 1, orderBy: { revisao: 'desc' } });
    if (!skip && !lista.length) {
        const anterior = await legadoEmAnalise(tx, id, origem);
        if (anterior) lista.push(anterior);
    }
    const limite = await retencao(tx, id, origem);
    const arquivos = await tx.arquivoProfissional.findMany({ where: { ...where, hash: { not: null }, conteudo: { not: null } },
        select: { tipo: true, hash: true } });
    const ids = lista.map(e => e.assinaturaId).filter(Boolean);
    const assinaturas = await tx.assinaturaProfissional.findMany({ where: { ...where, id: { in: ids } },
        select: { id: true, assinadoEm: true } });
    const preservadas = new Set((await tx.assinaturaProfissional.findMany({ where: { ...where, id: { in: ids },
        comprovante: { not: Prisma.DbNull } }, select: { id: true } })).map(a => a.id));
    const dados = lista.slice(0, take).map((e, i) => {
        const a = assinaturas.find(a => a.id === e.assinaturaId);
        const imagens = tipos.filter(t => Object.hasOwn(e.arquivos, t)).map(tipo => {
            const valor = e.arquivos[tipo], antes = lista[i + 1]?.arquivos[tipo];
            return { tipo, substituido: Boolean(valor && antes && valor !== antes),
                disponivel: permitido(tipo, e, origem, limite) && arquivos.some(a => a.tipo === tipo && a.hash === valor) };
        });
        return { revisao: e.revisao, enviadoEm: e.enviadoEm, expurgadoEm: e.expurgadoEm, imagens,
            termos: e.versaoTermos, aviso: e.versaoAviso, assinadoEm: a?.assinadoEm ?? null,
            comprovante: Boolean(preservadas.has(e.assinaturaId) && permitido('comprovante', e, origem, limite)) };
    });
    return { dados, mais: lista.length > take, prazos: limite?.prazos ?? null };
}
function texto(d) {
    return { titulo: d.titulo, versao: d.versao, conteudo: d.conteudo };
}
const indisponivel = () => erroHttp(404, 'Arquivo indisponível para esta revisão.');
async function nomeCivil(ctx) {
    const { tx, id, origem, query, auditoria, ator } = ctx;
    apenasCampos(query, []);
    const e = await tx.envioProfissional.findFirst({ where: { usuarioId: id }, orderBy: { revisao: 'desc' } }) ??
        await legadoEmAnalise(tx, id, origem);
    const limite = await retencao(tx, id, origem);
    if (!e?.perfil || !e.assinaturaId || e.expurgadoEm || (limite && Date.now() >= limite.identidade)) throw indisponivel();
    const a = await tx.assinaturaProfissional.findFirst({ where: { usuarioId: id, id: e.assinaturaId }, select: { comprovante: true } });
    const c = a?.comprovante;
    if (!c?.nomeCompleto || c.id !== e.assinaturaId || c.usuarioId !== id) throw indisponivel();
    auditoria.revisao = e.revisao;
    await evento(tx, e, ator, 'FICHA_nome');
    return { revisao: e.revisao, nomeCompleto: c.nomeCompleto };
}
async function abrir(ctx) {
    const { tx, id, origem, ator, params, query, auditoria } = ctx;
    apenasCampos(query, []);
    const tipo = auditoria.tipo = opcao(params.tipo, [...tipos, 'comprovante']);
    const e = await buscarEnvio(ctx), limite = await retencao(tx, id, origem);
    if (!permitido(tipo, e, origem, limite)) throw indisponivel();
    let resposta;
    if (tipo === 'comprovante') {
        const a = await tx.assinaturaProfissional.findFirst({ where: { usuarioId: id, id: e.assinaturaId },
            select: { comprovante: true, assinadoEm: true } });
        const c = a?.comprovante;
        if (!c || c.usuarioId !== id || c.id !== e.assinaturaId || c.textos?.termos?.versao !== e.versaoTermos ||
            c.textos?.aviso?.versao !== e.versaoAviso) throw indisponivel();
        const ocultar = e.expurgadoEm || (limite && Date.now() >= limite.identidade);
        resposta = { assinadoEm: a.assinadoEm, aceite: c.aceite === true, ciencia: c.ciencia === true,
            nomeCompleto: ocultar ? null : c.nomeCompleto, email: ocultar ? null : c.email,
            termos: texto(c.textos.termos), aviso: texto(c.textos.aviso) };
    } else {
        if (!e.arquivos[tipo]) throw indisponivel();
        const a = await tx.arquivoProfissional.findFirst({ where: { usuarioId: id, tipo, hash: e.arquivos[tipo] },
            select: { conteudo: true } });
        if (!a?.conteudo || hash(a.conteudo) !== e.arquivos[tipo]) throw indisponivel();
        resposta = Buffer.from(a.conteudo);
    }
    // Leitura de suporte não satisfaz a conferência LER_* obrigatória da fila.
    await evento(tx, e, ator, 'FICHA_' + tipo);
    return resposta;
}
module.exports = { listar, abrir, nomeCivil };
