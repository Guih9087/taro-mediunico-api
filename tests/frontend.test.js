'use strict';
process.env.DATABASE_MODE = 'memory';
process.env.NODE_ENV = 'test';
process.env.DEMO_MODE = 'false';
process.env.JWT_SECRET = 'SEGREDO_FICTICIO_EXCLUSIVO_TESTE_FRONTEND_31';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const jwt = require('jsonwebtoken');

test('Frontend: paginas locais, CSP, perfil proprio pendente e contratos de autorizacao', async () => {
    const { server, io } = require('../server');
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = 'http://127.0.0.1:' + server.address().port;
    const pedir = async (url, method = 'GET', body, token) => {
        const r = await fetch(base + url, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}),
            ...(token ? { authorization: 'Bearer ' + token } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
        return { status: r.status, dados: await r.json() };
    };
    try {
        const raiz = await fetch(base + '/', { redirect: 'manual' });
        assert.equal(raiz.headers.get('location'), '/index.html');
        const pagina = await fetch(base + '/index.html');
        assert.equal(pagina.status, 200); assert.match(pagina.headers.get('content-security-policy'), /script-src 'self'/);
        const html = await pagina.text();
        assert.match(html, /lang="pt-BR"/); assert.match(html, /type="module"/);
        assert.doesNotMatch(html, /on(?:click|submit)=|<script[^>]*>\s*[^<\s]/i);
        for (const url of ['/css/celestial.css', '/css/paineis.css', '/img/oraculo.svg', '/js/celestial/app.mjs', '/teste-chat.html']) assert.equal((await fetch(base + url)).status, 200);
        for (const url of ['/css/astral.css', '/js/astral/background.mjs', '/vendor/three/three.module.js', '/vendor/three/three.core.js']) {
            const r = await fetch(base + url);
            assert.equal(r.status, 200); assert.match(r.headers.get('content-security-policy'), /script-src 'self'/);
            await r.arrayBuffer();
        }
        assert.equal((await fetch(base + '/vendor/three/package.json')).status, 404);
        assert.equal((await fetch(base + '/node_modules/three/package.json')).status, 404);
        assert.equal((await pedir('/tarologos')).dados.length, 0);
        assert.equal((await pedir('/tarologos/meu-perfil')).status, 401);
        const r = await pedir('/tarologos', 'POST', { celular: '(11) 90000-0001', nome: '<img src=x onerror=alert(1)>', email: 'profissional.front@example.test', senha: 'senha-sintetica-31', valorMinuto: 3.5 });
        assert.equal(r.status, 201);
        const id = r.dados.tarologo.id;
        const login = await pedir('/auth/login', 'POST', { email: 'profissional.front@example.test', senha: 'senha-sintetica-31' });
        assert.equal(login.status, 200);
        let perfil = await pedir('/tarologos/meu-perfil', 'GET', undefined, login.dados.token);
        assert.equal(perfil.status, 200); assert.equal(perfil.dados.id, id); assert.equal(perfil.dados.status, 'PENDENTE');
        assert.equal(perfil.dados.senha, undefined); assert.equal(perfil.dados.valorMinuto, 3.5);
        assert.equal((await pedir('/tarologos/' + id)).status, 404);
        assert.equal((await pedir('/tarologos')).dados.length, 0);
        assert.equal((await pedir('/tarologos/' + id, 'PUT', { bio: 'Nova apresentação', disponivel: true }, login.dados.token)).status, 200);
        perfil = await pedir('/tarologos/meu-perfil', 'GET', undefined, login.dados.token);
        assert.equal(perfil.dados.bio, 'Nova apresentação'); assert.equal(perfil.dados.disponivel, true);
        await pedir('/clientes', 'POST', { celular: '(11) 90000-0001', nome: 'Cliente visual', email: 'cliente.front@example.test', senha: 'senha-sintetica-31' });
        const c = await pedir('/auth/login', 'POST', { email: 'cliente.front@example.test', senha: 'senha-sintetica-31' });
        assert.equal((await pedir('/tarologos/meu-perfil', 'GET', undefined, c.dados.token)).status, 403);
        assert.equal((await pedir('/admin/dashboard', 'GET', undefined, c.dados.token)).status, 403);
        const expirado = jwt.sign({ id, tipo: 'TAROLOGO', email: 'profissional.front@example.test' }, process.env.JWT_SECRET, { expiresIn: -1 });
        assert.equal((await pedir('/tarologos/meu-perfil', 'GET', undefined, expirado)).status, 401);
    } finally { await new Promise(resolve => io.close(resolve)); }
});

test('Sessao visual: perfis, expiracao, logout e ausencia de senha persistida', async () => {
    const { criarSessao, acesso, destinoPerfil } = await import('../public/js/celestial/session.mjs');
    const valores = new Map();
    const storage = { setItem: (k, v) => valores.set(k, v), getItem: k => valores.get(k), removeItem: k => valores.delete(k) };
    let agora = 1000000;
    const s = criarSessao(storage, () => agora);
    const token = jwt.sign({ id: 1, exp: 2000 }, 'ficticio');
    s.salvar({ token, usuario: { id: 1, tipo: 'TAROLOGO', nome: 'Teste', email: 'a@example.test', senha: 'NUNCA_PERSISTIR' } });
    assert.ok(![...valores.values()][0].includes('NUNCA_PERSISTIR'));
    assert.equal(acesso('/admin', s.ler().usuario), '/tarologo');
    assert.equal(acesso('/cliente', null), '/entrar');
    assert.equal(destinoPerfil('ADMIN'), '/admin'); assert.equal(destinoPerfil('CLIENTE'), '/cliente');
    assert.equal(destinoPerfil('__proto__'), '/entrar');
    s.limpar(); assert.equal(s.ler(), null); assert.equal(valores.size, 0);
    s.salvar({ token, usuario: { id: 1, tipo: 'CLIENTE' } }); agora = 2000001;
    assert.equal(s.ler(), null); assert.equal(valores.size, 0);
    assert.throws(() => s.salvar({ token: 'invalido', usuario: { id: 1, tipo: 'ADMIN' } }));
});

test('Perfil proprio MySQL: consulta somente identidade autenticada e remove senha da resposta', async () => {
    const modulo = require('../src/db/client');
    const anterior = modulo.prisma;
    let filtro, resposta;
    modulo.prisma = { cadastroProfissional: { findUnique: async () => null }, usuario: { findFirst: async args => {
        filtro = args;
        return { id: 7, nome: 'Profissional', email: 'perfil@example.test', senha: 'NUNCA_EXIBIR', perfilTarologo: {
            especialidade: 'Tarot', bio: '', valorConsultaCentavos: 5000, valorMinutoCentavos: 250, disponivel: false, status: 'PENDENTE'
        } };
    } } };
    try {
        const { buscarMeuPerfil } = require('../src/controllers/mysql/tarologos.controller');
        await buscarMeuPerfil({ usuario: { id: 7 }, params: { id: 999 } }, { json: dados => { resposta = dados; } }, e => { throw e; });
        assert.deepEqual(filtro.where, { id: 7, tipo: { in: ['CLIENTE','TAROLOGO'] }, perfilTarologo: { isNot: null }, ativo: true });
        assert.deepEqual(filtro.include, { perfilTarologo: true });
        assert.equal(resposta.id, 7); assert.equal(resposta.status, 'PENDENTE');
        assert.equal(resposta.senha, undefined); assert.equal(resposta.valorMinuto, 2.5);
    } finally { modulo.prisma = anterior; }
});

test('Frontend: modulos sem injecao HTML, handlers inline ou armazenamento permanente do JWT', () => {
    const dir = path.resolve(__dirname, '../public/js/celestial');
    for (const file of fs.readdirSync(dir)) {
        const source = fs.readFileSync(path.join(dir, file), 'utf8');
        assert.doesNotMatch(source, /innerHTML|insertAdjacentHTML|\beval\s*\(|localStorage|console\.(log|debug)/);
    }
});

test('API visual: 401 encerra sessao, 403 preserva sessao e falhas nao expoem detalhes', async t => {
    const { sessao } = await import('../public/js/celestial/session.mjs');
    const { requisitar } = await import('../public/js/celestial/api.mjs');
    const dispatchOriginal = globalThis.dispatchEvent;
    let expiracoes = 0, status = 403, rede = false;
    globalThis.dispatchEvent = e => { if (e.type === 'sessao-expirada') expiracoes++; };
    t.after(() => { sessao.limpar(); if (dispatchOriginal) globalThis.dispatchEvent = dispatchOriginal; else delete globalThis.dispatchEvent; });
    const token = jwt.sign({ exp: Math.floor(Date.now() / 1000) + 3600 }, 'ficticio');
    const salvar = () => sessao.salvar({ token, usuario: { id: 1, tipo: 'CLIENTE' } });
    t.mock.method(globalThis, 'fetch', async (_url, opcoes) => {
        if (rede) throw new TypeError('detalhe privado');
        assert.equal(opcoes.headers.authorization, 'Bearer ' + token);
        return new Response(JSON.stringify({ mensagem: 'detalhe privado' }), { status, headers: { 'content-type': 'application/json' } });
    });
    salvar();
    await assert.rejects(requisitar('/admin/dashboard', { auth: true }), e => e.status === 403 && !e.message.includes('privado'));
    assert.ok(sessao.ler()); assert.equal(expiracoes, 0);
    status = 401;
    await assert.rejects(requisitar('/clientes/saldo', { auth: true }), e => e.status === 401);
    assert.equal(sessao.ler(), null); assert.equal(expiracoes, 1);
    salvar(); status = 503;
    await assert.rejects(requisitar('/clientes/saldo', { auth: true }), e => e.status === 503 && !e.message.includes('privado'));
    rede = true;
    await assert.rejects(requisitar('/clientes/saldo', { auth: true }), e => e.status === 0 && !e.message.includes('privado'));
    await assert.rejects(requisitar('//outro-servidor'), /Destino/);
});
