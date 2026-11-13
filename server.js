'use strict';
const { validarIntencaoAtivacao, obterAtendimento } = require('./src/services/atendimento/runtime');
validarIntencaoAtivacao(); // Antes de importar o client: nenhuma ativação implícita por configuração.

const express = require('express');
const http = require('node:http');
const path = require('node:path');
const { Server } = require('socket.io');
const { jwtSecret, allowedOrigins, isProduction, demoEnabled } = require('./src/config');
const { cabecalhosSeguranca } = require('./src/middlewares/seguranca.middleware');
const manipuladorDeErros = require('./src/middlewares/erro.middleware');
const { registrarChat } = require('./src/services/chat.service');
const { usandoMySQL, prisma, encerrarBanco } = require('./src/db/client');

jwtSecret(); // Falha imediatamente se a configuração de segurança não estiver pronta.
if (demoEnabled() && (process.env.HOST || '127.0.0.1') !== '127.0.0.1' && process.env.HOST !== 'localhost') {
    throw new Error('DEMO_MODE só pode ser usado com HOST local.');
}

const app = express();
app.disable('x-powered-by');
app.use(cabecalhosSeguranca);
app.use(express.json({ limit: '16kb' }));

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: allowedOrigins(), methods: ['GET', 'POST'] } });
registrarChat(io);
const atendimentoProtegido = obterAtendimento();
if (atendimentoProtegido) {
    atendimentoProtegido.iniciarWorker()?.catch(() => {});
    server.once('close', () => atendimentoProtegido.dispose());
}

app.get('/health', (req, res) => res.json({ status: 'ok', persistencia: usandoMySQL ? 'mysql' : 'memory' }));
app.get('/', (req, res) => res.redirect(302, '/index.html'));
// Somente os dois modulos ESM do Three.js; nao expor node_modules inteiro.
const threeBuild = path.dirname(require.resolve('three'));
for (const arquivo of ['three.module.js', 'three.core.js']) {
    app.get('/vendor/three/' + arquivo, (req, res) => res.sendFile(path.join(threeBuild, arquivo)));
}
app.use('/auth', require('./src/routes/auth.routes'));
app.use('/clientes', require('./src/routes/cliente.routes'));
app.use('/tarologos', require('./src/routes/tarologos.routes'));
app.use('/admin', require('./src/routes/admin.routes'));
app.use('/consultas', require('./src/routes/consultas.routes'));
app.use('/avaliacoes', require('./src/routes/avaliacoes.routes'));

if (!isProduction && process.env.DOCS_ENABLED !== 'false') {
    const swaggerUi = require('swagger-ui-express');
    app.use('/docs', swaggerUi.serve, swaggerUi.setup(require('./src/swagger.json')));
}
const pastaPublica = path.join(__dirname, 'public');
app.use(express.static(pastaPublica, { index: false, dotfiles: 'deny' }));
app.use((req, res) => res.status(404).json({ mensagem: 'Rota não encontrada.' }));
app.use(manipuladorDeErros);

if (require.main === module) {
    const porta = Number(process.env.PORT || 3000);
    const host = process.env.HOST || '127.0.0.1';
    (async () => {
        if (usandoMySQL) {
            await prisma.$connect();
            console.log('Banco MySQL conectado via Prisma.');
        }
        server.listen(porta, host, () => console.log(`TaroMediunico em http://${host}:${porta}`));
    })().catch(erro => { console.error('Falha ao iniciar banco/servidor:', erro.message); process.exitCode = 1; });
    const encerrar = async () => {
        io.close();
        if (server.listening) server.close();
        await encerrarBanco();
    };
    process.once('SIGINT', () => { encerrar().catch(console.error); });
    process.once('SIGTERM', () => { encerrar().catch(console.error); });
}

module.exports = { app, server, io };
