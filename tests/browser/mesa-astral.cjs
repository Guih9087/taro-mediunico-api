'use strict';
// Execução explícita: node tests/browser/mesa-astral.cjs. Edge local e contas fictícias.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { spawn } = require('node:child_process'), assert = require('node:assert/strict');
const pausa = ms => new Promise(r => setTimeout(r, ms));
const paginas = [], erros = [], passos = [];
let edge, app;
async function main() {
    app = require('../../scripts/executar-mesa-astral-isolada').prepararMesaLocal();
    await app.inicializarAplicacao();
    await new Promise(r => app.server.listen(0, '127.0.0.1', r));
    const base = 'http://127.0.0.1:' + app.server.address().port;
    const pasta = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'taro-mesa-edge-'));
    const perfil = path.join(pasta, 'perfil');
    edge = spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', ['--headless=new', '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader', '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
        '--remote-debugging-port=0', '--user-data-dir=' + perfil, 'about:blank'], { windowsHide: true, stdio: 'ignore' });
    let porta;
    for (let i = 0; i < 100; i++) {
        try { porta = fs.readFileSync(path.join(perfil, 'DevToolsActivePort'), 'utf8').split('\n')[0]; break; } catch { /* Aguardar Edge. */ }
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
            } else if (m.method === 'Runtime.exceptionThrown') erros.push('JS: ' + m.params.exceptionDetails.text);
            else if (m.method === 'Log.entryAdded' && m.params.entry.source === 'security') erros.push('CSP: ' + m.params.entry.text);
            else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') erros.push('Console');
            else if (m.method === 'Network.requestWillBeSent' && m.params.request.url.includes('eyJ')) erros.push('TOKEN_NA_URL');
        };
        const call = (method, params = {}) => new Promise((resolve, reject) => {
            const n = ++id; pendentes.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params }));
        });
        async function avaliar(expression) {
            const r = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
            if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
            return r.result.value;
        }
        async function esperar(expression) {
            for (let i = 0; i < 100; i++) { if (await avaliar(expression)) return; await pausa(100); }
            throw new Error('Timeout: ' + expression);
        }
        async function entrar(email) {
            await call('Page.navigate', { url: base + '/#/atendimento/7' });
            await esperar('!!document.querySelector("#login-email")');
            await avaliar(`(()=>{document.querySelector('#login-email').value=${JSON.stringify(email)};document.querySelector('#login-senha').value='demo12345';document.querySelector('#login').requestSubmit();})()`);
            await esperar('document.querySelector(".sala-conexao")?.textContent.includes("Conectado")');
            await esperar('document.querySelectorAll(".mesa-carta").length===3');
        }
        async function clicar(acao) {
            const s = `[data-mesa-acao="${acao}"]`;
            await esperar(`!!document.querySelector('${s}:not([disabled])')`);
            await pausa(130); // Respeita o limitador de comandos do servidor.
            await avaliar(`document.querySelector('${s}').click()`);
        }
        async function foto(nome) {
            const r = await call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
            fs.writeFileSync(path.join(pasta, nome), Buffer.from(r.data, 'base64'));
        }
        for (const method of ['Runtime.enable', 'Log.enable', 'Page.enable', 'Network.enable']) await call(method);
        await call('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
        await call('Page.addScriptToEvaluateOnNewDocument', { source: 'window.__sockets=[];const Original=WebSocket;window.WebSocket=class extends Original{constructor(...args){super(...args);window.__sockets.push(this);}};' });
        const p = { ws, call, avaliar, esperar, entrar, clicar, foto }; paginas.push(p); return p;
    }
    const cliente = await abrir(), prof = await abrir();
    await cliente.entrar('cliente.demo@exemplo.test'); await prof.entrar('astra@taro.com');
    assert.equal(await cliente.avaliar('document.querySelectorAll("[data-mesa-acao]").length'), 0);
    assert.equal(await cliente.avaliar('[...document.querySelectorAll(".mesa-carta")].every(c=>c.disabled)'), true);
    assert.equal(await prof.avaliar('document.querySelector("#mesa-sistema").value'), 'petit-lenormand');
    passos.push('Login real dos dois perfis; seletores do tarólogo e cartas ocultas sem ampliação para o cliente');
    await prof.avaliar("document.querySelector('#sala-mensagem-texto').value='Mensagem junto da leitura';document.querySelector('#sala-mensagem-texto').dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('#sala-mensagem').requestSubmit()");
    await cliente.esperar('document.querySelectorAll(".sala-mensagem").length===1');
    await prof.clicar('selecionar');
    await prof.clicar('embaralhar');
    await cliente.esperar('!!document.querySelector(".mesa-embaralhando")');
    assert.equal(await cliente.avaliar('getComputedStyle(document.querySelector(".mesa-baralho img")).animationName'), 'mesa-embaralhar');
    await pausa(150); await prof.clicar('distribuir');
    for (const p of [cliente, prof]) await p.esperar('document.querySelector(".mesa-fase").textContent==="Leitura em curso"');
    assert.equal(await cliente.avaliar('[...document.querySelectorAll(".mesa-carta img")].every(i=>i.getAttribute("src").endsWith("verso.svg"))'), true);
    await pausa(150); await prof.avaliar('document.querySelectorAll(".mesa-carta")[1].click()');
    for (const p of [cliente, prof]) await p.esperar('document.querySelectorAll(".mesa-revelada").length===1');
    const nome = await cliente.avaliar('document.querySelector(".mesa-revelada img").alt');
    assert.equal(await prof.avaliar('document.querySelector(".mesa-revelada img").alt'), nome);
    await cliente.avaliar('document.querySelector(".mesa-revelada").click()');
    await cliente.esperar('!!document.querySelector(".mesa-ampliada[open]")');
    assert.equal(await cliente.avaliar('document.querySelector(".mesa-ampliada img").alt'), nome);
    await cliente.avaliar('document.querySelector(".mesa-ampliada button").click()');
    passos.push('Chat preservado; preparação, animação de embaralhamento, distribuição, revelação sincronizada e ampliação individual');
    await cliente.call('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
    await cliente.avaliar('window.__sockets.forEach(s=>s.close())');
    await cliente.esperar('!document.querySelector(".sala-conexao").textContent.includes("Conectado")');
    await cliente.call('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    await cliente.esperar('document.querySelector(".sala-conexao").textContent.includes("Conectado")');
    await cliente.esperar('document.querySelectorAll(".mesa-revelada").length===1');
    assert.equal(await cliente.avaliar('document.querySelector(".mesa-revelada img").alt'), nome);
    passos.push('Reconexão real preserva a carta revelada e as duas identidades ocultas');
    await prof.avaliar('document.querySelector(".mesa-astral").scrollIntoView()'); await pausa(300); await prof.foto('desktop.png');
    for (const largura of [320, 390, 768]) {
        for (const p of [cliente, prof]) {
            await p.call('Emulation.setDeviceMetricsOverride', { width: largura, height: 844, deviceScaleFactor: 1, mobile: true });
            await p.avaliar('document.querySelector(".mesa-astral").scrollIntoView()');
            assert.equal(await p.avaliar('document.documentElement.scrollWidth<=innerWidth'), true, `Overflow ${largura}px`);
            assert.equal(await p.avaliar('[...document.querySelectorAll(".mesa-carta")].every(c=>c.getBoundingClientRect().width>40)'), true);
        }
    }
    await prof.foto('tablet.png');
    await cliente.call('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await cliente.foto('mobile.png');
    await prof.call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    await prof.clicar('encerrar'); await prof.clicar('selecionar'); await pausa(150); await prof.clicar('embaralhar');
    await prof.esperar('!!document.querySelector(".mesa-embaralhando")');
    assert.equal(await prof.avaliar('getComputedStyle(document.querySelector(".mesa-baralho img")).animationName'), 'none');
    passos.push('320/390/768px nos dois perfis sem overflow, cartas acessíveis e movimento reduzido respeitado');
    await prof.clicar('encerrar');
    await prof.esperar('!!document.querySelector(\'button[aria-label="Finalizar consulta #7"]:not([disabled])\')');
    await prof.avaliar('document.querySelector(\'button[aria-label="Finalizar consulta #7"]\').click()');
    await prof.esperar('!!document.querySelector("dialog[open]")');
    await prof.avaliar('document.querySelector("dialog .button:not(.button-outline)").click()');
    for (const p of [cliente, prof]) await p.esperar('document.querySelector(".sala-conexao").textContent==="Consulta encerrada"');
    assert.equal(await prof.avaliar('[...document.querySelectorAll("[data-mesa-acao]")].every(b=>b.disabled)'), true);
    passos.push('Finalização pelo fluxo existente encerra os dois participantes e bloqueia controles da mesa');
    assert.deepEqual(erros, []);
    console.log(JSON.stringify({ resultado: 'OK', grupos: passos.length, passos, errosJavaScriptCSPConsole: erros,
        persistencia: 'Somente memória; nenhuma operação MySQL', capturas: pasta }, null, 2));
    await prof.call('Browser.close');
}
main().catch(e => { console.error(JSON.stringify({ resultado: 'FALHA', cenario: passos.length, motivo: e.message, erros })); process.exitCode = 1; })
    .finally(async () => { for (const p of paginas) p.ws.close(); if (edge && !edge.killed) edge.kill(); if (app) await app.encerrarAplicacao(); });
