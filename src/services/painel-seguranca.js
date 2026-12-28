'use strict';
const { erroHttp, apenasCampos } = require('../utils/validacao');
const { local, numero } = require('./seguranca-conta');
const regras = {
    LOGIN_FALHOU: 5, RECUPERACAO_SOLICITADA: 3, ACESSO_NEGADO: 3, REVOGACAO: 2
};
function indicadores(contagens) {
    const alertas = [];
    for (const [tipo, padrao] of Object.entries(regras)) {
        if (contagens[tipo] >= numero('SEGURANCA_LIMITE_' + tipo, padrao))
            alertas.push({ tipo, quantidade: contagens[tipo], gravidade: 'ATENCAO' });
    }
    if (contagens.CRITICO) alertas.push({ tipo: 'EVENTOS_CRITICOS', quantidade: contagens.CRITICO, gravidade: 'CRITICO' });
    return alertas;
}
function filtros(q, admin) {
    const campos = { categoria: ['CONTA','ACESSO','SESSAO',...(admin ? ['ADMIN'] : [])],
        gravidade: ['INFORMATIVO','ATENCAO','CRITICO'], resultado: ['SUCESSO','NEGADO'] };
    apenasCampos(q, [...Object.keys(campos),'dias','antes']);
    const where = {};
    for (const [k, lista] of Object.entries(campos)) if (q[k] !== undefined) {
        if (!lista.includes(q[k])) throw erroHttp(400,'Filtro inválido.');
        where[k] = q[k];
    }
    if (q.dias !== undefined) {
        if (!['1','7','30','90'].includes(q.dias)) throw erroHttp(400,'Período inválido.');
        where.criadoEm = { gte: new Date(Date.now()-Number(q.dias)*86400000) };
    }
    if (q.antes !== undefined) {
        if (typeof q.antes !== 'string' || !/^[1-9]\d{0,9}$/.test(q.antes) || +q.antes>2147483647)
            throw erroHttp(400,'Cursor inválido.');
        where.id = { lt: +q.antes };
    }
    return where;
}
async function painel(db, usuarioId, perfil, sid, q, admin) {
    const filtro = filtros(q,admin);
    const m = db ? null : local(usuarioId,perfil);
    const conta = { usuarioId, ...(!admin && {categoria:{not:'ADMIN'}}) };
    const minutos = numero('SEGURANCA_JANELA_MINUTOS',60);
    const desde = new Date(Date.now()-minutos*60000);
    const agora = new Date();
    const ultimo = tipos => db ? db.eventoSeguranca.findFirst({where:{usuarioId,tipo:{in:tipos}},
        orderBy:{id:'desc'},select:{criadoEm:true}}) : m.eventos.find(e=>tipos.includes(e.tipo));
    const contar = chave => {
        const critico = chave === 'CRITICO';
        if (db) return db.eventoSeguranca.count({where:{usuarioId,criadoEm:{gte:desde},
            [critico?'gravidade':'tipo']:chave}});
        return m.eventos.filter(e=>e.criadoEm>=desde && e[critico?'gravidade':'tipo']===chave).length;
    };
    const chaves = [...Object.keys(regras),'CRITICO'];
    const [eventos, sessoes, login, senha, totais] = await Promise.all([
        db ? db.eventoSeguranca.findMany({where:{...conta,...filtro},orderBy:{id:'desc'},take:11}) :
            m.eventos.filter(e=>(admin || e.categoria!=='ADMIN') && (!filtro.id || e.id<filtro.id.lt) &&
                (!filtro.criadoEm || e.criadoEm>=filtro.criadoEm.gte) &&
                ['categoria','gravidade','resultado'].every(k=>!filtro[k] || e[k]===filtro[k])).slice(0,11),
        db ? db.sessaoConta.findMany({where:{usuarioId,encerradaEm:null,expiraEm:{gt:agora}},orderBy:{atividade:'desc'}})
            : m.sessoes.filter(s=>!s.encerradaEm && s.expiraEm>agora),
        ultimo(['LOGIN']), ultimo(['SENHA_ALTERADA','RECUPERACAO_CONCLUIDA']),
        admin ? Promise.all(chaves.map(contar)) : []
    ]);
    const contagens = Object.fromEntries(chaves.map((k,i)=>[k,totais[i]]));
    return {
        ultimoLogin: login?.criadoEm ?? null, ultimaSenha: senha?.criadoEm ?? null,
        ...(admin && { minutos, falhas: contagens.LOGIN_FALHOU, alertas: indicadores(contagens) }),
        sessoes: sessoes.map(({id,criadaEm,atividade,expiraEm,sistema,navegador}) =>
            ({id,criadaEm,atividade,expiraEm,sistema,navegador,atual:id===sid})),
        antes: eventos.length>10 ? eventos[9].id : null,
        eventos: eventos.slice(0,10).map(({id,tipo,criadoEm,categoria,gravidade,resultado,administradorId,motivo}) =>
            ({id,tipo,criadoEm,categoria,gravidade,resultado,...(admin && {administradorId,motivo})}))
    };
}
module.exports = {painel, indicadores, filtros};
