'use strict';
const { sistemas } = require('./biblioteca');
const { catalogoPublico } = require('./persistencia');
const { criarRepositorio, projetar, executar } = require('./motor');

function habilitada(env = process.env) {
    if (env.MESA_ASTRAL_DEV === undefined || env.MESA_ASTRAL_DEV === 'false') return false;
    if (env.MESA_ASTRAL_DEV !== 'true' || env.DATABASE_MODE !== 'memory' ||
        !['development', 'test'].includes(env.NODE_ENV) || !['127.0.0.1', 'localhost'].includes(env.HOST || '127.0.0.1'))
        throw new Error('Mesa Astral temporária exige NODE_ENV=development/test, DATABASE_MODE=memory e HOST local. MySQL não autorizado.');
    return true;
}
function criarMesaSocket(io) {
    // Nenhuma leitura ou escrita de banco é feita por este módulo.
    if (!habilitada()) return null;
    const repositorio = criarRepositorio();
    io.httpServer?.once('close', repositorio.limpar);
    return function registrar(socket, comConsulta) {
        let processando = false, ultimo = 0;
        for (const evento of ['mesa_obter', 'mesa_comando']) socket.on(evento, async (dados, ack) => {
            const responder = r => { if (typeof ack === 'function') ack(r); };
            if (processando) return responder({ ok: false, codigo: 'OCUPADA', mensagem: 'Aguarde a operação anterior.' });
            processando = true;
            try {
                const resultado = await comConsulta(dados?.idConsulta, ({ usuario, consulta }) => {
                    if (!socket.rooms.has(`consulta_${consulta.id}`)) throw new Error('Sala não autorizada.');
                    if (evento === 'mesa_obter') return { alterou: false, mesa: projetar(repositorio.obter(consulta.id)) };
                    const agora = Date.now();
                    if (agora - ultimo < 100) throw Object.assign(new Error('Aguarde antes do próximo comando.'), { codigo: 'LIMITE_ENVIO' });
                    ultimo = agora;
                    return executar(repositorio.obter(consulta.id), usuario, consulta, dados);
                });
                if (resultado.alterou) io.to(`consulta_${resultado.mesa.idConsulta}`).emit('mesa_atualizada', resultado.mesa);
                responder({ ok: true, mesa: resultado.mesa, ...(evento === 'mesa_obter' ? { sistemas: sistemas.map(catalogoPublico) } : {}) });
            } catch (e) {
                responder({ ok: false, codigo: e.codigo || 'ACESSO_NEGADO', mensagem: e.codigo ? e.message : 'Mesa indisponível para esta consulta.' });
            } finally { processando = false; }
        });
    };
}
module.exports = { criarMesaSocket, habilitada };
