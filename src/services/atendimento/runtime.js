'use strict';
const CONFIRMACAO = 'ATIVAR_TEMPO_V1_EM_TAROMEDIUNICO_DEV';
let atual = null, estado = 'INATIVO', inicializacao = null, recurso = null;
let configuracao = null, solicitado = false;
let fixture = false;
function validarIntencaoAtivacao(env = process.env) {
    if (env.ATENDIMENTO_PROTEGIDO === undefined || env.ATENDIMENTO_PROTEGIDO === 'false') {
        if (env.ATENDIMENTO_CONFIRMACAO || env.ATENDIMENTO_INICIO_POLITICA) throw new Error('Configuração parcial de atendimento recusada.');
        return false;
    }
    if (env.ATENDIMENTO_PROTEGIDO !== 'true' || env.DATABASE_MODE !== 'mysql' || env.NODE_ENV === 'production' ||
        env.ATENDIMENTO_CONFIRMACAO !== CONFIRMACAO ||
        !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(env.ATENDIMENTO_INICIO_POLITICA || '') ||
        !Number.isFinite(Date.parse(env.ATENDIMENTO_INICIO_POLITICA)) ||
        new Date(env.ATENDIMENTO_INICIO_POLITICA).toISOString() !== env.ATENDIMENTO_INICIO_POLITICA ||
        Date.parse(env.ATENDIMENTO_INICIO_POLITICA) > Date.now()) {
        throw new Error('Ativação requer autorização explícita, configuração completa e preflight do schema/client.');
    }
    require('../../db/destinos').validarApi(env);
    return true;
}
function obterAtendimento() { return atual; }
function fixtureInstalada() { return fixture; }
function configurarInicializacao(env = process.env) {
    if (configuracao) return solicitado;
    const copia = Object.freeze({ ...env });
    require('../mesa-astral/runtime').validarConfiguracao(copia);
    solicitado = validarIntencaoAtivacao(copia); configuracao = copia; return solicitado;
}
function bloquearAplicacao() { estado = 'FALHA'; }
function exigirPronto() {
    if (['PREPARANDO', 'FALHA', 'ENCERRADO'].includes(estado) ||
        (solicitado || process.env.ATENDIMENTO_PROTEGIDO === 'true') && estado !== 'ATIVO') {
        throw require('../../utils/validacao').erroHttp(503, 'Atendimento protegido indisponível. Operações bloqueadas.');
    }
}
function iniciarAtendimento({ prisma, Prisma, aoFalhar = () => {}, publicarMesa }) {
    if (inicializacao) return inicializacao;
    const env = configuracao || Object.freeze({ ...process.env });
    if (!validarIntencaoAtivacao(env)) return Promise.resolve(null);
    estado = 'PREPARANDO';
    let falhaNotificada = false;
    const falhar = () => { estado = 'FALHA'; if (!falhaNotificada) { falhaNotificada = true; aoFalhar(); } };
    inicializacao = require('./bootstrap').prepararBootstrap({ prisma, Prisma, env, aoFalhar: falhar, publicarMesa }).then(async r => {
        if (estado !== 'PREPARANDO') { await r.encerrar(); throw new Error('Inicialização interrompida.'); }
        recurso = r; atual = r.coordenador; estado = 'ATIVO'; return atual;
    }).catch(async erro => {
        falhar(); throw Object.assign(new Error('Inicialização protegida recusada; operações não liberadas.'),
            erro.codigo === 'RECUPERACAO_BLOQUEADA' ? { codigo: erro.codigo, processados: erro.processados, pendentes: erro.pendentes } : { codigo: 'BOOTSTRAP_RECUSADO' });
    });
    return inicializacao;
}
async function encerrarAtendimento() {
    if (!inicializacao) { atual?.dispose(); return; }
    estado = 'ENCERRADO';
    if (recurso) await recurso.encerrar();
    else atual?.dispose();
}
function instalarFixture(coordenador) {
    if (process.env.NODE_ENV !== 'test' || process.env.DATABASE_MODE !== 'memory' || atual) {
        throw new Error('Injeção reservada a fixtures isoladas, sem MySQL.');
    }
    atual = coordenador;
    fixture = true;
    return () => { if (atual === coordenador) { coordenador.dispose(); atual = null; fixture = false; } };
}
module.exports = { CONFIRMACAO, obterAtendimento, validarIntencaoAtivacao, instalarFixture,
    exigirPronto, iniciarAtendimento, encerrarAtendimento, bloquearAplicacao, configurarInicializacao, fixtureInstalada };
