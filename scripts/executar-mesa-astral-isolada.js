'use strict';
// Não carrega .env. Substitui a configuração herdada apenas neste processo.
function prepararMesaLocal({ statusInicial = 'EM_ANDAMENTO', aoCredenciais } = {}) {
    if (require.cache[require.resolve('../src/db/client')]) throw new Error('A demonstração exige um processo novo.');
    if (!['AGENDADO','EM_ANDAMENTO'].includes(statusInicial)) throw new Error('Estado sintético inválido.');
    Object.assign(process.env, { DATABASE_MODE: 'memory', NODE_ENV: 'development', HOST: '127.0.0.1',
        MESA_ASTRAL_DEV: 'true', DEMO_MODE: 'true', ATENDIMENTO_PROTEGIDO: 'false',
        JWT_SECRET: require('node:crypto').randomBytes(48).toString('hex'),
        DEMO_ADMIN_EMAIL: '', DEMO_ADMIN_PASSWORD: '' });
    for (const chave of ['DATABASE_URL', 'SHADOW_DATABASE_URL', 'ATENDIMENTO_CONFIRMACAO', 'ATENDIMENTO_INICIO_POLITICA',
        'MESA_ASTRAL_PERSISTENTE', 'MESA_ASTRAL_CONFIRMACAO',
        'DEBUG', 'NODE_DEBUG', 'RUST_LOG', 'PRISMA_LOG_LEVEL', 'DOTENV_CONFIG_DEBUG']) delete process.env[chave];
    const app = require('../server');
    if (aoCredenciais) {
        const bcrypt = require('bcryptjs'), { randomBytes } = require('node:crypto');
        const cliente = require('../src/controllers/cliente.controller').clientes[0];
        const tarologo = require('../src/controllers/tarologos.controller').tarologos[0];
        const senhaC = randomBytes(15).toString('base64url') + '!Aa9', senhaT = randomBytes(15).toString('base64url') + '!Aa9';
        cliente.nome = 'Cliente sintético · Mesa'; tarologo.nome = 'Tarólogo sintético · Mesa';
        cliente.senha = bcrypt.hashSync(senhaC, 10); tarologo.senha = bcrypt.hashSync(senhaT, 10);
        aoCredenciais({ cliente: { email: cliente.email, senha: senhaC }, tarologo: { email: tarologo.email, senha: senhaT } });
    }
    require('../src/controllers/consultas.controller').consultas.push({
        id: 7, idCliente: 1, idTarologo: 1, status: statusInicial,
        dataHora: new Date(Date.now() - 1000).toISOString(), duracaoMinutos: 30, valorTotal: 0,
        criadoEm: new Date().toISOString()
    });
    return app;
}
if (require.main === module && process.argv[2] === '--parar' && process.argv.length === 3) {
    const r = require('node:child_process').spawnSync('powershell.exe', ['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',require('node:path').join(__dirname,'Mesa-Demo-Acesso.ps1'),'-Acao','parar'], { encoding:'utf8',windowsHide:true,timeout:10000 });
    console.log(r.status === 0 ? 'Demonstração isolada encerrada.' : 'Nenhum processo da demonstração foi encerrado: registro ausente ou divergente.');
    if (r.status !== 0) process.exitCode = 1;
} else if (require.main === module) {
    if (process.argv.length !== 2) throw new Error('Argumento da demonstração inválido.');
    let credenciais;
    const app = prepararMesaLocal({ statusInicial: 'AGENDADO', aoCredenciais: d => { credenciais = d; } });
    app.server.once('error', () => { console.error('Demonstração não iniciada; porta ocupada ou indisponível. Nenhum serviço existente foi alterado.'); app.encerrarAplicacao().catch(() => {}); process.exitCode = 1; });
    app.inicializarAplicacao().then(() => {
        app.server.listen(3103, '127.0.0.1', () => {
            const path = require('node:path');
            const r = require('node:child_process').spawnSync('powershell.exe', ['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',path.join(__dirname,'Mesa-Demo-Acesso.ps1')], {
                input: JSON.stringify({ ...credenciais, processo: process.pid }), encoding: 'utf8', windowsHide: true, timeout: 10000 });
            credenciais = null;
            if (r.status !== 0 || r.error) { console.error('Não foi possível preparar o arquivo privado de acesso. Demonstração encerrada.'); app.encerrarAplicacao().catch(() => {}); process.exitCode = 1; return; }
            console.log('Mesa Astral ISOLADA EM MEMÓRIA: http://127.0.0.1:3103/#/atendimento/7');
            console.log('Contas e senhas efêmeras: ' + path.join(process.env.LOCALAPPDATA, 'TaroMediunico/mesa-demo/acesso-local.txt'));
            console.log('Abra os perfis em navegadores separados. O tarólogo inicia a consulta. Atualizar recupera a mesa; reiniciar este processo apaga a tiragem. Nenhum acesso ao MySQL.');
        });
        for (const sinal of ['SIGINT', 'SIGTERM']) process.once(sinal, () => app.encerrarAplicacao().catch(() => { process.exitCode = 1; }));
    }).catch(() => { console.error('Demonstração não inicializada.'); process.exitCode = 1; });
}
module.exports = { prepararMesaLocal };
