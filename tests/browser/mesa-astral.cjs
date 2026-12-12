'use strict';
// Execução explícita: node tests/browser/mesa-astral.cjs. Edge local e contas fictícias.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { spawn } = require('node:child_process'), assert = require('node:assert/strict');
const pausa = ms => new Promise(r => setTimeout(r, ms));
const paginas = [], erros = [], passos = [], medidas = [];
let edge, app;
async function main() {
    // Fixture exclusiva deste processo: mantém o embaralhamento e coloca o Nove no topo da carta única.
    const motor = require('../../src/services/mesa-astral/motor');
    const executar = motor.executar;
    require('node:test').mock.method(motor, 'executar', (mesa, ...args) => {
        const resultado = executar(mesa, ...args);
        if (resultado.alterou && mesa.fase === 'EMBARALHADA' && mesa.metodo === 'marselha-carta-unica') {
            const i = mesa.ordem.indexOf('marselha-paus-09');
            assert.ok(i >= 0);
            [mesa.ordem[0], mesa.ordem[i]] = [mesa.ordem[i], mesa.ordem[0]];
        }
        return resultado;
    });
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
        await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
        await call('Page.addScriptToEvaluateOnNewDocument', { source: 'window.__sockets=[];const Original=WebSocket;window.WebSocket=class extends Original{constructor(...args){super(...args);window.__sockets.push(this);}};window.__embaralhamentos=[];window.__congelarEmbaralho=true;new MutationObserver(()=>{if(!window.__congelarEmbaralho)return;const n=document.querySelector(".mesa-embaralhando .mesa-maco");if(n&&n!==window.__macoCapturado){const a=n.getAnimations({subtree:true});if(a.length===3){window.__macoCapturado=n;window.__embaralhamentos=a;a.forEach(a=>a.pause());}}}).observe(document,{childList:true,subtree:true});window.__animacoesMesa=[];const animar=Element.prototype.animate;Element.prototype.animate=function(...args){const a=animar.apply(this,args);window.__animacoesMesa.push(a);return a;};' });
        const p = { ws, call, avaliar, esperar, entrar, clicar, foto }; paginas.push(p); return p;
    }
    const cliente = await abrir(), prof = await abrir();
    await cliente.entrar('cliente.demo@exemplo.test'); await prof.entrar('astra@taro.com');
    assert.equal(await cliente.avaliar('document.querySelectorAll("[data-mesa-acao]").length'), 0);
    assert.equal(await cliente.avaliar('[...document.querySelectorAll(".mesa-carta")].every(c=>c.disabled)'), true);
    assert.equal(await prof.avaliar('document.querySelector("#mesa-sistema").value'), 'petit-lenormand');
    for (const p of [cliente, prof]) {
        const medida = await p.avaliar(`(()=>{const mesa=document.querySelector('.mesa-astral').getBoundingClientRect(), chat=document.querySelector('.sala-chat').getBoundingClientRect();return {largura:innerWidth,mesa:mesa.width,chat:chat.width,intervalo:chat.left-mesa.right,carta:document.querySelector('.mesa-carta').getBoundingClientRect().width};})()`);
        assert.ok(medida.mesa > medida.chat * 2.5, 'Mesa deve dominar o desktop');
        assert.ok(medida.intervalo <= 20); assert.ok(medida.carta >= 240);
        medidas.push(medida);
        assert.equal(await p.avaliar(`getComputedStyle(document.querySelector('.mesa-tapete'),'::before').pointerEvents`), 'none');
        assert.ok(await p.avaliar(`parseFloat(getComputedStyle(document.querySelector('.mesa-tapete'),'::before').opacity)>=.12 && parseFloat(getComputedStyle(document.querySelector('.mesa-tapete'),'::before').opacity)<=.16`));
        assert.equal(await p.avaliar(`getComputedStyle(document.querySelector('.mesa-tapete'),'::after').borderImageSource.includes('moldura-altar.svg')`), true);
    }
    passos.push('Login real dos dois perfis; seletores do tarólogo e cartas ocultas sem ampliação para o cliente');
    await prof.avaliar("document.querySelector('#sala-mensagem-texto').value='Mensagem junto da leitura';document.querySelector('#sala-mensagem-texto').dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('#sala-mensagem').requestSubmit()");
    await cliente.esperar('document.querySelectorAll(".sala-mensagem").length===1');
    await prof.clicar('selecionar');
    await prof.clicar('embaralhar');
    await cliente.esperar('!!document.querySelector(".mesa-embaralhando")');
    assert.equal(await cliente.avaliar('getComputedStyle(document.querySelector(".mesa-baralho img")).animationName'), 'mesa-embaralhar');
    for (const p of [cliente, prof]) {
        assert.equal(await p.avaliar(`document.querySelectorAll('.mesa-maco img').length`), 3);
        await p.esperar('window.__embaralhamentos.length===3');
        assert.equal(await p.avaliar('new Set(window.__embaralhamentos.map(a=>a.animationName)).size'),3);
    }
    await cliente.avaliar(`window.__embaralhamentos.forEach(a=>{a.pause();a.currentTime=350;})`);
    await cliente.avaliar(`document.querySelector('.mesa-astral').scrollIntoView()`);
    await cliente.foto('embaralhamento.png');
    for(const p of[cliente,prof])await p.avaliar(`window.__congelarEmbaralho=false;window.__embaralhamentos.forEach(a=>a.play())`);
    await pausa(1200); await prof.clicar('distribuir');
    for (const p of [cliente, prof]) await p.esperar('document.querySelector(".mesa-fase").textContent==="Leitura em curso"');
    assert.equal(await cliente.avaliar('[...document.querySelectorAll(".mesa-carta img")].every(i=>i.getAttribute("src").endsWith("/vitral-celestial-v1/otimizadas/verso.webp"))'), true);
    for (const p of [cliente, prof]) {
        await p.esperar(`document.getAnimations().filter(a=>a.id.startsWith('mesa-distribuir-')).length===3`);
        assert.equal(await p.avaliar(`(()=>{const origem=document.querySelector('.mesa-maco-topo').getBoundingClientRect();return document.getAnimations().filter(a=>a.id.startsWith('mesa-distribuir-')).every((a,i)=>{const q=a.effect.getKeyframes(), inicio=new DOMMatrix(q[0].transform),fim=new DOMMatrix(q[q.length-1].transform),destino=document.querySelectorAll('.mesa-carta')[Number(a.id.at(-1))].getBoundingClientRect();return Math.abs(inicio.m41-origem.left)<1&&Math.abs(inicio.m42-origem.top)<1&&Math.abs(fim.m41-destino.left)<1&&Math.abs(fim.m42-destino.top)<1;});})()`), true, 'Distribuição deve partir do maço real e chegar às três posições');
    }
    for (const p of [cliente, prof]) {
        assert.equal(await p.avaliar("performance.getEntriesByType('resource').some(r=>/lenormand-[0-9]+[.](webp|svg)/.test(r.name))"), false);
    }
    await cliente.avaliar(`document.getAnimations().filter(a=>a.id.startsWith('mesa-')).forEach(a=>{a.pause();a.currentTime=330;})`);
    await cliente.foto('distribuicao.png');
    await cliente.avaliar(`document.getAnimations().filter(a=>a.id.startsWith('mesa-')).forEach(a=>a.play())`);
    await pausa(1000); await prof.avaliar('document.querySelectorAll(".mesa-carta")[1].click()');
    for (const p of [cliente, prof]) await p.esperar('document.querySelectorAll(".mesa-revelada").length===1');
    for (const p of [cliente, prof]) {
        await p.esperar(`document.getAnimations().some(a=>a.id==='mesa-virar-1')`);
        assert.equal(await p.avaliar(`document.getAnimations().filter(a=>a.id.startsWith('mesa-virar-')).length`), 1);
        assert.deepEqual(await p.avaliar(`document.getAnimations().find(a=>a.id==='mesa-virar-1').effect.getKeyframes().map(q=>q.transform)`), ['rotateY(0deg)', 'rotateY(180deg)']);
        assert.equal(await p.avaliar(`getComputedStyle(document.querySelector('.mesa-carta-frente')).backfaceVisibility`), 'hidden');
        assert.equal(await p.avaliar(`document.querySelectorAll('.mesa-carta-frente').length`), 1, 'Só a face autorizada deve existir no DOM');
    }
    await cliente.avaliar(`document.getAnimations().filter(a=>a.id.startsWith('mesa-')).forEach(a=>{a.pause();a.currentTime=410;})`);
    await cliente.foto('revelacao.png');
    await cliente.avaliar(`document.getAnimations().filter(a=>a.id.startsWith('mesa-')).forEach(a=>a.play())`);
    await pausa(900);
    assert.equal(await prof.avaliar(`document.getAnimations().filter(a=>a.id.startsWith('mesa-')).length`), 0, 'ACK não deve reiniciar animações');
    const nome = await cliente.avaliar('document.querySelector(".mesa-carta-frente img").alt');
    assert.equal(await prof.avaliar('document.querySelector(".mesa-carta-frente img").alt'), nome);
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
    assert.equal(await cliente.avaliar('document.querySelector(".mesa-carta-frente img").alt'), nome);
    assert.equal(await cliente.avaliar(`document.getAnimations().filter(a=>a.id.startsWith('mesa-')).length`), 0, 'Reconexão não deve repetir animações');
    passos.push('Reconexão real preserva a carta revelada e as duas identidades ocultas');
    await prof.avaliar('document.querySelector(".mesa-astral").scrollIntoView()'); await pausa(300); await prof.foto('desktop.png');
    for (const largura of [320, 390, 480, 768, 1024, 1920]) {
        for (const p of [cliente, prof]) {
            await p.call('Emulation.setDeviceMetricsOverride', { width: largura, height: 844, deviceScaleFactor: 1, mobile: true });
            await p.avaliar('document.querySelector(".mesa-astral").scrollIntoView()');
            assert.equal(await p.avaliar('document.documentElement.scrollWidth<=innerWidth'), true, `Overflow ${largura}px`);
            const medida = await p.avaliar(`(()=>{const mesa=document.querySelector('.mesa-astral').getBoundingClientRect(),chat=document.querySelector('.sala-chat').getBoundingClientRect(),carta=document.querySelector('.mesa-carta').getBoundingClientRect();return {largura:innerWidth,mesa:mesa.width,chat:chat.width,carta:carta.width,mesaAntesDoChat:mesa.top<chat.top,legenda:parseFloat(getComputedStyle(document.querySelector('.mesa-posicao p')).fontSize)};})()`);
            assert.ok(medida.carta >= 120, 'Cartas devem manter escala legível');
            assert.ok(medida.legenda >= 13.5);
            if (largura <= 1000) assert.equal(medida.mesaAntesDoChat, true, 'Mesa deve aparecer antes da conversa');
            if (largura < 430) {
                assert.equal(await p.avaliar(`(()=>{const r=document.querySelector('.mesa-cartas');r.scrollLeft=r.scrollWidth;const c=document.querySelectorAll('.mesa-carta')[2].getBoundingClientRect();return c.right<=r.getBoundingClientRect().right;})()`), true, 'Terceira carta deve estar acessível pela rolagem');
            }
            medidas.push(medida);
            if (largura === 768 && p === prof) await p.foto('tablet.png');
        }
    }
    await cliente.call('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await cliente.foto('mobile.png');
    const deslocamento = await cliente.avaliar(`(()=>{const r=document.querySelector('.mesa-cartas');r.scrollLeft=r.scrollWidth;return r.scrollLeft;})()`);
    await prof.avaliar('document.querySelectorAll(".mesa-carta")[2].click()');
    await cliente.esperar('document.querySelectorAll(".mesa-carta-frente").length===2');
    assert.equal(await cliente.avaliar('document.querySelector(".mesa-cartas").scrollLeft'), deslocamento, 'Revelação deve conservar a posição de leitura no celular');
    assert.equal(await cliente.avaliar(`document.getAnimations().filter(a=>a.id.startsWith('mesa-virar-')).every(a=>a.id==='mesa-virar-2')`), true, 'Carta anteriormente revelada não deve virar novamente');
    await pausa(900);
    await prof.call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    await prof.clicar('encerrar'); await prof.clicar('selecionar'); await pausa(150); await prof.clicar('embaralhar');
    await prof.esperar('!!document.querySelector(".mesa-embaralhando")');
    assert.equal(await prof.avaliar('getComputedStyle(document.querySelector(".mesa-baralho img")).animationName'), 'none');
    await prof.clicar('distribuir');
    await prof.esperar('document.querySelector(".mesa-fase").textContent==="Leitura em curso"');
    await pausa(150); await prof.avaliar('document.querySelectorAll(".mesa-carta")[0].click()');
    await prof.esperar('document.querySelectorAll(".mesa-revelada").length===1');
    assert.equal(await prof.avaliar(`document.getAnimations().filter(a=>a.id.startsWith('mesa-')).length`), 0, 'Movimento reduzido também desativa distribuição e flip');
    passos.push('320/390/480/768/1024/1920px sem overflow; mesa prioritária, cartas legíveis e movimento reduzido em todas as animações');
    await prof.clicar('encerrar');
    await prof.call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
    for (const [sistema, metodo, quantidade] of [
        ['petit-lenormand','carta-unica',1],['petit-lenormand','linha-cinco',5],['petit-lenormand','quadro-nove',9],
        ['tarot-marselha','marselha-carta-unica',1],['tarot-marselha','marselha-linha-tres',3],['tarot-marselha','marselha-linha-cinco',5],
        ['tarot-marselha','marselha-cruz',5],['petit-lenormand','mesa-real',36]]) {
        await prof.avaliar(`document.querySelector('#mesa-sistema').value=${JSON.stringify(sistema)};document.querySelector('#mesa-sistema').dispatchEvent(new Event('change'))`);
        assert.equal(await prof.avaliar('document.querySelector("#mesa-metodo").options.length'), sistema === 'tarot-marselha' ? 4 : 5);
        await prof.avaliar(`document.querySelector('#mesa-metodo').value=${JSON.stringify(metodo)}`);
        await prof.clicar('selecionar');
        for(const p of[cliente,prof])await p.esperar(`document.querySelectorAll('.mesa-carta').length===${quantidade}`);
        for(const p of[cliente,prof]){
            assert.equal(await p.avaliar('document.querySelector(".mesa-baralho span").textContent'),sistema==='tarot-marselha'?'78 cartas':'36 cartas');
            if(sistema==='tarot-marselha')assert.equal(await p.avaliar('document.querySelector(".mesa-cabecalho").textContent.includes("arte temporária")'),false);
        }
        await prof.clicar('embaralhar');await pausa(1200);
        for (const p of [cliente,prof]) await p.avaliar('window.__animacoesMesa.length=0');
        await prof.clicar('distribuir');
        for(const p of[cliente,prof]){
            await p.esperar(`window.__animacoesMesa.filter(a=>a.id.startsWith('mesa-distribuir-')).length===${quantidade}`);
            assert.equal(await p.avaliar('document.querySelectorAll(".mesa-carta-frente").length'),0);
        }
        await pausa(1800);const centro=metodo==='marselha-cruz'?4:metodo==='mesa-real'?35:Math.floor(quantidade/2);
        await prof.avaliar(`document.querySelectorAll('.mesa-carta')[${centro}].click()`);
        for(const p of[cliente,prof])await p.esperar('document.querySelectorAll(".mesa-revelada").length===1');
        assert.equal(await cliente.avaliar('document.querySelectorAll(".mesa-carta-frente").length'),1);
        const revelada=await cliente.avaliar('document.querySelector(".mesa-carta-frente img").alt');
        if(sistema==='tarot-marselha'){
            assert.doesNotMatch(revelada,/representação temporária/);
            assert.equal(await cliente.avaliar('document.querySelector(".mesa-carta-frente img").getAttribute("src").startsWith("/img/mesa-astral/tarot-marselha/vitral-celestial-v1/")'),true);
            for(const p of[cliente,prof])assert.equal(await p.avaliar('window.__animacoesMesa.some(a=>a.id.startsWith("mesa-virar-"))'),true);
        }
        assert.equal(await prof.avaliar('document.querySelector(".mesa-carta-frente img").alt'),revelada);
        await cliente.avaliar('document.querySelector(".mesa-revelada").click()');await cliente.esperar('!!document.querySelector(".mesa-ampliada[open]")');await cliente.avaliar('document.querySelector(".mesa-ampliada button").click()');
        for(const largura of[320,390,768,1440])for(const p of[cliente,prof]){
            await p.call('Emulation.setDeviceMetricsOverride',{width:largura,height:1000,deviceScaleFactor:1,mobile:largura<1000});
            await p.avaliar('document.querySelector(".mesa-tapete").scrollIntoView()');
            assert.equal(await p.avaliar('document.documentElement.scrollWidth<=innerWidth'),true,`${metodo}: overflow ${largura}`);
            const carta=await p.avaliar('document.querySelector(".mesa-carta").getBoundingClientRect().width');
            assert.ok(carta>=(metodo==='marselha-cruz'?55:metodo==='mesa-real'?90:quantidade===1?200:160),`${metodo}: carta pequena ${carta}`);
            if (metodo === 'marselha-cruz') {
                assert.equal(await p.avaliar(`(()=>{const [e,d,a,b,c]=Array.from(document.querySelectorAll('.mesa-posicao'),x=>x.getBoundingClientRect());
                    return e.top===c.top && d.top===c.top && e.left<c.left && c.left<d.left && a.left===c.left && b.left===c.left && a.top<c.top && c.top<b.top;})()`),true);
                assert.equal(await p.avaliar('document.querySelectorAll(".mesa-posicao")[4].querySelector("p").textContent'),'Síntese');
            }
            if (metodo === 'mesa-real') {
                assert.equal(await p.avaliar(`(()=>{const r=document.querySelector('.mesa-cartas');r.scrollLeft=0;
                    const b=Array.from(r.querySelectorAll('.mesa-posicao'),x=>x.getBoundingClientRect());
                    return b[0].left>=r.getBoundingClientRect().left && b.every((v,i)=>v.top===b[Math.floor(i/9)*9].top && v.left===b[i%9].left) && b[27].top>b[18].top;})()`),true);
                assert.equal(await p.avaliar('document.querySelectorAll(".mesa-posicao")[35].querySelector("p").textContent'),'Casa 36 · Cruz');
            }
            if(quantidade===9)assert.equal(await p.avaliar('(()=>{const p=[...document.querySelectorAll(".mesa-posicao")].map(p=>p.getBoundingClientRect());return p[0].top===p[2].top&&p[3].top>p[0].top&&p[6].top>p[3].top&&p[0].left===p[3].left;})()'),true);
            if(quantidade>1)assert.equal(await p.avaliar(`(()=>{const r=document.querySelector('.mesa-cartas');r.scrollLeft=r.scrollWidth;return document.querySelectorAll('.mesa-carta')[${quantidade-1}].getBoundingClientRect().right<=r.getBoundingClientRect().right;})()`),true);
            medidas.push({metodo,largura,carta});
            if(p===cliente&&[390,1440].includes(largura)){
                await p.avaliar('document.querySelector(".mesa-cartas").scrollLeft=0');await pausa(120);
                assert.equal(await p.avaliar('[...document.querySelectorAll(".mesa-carta img")].every(i=>i.complete&&i.naturalWidth>0)'),true);
                if (metodo === 'mesa-real' || metodo === 'marselha-cruz') {
                    await p.avaliar('document.querySelector(".mesa-cartas").scrollIntoView()');
                    if (metodo === 'mesa-real' && largura === 390) await p.avaliar('document.querySelector(".mesa-cartas").scrollLeft=100000');
                }
                await p.foto(`${metodo}-${largura}.png`);
            }
        }
        if (metodo === 'marselha-cruz' || metodo === 'mesa-real') {
            await cliente.call('Network.emulateNetworkConditions', {offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
            await cliente.avaliar('window.__sockets.forEach(s=>s.close())');
            await cliente.esperar('!document.querySelector(".sala-conexao").textContent.includes("Conectado")');
            await cliente.call('Network.emulateNetworkConditions', {offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1});
            await cliente.esperar('document.querySelector(".sala-conexao").textContent.includes("Conectado")');
            await cliente.esperar(`document.querySelectorAll(".mesa-carta")[${centro}]?.classList.contains("mesa-revelada")`);
            assert.equal(await cliente.avaliar('document.querySelector(".mesa-carta-frente img").alt'),revelada);
        }
        await cliente.call('Page.reload');await cliente.esperar(`document.querySelectorAll('.mesa-carta').length===${quantidade}&&document.querySelectorAll('.mesa-revelada').length===1`);
        assert.equal(await cliente.avaliar('document.querySelector(".mesa-carta-frente img").alt'),revelada);
        if (sistema === 'tarot-marselha') {
            await prof.call('Page.reload');
            for (const p of [cliente,prof]) {
                await p.esperar('document.querySelectorAll(".mesa-revelada").length===1');
                await p.avaliar('document.querySelector(".mesa-revelada").click()');
                await p.esperar('!!document.querySelector(".mesa-ampliada[open]")');
                assert.equal(await p.avaliar('document.querySelector(".mesa-ampliada img").alt'),revelada);
                assert.equal(await p.avaliar('document.querySelector(".mesa-ampliada .mesa-legenda")===null'),true);
                if (metodo === 'marselha-carta-unica') {
                    await p.esperar('document.querySelector(".mesa-ampliada img")?.naturalWidth===800');
                    assert.ok(await p.avaliar('document.querySelector(".mesa-ampliada img").src.endsWith("/marselha-paus-09-r02.webp")'));
                    if (p === cliente) await p.foto('nove-de-paus-r02-ampliado.png');
                }
                await p.avaliar('document.querySelector(".mesa-ampliada button").click()');
            }
        }
        if (quantidade === 9) {
            await cliente.call('Emulation.setDeviceMetricsOverride', {width:390,height:844,deviceScaleFactor:1,mobile:true});
            for (let i = 0; i < quantidade; i++) {
                const carta = `document.querySelectorAll('.mesa-carta')[${i}]`;
                if (i !== centro) {
                    await pausa(150);
                    await prof.avaliar(carta + '.click()');
                }
                await cliente.esperar(carta + '.classList.contains("mesa-revelada")');
                await cliente.avaliar(carta + '.scrollIntoView({block:"center",inline:"center"})');
                await cliente.avaliar(carta + '.click()');
                await cliente.esperar('!!document.querySelector(".mesa-ampliada[open]")');
                assert.equal(await cliente.avaliar('document.querySelector(".mesa-ampliada img").src'),
                    await cliente.avaliar(carta + '.querySelector(".mesa-carta-frente img").src'));
                await cliente.avaliar('document.querySelector(".mesa-ampliada button").click()');
            }
        }
        await prof.clicar('encerrar');passos.push(`${metodo}: layout, animações, ambos os perfis, ampliação, responsividade e refresh`);
    }
    await prof.esperar('!!document.querySelector(\'button[aria-label="Finalizar consulta #7"]:not([disabled])\')');
    await prof.avaliar('document.querySelector(\'button[aria-label="Finalizar consulta #7"]\').click()');
    await prof.esperar('!!document.querySelector("dialog[open]")');
    await prof.avaliar('document.querySelector("dialog .button:not(.button-outline)").click()');
    for (const p of [cliente, prof]) await p.esperar('document.querySelector(".sala-conexao").textContent==="Consulta encerrada"');
    assert.equal(await prof.avaliar('[...document.querySelectorAll("[data-mesa-acao]")].every(b=>b.disabled)'), true);
    passos.push('Finalização pelo fluxo existente encerra os dois participantes e bloqueia controles da mesa');
    assert.deepEqual(erros, []);
    console.log(JSON.stringify({ resultado: 'OK', grupos: passos.length, passos, errosJavaScriptCSPConsole: erros,
        persistencia: 'Somente memória; nenhuma operação MySQL', medidas, capturas: pasta }, null, 2));
    await prof.call('Browser.close');
}
main().catch(async e => { console.error(JSON.stringify({ resultado: 'FALHA', cenario: passos.length, motivo: e.message, erros,
    animacoes: await Promise.all(paginas.map(p => p.avaliar(`window.__animacoesMesa?.map(a=>({id:a.id,estado:a.playState,tempo:a.currentTime}))`).catch(() => null))) })); process.exitCode = 1; })
    .finally(async () => { for (const p of paginas) p.ws.close(); if (edge && !edge.killed) edge.kill(); if (app) await app.encerrarAplicacao(); });
