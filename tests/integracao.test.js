'use strict';

// Os testes legados nunca devem usar o banco configurado no ambiente.
process.env.DATABASE_MODE = 'memory';
process.env.NODE_ENV = 'test';

const { test } = require('node:test');
const assert = require('node:assert/strict');

// Se os pacotes não estiverem instalados, os testes de unidade ainda podem rodar.
let dependenciasDisponiveis = true;
try { require.resolve('express'); require.resolve('socket.io'); require.resolve('bcryptjs'); require.resolve('jsonwebtoken'); }
catch { dependenciasDisponiveis = false; }

test('API: autenticação, perfis, carteira, agendamento e cancelamento', { skip: !dependenciasDisponiveis && 'Execute npm install para instalar as dependências.' }, async () => {
    process.env.JWT_SECRET = 'segredo_de_testes_1234567890_ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    process.env.DEMO_MODE = 'true';
    process.env.DEMO_ADMIN_EMAIL = 'admin.demo@exemplo.test';
    process.env.DEMO_ADMIN_PASSWORD = 'senha-admin-teste';
    const { server, io } = require('../server');
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${server.address().port}`;

    async function api(caminho, metodo = 'GET', body, token) {
        const resposta = await fetch(`${url}${caminho}`, {
            method: metodo,
            headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }),
                ...(token ? { authorization: `Bearer ${token}` } : {}) },
            ...(body === undefined ? {} : { body: JSON.stringify(body) })
        });
        return { status: resposta.status, dados: await resposta.json() };
    }

    try {
        const paginaChat = await fetch(`${url}/teste-chat.html`);
        assert.equal(paginaChat.status, 200, 'A página de teste do chat deve ser servida da pasta public');
        assert.match(paginaChat.headers.get('content-type') || '', /text\/html/);
        assert.match(await paginaChat.text(), /TaroMediunico.*Teste de Chat/);
        const jsChat = await fetch(`${url}/js/teste-chat.js`);
        assert.equal(jsChat.status, 200, 'O JavaScript do chat deve estar acessível');
        const redirecionamentoInicial = await fetch(`${url}/`, { redirect: 'manual' });
        assert.equal(redirecionamentoInicial.status, 302);
        assert.equal(redirecionamentoInicial.headers.get('location'), '/index.html');
        const health = await api('/health');
        assert.equal(health.status, 200);
        assert.equal(health.dados.persistencia, 'memory');
        const catalogo = await api('/tarologos');
        assert.equal(catalogo.status, 200);
        assert.equal(catalogo.dados.length, 1);
        assert.equal(catalogo.dados[0].senha, undefined);
        assert.equal(catalogo.dados[0].email, undefined);
        assert.equal((await api('/tarologos/2')).status, 404);
        const ilegal = await api('/clientes', 'POST', { celular: '(11) 90000-0001', nome: 'Hacker', email: 'hacker@exemplo.com', senha: 'senha12345', saldo: 10000 });
        assert.equal(ilegal.status, 400);
        const cadastro = await api('/clientes', 'POST', { celular: '(11) 90000-0001', nome: 'Novo cliente', email: 'NOVO@exemplo.com', senha: 'senha12345' });
        assert.equal(cadastro.status, 201);
        assert.equal(cadastro.dados.cliente.saldo, 0);
        assert.equal(cadastro.dados.cliente.senha, undefined);
        const duplicado = await api('/tarologos', 'POST', { celular: '(11) 90000-0001', nome: 'Duplicado', email: 'novo@exemplo.com', senha: 'senha12345' });
        assert.equal(duplicado.status, 409);
        const loginCliente = await api('/auth/login', 'POST', { email: 'cliente.demo@exemplo.test', senha: 'demo12345' });
        const loginTarologo = await api('/auth/login', 'POST', { email: 'astra@taro.com', senha: 'demo12345' });
        const loginAdmin = await api('/auth/login', 'POST', { email: 'admin.demo@exemplo.test', senha: 'senha-admin-teste' });
        assert.equal(loginCliente.status, 200);
        assert.equal(loginTarologo.status, 200);
        assert.equal(loginAdmin.status, 200);
        const tc = loginCliente.dados.token;
        const tt = loginTarologo.dados.token;
        const ta = loginAdmin.dados.token;
        assert.equal((await api('/admin/dashboard', 'GET', undefined, tc)).status, 403);
        assert.equal((await api('/admin/dashboard', 'GET', undefined, ta)).status, 200);
        assert.equal((await api('/clientes/2', 'PUT', { nome: 'Invasão' }, tc)).status, 403);
        assert.equal((await api('/tarologos/2', 'PUT', { nome: 'Invasão' }, tt)).status, 403);
        assert.equal((await api('/clientes/1', 'PUT', { saldo: 100000 }, tc)).status, 400);
        assert.equal((await api('/clientes/saldo/recarga', 'POST', { valor: 5000 }, tc)).status, 503);
        const invalidacao = await api('/consultas', 'POST', { idTarologo: 1, duracaoMinutos: -10, dataHora: new Date(Date.now() + 3600000).toISOString() }, tc);
        assert.equal(invalidacao.status, 400);
        const agenda = await api('/consultas', 'POST', { idTarologo: 1, duracaoMinutos: 10, dataHora: new Date(Date.now() + 3600000).toISOString() }, tc);
        assert.equal(agenda.status, 201);
        assert.equal(agenda.dados.consulta.valorTotal, 30);
        assert.equal((await api('/clientes/saldo', 'GET', undefined, tc)).dados.saldo, 70);
        const id = agenda.dados.consulta.id;
        const tokenOutro = (await api('/auth/login', 'POST', { email: 'cliente2.demo@exemplo.test', senha: 'demo12345' })).dados.token;
        assert.equal((await api(`/consultas/${id}/status`, 'PATCH', { status: 'CANCELADO' }, tokenOutro)).status, 403);
        assert.equal((await api(`/consultas/${id}/status`, 'PATCH', { status: 'EM_ANDAMENTO' }, tc)).status, 409);
        assert.equal((await api(`/consultas/${id}/status`, 'PATCH', { status: 'EM_ANDAMENTO' }, tt)).status, 409);
        assert.equal((await api(`/consultas/${id}/status`, 'PATCH', { status: 'CANCELADO' }, tc)).status, 200);
        assert.equal((await api('/clientes/saldo', 'GET', undefined, tc)).dados.saldo, 100);
        assert.equal((await api(`/consultas/${id}/status`, 'PATCH', { status: 'CANCELADO' }, tc)).status, 409);
        assert.equal((await api('/clientes/saldo', 'GET', undefined, tc)).dados.saldo, 100);
        assert.equal((await api('/avaliacoes', 'POST', { idConsulta: id, nota: 5 }, tc)).status, 409);
        const adminLista = await api('/clientes', 'GET', undefined, ta);
        assert.equal(adminLista.status, 200);
        assert.ok(adminLista.dados.every(c => c.senha === undefined));
    } finally {
        await new Promise(resolve => io.close(resolve));
        if (server.listening) await new Promise(resolve => server.close(resolve));
    }
});
