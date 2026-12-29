'use strict';
const assert=require('node:assert/strict');
const { chromium }=require('playwright-core');
const larguras=[320,375,390,768,1024,1280,1920];

async function testar({base,senha,mesa},dupla) {
    const browser=await chromium.launch({chromiumSandbox:true,executablePath:process.env.CHROME_BIN});
    const erros=[];
    async function pagina() {
        const p=await browser.newPage({reducedMotion:'reduce',locale:'pt-BR'});
        p.setDefaultTimeout(12000);
        p.on('pageerror',e=>erros.push(e.message));
        return p;
    }
    async function medir(p,nome,sel) {
        await p.locator(sel).first().waitFor();
        await p.evaluate(()=>document.fonts.ready);
        for (const width of larguras) {
            await p.setViewportSize({width,height:860});
            const problemas=await p.evaluate(async()=>{
                await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
                const fora=[...document.querySelectorAll('main button,main input,main select,main summary,main a')]
                    .filter(n=>{
                        const faixa=n.closest('.mesa-cartas');
                        if (faixa && faixa.tabIndex===0 && getComputedStyle(faixa).overflowX==='auto') {
                            // A tiragem desliza dentro da região focável. Cada carta deve caber após a rolagem.
                            n.scrollIntoView({inline:'center',block:'nearest',behavior:'instant'});
                            const carta=n.getBoundingClientRect(), area=faixa.getBoundingClientRect();
                            if (carta.left<area.left-1 || carta.right>area.right+1) return true;
                        }
                        const b=n.getBoundingClientRect();
                        return b.width>3 && b.height>3 && (b.left < -1 || b.right>innerWidth+1);
                    }).map(n=>n.id||n.className||n.tagName);
                if (document.documentElement.scrollWidth>innerWidth+1) fora.push('página');
                return [...new Set(fora)];
            });
            if (problemas.length) erros.push([nome,width,problemas]);
            if (process.env.CAPTURAS_CICLOS && width===(mesa?1280:390)) {
                if (nome==='inicio') await p.evaluate(()=>window.scrollTo(0,0));
                else await p.locator(sel).first().scrollIntoViewIfNeeded();
                await p.screenshot({path:require('node:path').join(process.env.CAPTURAS_CICLOS,'11-'+nome+'.png')});
            }
        }
        console.log('Medido',nome,erros.length);
    }
    const abrir=(p,rota)=>p.goto(base+'/index.html#/'+rota);
    async function entrar(p,email,s=senha) {
        await p.fill('#login-email',email);
        await p.fill('#login-senha',s);
        await p.click('#login button[type=submit]');
    }
    try {
        if (mesa) {
            for (const [tipo,u] of Object.entries(mesa)) {
                const p=await pagina();
                await abrir(p,'atendimento/7');
                await entrar(p,u.email,u.senha);
                await medir(p,'mesa-'+tipo,'.mesa-carta');
            }
        } else {
            const c=await pagina();
            for (const [rota,sel] of [['inicio','.reader-card'],['catalogo','.reader-card'],['cadastro/cliente','#cadastro-email'],
                ['cadastro/tarologo','#cadastro-email'],['recuperar','#recuperar'],['entrar/cliente','#login-email']]) {
                await abrir(c,rota);
                await medir(c,rota.replace('/','-'),sel);
                if (rota==='catalogo') {
                    const idioma=c.getByRole('combobox',{name:'Idiomas de atendimento'});
                    assert.ok(await idioma.isDisabled());
                    await c.getByText(/Nenhum profissional informou/).waitFor();
                    assert.equal(await c.locator('.reader-card').count(),2);
                }
            }
            const contraste=await c.evaluate(()=>{
                const luminosidade=hex=>{
                    const [r,g,b]=hex.trim().slice(1).match(/../g).map(hex=>{
                        const v=parseInt(hex,16)/255;
                        return v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4;
                    });
                    return 0.2126*r+0.7152*g+0.0722*b;
                };
                const cor=nome=>luminosidade(getComputedStyle(document.documentElement).getPropertyValue('--'+nome));
                return ['text','muted','gold'].flatMap(f=>['night','surface','surface-light'].map(b=>(cor(f)+0.05)/(cor(b)+0.05)));
            });
            assert.ok(contraste.every(n=>n>=4.5));
            console.log('Contraste mínimo da paleta',Math.min(...contraste).toFixed(2));
            await entrar(c,'c@example.test');
            await medir(c,'cliente','#favoritos a');
            await c.locator('.consulta-grupos').getByText('Histórico').click();
            await c.locator('#avaliacoes summary').first().click();
            await c.locator('.atalhos').getByText('Avisos').press('Enter');
            assert.ok(await c.locator('#notificacoes summary').evaluate(n=>n===document.activeElement && n.tabIndex===0));
            await c.locator('#notificacoes summary').press('Enter');
            await c.locator('#notificacoes summary').press('Enter');
            await medir(c,'historico','.appointment');
            await abrir(c,'conta');
            await medir(c,'seguranca','.seg-conta');
            await abrir(c,'agendar/'+dupla.id);
            await c.locator('.agenda summary').click();
            await medir(c,'agenda','.agenda-dias');
            await c.close();
            const t=await pagina();
            await abrir(t,'entrar/tarologo');
            await entrar(t,dupla.email);
            await t.locator('#minha-agenda summary').first().click();
            await medir(t,'tarologo','#minha-agenda form');
            await t.setViewportSize({width:375,height:812});
            const form=t.locator('#perfil-profissional');
            const informar=form.getByRole('button',{name:'Informar idiomas de atendimento'});
            await informar.click();
            const portugues=form.getByRole('checkbox',{name:'Português',exact:true});
            assert.ok(await portugues.evaluate(n=>document.activeElement===n && !n.checked));
            await portugues.check();
            await form.getByRole('button',{name:'Salvar meu perfil'}).click();
            await form.getByText('Perfil atualizado com sucesso.').waitFor();
            assert.ok(await informar.isHidden());
            await t.reload();
            await form.locator('.oferta summary').click();
            assert.ok(await portugues.isChecked());
            assert.ok(await informar.isHidden());
            await abrir(t,'catalogo');
            const idioma=t.getByRole('combobox',{name:'Idiomas de atendimento'});
            await idioma.selectOption('Português');
            assert.equal(await t.locator('.reader-card').count(),1);
            await t.locator('.reader-card').getByText('Aurora das Cartas').waitFor();
            await t.getByLabel('Anos mínimos').fill('90');
            await t.getByRole('button',{name:'Limpar filtros'}).click();
            assert.equal(await t.locator('.reader-card').count(),2);
            console.log('OK idioma informado pelo titular, persistência, filtro e retorno ao catálogo completo');
            await t.close();
            const a=await pagina();
            await abrir(a,'entrar');
            await entrar(a,'admin@example.test');
            await a.locator('#relatorio summary').press('Enter');
            await medir(a,'central','#relatorio .metric');
        }
        assert.deepEqual(erros,[]);
        console.log('OK larguras',larguras.join(', '));
    } finally { await browser.close(); }
}
module.exports=testar;
if (require.main===module) (async()=>{
    let mesa;
    const app=require('../../scripts/executar-mesa-astral-isolada').prepararMesaLocal({aoCredenciais:d=>{mesa=d;}});
    try {
        await app.inicializarAplicacao();
        await new Promise(r=>app.server.listen(0,'127.0.0.1',r));
        await testar({base:'http://127.0.0.1:'+app.server.address().port,mesa});
    } finally { await app.encerrarAplicacao(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
