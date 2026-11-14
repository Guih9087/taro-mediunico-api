'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{spawn}=require('node:child_process'),assert=require('node:assert/strict');
const pausa=ms=>new Promise(r=>setTimeout(r,ms));
async function verificarBrowser({base,cliente,tarologo,idConsulta,historico=false,iniciar=false,sistema='petit-lenormand',metodo='linha-tres',finalizar=false}){
    const pasta=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'taro-e2-browser-')),perfil=path.join(pasta,'perfil');
    const edge=spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',['--headless=new','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-first-run','--disable-background-networking','--remote-debugging-port=0','--user-data-dir='+perfil,'about:blank'],{windowsHide:true,stdio:'ignore'});
    const paginas=[],erros=[];let porta;
    try{
        for(let i=0;i<100;i++){try{porta=fs.readFileSync(path.join(perfil,'DevToolsActivePort'),'utf8').split('\n')[0];break;}catch{}await pausa(100);}assert.ok(porta);
        async function abrir(conta){
            const alvo=await(await fetch(`http://127.0.0.1:${porta}/json/new?about:blank`,{method:'PUT'})).json(),ws=new WebSocket(alvo.webSocketDebuggerUrl);
            await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j;});let id=0;const pendentes=new Map();
            ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id){const p=pendentes.get(m.id);pendentes.delete(m.id);if(p)m.error?p.j(Error('CDP')):p.r(m.result);}
                else if(m.method==='Runtime.exceptionThrown')erros.push('JS');else if(m.method==='Log.entryAdded'&&m.params.entry.source==='security')erros.push('CSP');
                else if(m.method==='Runtime.consoleAPICalled'&&m.params.type==='error')erros.push('CONSOLE');else if(m.method==='Network.requestWillBeSent'&&m.params.request.url.includes('eyJ'))erros.push('TOKEN_URL');};
            const call=(method,params={})=>new Promise((r,j)=>{const n=++id;pendentes.set(n,{r,j});ws.send(JSON.stringify({id:n,method,params}));});
            const avaliar=async expression=>{const r=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error('JS_AVALIACAO');return r.result.value;};
            const esperar=async expr=>{for(let i=0;i<150;i++){if(await avaliar(expr))return;await pausa(100);}throw Error('BROWSER_TIMEOUT: '+expr);};
            const p={ws,call,avaliar,esperar};paginas.push(p);
            for(const method of ['Runtime.enable','Log.enable','Page.enable','Network.enable'])await call(method);
            await call('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
            await call('Page.navigate',{url:base+'/#/atendimento/'+idConsulta});await esperar('!!document.querySelector("#login-email")');
            for(const [sel,valor]of [['#login-email',conta.email],['#login-senha',conta.senha]])await avaliar(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});e.value=${JSON.stringify(valor)};e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
            await avaliar('document.querySelector("#login").requestSubmit()');await esperar(historico ? '!!document.querySelector(".mesa-historico:not([hidden]) article")' : iniciar ? 'document.querySelectorAll(".mesa-carta").length===3' : 'document.querySelectorAll(".mesa-revelada").length===1');
            if(!historico){await avaliar('document.querySelector(".sala-tempo button").click()');await esperar('document.querySelector(".sala-tempo button").textContent.includes("Pausar")');}
            return p;
        }
        const c=await abrir(cliente),t=await abrir(tarologo);
        if(iniciar){
            await t.esperar('!!document.querySelector(".sala-acoes button[aria-label^=Iniciar]:not([disabled])")');
            await t.avaliar('document.querySelector(".sala-acoes button[aria-label^=Iniciar]").click()');await t.esperar('!!document.querySelector("dialog[open] .button:not(.button-outline)")');
            await t.avaliar('document.querySelector("dialog[open] .button:not(.button-outline)").click()');
            await t.esperar('!!document.querySelector("[data-mesa-acao=selecionar]:not([disabled])")');
            await t.avaliar(`document.querySelector('#mesa-sistema').value=${JSON.stringify(sistema)};document.querySelector('#mesa-sistema').dispatchEvent(new Event('change'));document.querySelector('#mesa-metodo').value=${JSON.stringify(metodo)}`);
            for(const acao of ['selecionar','embaralhar','distribuir']){
                await t.esperar('!!document.querySelector("[data-mesa-acao='+acao+']:not([disabled])")');
                await t.avaliar('document.querySelector("[data-mesa-acao='+acao+']").click()');await pausa(400);
            }
            await t.esperar('!!document.querySelector(".mesa-carta:not([disabled])")');await t.avaliar('document.querySelector(".mesa-carta:not([disabled])").click()');
            for(const p of[c,t])await p.esperar('document.querySelectorAll(".mesa-revelada").length===1');
            for(const p of[c,t])assert.equal(await p.avaliar('document.querySelector(".mesa-baralho span").textContent'),sistema==='tarot-marselha'?'78 cartas':'36 cartas');
        }
        const valores=[];
        for(const p of[c,t]){
            if(historico){assert.equal(await p.avaliar('document.querySelectorAll("[data-mesa-acao]").length'),0);}
            else{await p.esperar('document.querySelector("[data-tempo-confirmado]").textContent!=="00:00"');valores.push(await p.avaliar('document.querySelector("[data-tempo-confirmado]").textContent'));
                await p.call('Page.reload');await p.esperar('document.querySelectorAll(".mesa-revelada").length===1');}
        }
        assert.equal(await t.avaliar('parseFloat(getComputedStyle(document.querySelector(".mesa-tapete"),"::before").opacity)'),.14);
        const desktop=await t.call('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(pasta,'desktop.png'),Buffer.from(desktop.data,'base64'));
        await c.call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
        assert.equal(await c.avaliar('document.documentElement.scrollWidth<=innerWidth'),true);
        assert.equal(await c.avaliar('parseFloat(getComputedStyle(document.querySelector(".mesa-tapete"),"::before").opacity)'),.08);
        const mobile=await c.call('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(pasta,'mobile.png'),Buffer.from(mobile.data,'base64'));
        if(finalizar&&!historico){
            // Presença pode avançar a revisão durante a confirmação. Repetir
            // pelo mesmo botão recupera o estado, sem contornar o backend.
            for(let tentativa=0;tentativa<3;tentativa++){
                if(await t.avaliar('document.querySelector(".sala-conexao").textContent==="Consulta encerrada"'))break;
                await t.esperar('!!document.querySelector("button[aria-label^=Finalizar]:not([disabled])")');
                await t.avaliar('document.querySelector("button[aria-label^=Finalizar]").click()');await t.esperar('!!document.querySelector("dialog[open] .button:not(.button-outline)")');
                await t.avaliar('document.querySelector("dialog[open] .button:not(.button-outline)").click()');
                for(let i=0;i<20;i++){if(await t.avaliar('document.querySelector(".sala-conexao").textContent==="Consulta encerrada"'))break;await pausa(100);}
            }
            for(const p of[c,t])await p.esperar('document.querySelector(".sala-conexao").textContent==="Consulta encerrada"');
        }
        assert.deepEqual(erros,[]);
        return {resultado:'APROVADO',relogios:valores,mobileSemOverflow:true,errosJavaScriptCSP:erros,persistencia:'MYSQL_DEV_REAL',historico,sistema,metodo,finalizada:finalizar,capturas:pasta};
    }finally{if(paginas.length)await Promise.race([paginas[0].call('Browser.close').catch(()=>{}),pausa(2000)]);for(const p of paginas)p.ws.close();if(!edge.killed)edge.kill();}
}
module.exports={verificarBrowser};
