'use strict';
const runtimeAtendimento = require('./src/services/atendimento/runtime');
const protecaoSolicitada = runtimeAtendimento.configurarInicializacao(); // Antes de importar o client.

const express = require('express');
const http = require('node:http');
const path = require('node:path');
const { Server } = require('socket.io');
const { jwtSecret, allowedOrigins, isProduction, demoEnabled } = require('./src/config');
const { cabecalhosSeguranca } = require('./src/middlewares/seguranca.middleware');
const manipuladorDeErros = require('./src/middlewares/erro.middleware');
const { registrarChat } = require('./src/services/chat.service');
const { usandoMySQL, prisma, encerrarBanco } = require('./src/db/client');
let aplicacaoPronta = !usandoMySQL;
function exigirProntoAplicacao() {
    runtimeAtendimento.exigirPronto();
    if (!aplicacaoPronta && !runtimeAtendimento.fixtureInstalada()) {
        throw require('./src/utils/validacao').erroHttp(503, 'Aplicação aguardando inicialização segura.');
    }
}

jwtSecret(); // Falha imediatamente se a configuração de segurança não estiver pronta.
if (demoEnabled() && (process.env.HOST || '127.0.0.1') !== '127.0.0.1' && process.env.HOST !== 'localhost') {
    throw new Error('DEMO_MODE só pode ser usado com HOST local.');
}

const app = express();
app.disable('x-powered-by');
app.use(cabecalhosSeguranca);
const json = express.json({ limit: '16kb' });
app.use((req, res, next) => {
    if (/^\/(cadastro|admin|auth|tarologos\/meu-perfil)(\/|$)/i.test(req.path)) res.set('Cache-Control', 'private, no-store');
    if (/^\/cadastro\/meu\/arquivos\//i.test(req.path)) return next();
    json(req, res, next);
});
app.use((req, res, next) => { try { exigirProntoAplicacao(); next(); } catch (e) { next(e); } });

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: allowedOrigins(), methods: ['GET', 'POST'] } });
registrarChat(io, { exigirPronto: exigirProntoAplicacao });
server.once('close', () => {
    aplicacaoPronta = false;
    encerrarAplicacao().catch(() => { if (require.main === module) { process.exitCode = 1; console.error('Encerramento incompleto; inspeção manual necessária.'); } });
});
let inicializacao = null, fechamento = null, exclusividadeInativa = null;
function falhaCriticaAtendimento() {
    runtimeAtendimento.bloquearAplicacao();
    if (require.main === module) { process.exitCode = 1; console.error('Falha crítica do atendimento; operações bloqueadas e servidor encerrando.'); }
    encerrarAplicacao().catch(() => { if (require.main === module) { process.exitCode = 1; console.error('Encerramento incompleto; inspeção manual necessária.'); } });
}
function encerrarAplicacao() {
    aplicacaoPronta = false;
    if (fechamento) return fechamento;
    fechamento = (async () => {
        try { await runtimeAtendimento.encerrarAtendimento(); }
        finally {
            try { if (exclusividadeInativa) await exclusividadeInativa.encerrar(); }
            finally { try { await new Promise(resolve => io.close(resolve)); } finally { await encerrarBanco(); } }
        }
    })();
    return fechamento;
}
function inicializarAplicacao() {
    if (inicializacao) return inicializacao;
    inicializacao = (async () => {
        if (protecaoSolicitada) {
            await runtimeAtendimento.iniciarAtendimento({ prisma, Prisma: require('@prisma/client').Prisma,
                aoFalhar: falhaCriticaAtendimento, publicarMesa: (sala, evento, dados) => { io.to(sala).emit(evento, dados); } });
        } else if (usandoMySQL) {
            // A aplicação antiga também participa da exclusividade: não pode
            // continuar escrevendo enquanto outro processo migra/ativa a política.
            require('./src/db/destinos').validarApi();
            const { PrismaClient } = require('@prisma/client');
            exclusividadeInativa = await require('./src/services/atendimento/exclusividade').adquirirExclusividade(
                new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL } }, log: [] }), falhaCriticaAtendimento);
            await prisma.$connect();
            await require('./src/services/atendimento/preflight').verificarInativo(prisma);
        }
        if (fechamento) throw new Error('Inicialização interrompida.');
        aplicacaoPronta = true;
    })().catch(async erro => {
        await encerrarAplicacao();
        throw Object.assign(new Error('Inicialização recusada; operações não liberadas.'),
            erro.codigo === 'RECUPERACAO_BLOQUEADA' ? { codigo: erro.codigo, processados: erro.processados, pendentes: erro.pendentes } : { codigo: 'BOOTSTRAP_RECUSADO' });
    });
    return inicializacao;
}

app.get('/health', (req, res) => res.json({ status: 'ok', persistencia: usandoMySQL ? 'mysql' : 'memory' }));
app.get('/', (req, res) => res.redirect(302, '/index.html'));
// Somente os dois modulos ESM do Three.js; nao expor node_modules inteiro.
const threeBuild = path.dirname(require.resolve('three'));
for (const arquivo of ['three.module.js', 'three.core.js']) {
    app.get('/vendor/three/' + arquivo, (req, res) => res.sendFile(path.join(threeBuild, arquivo)));
}
if (usandoMySQL) app.use('/cadastro', require('./src/routes/cadastro.routes').montar(prisma));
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
app.use(express.static(pastaPublica, { index: false, dotfiles: 'deny', setHeaders(res, arquivo) {
    if (/\.(?:html|m?js|css)$/i.test(arquivo)) res.set('Cache-Control', 'no-store');
} }));
app.use((req, res) => res.status(404).json({ mensagem: 'Rota não encontrada.' }));
app.use(manipuladorDeErros);

if (require.main === module) {
    const porta = Number(process.env.PORT || 3000);
    const host = process.env.HOST || '127.0.0.1';
    (async () => {
        await inicializarAplicacao();
        const seguranca = require('./src/services/seguranca-conta');
        if (seguranca.numero('SEGURANCA_RETENCAO_DIAS', 0)) {
            const limpar = () => seguranca.reter(prisma).catch(() => console.error('Falha na retenção de segurança.'));
            const tarefa = setInterval(limpar, 86400000);
            tarefa.unref();
            server.once('close', () => clearInterval(tarefa));
        }
        if (usandoMySQL && require('./src/services/cadastro/fluxo').habilitado()) {
            const parar = require('./src/routes/cadastro.routes').iniciarLimpeza(prisma);
            server.once('close', parar);
        }
        server.listen(porta, host, () => console.log(`TaroMediunico em http://${host}:${porta}`));
    })().catch(erro => {
        console.error(JSON.stringify({ evento: 'INICIALIZACAO_RECUSADA', codigo: erro.codigo === 'RECUPERACAO_BLOQUEADA' ? erro.codigo : 'BOOTSTRAP_RECUSADO',
            ...(erro.codigo === 'RECUPERACAO_BLOQUEADA' ? { processados: erro.processados, pendentes: erro.pendentes } : {}) }));
        process.exitCode = 1;
    });
    process.once('SIGINT', () => { encerrarAplicacao().catch(() => { process.exitCode = 1; }); });
    process.once('SIGTERM', () => { encerrarAplicacao().catch(() => { process.exitCode = 1; }); });
}

module.exports = { app, server, io, inicializarAplicacao, encerrarAplicacao };
