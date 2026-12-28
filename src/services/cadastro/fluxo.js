'use strict';
const { Prisma } = require('@prisma/client');
const { erroHttp, texto, apenasCampos, moedaEmCentavos } = require('../../utils/validacao');
const { assinaturaValida } = require('./assinatura');
const { validarImagem } = require('./arquivos');
const { documentos } = require('./termos');
const { politica } = require('./retencao');

const historico = require('./historico');
const { campos } = historico;
const baralhos = require('../mesa-astral/biblioteca').sistemas.map(({ id, nome }) => ({ id, nome }));
const nomes = { nomeProfissional: 'nome profissional', apresentacao: 'apresentação', experiencia: 'experiência',
    especialidade: 'especialidades', baralhos: 'baralhos', nomeCompleto: 'nome completo privado',
    valorMinuto: 'tarifa por minuto positiva', valorConsulta: 'valor de referência', email: 'verificação do e-mail',
    assinatura: 'assinatura vigente', documento: 'documento', selfie: 'selfie', foto: 'foto pública' };
const estados = ['RASCUNHO','ENVIADO','CORRECAO','APROVADO','RECUSADO'];
function habilitado(env = process.env) {
    return env.NODE_ENV === 'development' && env.DATABASE_MODE === 'mysql' &&
        env.CADASTRO_SINTETICO === 'true' && ['127.0.0.1','localhost'].includes(env.HOST);
}
function revisor(ator, env = process.env) {
    if (!habilitado(env) || ator.tipo !== 'ADMIN' || !(env.CADASTRO_REVISORES || '').split(',').map(s => s.trim()).includes(String(ator.id)))
        throw erroHttp(403, 'Revisão restrita.');
}
async function obter(tx, usuarioId) {
    const c = await tx.cadastroProfissional.findUnique({ where: { usuarioId }, include: {
        ...historico.selecao,
        usuario: { select: { email: true, ativo: true, tipo: true, perfilTarologo: { select: { status: true, oferta: true, especialidade: true, valorMinutoCentavos: true, valorConsultaCentavos: true } } } },
        arquivos: { where: { hash: { not: null } }, select: { tipo: true, hash: true } },
        assinaturas: { orderBy: { assinadoEm: 'desc' } }
    } });
    if (!c || !['CLIENTE','TAROLOGO'].includes(c.usuario.tipo) || !c.usuario.perfilTarologo || !c.usuario.ativo) throw erroHttp(404, 'Cadastro indisponível.');
    return c;
}
function pendencias(c, docs, correcoes = historico.pendentes(c)) {
    const p = c.usuario.perfilTarologo;
    const faltam = Object.keys(campos).filter(k => !c[k]?.trim());
    if (!p.especialidade.trim()) faltam.push('especialidade');
    if (p.valorMinutoCentavos < 1 || p.valorMinutoCentavos > 100000) faltam.push('valorMinuto');
    if (p.valorConsultaCentavos < 0 || p.valorConsultaCentavos > 10000000) faltam.push('valorConsulta');
    if (!c.verificadoEm || c.emailVerificado !== c.usuario.email) faltam.push('email');
    if (!assinaturaValida(c, docs)) faltam.push('assinatura');
    for (const tipo of ['documento','selfie']) if (!c.arquivos.some(a => a.tipo === tipo)) faltam.push(tipo);
    for (const item of correcoes) if (!faltam.includes(item)) faltam.push(item);
    return faltam;
}
function resumo(c, docs) {
    const p = c.estado === 'APROVADO' && c.envios.at(-1)?.perfil || c.usuario.perfilTarologo;
    const { itens, motivo } = historico.orientacao(c);
    const pendentes = historico.pendentes(c);
    return { usuarioId: c.usuarioId, estado: c.estado, revisao: c.revisao, legado: c.legado,
        oferta: p.oferta, especialidade: p.especialidade, valorMinuto: p.valorMinutoCentavos / 100, valorConsulta: p.valorConsultaCentavos / 100,
        pendencias: pendencias(c, docs, pendentes), catalogoBaralhos: baralhos,
        ...Object.fromEntries(Object.keys(campos).map(k => [k, c[k]])),
        itens, item: pendentes[0] ?? itens[0] ?? null, motivo, historico: historico.historico(c),
        comparacaoIndisponivel: c.estado === 'CORRECAO' && !c.envios.length,
        corrigido: Boolean(itens.length && c.envios.length && !pendentes.length), arquivos: c.arquivos.map(a => a.tipo),
        emailVerificado: c.emailVerificado === c.usuario.email, assinaturaValida: assinaturaValida(c, docs),
        assinadoEm: c.assinaturas.find(a => a.id === c.assinaturaId)?.assinadoEm || null };
}
function conferirRevisao(c, revisao) {
    if (c.revisao !== revisao) throw erroHttp(409, 'A revisão mudou. Reabra o cadastro.');
}
function editavel(c) {
    if (!c.usuario.email.endsWith('.test')) throw erroHttp(403, 'Use uma conta sintética com domínio .test.');
    if (!['RASCUNHO','CORRECAO'].includes(c.estado) || c.usuario.perfilTarologo?.status !== 'PENDENTE')
        throw erroHttp(409, 'O cadastro não está aberto para edição.');
}
function exigirAssinatura(c, docs) {
    if (!assinaturaValida(c, docs)) throw erroHttp(409, 'Leia os textos vigentes e assine antes de enviar os arquivos.');
}
function validarEnvio(c, docs) {
    const falta = pendencias(c, docs);
    if (falta.length) throw erroHttp(falta.includes('assinatura') ? 409 : 422,
        'Complete ou corrija ' + falta.map(k => nomes[k] || k).join(', ') + '.');
}
function atualizar(tx, c, data) {
    return tx.cadastroProfissional.update({ where: { usuarioId: c.usuarioId, revisao: c.revisao },
        data: { ...data, revisao: { increment: 1 }, atualizadoEm: new Date(), desafio: Prisma.DbNull } });
}
async function salvar(tx, c, body) {
    editavel(c);
    apenasCampos(body, [...Object.keys(campos), 'oferta', 'especialidade', 'valorMinuto', 'valorConsulta', 'revisao']);
    conferirRevisao(c, body.revisao);
    const data = {};
    for (const [k, limite] of Object.entries(campos)) {
        if (!(k in body)) continue;
        const valor = texto(body[k], 'Campo profissional', limite, false) || '';
        if (valor !== c[k]) data[k] = valor;
    }
    const p = c.usuario.perfilTarologo, perfil = {};
    if ('oferta' in body) {
        const oferta = require('../oferta').validar(body.oferta, data.baralhos ?? c.baralhos);
        if (!require('node:util').isDeepStrictEqual(oferta, p.oferta)) perfil.oferta = oferta;
    } else if ('baralhos' in data && p.oferta) require('../oferta').validar(p.oferta, data.baralhos);
    if ('especialidade' in body) {
        const valor = texto(body.especialidade, 'Especialidades', 120) || '';
        if (valor !== p.especialidade) perfil.especialidade = valor;
    }
    for (const campo of ['valorMinuto', 'valorConsulta']) {
        if (!(campo in body)) continue;
        const centavos = moedaEmCentavos(body[campo], { permitirZero: true, maximo: campo === 'valorMinuto' ? 1000 : 100000 });
        if (p[campo + 'Centavos'] !== centavos) perfil[campo + 'Centavos'] = centavos;
    }
    if (Object.keys(perfil).length) {
        await tx.perfilTarologo.update({ where: { usuarioId: c.usuarioId, status: 'PENDENTE' }, data: perfil });
    }
    if (data.nomeCompleto && !/^\S+\s+\S/.test(data.nomeCompleto)) throw erroHttp(422, 'Informe nome e sobrenome.');
    if ('nomeCompleto' in data) {
        data.assinaturaId = null;
        await tx.arquivoProfissional.updateMany({ where: { usuarioId: c.usuarioId, tipo: { not: 'foto' } },
            data: { hash: null, conteudo: null } });
    }
    if (Object.keys(data).length || Object.keys(perfil).length) await atualizar(tx, c, data);
}
async function anexar(tx, c, docs, tipo, bytes, revisao) {
    editavel(c);
    conferirRevisao(c, revisao);
    exigirAssinatura(c, docs);
    const arquivo = validarImagem(tipo, bytes), usuarioId = c.usuarioId;
    if (c.arquivos.some(a => a.tipo === tipo && a.hash === arquivo.hash)) throw erroHttp(409, 'Escolha outra imagem.');
    await tx.arquivoProfissional.upsert({ where: { usuarioId_tipo: { usuarioId, tipo } },
        create: { usuarioId, tipo, ...arquivo }, update: arquivo });
    await atualizar(tx, c, {});
}
async function enviar(tx, c, docs, revisao) {
    editavel(c);
    conferirRevisao(c, revisao);
    validarEnvio(c, docs);
    const anterior = c.eventos.at(-1);
    if (c.estado === 'CORRECAO' && c.motivo && anterior?.acao === 'CORRECAO' && !anterior.orientacao) {
        await tx.orientacaoProfissional.create({ data: { eventoId: anterior.id, ...historico.orientacao(c) } });
    }
    const envio = await atualizar(tx, c, { estado: 'ENVIADO', item: null, motivo: null, corrigido: false });
    await tx.envioProfissional.create({ data: historico.versao(c, envio.revisao, envio.atualizadoEm) });
    await require('../notificacoes').registrar(tx,c.usuarioId,'TAROLOGO','ENVIADO',envio.revisao);
}
async function evento(tx, c, ator, acao, orientacao) {
    await require('../seguranca-conta').evento(tx, c.usuarioId, 'REVISAO_' + acao,
        { administradorId: ator.id, motivo: 'REVISAO_' + c.revisao });
    await tx.eventoProfissional.create({ data: { usuarioId: c.usuarioId, revisorId: ator.id, revisao: c.revisao, acao,
        ...(orientacao && { orientacao: { create: orientacao } }) } });
}
async function decidir(tx, ator, usuarioId, body, docs = documentos(politica())) {
    revisor(ator);
    if (!await tx.usuario.findFirst({ where: { id: ator.id, ativo: true, tipo: 'ADMIN' }, select: { id: true } }))
        throw erroHttp(403, 'Revisor indisponível.');
    apenasCampos(body, ['estado','revisao','item','itens','motivo']);
    const c = await obter(tx, usuarioId);
    conferirRevisao(c, body.revisao);
    if (c.estado !== 'ENVIADO' || c.usuario.perfilTarologo?.status !== 'PENDENTE')
        throw erroHttp(409, 'O envio não está disponível para decisão.');
    const envio = historico.conferirEnvio(c);
    if (!c.envios.length) await tx.envioProfissional.create({ data: envio });
    const { estado } = body;
    let orientacao;
    const data = { estado, corrigido: false };
    if (estado === 'APROVADO') {
        validarEnvio(c, docs);
        const acessos = await tx.eventoProfissional.findMany({ where: { usuarioId, revisao: c.revisao, revisorId: ator.id }, select: { acao: true } });
        if (!c.arquivos.every(a => acessos.some(e => e.acao === 'LER_' + a.tipo)))
            throw erroHttp(409, 'Examine todos os arquivos desta revisão antes de aprovar.');
        if (c.usuario.tipo === 'TAROLOGO') await tx.usuario.update({ where: { id: usuarioId }, data: { nome: c.nomeProfissional } });
        await tx.perfilTarologo.update({ where: { usuarioId, status: 'PENDENTE' }, data: { status: estado, bio: c.apresentacao } });
    } else if (estado === 'CORRECAO' || estado === 'RECUSADO') {
        const motivo = texto(body.motivo, 'Motivo', 500, true);
        const itens = estado === 'CORRECAO' ? historico.itensSolicitados(body) : [];
        orientacao = { motivo, itens };
    } else throw erroHttp(422, 'Decisão inválida.');
    await atualizar(tx, c, data);
    await evento(tx, c, ator, estado, orientacao);
    await require('../notificacoes').registrar(tx,c.usuarioId,'TAROLOGO',estado,c.revisao);
}
module.exports = { habilitado, revisor, estados, obter, resumo, editavel, conferirRevisao, exigirAssinatura,
    salvar, anexar, enviar, evento, decidir };
