'use strict';
// Harness HTTP real, porta efêmera. Injeta somente a conexão/transação e o
// coordenador do teste; rotas, JWT, validações e controller são os da aplicação.
async function abrirHTTP({ prisma, protegido, mesa }) {
    const caminho = require.resolve('../../src/db/client');
    const anterior = require.cache[caminho];
    require.cache[caminho] = { id: caminho, filename: caminho, loaded: true,
        exports: { usandoMySQL: true, prisma, encerrarBanco: async () => {} } };
    const runtime = require('../../src/services/atendimento/runtime');
    const runtimeMesa = require('../../src/services/mesa-astral/runtime');
    const obter = runtime.obterAtendimento, obterMesa = runtimeMesa.obterMesa;
    runtime.obterAtendimento = () => protegido; runtimeMesa.obterMesa = () => mesa;
    const modulos = ['../../src/routes/consultas.routes', '../../src/controllers/mysql/consultas.controller', '../../src/middlewares/auth.middlewares'];
    for (const m of modulos) delete require.cache[require.resolve(m)];
    const express = require('express'), app = express();
    app.use(express.json());
    app.use('/consultas', require('../../src/routes/consultas.routes'));
    app.use(require('../../src/middlewares/erro.middleware'));
    const server = require('node:http').createServer(app);
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
    return { server, base: 'http://127.0.0.1:' + server.address().port,
        async encerrar() {
            await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
            runtime.obterAtendimento = obter; runtimeMesa.obterMesa = obterMesa;
            if (anterior) require.cache[caminho] = anterior; else delete require.cache[caminho];
            for (const m of modulos) delete require.cache[require.resolve(m)];
        }
    };
}
module.exports = { abrirHTTP };
