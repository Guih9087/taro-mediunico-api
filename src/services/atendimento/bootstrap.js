'use strict';
const { verificarClient, verificarBanco } = require('./preflight');
const { adquirirExclusividade } = require('./exclusividade');
const { criarServicoPersistente } = require('./servico-persistente');
const { criarCoordenador } = require('./coordenador');
/** Portas opcionais exclusivamente para testar o ciclo de vida sem IO real.
 * O runtime real chama este módulo sem substituições, com o client do guardião.
 */
async function prepararBootstrap({ prisma, Prisma, env, aoFalhar, publicarMesa }, portas = {}) {
    require('./runtime').validarIntencaoAtivacao(env);
    const mesaAtiva = require('../mesa-astral/runtime').validarConfiguracao(env);
    (portas.verificarClient || verificarClient)(prisma, Prisma, { mesa: mesaAtiva });
    let exclusivo, coordenador, clienteLock, mesa, falhou = false;
    const perder = () => { if (!falhou) { falhou = true; coordenador?.dispose(); aoFalhar(); } };
    try {
        clienteLock = (portas.criarClienteLock || (() => {
            const { PrismaClient } = require('@prisma/client');
            return new PrismaClient({ datasources: { db: { url: env.DATABASE_URL } }, log: [] });
        }))();
        exclusivo = await (portas.adquirirExclusividade || adquirirExclusividade)(clienteLock, perder);
        await exclusivo.validar(prisma);
        await (portas.verificarBanco || verificarBanco)(prisma, { inicioPolitica: env.ATENDIMENTO_INICIO_POLITICA, mesa: mesaAtiva });
        if (mesaAtiva) mesa = require('../mesa-astral/runtime').preparar({ prisma,
            validarExecucao: exclusivo.validar, publicar: publicarMesa, aoFalhar: perder });
        const servico = (portas.criarServico || criarServicoPersistente)({ prisma, habilitado: true,
            inicioPolitica: env.ATENDIMENTO_INICIO_POLITICA, validarExecucao: exclusivo.validar,
            aoEncerrarEmTransacao: mesa?.servico.registrarEncerramentoEmTransacao });
        const eventos = require('../consulta-eventos.service');
        coordenador = (portas.criarCoordenador || criarCoordenador)({ servico,
            publicar: eventos.publicarAtendimento, publicarConsulta: eventos.publicarEstadoConsulta, aoFalhar: perder });
        const recuperacao = await coordenador.iniciarWorker();
        if (mesa) await mesa.iniciar();
        await exclusivo.validar(prisma);
        if (falhou) throw new Error('EXCLUSIVIDADE_PERDIDA');
        return Object.freeze({ coordenador, recuperacao, async encerrar() { coordenador.dispose(); try { await mesa?.encerrar(); } finally { await exclusivo.encerrar(); } } });
    } catch (erro) {
        coordenador?.dispose();
        await mesa?.encerrar();
        if (exclusivo) await exclusivo.encerrar(); else if (clienteLock) await clienteLock.$disconnect();
        throw Object.assign(new Error('Bootstrap protegido recusado; confira Client, migration, exclusividade e recuperação.'),
            erro.codigo === 'RECUPERACAO_BLOQUEADA' ? { codigo: erro.codigo, processados: erro.processados, pendentes: erro.pendentes } : { codigo: 'BOOTSTRAP_RECUSADO' });
    }
}
module.exports = { prepararBootstrap };
