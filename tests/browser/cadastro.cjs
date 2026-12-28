'use strict';
const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');
const { amostra } = require('../../src/services/cadastro/arquivos');

// Usar apenas com a instância efêmera de tests/mysql-real/cadastro.cjs.
module.exports = async function testarTela(base, senha, cartas, comoCliente = false) {
    const browser = await chromium.launch({ headless: true, chromiumSandbox: true,
        executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome' });
    const erros = [];
    async function pagina(movel = false) {
        const p = await browser.newPage(movel ? { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true } : {});
        p.setDefaultTimeout(6500);
        p.on('pageerror', e => erros.push(e.name));
        await p.goto(base + '/index.html');
        return p;
    }
    async function autenticar(p, email) {
        await p.fill('#login-email', email);
        await p.fill('#login-senha', senha);
        const [r] = await Promise.all([
            p.waitForResponse(r => r.url().endsWith('/auth/login')),
            p.click('#login button[type=submit]')
        ]);
        assert.equal(r.status(), 200, 'Falha de login em ' + new URL(p.url()).hash);
    }
    async function entrar(email, perfil = '') {
        const p = await pagina();
        await p.click('#navegacao a[href="#/entrar"]');
        if (perfil) {
            const area = '.account-options a[href="#/entrar/' + perfil + '"]';
            await p.locator(area).click();
            await p.locator(area + '[aria-current]').waitFor();
        }
        await autenticar(p, email);
        return p;
    }
    async function preencher(p, email) {
        for (const [k,v] of Object.entries({ nome: 'Teste Celestial', celular: '(11) 90000-0003', email, senha, confirmar: senha })) await p.fill('#cadastro-' + k, v);
        await p.click('#cadastro button[type=submit]');
    }
    try {
        const pessoa = await pagina(true);
        await pessoa.getByRole('link', {name: 'Crie sua conta'}).click();
        for (const texto of ['Quero me consultar', 'Quero atender como tarólogo']) {
            await pessoa.getByRole('link', {name: texto, exact: true}).click();
            await pessoa.locator('.account-options [aria-current]').filter({ hasText: texto }).waitFor();
            assert.equal(await pessoa.locator('.account-options [aria-current]').textContent(), texto);
            assert.equal(await pessoa.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
            const caixa = await pessoa.locator('.account-options').boundingBox();
            assert.ok(caixa.y + caixa.height <= 812);
        }
        if (process.env.CAPTURA_CADASTRO) await pessoa.screenshot({path: process.env.CAPTURA_CADASTRO});
        await pessoa.getByText('Já sou cliente — entrar e continuar').waitFor();
        if (comoCliente) {
            await pessoa.getByText('Quero me consultar').click();
            await pessoa.locator('.account-options [href="#/cadastro/cliente"][aria-current]').waitFor();
        }
        await preencher(pessoa, 'tela@example.test');
        if (comoCliente) {
            await pessoa.getByText('Entrar na minha conta').click();
            await autenticar(pessoa, 'tela@example.test');
            await pessoa.getByText('Quero ser tarólogo', { exact: true }).click();
        }
        await pessoa.waitForURL('**/index.html#/tarologo');
        const primeiro = pessoa.locator('#rascunho-nomeProfissional');
        await primeiro.waitFor();
        const posicao = await primeiro.boundingBox();
        assert.ok(posicao.y >= 0 && posicao.y + posicao.height < 812);
        assert.equal(await pessoa.locator('#perfil-profissional').count(), 0);
        console.log('OK primeiro campo visível em 375 × 812', comoCliente ? 'cliente' : 'direto');
        const dados = { nomeCompleto: 'Nome Fictício', nomeProfissional: 'Lua Tela', apresentacao: 'Apresentação com acento.\n\nUma segunda linha.\n' + 'A'.repeat(350),
            experiencia: 'Simulação com <strong>texto</strong>.\n\nExperiência em leituras.\n' + 'Ç'.repeat(420), especialidade: 'Carreira' };
        for (const [k, v] of Object.entries(dados)) await pessoa.fill('#rascunho-' + k, v);
        for (const id of ['petit-lenormand','tarot-marselha']) await pessoa.check('#baralho-' + id);
        await pessoa.click('#rascunho .oferta summary');
        await pessoa.fill('#rascunho [name=anos]', '7');
        await pessoa.check('#rascunho [value="Libras"]');
        await pessoa.check('#rascunho [value="petit-lenormand/linha-tres"]');
        if (process.env.CAPTURAS_CICLOS) await pessoa.locator('#rascunho .oferta').screenshot({
            path: require('node:path').join(process.env.CAPTURAS_CICLOS,'02-perfil.png') });
        await pessoa.click('#rascunho button[type=submit]');
        await pessoa.getByText('Rascunho salvo.').waitFor();
        await pessoa.getByText('Salvar e continuar').click();
        await pessoa.fill('#rascunho-valorMinuto', '3,45');
        await pessoa.fill('#rascunho-valorConsulta', '78,90');
        await pessoa.getByText('Salvar e continuar').click();
        if (comoCliente) {
            await pessoa.waitForSelector('#declaracoes');
            await pessoa.getByText('Voltar à área de cliente').click();
            await pessoa.getByText('Continuar cadastro profissional').click();
        }
        const confirmar = async () => {
            await pessoa.click('#declaracoes button');
            await pessoa.waitForSelector('#confirmacao-codigo');
            const enviada = Array.from(cartas.values()).at(-1);
            assert.equal(enviada.email, 'tela@example.test');
            await pessoa.fill('#confirmacao-codigo', enviada.codigo);
            await pessoa.click('#confirmacao button');
        };
        await confirmar();
        await pessoa.fill('#declaracoes-nomeCompleto', dados.nomeCompleto);
        for (const id of ['aceite','ciencia']) {
            assert.equal(await pessoa.isChecked('#declaracoes-' + id), false);
            await pessoa.check('#declaracoes-' + id);
        }
        await confirmar();
        await pessoa.getByText('Assinatura registrada.').waitFor();
        for (const tipo of ['documento', 'selfie']) {
            const form = pessoa.locator('#enviar-' + tipo);
            await form.locator('input').setInputFiles({ name: 'teste.png', mimeType: 'image/png', buffer: amostra(tipo, 1) });
            await form.locator('button[type=submit]').click();
            await form.getByText(/Recebido/).waitFor();
        }
        const adm = await entrar('admin@example.test');
        await adm.getByText('Nenhum cadastro nesta situação.').waitFor();
        const submeter = async () => {
            await pessoa.getByText('Revisar candidatura').click();
            await pessoa.click('#protocolar button');
            await pessoa.getByText('Enviado para análise', { exact: true }).waitFor();
            await adm.getByText('Atualizar fila').click();
            await adm.getByRole('button', { name: /Lua Tela · #/ }).click();
            const resumo = adm.locator('.resumo-candidatura');
            await resumo.waitFor();
            for (const v of ['Carreira','3,45','78,90','Petit Lenormand','Tarot de Marselha','Simulação'])
                assert.ok((await resumo.textContent()).includes(v));
        };
        await submeter();
        await adm.locator('#decisao select').first().selectOption('CORRECAO');
        await adm.locator('#decisao select').last().selectOption('documento');
        await adm.fill('#decisao-motivo', 'Substitua a imagem');
        await adm.click('#decisao button[type=submit]');
        await adm.getByRole('button', { name: 'Confirmar', exact: true }).click();
        await adm.getByText('Nenhum cadastro nesta situação.').waitFor();
        await pessoa.getByText('Atualizar situação').click();
        await pessoa.locator('#enviar-documento').getByText(/Substitua a imagem/).waitFor();
        await pessoa.locator('#enviar-documento input').setInputFiles({ name: 'teste.png', mimeType: 'image/png', buffer: amostra('documento', 2) });
        await pessoa.click('#enviar-documento button[type=submit]');
        await pessoa.getByText('Arquivo recebido.').waitFor();
        await submeter();
        await adm.getByText(/Termos aceitos · simulacao-/).waitFor();
        await adm.getByText(/Aviso de privacidade · simulacao-/).waitFor();
        await adm.getByText(/Comprovante .* · Revisão/).waitFor();
        await adm.setViewportSize({width:375,height:812});
        await adm.locator('.historico-candidatura summary').click();
        await adm.locator('.historico-candidatura').getByText('Substitua a imagem').waitFor();
        await adm.getByRole('button',{name:/Consultar revisão/}).click();
        await adm.locator('.resumo-candidatura').getByText('Indisponível',{exact:true}).waitFor();
        assert.equal(await adm.locator('#decisao').count(),0);
        assert.equal(await adm.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true);
        await adm.locator('.historico-candidatura summary').click();
        await adm.getByRole('button',{name:/Consultar revisão/}).click();
        await adm.waitForSelector('#decisao');
        await adm.setViewportSize({width:1280,height:800});
        console.log('OK revisão, preços, baralhos, correção, reenvio, versões e histórico móvel');
        for (const nome of ['Documento','Selfie']) await adm.getByRole('button', { name: new RegExp('Examinar ' + nome) }).click();
        await adm.locator('.verificacao img').nth(1).waitFor();
        await adm.locator('#decisao select').first().selectOption('APROVADO');
        await adm.click('#decisao button[type=submit]');
        await adm.getByRole('button', { name: 'Confirmar', exact: true }).click();
        await adm.getByText('Nenhum cadastro nesta situação.').waitFor();
        await pessoa.getByRole('button',{name:'Atualizar situação'}).click();
        await pessoa.locator('.verificacao strong').filter({ hasText: 'Aprovado' }).first().waitFor();
        await pessoa.waitForSelector('#perfil-profissional');
        for (const movel of [false,true]) {
            const publico = await pagina(movel);
            const cartao = publico.locator('.reader-card').filter({hasText:dados.nomeProfissional});
            await publico.locator('.oferta-filtros select').first().selectOption('Libras');
            assert.equal(await cartao.count(),1);
            await cartao.locator('summary').click();
            await cartao.getByText('7 anos de experiência',{exact:true}).waitFor();
            for (const seletor of [cartao,publico.locator('.professional-detail')]) {
                const textos = seletor.locator('p.bio');
                await textos.last().waitFor();
                assert.deepEqual(await textos.allTextContents(),[dados.apresentacao,dados.experiencia]);
                assert.equal(await textos.locator('strong').count(),0);
                assert.ok(await textos.evaluateAll(nos => nos.every(n => getComputedStyle(n).whiteSpace === 'pre-wrap' &&
                    getComputedStyle(n).overflowWrap === 'anywhere' && n.innerText.includes('\n\n'))));
                assert.equal(await publico.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true);
                if (seletor === cartao) await cartao.locator('a.reader-booking').click();
            }
            await publico.close();
        }
        console.log('OK 15 · parágrafos, acentos, texto literal e largura de cartão e detalhes em 1280 e 375 px');
        if (comoCliente) {
            await pessoa.getByText('Voltar à área de cliente').click();
            await pessoa.getByText('Entrar na área de tarólogo').waitFor();
            assert.deepEqual(erros, []);
            console.log('OK cliente aprovado voltou ao painel pessoal');
            return;
        }
        await Promise.all([pessoa.close(), adm.close()]);
        const novo = await pagina();
        await novo.goto(base + '/index.html#/cadastro/cliente');
        await preencher(novo, 'cliente-novo@example.test');
        await novo.getByRole('link', {name: 'Entrar na minha conta'}).click();
        await autenticar(novo, 'cliente-novo@example.test');
        const iniciar = novo.getByRole('button', {name: 'Quero ser tarólogo'});
        await iniciar.waitFor();
        const [aba] = await Promise.all([novo.waitForEvent('popup'), novo.evaluate(() => { window.open(location.href, '_blank'); })]);
        aba.setDefaultTimeout(6500);
        const paralelo = aba.getByRole('button', {name: 'Quero ser tarólogo'});
        await paralelo.waitFor();
        await Promise.all([iniciar.click(), paralelo.click()]);
        await Promise.all([novo.waitForSelector('#rascunho'), aba.waitForSelector('#rascunho')]);
        await aba.close();
        assert.equal(await novo.locator('#perfil-profissional').count(), 0);
        await novo.reload();
        await novo.waitForSelector('#rascunho-nomeProfissional');
        assert.equal(await novo.inputValue('#rascunho-nomeProfissional'), '');
        for (const [k, v] of Object.entries(dados)) await novo.fill('#rascunho-' + k, v);
        for (const id of ['petit-lenormand','tarot-marselha']) await novo.check('#baralho-' + id);
        await novo.getByText('Salvar e continuar').click();
        await novo.fill('#rascunho-valorMinuto','2,90');
        await novo.fill('#rascunho-valorConsulta','60,00');
        await novo.getByText('Salvar rascunho').click();
        await novo.getByText('Rascunho salvo.').waitFor();
        await novo.getByText('Voltar à área de cliente').click();
        await novo.getByRole('button', {name: 'Continuar cadastro profissional'}).click();
        await novo.waitForSelector('#declaracoes');
        await novo.getByText('Voltar · Preços').click();
        assert.equal(await novo.inputValue('#rascunho-valorMinuto'),'2,90');
        await novo.getByText('Voltar · Perfil profissional').click();
        await novo.waitForSelector('#baralhos');
        assert.equal(await novo.locator('#baralhos :checked').count(), 2);
        assert.equal(await novo.inputValue('#rascunho-experiencia'),dados.experiencia);
        await novo.click('.logout');
        await novo.goto(base + '/index.html#/cadastro/tarologo');
        await preencher(novo, 'cliente-novo@example.test');
        await novo.getByRole('link', {name: 'Entrar e retomar candidatura'}).click();
        await autenticar(novo, 'cliente-novo@example.test');
        await novo.waitForSelector('#declaracoes');
        await novo.close();
        const aprovado = await entrar('c@example.test', 'tarologo');
        await aprovado.waitForSelector('#perfil-profissional');
        await aprovado.locator('#desempenho .metric').first().waitFor();
        await aprovado.locator('#minha-agenda summary').first().click();
        await aprovado.locator('#minha-agenda form').waitFor();
        if (process.env.CAPTURAS_CICLOS) await aprovado.locator('#desempenho').screenshot({
            path:require('node:path').join(process.env.CAPTURAS_CICLOS,'08-profissional.png')});
        await aprovado.getByText('Voltar à área de cliente').click();
        await aprovado.getByText(/123,45/).first().waitFor();
        await aprovado.getByRole('button', {name:'Entrar na área de tarólogo'}).click();
        await aprovado.waitForSelector('#perfil-profissional');
        await aprovado.close();
        const pessoal = await entrar('c@example.test', 'cliente');
        await pessoal.getByText(/123,45/).first().waitFor();
        console.log('OK candidatura, retomada após recarga e conflito público, troca de área e entradas por perfil');
        assert.deepEqual(erros, []);
        console.log('OK Chrome com sessões separadas de candidato e revisor');
    } finally { await browser.close(); }
};
