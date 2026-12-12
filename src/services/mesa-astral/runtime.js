'use strict';
const CONFIRMACAO = 'ATIVAR_MESA_ASTRAL_NO_DEV';
let atual = null;
function validarConfiguracao(env) {
    if (env.MESA_ASTRAL_PERSISTENTE === undefined || env.MESA_ASTRAL_PERSISTENTE === 'false') {
        if (env.MESA_ASTRAL_CONFIRMACAO) throw new Error('CONFIGURACAO_MESA_PARCIAL');
        return false;
    }
    if (env.MESA_ASTRAL_PERSISTENTE !== 'true' || env.MESA_ASTRAL_CONFIRMACAO !== CONFIRMACAO ||
        env.ATENDIMENTO_PROTEGIDO !== 'true' || env.DATABASE_MODE !== 'mysql' || env.NODE_ENV !== 'development' ||
        !['127.0.0.1','localhost'].includes(env.HOST || '127.0.0.1')) throw new Error('ATIVACAO_MESA_RECUSADA');
    require('../../db/destinos').validarApi(env);
    return true;
}
function obterMesa() { return atual; }
function preparar({ prisma, validarExecucao, publicar, aoFalhar }) {
    const servico = require('./servico-persistente').criarServicoPersistente({ prisma,
        autenticar: require('../../middlewares/auth.middlewares').verificarToken, validarExecucao });
    const outbox = require('./outbox').criarOutbox({ prisma, publicar, validarExecucao });
    let timer, pendente = null, fechando = false, falhas = 0;
    function processar() {
        if (pendente) return pendente;
        if (fechando) return Promise.resolve();
        pendente = outbox.processar().then(() => { falhas = 0; }).finally(() => { pendente = null; });
        return pendente;
    }
    return { servico,
        async iniciar() {
            await processar(); atual = servico;
            timer = setInterval(() => processar().catch(() => { if (++falhas >= 3) aoFalhar(); }), 250);
            timer.unref?.();
        },
        async encerrar() { fechando = true; clearInterval(timer); atual = null; await pendente?.catch(() => {}); }
    };
}
module.exports = { CONFIRMACAO, validarConfiguracao, obterMesa, preparar };
