'use strict';
// Não carrega .env. Substitui a configuração herdada apenas neste processo.
function prepararMesaLocal() {
    Object.assign(process.env, { DATABASE_MODE: 'memory', NODE_ENV: 'development', HOST: '127.0.0.1',
        MESA_ASTRAL_DEV: 'true', DEMO_MODE: 'true', ATENDIMENTO_PROTEGIDO: 'false',
        JWT_SECRET: require('node:crypto').randomBytes(48).toString('hex'),
        DEMO_ADMIN_EMAIL: '', DEMO_ADMIN_PASSWORD: '' });
    for (const chave of ['DATABASE_URL', 'SHADOW_DATABASE_URL', 'ATENDIMENTO_CONFIRMACAO', 'ATENDIMENTO_INICIO_POLITICA']) delete process.env[chave];
    if (require.cache[require.resolve('../src/db/client')]) throw new Error('A demonstração exige um processo novo.');
    const app = require('../server');
    require('../src/controllers/consultas.controller').consultas.push({
        id: 7, idCliente: 1, idTarologo: 1, status: 'EM_ANDAMENTO',
        dataHora: new Date().toISOString(), duracaoMinutos: 30, valorTotal: 0,
        criadoEm: new Date().toISOString()
    });
    return app;
}
if (require.main === module) {
    const app = prepararMesaLocal();
    app.inicializarAplicacao().then(() => {
        app.server.listen(3103, '127.0.0.1', () => {
            console.log('Mesa Astral ISOLADA: http://127.0.0.1:3103/#/atendimento/7');
            console.log('Contas fictícias: cliente.demo@exemplo.test e astra@taro.com · senha: demo12345');
            console.log('Abra os perfis em navegadores separados. Memória temporária; nenhum acesso ao MySQL.');
        });
        for (const sinal of ['SIGINT', 'SIGTERM']) process.once(sinal, () => app.encerrarAplicacao().catch(() => { process.exitCode = 1; }));
    }).catch(() => { console.error('Demonstração não inicializada.'); process.exitCode = 1; });
}
module.exports = { prepararMesaLocal };
