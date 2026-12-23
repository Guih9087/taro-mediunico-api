'use strict';
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { chromium } = require('playwright-core');

// Executado apenas com o servidor e o MySQL descartáveis de tests/mysql-real/cadastro.cjs.
module.exports = async function testarRetomada({ base, db, pedir, senha }) {
    const browser = await chromium.launch({ headless: true, chromiumSandbox: true,
        executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome' });
    const email = 'retomada@example.test';
    const tentativa = randomBytes(18).toString('hex');
    const cadastro = '/index.html#/cadastro/tarologo';
    const continuar = '/index.html#/entrar/continuar';
    const destino = '/index.html#/tarologo';
    const criarCliente = async email => (await pedir(null, '/clientes', { celular: '(11) 90000-0001', email, senha, nome: 'Cliente sintético' }, 201)).cliente.id;
    const ficha = usuarioId => db.cadastroProfissional.findUnique({ where: { usuarioId },
        select: { usuarioId: true, estado: true, revisao: true, nomeProfissional: true } });
    const semVinculo = async id => {
        assert.deepEqual(await db.usuario.findUnique({ where: { id }, select: { ativo: true, tipo: true,
            perfilTarologo: { select: { usuarioId: true } }, cadastroProfissional: { select: { usuarioId: true } } } }),
        { ativo: true, tipo: 'CLIENTE', perfilTarologo: null, cadastroProfissional: null });
    };
    const botao = (p, nome) => p.getByRole('button', { name: nome, exact: true });
    async function pagina() {
        const p = await browser.newPage();
        p.setDefaultTimeout(10000);
        return p;
    }
    async function post(p, rota, clicar, status, perfil) {
        const [res] = await Promise.all([
            p.waitForResponse(r => r.url() === base + rota && r.request().method() === 'POST'), clicar()
        ]);
        const req = res.request();
        const corpo = req.postDataJSON();
        // Registrar somente metadados permitidos, sem corpo, cabeçalhos ou dados da sessão.
        console.log('POST', rota, 'perfil:', corpo.perfil ?? 'ausente', 'HTTP', res.status());
        assert.equal(res.status(), status);
        assert.equal(corpo.perfil, perfil);
        if (rota === '/auth/candidatura') {
            assert.deepEqual(Object.keys(corpo), []);
            assert.ok(Boolean(await req.headerValue('authorization')));
        }
        const dados = await res.json();
        if (rota === '/auth/candidatura' && status === 200)
            await pedir(dados.token, '/consultas/minhas', undefined, 403);
        return dados.usuario;
    }
    async function entrar(p, email, valor, status, perfil) {
        if (p.url() === base + continuar) assert.ok((await p.inputValue('#login-email')) === email);
        else await p.fill('#login-email', email);
        await p.fill('#login-senha', valor);
        return post(p, '/auth/login', () => p.click('#login button[type=submit]'), status, perfil);
    }
    async function conflito(p) {
        await p.goto(base + cadastro);
        await p.fill('#cadastro-nome', 'Nome da tentativa');
        await p.fill('#cadastro-email', email);
        await p.fill('#cadastro-celular', '11900000001');
        for (const campo of ['senha','confirmar']) await p.fill('#cadastro-' + campo, tentativa);
        await post(p, '/tarologos', () => p.click('#cadastro button[type=submit]'), 409);
        await p.getByText(/Este e-mail não está disponível/).waitFor();
        await p.getByRole('link', { name: 'Entrar e retomar candidatura', exact: true }).click();
        await p.waitForURL(base + continuar);
        await p.getByLabel('Senha atual da conta').waitFor();
        assert.ok((await p.inputValue('#login-email')) === email);
        assert.ok(!(await p.inputValue('#login-senha')));
    }
    async function abrir(p, id, acao) {
        const [r, profissional] = await Promise.all([
            p.waitForResponse(res => res.url() === base + '/cadastro/meu' && res.request().method() === 'GET'),
            post(p, '/auth/candidatura', acao, 200)
        ]);
        assert.equal(profissional.id, id);
        assert.equal(profissional.tipo, 'TAROLOGO');
        assert.equal(profissional.statusProfissional, 'PENDENTE');
        assert.equal(r.status(), 200);
        const c = await r.json();
        assert.equal(c.usuarioId, id);
        assert.equal(c.estado, 'RASCUNHO');
        await p.waitForURL(base + destino);
        await p.waitForSelector('#rascunho');
        assert.equal(await p.locator('#perfil-profissional').count(), 0);
        console.log('GET /cadastro/meu HTTP 200, mesmo ID, rascunho pendente');
    }
    try {
        const id = await criarCliente(email);
        await semVinculo(id);
        const painel = await pagina();
        await painel.goto(base + '/index.html#/entrar/cliente');
        const cliente = await entrar(painel, email, senha, 200, 'CLIENTE');
        assert.equal(cliente.id, id);
        await botao(painel, 'Quero ser tarólogo').waitFor();
        await semVinculo(id);

        const p = await pagina();
        let pedidos = 0;
        p.on('request', req => { if (req.url() === base + '/auth/candidatura') pedidos++; });
        await conflito(p);
        await semVinculo(id);
        await entrar(p, email, tentativa, 401);
        await p.locator('#login [role=alert]').filter({ hasText: 'Confira o e-mail e a senha atual' }).waitFor();
        assert.ok(!(await p.inputValue('#login-senha')));
        assert.equal(pedidos, 0);
        await semVinculo(id);
        console.log('OK senha da tentativa recusada, sem pedido de candidatura');

        async function retomar() {
            await abrir(p, id, async () => {
                const u = await entrar(p, email, senha, 200);
                assert.equal(u.id, id);
                assert.equal(u.tipo, 'CLIENTE');
            });
        }
        // Primeiro acesso válido diretamente pelo aviso de conflito em uma nova visita.
        await conflito(p);
        await semVinculo(id);
        await retomar();
        await p.fill('#rascunho-nomeProfissional', 'Lua de teste');
        await p.click('#rascunho button[type=submit]');
        await p.getByText('Rascunho salvo.').waitFor();
        const salvo = await ficha(id);
        assert.equal(salvo.nomeProfissional, 'Lua de teste');
        await p.click('.logout');
        await p.waitForSelector('#login');
        await conflito(p);
        await retomar();
        assert.equal(await p.inputValue('#rascunho-nomeProfissional'), salvo.nomeProfissional);
        assert.deepEqual(await ficha(id), salvo);
        assert.equal(pedidos, 2);

        // O painel continuou aberto com a conta inicial, antes da primeira candidatura.
        await abrir(painel, id, () => botao(painel, 'Quero ser tarólogo').click());
        assert.deepEqual(await ficha(id), salvo);
        assert.equal(await db.usuario.count({ where: { email } }), 1);
        assert.equal(await db.cadastroProfissional.count({ where: { usuarioId: id } }), 1);

        // Controle com um cliente que ainda não iniciou o cadastro por nenhum caminho.
        const emailPainel = 'controle-painel@example.test';
        const controle = await criarCliente(emailPainel);
        await semVinculo(controle);
        await painel.click('.logout');
        await painel.waitForSelector('#login');
        await painel.goto(base + '/index.html#/entrar/cliente');
        await entrar(painel, emailPainel, senha, 200, 'CLIENTE');
        await abrir(painel, controle, () => botao(painel, 'Quero ser tarólogo').click());
        console.log('OK primeira candidatura, retomada, painel, ID preservado e atendimento restrito');

        // Simula o vínculo 1:1 existente antes do formulário em etapas, sem abrir nova candidatura.
        const antigo = 'rascunho-antigo@example.test';
        const usuarioId = await criarCliente(antigo);
        await db.usuario.update({ where: { id: usuarioId }, data: {
            perfilTarologo: { create: { bio: '', especialidade: 'Carreira', valorMinutoCentavos: 275 } },
            cadastroProfissional: { create: { nomeProfissional: '', apresentacao: 'Texto anterior', baralhos: 'Cigano' } }
        } });
        const antes = await ficha(usuarioId);
        const legado = await pagina();
        await legado.goto(base + '/index.html#/entrar/cliente');
        await entrar(legado, antigo, senha, 200, 'CLIENTE');
        await botao(legado, 'Continuar cadastro profissional').click();
        await legado.waitForSelector('#rascunho');
        assert.equal(await legado.inputValue('#rascunho-nomeProfissional'), '');
        assert.equal(await legado.inputValue('#rascunho-apresentacao'), 'Texto anterior');
        assert.equal(await legado.inputValue('#rascunho-especialidade'), 'Carreira');
        assert.ok(await legado.isChecked('#baralho-petit-lenormand'));
        assert.deepEqual(await ficha(usuarioId), antes);
        console.log('OK rascunho antigo preservado sem nome genérico nem nova revisão');

        // Uma falha depois do login deve preservar a sessão pessoal e explicar a etapa recusada.
        await db.perfilTarologo.update({ where: { usuarioId: id }, data: { status: 'BLOQUEADO' } });
        await p.click('.logout');
        await p.waitForSelector('#login');
        await conflito(p);
        await post(p, '/auth/candidatura', () => entrar(p, email, senha, 200), 403);
        await p.waitForURL(base + '/index.html#/cliente');
        await p.getByText(/Você entrou como cliente, mas não foi possível abrir a candidatura/).waitFor();
        await p.waitForSelector('.balance-value');
        assert.deepEqual(await ficha(id), salvo);
        console.log('OK falha de candidatura distinta de credenciais inválidas e área pessoal preservada');
    } finally { await browser.close(); }
};
