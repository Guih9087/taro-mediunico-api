'use strict';
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const segredo = () => randomBytes(18).toString('hex');
// Apenas para a conta sintética do teste. Evita ler outras mensagens da caixa local.
async function mensagem(canal, finalidade, enviar) {
    const caixa = path.join(os.homedir(), '.local/share/taro-mediunico/private', canal === 'sms' ? 'sms-teste' : 'correio-teste');
    const antes = new Set(fs.existsSync(caixa) ? fs.readdirSync(caixa) : []);
    await enviar();
    const novos = fs.readdirSync(caixa).filter(n => !antes.has(n) && n.endsWith('.txt'));
    assert.equal(novos.length, 1);
    const arquivo = path.join(caixa, novos[0]);
    assert.equal(fs.statSync(arquivo).mode & 0o077, 0);
    const [, tipo, codigo] = fs.readFileSync(arquivo, 'utf8').split('\n');
    assert.ok(tipo === finalidade && /^\d{6}$/.test(codigo));
    return { arquivo, codigo };
}
async function olho(p, id, movel, valor) {
    const input = p.locator('#' + id), botao = p.locator('button[aria-controls="' + id + '"]');
    const acionar = () => movel ? botao.tap() : botao.press('Space');
    assert.equal(await input.getAttribute('type'), 'password');
    const auto = await input.getAttribute('autocomplete');
    assert.ok(['current-password','new-password'].includes(auto));
    assert.equal(await botao.getAttribute('type'), 'button');
    assert.equal(await botao.getAttribute('aria-label'), 'Mostrar senha');
    await input.fill(valor);
    await acionar();
    assert.equal(await botao.getAttribute('aria-label'), 'Ocultar senha');
    assert.equal(await input.getAttribute('type'), 'text');
    assert.equal(await p.locator('.password-box input[type=text]').count(), 1);
    await acionar();
    assert.equal(await input.getAttribute('type'), 'password');
    assert.ok(await input.inputValue() === valor);
    assert.equal(await input.getAttribute('autocomplete'), auto);
}
module.exports = async function testar({ base, id, email, senha, celular, informado = false, salvou = () => {} }) {
    const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome', chromiumSandbox: true });
    const url = base + '/index.html#/';
    const erros = [];
    try {
        for (const movel of [true, false]) {
            const pagina = await browser.newPage(movel ? { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true } : {});
            pagina.setDefaultTimeout(10000);
            for (const rota of ['cadastro/cliente','cadastro/tarologo','entrar/cliente','entrar/continuar']) {
                await pagina.goto(url + rota);
                await pagina.waitForSelector(rota === 'entrar/continuar' ? '#login .forgot-link' :
                    '.account-options [aria-current][href="#/' + rota + '"]');
                for (const campo of rota.startsWith('cadastro') ? ['cadastro-senha','cadastro-confirmar'] : ['login-senha'])
                    await olho(pagina, campo, movel, segredo());
                assert.ok(await pagina.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
            }
            await pagina.close();
            console.log('OK visibilidade e preenchimento automático', movel ? 'toque 375 × 812' : 'teclado desktop');
        }
        const p = await browser.newPage();
        p.setDefaultTimeout(10000);
        p.on('pageerror', e => erros.push(e.name));
        p.on('response', r => {
            const rota = new URL(r.url()).pathname;
            if (r.request().method() === 'POST') console.log(rota, r.status(),
                rota === '/auth/login' ? r.request().postDataJSON().perfil || 'sem perfil' : '');
        });
        const enviar = id => p.click('#' + id + ' button[type=submit]');
        const botao = name => p.getByRole('button', { name, exact: true });
        await p.goto(url + 'entrar/cliente');
        await p.fill('#login-email', email);
        await p.fill('#login-senha', senha);
        await enviar('login');
        await p.getByRole('link', { name: 'Minha conta · Contatos e senha' }).click();
        await p.waitForSelector('.contact-row');
        for (const canal of ['email', 'sms']) {
            const acao = botao(canal === 'email' ? 'Verificar e-mail' : informado ? 'Verificar celular' : 'Adicionar e verificar celular');
            await acao.click();
            const f = 'contato-' + canal;
            if (canal === 'sms' && !informado) await p.fill('#' + f + '-destino', celular);
            await olho(p, f + '-senhaAtual', false, senha);
            const confirmar = 'confirmar-' + canal;
            const m = await mensagem(canal, 'verificar', async () => {
                await enviar(f);
                await p.waitForSelector('#' + confirmar);
            });
            await p.fill('#' + confirmar + '-codigo', m.codigo);
            await enviar(confirmar);
            await acao.waitFor({ state: 'hidden' });
            await p.getByText('Contato confirmado.').waitFor();
            fs.unlinkSync(m.arquivo);
        }
        async function trocar(f) {
            const nova = segredo();
            for (const campo of ['novaSenha','confirmacao']) await olho(p, f + '-' + campo, false, nova);
            await enviar(f);
            await p.waitForSelector('#login');
            senha = nova;
            salvou(senha);
            await p.getByText(/Senha atualizada/).waitFor();
        }
        await olho(p, 'alterar-senha-senhaAtual', false, senha);
        await trocar('alterar-senha');
        let anterior;
        for (const canal of ['email', 'sms']) {
            if (canal === 'sms') await p.goto(url + 'entrar/continuar');
            await p.getByText('Esqueci minha senha').click();
            if (canal === 'sms') await botao('SMS').click();
            await p.fill('#recuperar-destino', canal === 'sms' ? celular : email);
            const m = await mensagem(canal, 'recuperar', async () => {
                await enviar('recuperar');
                await p.waitForSelector('#validar-codigo');
            });
            await p.getByText(/Simulação local/).first().waitFor();
            await p.fill('#validar-codigo', m.codigo);
            await enviar('validar');
            await p.waitForSelector('#redefinir');
            fs.unlinkSync(m.arquivo);
            anterior = senha;
            await trocar('redefinir');
        }
        await p.goto(url + 'cadastro/tarologo');
        for (const [campo, valor] of Object.entries({ nome: 'Lua Sintética', email, celular, senha: anterior, confirmar: anterior }))
            await p.fill('#cadastro-' + campo, valor);
        await enviar('cadastro');
        await p.getByText('Entrar e retomar candidatura').click();
        await p.waitForURL(url + 'entrar/continuar');
        assert.ok(await p.inputValue('#login-email') === email && !await p.inputValue('#login-senha'));
        await p.fill('#login-senha', anterior);
        await enviar('login');
        await p.getByText('Não foi possível entrar. Confira o e-mail e a senha atual da conta.').waitFor();
        await p.fill('#login-senha', senha);
        await enviar('login');
        await p.waitForSelector('#rascunho');
        assert.ok(await p.evaluate(id => JSON.parse(sessionStorage.getItem('taromediunico.sessao')).usuario.id === id, id));
        assert.equal(await p.locator('#perfil-profissional').count(), 0);
        assert.deepEqual(erros, []);
        console.log('OK verificação, alteração, recuperação pelos dois canais, senha anterior recusada, rascunho no mesmo ID');
    } finally { await browser.close(); }
};
