'use strict';
// Execução explícita: node tests/browser/atendimento-protegido.cjs (Edge instalado).
// HTTP/Socket.IO reais; todas as contas, saldos e transações são fixtures SIMULADAS.
process.env.NODE_ENV = 'test'; process.env.DATABASE_MODE = 'memory'; process.env.DEMO_MODE = 'false';
process.env.JWT_SECRET = 'CHAVE_FICTICIA_BROWSER_PROTECAO_331D_123456789';
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { spawn } = require('node:child_process'), assert = require('node:assert/strict');
const { prepararIntegracao } = require('../fixtures/atendimento-integrado.cjs');
const pausa = ms => new Promise(r => setTimeout(r, ms));
const paginas = [], erros = [], passos = [];
let edge, a, server, io;
async function main() {
    a = await prepararIntegracao(); a.em(0);
    ({ server, io } = require('../../server'));
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const base = 'http://127.0.0.1:' + server.address().port;
    const pasta = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'taro-protegido-edge-'));
    const profile = path.join(pasta, 'perfil');
    edge = spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', ['--headless=new', '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader', '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
        '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'], { windowsHide: true, stdio: 'ignore' });
    let porta;
    for (let i = 0; i < 100; i++) {
        try { porta = fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]; break; } catch { /* Aguardar Edge. */ }
        await pausa(100);
    }
    assert.ok(porta, 'Edge não iniciou.');
    async function abrir() {
        const target = await (await fetch(`http://127.0.0.1:${porta}/json/new?about:blank`, { method: 'PUT' })).json();
        const ws = new WebSocket(target.webSocketDebuggerUrl);
        await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
        let id = 0; const pendentes = new Map();
        ws.onmessage = e => {
            const m = JSON.parse(e.data);
            if (m.id) {
                const p = pendentes.get(m.id); if (!p) return; pendentes.delete(m.id);
                if (m.error) p.reject(new Error('CDP: ' + m.error.message)); else p.resolve(m.result);
            } else if (m.method === 'Runtime.exceptionThrown') erros.push('JS');
            else if (m.method === 'Log.entryAdded' && m.params.entry.source === 'security') erros.push('CSP');
            else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') erros.push('Console');
            else if (m.method === 'Network.requestWillBeSent' && m.params.request.url.includes('eyJ')) erros.push('TOKEN_NA_URL');
        };
        const call = (method, params = {}) => new Promise((resolve, reject) => {
            const n = ++id; pendentes.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params }));
        });
        async function avaliar(expression) {
            const r = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
            if (r.exceptionDetails) throw new Error('Avaliação do cenário ' + passos.length + ': ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text).split('\n')[0]);
            return r.result.value;
        }
        async function esperar(expression) {
            for (let i = 0; i < 150; i++) { if (await avaliar(expression)) return; await pausa(100); }
            throw new Error('Timeout no cenário ' + passos.length + ': ' + expression);
        }
        async function preencher(s, v) {
            return avaliar(`(()=>{const e=document.querySelector(${JSON.stringify(s)});e.value=${JSON.stringify(v)};e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
        }
        async function entrar(email) {
            await call('Page.navigate', { url: base + '/#/atendimento/7' });
            await esperar('!!document.querySelector("#login-email")');
            await preencher('#login-email', email); await preencher('#login-senha', 'Somente-fixture-331D');
            await avaliar('document.querySelector("#login").requestSubmit()');
            await esperar('!!document.querySelector(".sala-tempo:not([hidden])")');
            await esperar('document.querySelector(".sala-conexao").textContent.includes("Conectado")');
        }
        async function prontidao() {
            await esperar('!!document.querySelector(".sala-tempo button:not([disabled])")');
            await avaliar('document.querySelector(".sala-tempo button").click()');
            await esperar('document.querySelector(".sala-tempo button").textContent.includes("Pausar")');
        }
        async function foto(nome) {
            const r = await call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
            fs.writeFileSync(path.join(pasta, nome), Buffer.from(r.data, 'base64'));
        }
        async function confirmar() {
            await esperar('!!document.querySelector("dialog[open]")');
            await avaliar('document.querySelector("dialog .button:not(.button-outline)").click()');
        }
        for (const method of ['Runtime.enable', 'Log.enable', 'Page.enable', 'Network.enable']) await call(method);
        await call('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
        await call('Page.addScriptToEvaluateOnNewDocument', { source: 'window.__sockets=[];const Original=WebSocket;window.WebSocket=class extends Original{constructor(...args){super(...args);window.__sockets.push(this);}};' });
        const p = { ws, call, avaliar, esperar, preencher, entrar, prontidao, foto, confirmar }; paginas.push(p); return p;
    }
    const cliente = await abrir(), prof = await abrir();
    await cliente.entrar('sintetico1@example.test'); await prof.entrar('sintetico2@example.test');
    assert.equal(await cliente.avaliar('document.querySelector("#sala-mensagem-texto").disabled'), true);
    assert.equal(await prof.avaliar(`document.querySelector('button[aria-label="Iniciar consulta #7"]').disabled`), true);
    passos.push('Login e sala dos dois participantes; prontidão ausente impede início e mensagens');
    await cliente.prontidao(); await prof.prontidao();
    await prof.esperar(`!document.querySelector('button[aria-label="Iniciar consulta #7"]').disabled`);
    await prof.avaliar(`document.querySelector('button[aria-label="Iniciar consulta #7"]').click()`); await prof.confirmar();
    for (const p of [cliente, prof]) await p.esperar('!document.querySelector("#sala-mensagem-texto").disabled');
    a.em(5000);
    for (const p of [cliente, prof]) await p.esperar('document.querySelector("[data-tempo-confirmado]").textContent==="00:05"');
    assert.equal(await cliente.avaliar('document.querySelectorAll("[data-mesa-host]").length'), 1);
    await cliente.preencher('#sala-mensagem-texto', '<img src=x onerror=alert(1)> Mensagem sintética');
    await cliente.avaliar('document.querySelector("#sala-mensagem").requestSubmit()');
    for (const p of [cliente, prof]) await p.esperar('document.querySelectorAll(".sala-mensagem").length===1');
    assert.equal(await prof.avaliar('document.querySelectorAll(".sala-mensagem img").length'), 0);
    passos.push('Início HTTP autorizado, tempo confirmado sincronizado e mensagem Socket.IO como texto seguro');
    await cliente.foto('desktop.png');
    await cliente.call('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
    await cliente.avaliar('window.__sockets.forEach(s=>s.close())');
    await prof.esperar('document.querySelector(".sala-tempo").textContent.includes("Atendimento pausado")');
    assert.equal(await prof.avaliar('document.querySelector("#sala-mensagem-texto").disabled'), true);
    a.em(10000);
    await cliente.call('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    await cliente.esperar('document.querySelector(".sala-conexao").textContent.includes("Conectado")');
    await cliente.esperar('document.querySelector(".sala-tempo button").textContent.includes("Estou pronto")');
    await cliente.prontidao();
    for (const p of [cliente, prof]) await p.esperar('!document.querySelector("#sala-mensagem-texto").disabled');
    assert.equal(await cliente.avaliar('document.querySelectorAll(".sala-mensagem").length'), 1);
    passos.push('Perda de presença pausa; reconexão recupera histórico e exige nova prontidão');
    await cliente.call('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await cliente.avaliar('document.querySelector(".sala-tempo").scrollIntoView()'); await pausa(150);
    assert.equal(await cliente.avaliar('document.documentElement.scrollWidth<=innerWidth'), true); await cliente.foto('mobile.png');
    passos.push('Mobile emulado 390px sem overflow e controles acessíveis');
    // Falha isolada e identificável: limite da carteira simulada impede crédito. Nenhum dado real.
    a.f.adulterar(e => { e.usuario[0].saldoCentavos = 2147483647; });
    await prof.avaliar(`document.querySelector('button[aria-label="Finalizar consulta #7"]').click()`); await prof.confirmar();
    for (const p of [cliente, prof]) await p.esperar('document.querySelector(".sala-tempo").textContent.includes("Liquidação pendente")');
    assert.equal(await cliente.avaliar('document.querySelector("#sala-mensagem-texto").disabled'), true);
    assert.equal(await cliente.avaliar('!!document.querySelector(".sala-financeiro")'), false);
    a.f.adulterar(e => { e.usuario[0].saldoCentavos = 7000; }); await a.coordenador.processar();
    for (const p of [cliente, prof]) await p.esperar('document.querySelector(".sala-financeiro")?.textContent.includes("Liquidação confirmada")');
    assert.equal(a.f.ler().movimentoCarteira.filter(m => m.tipo === 'ESTORNO_CONSULTA').length, 1);
    passos.push('Encerramento mostra pendência; recuperação confirma crédito antes de fechar a sala');
    assert.deepEqual(erros, []);
    console.log(JSON.stringify({ resultado: 'OK', grupos: passos.length, passos, errosJavaScriptCSPConsole: erros,
        persistencia: 'Prisma SIMULADO; nenhuma operação MySQL', capturas: pasta }, null, 2));
    await cliente.call('Browser.close');
}
main().catch(e => { console.error(JSON.stringify({ resultado: 'FALHA', cenario: passos.length, motivo: e.message, erros })); process.exitCode = 1; })
    .finally(async () => {
        for (const p of paginas) p.ws.close(); if (edge && !edge.killed) edge.kill();
        a?.restaurar(); if (io) await new Promise(r => io.close(r));
    });
