'use strict';
process.env.DATABASE_MODE = 'memory'; process.env.NODE_ENV = 'test'; process.env.DEMO_MODE = 'true';
process.env.JWT_SECRET = 'FICTICIO_CONSULTAS_FRONTEND_32_123456789';
process.env.DEMO_ADMIN_EMAIL = 'admin.consultas@example.test'; process.env.DEMO_ADMIN_PASSWORD = 'Ficticio-admin-32';
const { test } = require('node:test'); const assert = require('node:assert/strict');

test('Consultas HTTP memory: contratos visuais, idempotência e permissões, sem banco real', async t => {
    const { server, io } = require('../server');
    const { tarologos } = require('../src/controllers/tarologos.controller');
    const { consultas } = require('../src/controllers/consultas.controller');
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const base = 'http://127.0.0.1:' + server.address().port;
    const api = async (path, token, body, key, method = body ? 'POST' : 'GET') => {
        const r = await fetch(base + path, { method, headers: { ...(token ? { authorization: 'Bearer ' + token } : {}),
            ...(body ? { 'content-type': 'application/json' } : {}), ...(key ? { 'Idempotency-Key': key } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
        return { status: r.status, body: await r.json() };
    };
    const login = async (email, senha) => (await api('/auth/login', null, { email, senha })).body.token;
    const payload = { idTarologo: 1, dataHora: new Date(Date.now() + 86400000).toISOString(), duracaoMinutos: 10 };
    try {
        const tc = await login('cliente.demo@exemplo.test', 'demo12345'), tt = await login('astra@taro.com', 'demo12345');
        const outro = await login('cliente2.demo@exemplo.test', 'demo12345');
        const ta = await login(process.env.DEMO_ADMIN_EMAIL, process.env.DEMO_ADMIN_PASSWORD);
        await t.test('Indisponível/não aprovado, saldo zero e duração inválida não criam consulta', async () => {
            tarologos[0].disponivel = false;
            assert.equal((await api('/consultas', tc, payload, 'indisponivel')).status, 400); tarologos[0].disponivel = true;
            assert.equal((await api('/consultas', tc, { ...payload, idTarologo: 2 }, 'pendente')).status, 400);
            assert.equal((await api('/tarologos/2')).status, 404);
            await api('/clientes', null, { celular: '11900000001', nome: 'Cliente zero', email: 'zero.consulta@example.test', senha: 'ficticia-32' });
            const zero = await login('zero.consulta@example.test', 'ficticia-32');
            assert.equal((await api('/consultas', zero, payload, 'sem-saldo')).status, 400);
            assert.equal((await api('/consultas', tc, { ...payload, duracaoMinutos: 9 }, 'invalida')).status, 400);
            assert.equal(consultas.length, 0);
        });
        let resposta;
        await t.test('Duas requisições iguais geram uma consulta e um débito; payload divergente conflita', async () => {
            const resultados = await Promise.all([api('/consultas', tc, payload, 'pedido-estavel'), api('/consultas', tc, payload, 'pedido-estavel')]);
            assert.deepEqual(resultados[0], resultados[1]); assert.equal(resultados[0].status, 201); resposta = resultados[0];
            assert.equal(consultas.length, 1); assert.equal((await api('/clientes/saldo', tc)).body.saldo, 70);
            assert.equal((await api('/consultas', tc, { ...payload, duracaoMinutos: 20 }, 'pedido-estavel')).status, 409);
            const conflitante = await api('/consultas', tc, payload, 'outro-pedido');
            assert.equal(conflitante.status, 409); assert.equal(conflitante.body.codigo, 'HORARIO_INDISPONIVEL');
        });
        await t.test('Listagem identifica participantes sem senha/e-mail e mantém isolamento por usuário', async () => {
            const cliente = (await api('/consultas/minhas', tc)).body;
            const profissional = (await api('/consultas/minhas', tt)).body;
            assert.equal(cliente[0].nomeTarologo, 'Astra Tarot'); assert.equal(profissional[0].nomeCliente, 'Cliente Demo');
            assert.equal(cliente[0].email, undefined); assert.equal(cliente[0].senha, undefined);
            assert.equal((await api('/consultas/minhas', outro)).body.length, 0);
            assert.equal((await api('/consultas/minhas', ta)).status, 403);
            assert.equal((await api('/consultas', ta, payload, 'admin')).status, 403);
            assert.equal((await api('/consultas', tt, payload, 'prof')).status, 403);
        });
        await t.test('Cancelamento estorna uma vez; replay posterior devolve snapshot sem novo débito', async () => {
            const path = '/consultas/' + resposta.body.consulta.id + '/status';
            assert.equal((await api(path, outro, { status: 'CANCELADO' }, null, 'PATCH')).status, 403);
            const cancelada = await api(path, tc, { status: 'CANCELADO' }, null, 'PATCH');
            assert.equal(cancelada.body.valorEstornado, 30); assert.equal(cancelada.body.consulta.status, 'CANCELADO');
            assert.equal((await api(path, tc, { status: 'CANCELADO' }, null, 'PATCH')).status, 409);
            assert.equal((await api('/clientes/saldo', tc)).body.saldo, 100);
            assert.deepEqual(await api('/consultas', tc, payload, 'pedido-estavel'), resposta);
            assert.equal((await api('/clientes/saldo', tc)).body.saldo, 100); assert.equal(consultas.length, 1);
        });
        await t.test('Mesmo identificador em outro cliente tem escopo próprio; etapas profissionais autorizadas', async () => {
            const novo = await api('/consultas', outro, { ...payload, dataHora: new Date(Date.now() + 2 * 86400000).toISOString() }, 'pedido-estavel');
            assert.equal(novo.status, 201); assert.notEqual(novo.body.consulta.id, resposta.body.consulta.id);
            consultas.push({ id: 900, idCliente: 1, idTarologo: 1, status: 'AGENDADO', dataHora: new Date(Date.now() - 1000).toISOString(), duracaoMinutos: 10, valorTotal: 30 });
            const path = '/consultas/900/status';
            assert.equal((await api(path, tc, { status: 'EM_ANDAMENTO' }, null, 'PATCH')).status, 409);
            assert.equal((await api(path, tt, { status: 'EM_ANDAMENTO' }, null, 'PATCH')).status, 200);
            assert.equal((await api(path, tt, { status: 'FINALIZADO' }, null, 'PATCH')).status, 200);
            assert.equal((await api(path, tt, { status: 'CANCELADO' }, null, 'PATCH')).status, 409);
        });
    } finally { await new Promise(r => io.close(r)); }
});

test('Listagem MySQL simulada: restringe participante e seleciona apenas campos de identificação pública nas relações', async () => {
    const modulo = require('../src/db/client'), anterior = modulo.prisma; let argumentos, resposta;
    modulo.prisma = { consulta: { findMany: async args => {
        argumentos = args;
        return [{ id: 1, idCliente: 2, idTarologo: 3, dataHora: new Date(), duracaoMinutos: 30, valorCentavos: 9000,
            status: 'AGENDADO', cliente: { nome: 'Cliente' }, tarologo: { nome: 'Tarólogo' } }];
    } } };
    const caminho = require.resolve('../src/controllers/mysql/consultas.controller'); delete require.cache[caminho];
    try {
        const { listarMinhasConsultas } = require(caminho);
        for (const [tipo, where] of [['CLIENTE', { idCliente: 2 }], ['TAROLOGO', { idTarologo: 2 }]]) {
            await listarMinhasConsultas({ usuario: { tipo, id: 2 } }, { json: r => { resposta = r; } }, e => { throw e; });
            assert.deepEqual(argumentos.where, where); assert.deepEqual(argumentos.include.cliente, { select: { nome: true } });
            assert.deepEqual(argumentos.include.tarologo, { select: { nome: true, tipo: true, cadastroProfissional: { select: { nomeProfissional: true } } } }); assert.equal(resposta[0].nomeTarologo, 'Tarólogo');
        }
    } finally { modulo.prisma = anterior; delete require.cache[caminho]; }
});
