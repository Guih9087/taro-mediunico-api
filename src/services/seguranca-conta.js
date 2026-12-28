'use strict';
const { randomUUID } = require('node:crypto');
const { erroHttp } = require('../utils/validacao');
const { transacaoSegura } = require('../db/helpers');
const memoria = new Map(), limites = new Map();
let sequencia = 0;
const dia = 86400000;
function numero(nome, padrao) {
    const n = Number(process.env[nome]);
    return Number.isSafeInteger(n) && n > 0 && n <= 3650 ? n : padrao;
}
function local(id, tipo) {
    // IDs de clientes e profissionais da demonstração podem coincidir.
    const conta = require('./usuarios.service').contaDaSessao(tipo, id);
    if (!conta) throw erroHttp(404, 'Conta indisponível.');
    if (!memoria.has(conta)) memoria.set(conta, { sessoes: [], eventos: [] });
    return memoria.get(conta);
}
function frequente(chave) {
    const agora = Date.now();
    if (limites.size >= 4096) for (const [k,v] of limites) if (v.fim <= agora) limites.delete(k);
    let l = limites.get(chave);
    if (!l || l.fim <= agora) {
        if (limites.size >= 4096) return true;
        limites.set(chave, l = { fim: agora + 60000, n: 0 });
    }
    return ++l.n > 20;
}
const criacao = { tipo: 'CONTA_CRIADA', categoria: 'CONTA', resultado: 'SUCESSO', gravidade: 'INFORMATIVO' };
async function evento(db, usuarioId, tipo, { perfil, administradorId, motivo, categoria = 'CONTA',
    resultado = 'SUCESSO', gravidade = 'INFORMATIVO' } = {}) {
    if ((resultado === 'NEGADO' || tipo === 'RECUPERACAO_SOLICITADA') && frequente(usuarioId + ':' + tipo)) return;
    const data = { usuarioId, tipo, categoria: administradorId ? 'ADMIN' : categoria,
        administradorId, motivo, resultado, gravidade };
    const notificar = ref => ['REVOGACAO','SENHA_ALTERADA','RECUPERACAO_CONCLUIDA','EMAIL_ALTERADO','CELULAR_ALTERADO','LOGIN_FALHOU'].includes(tipo)
        ? require('./notificacoes').registrar(db,usuarioId,perfil,tipo,ref) : undefined;
    if (db) {
        const registro = await db.eventoSeguranca.create({ data });
        if (registro?.id) await notificar(registro.id);
        return registro;
    }
    const { eventos } = local(usuarioId, perfil);
    eventos.unshift({ ...data, criadoEm: new Date(), id: ++sequencia });
    eventos.splice(500);
    await notificar(sequencia);
}
function dispositivo(ua = '') {
    const navegador = /Edg\//.test(ua) ? 'Edge' : /Firefox/.test(ua) ? 'Firefox' :
        /Chrome|CriOS/.test(ua) ? 'Chrome/Chromium' : /Safari/.test(ua) ? 'Safari' : 'Outro';
    const sistema = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' :
        /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'Outro';
    return { navegador, sistema };
}
async function abrir(db, u, ua) {
    const agora = new Date(), exp = Math.floor(Date.now()/1000) + 8*3600;
    const data = { id: randomUUID(), usuarioId: u.id, criadaEm: agora, atividade: agora,
        expiraEm: new Date(exp*1000), encerradaEm: null, ...dispositivo(ua) };
    async function criar(tx) {
        if (tx) {
            const atual = await tx.usuario.findUnique({ where: { id: u.id }, include: { acessoConta: true } });
            if (!atual?.ativo || atual.senha !== u.senha || atual.email !== u.email ||
                (atual.acessoConta?.versaoSessao ?? 0) !== (u.acessoConta?.versaoSessao ?? 0))
                throw erroHttp(401, 'Conta indisponível.');
            await tx.sessaoConta.create({ data });
        } else {
            const m = local(u.id, u.tipo);
            m.sessoes = m.sessoes.filter(s => !s.encerradaEm && s.expiraEm > agora);
            m.sessoes.push(data);
        }
        await evento(tx, u.id, 'LOGIN', { perfil: u.tipo, categoria: 'ACESSO' });
    }
    if (db) await transacaoSegura(db, criar);
    else await criar(null);
    return { sid: data.id, exp };
}
async function validar(db, u, sid) {
    const s = (db ? u.sessoes : local(u.id, u.tipo).sessoes)?.find(s => s.id === sid);
    if (!s || s.encerradaEm || !(s.expiraEm > new Date())) throw erroHttp(401, 'Sessão encerrada.');
    if (Date.now() - s.atividade.getTime() >= 300000) {
        const atividade = new Date();
        if (db) await db.sessaoConta.updateMany({ where: { id: sid, atividade: s.atividade, encerradaEm: null }, data: { atividade } });
        else s.atividade = atividade;
    }
}
async function encerrar(tx, usuarioId, perfil, { id, exceto, motivo, administradorId, justificativa }) {
    const agora = new Date(), expirou = motivo === 'EXPIRACAO';
    const where = { usuarioId, encerradaEm: null, expiraEm: expirou ? { lte: agora } : { gt: agora },
        id: exceto ? { not: exceto } : id };
    const data = { encerradaEm: agora, motivo };
    let ids;
    if (tx) {
        ids = (await tx.sessaoConta.findMany({ where, select: { id: true } })).map(s => s.id);
        if (!ids.length) return [];
        const r = await tx.sessaoConta.updateMany({ where: { ...where, id: { in: ids } }, data });
        if (!r.count) return [];
    } else {
        const grupo = local(usuarioId, perfil).sessoes.filter(s => !s.encerradaEm &&
            (!id || s.id === id) && s.id !== exceto && (expirou ? s.expiraEm <= agora : s.expiraEm > agora));
        if (!grupo.length) return [];
        ids = grupo.map(s => s.id);
        grupo.forEach(s => Object.assign(s, data));
    }
    await evento(tx, usuarioId, expirou || motivo === 'LOGOUT' ? motivo : 'REVOGACAO',
        { perfil, administradorId, categoria: 'SESSAO', motivo: justificativa || motivo,
            gravidade: administradorId ? 'CRITICO' : 'INFORMATIVO' });
    return ids;
}
async function revogar(db, id, perfil, opcoes) {
    const executar = tx => encerrar(tx, id, perfil, opcoes);
    const ids = db ? await transacaoSegura(db, executar) : await executar(null);
    require('./sessoes.service').desconectar(ids);
    return ids.length;
}
async function reter(db) {
    const dias = numero('SEGURANCA_RETENCAO_DIAS', 0);
    if (!dias) return;
    const limite = new Date(Date.now() - dias*dia);
    if (db) {
        await db.eventoSeguranca.deleteMany({ where: { criadoEm: { lt: limite } } });
        await db.sessaoConta.deleteMany({ where: { expiraEm: { lt: limite } } });
    } else for (const m of memoria.values()) {
        m.eventos = m.eventos.filter(e => e.criadoEm >= limite);
        m.sessoes = m.sessoes.filter(s => s.expiraEm >= limite);
    }
}
module.exports = { abrir, validar, evento, criacao, encerrar, revogar, local, numero, reter };
