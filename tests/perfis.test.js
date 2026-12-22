'use strict';
process.env.NODE_ENV = 'test';
process.env.DATABASE_MODE = 'memory';
process.env.DEMO_MODE = 'true';
process.env.JWT_SECRET = 'FICTICIO_PERFIS_TESTES_SINTETICOS_123456789';
const { test } = require('node:test');
const assert = require('node:assert/strict');

test('Perfis em memória usam uma única credencial e distinguem IDs antigos sobrepostos', async () => {
    const { server, io } = require('../server');
    const { tarologos } = require('../src/controllers/tarologos.controller');
    const { clientes } = require('../src/controllers/cliente.controller');
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const base = 'http://127.0.0.1:' + server.address().port;
    async function api(url, token, body, status = 200, method = body ? 'POST' : 'GET') {
        const res = await fetch(base + url, { method, body: JSON.stringify(body), headers: {
            'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {})
        } });
        assert.equal(res.status, status, url);
        return res.json();
    }
    try {
        const conta = { email: 'cliente.demo@exemplo.test', senha: 'demo12345' };
        const entrar = (perfil, status) => api('/auth/login', null, { ...conta, perfil }, status);
        await entrar('TAROLOGO', 401);
        const c = await entrar('CLIENTE');
        const candidatar = () => api('/auth/candidatura', c.token, {});
        const [a,b] = await Promise.all([candidatar(), candidatar()]);
        assert.equal(a.usuario.id, b.usuario.id);
        assert.notEqual(a.usuario.id, 1);
        assert.equal(tarologos.filter(t => t.clienteId === 1).length, 1);
        assert.equal((await api('/auth/area', a.token, { perfil: 'CLIENTE' })).usuario.id, 1);
        await api('/consultas/minhas', a.token, undefined, 403);
        await api('/clientes/saldo', a.token, undefined, 403);
        assert.equal((await api('/clientes/saldo', c.token)).saldo, 100);
        const agendar = idTarologo => api('/consultas', c.token, { idTarologo,
            dataHora: new Date(Date.now() + 3600000).toISOString(), duracaoMinutos: 10 }, idTarologo === 1 ? 201 : 409);
        await agendar(a.usuario.id);
        await agendar(1);
        await api('/clientes/1', c.token, { senha: conta.senha }, 400, 'PUT');
        const novaSenha = require('node:crypto').randomBytes(16).toString('hex');
        await api('/auth/senha', a.token, { senhaAtual: conta.senha, novaSenha, confirmacao: novaSenha });
        for (const token of [a.token, c.token]) await api('/auth/sessao', token, undefined, 401);
        await entrar('TAROLOGO', 401);
        conta.senha = novaSenha;
        assert.equal((await entrar('TAROLOGO')).usuario.id, a.usuario.id);
        clientes[0].ativo = false;
        for (const token of [a.token, c.token]) await api('/auth/sessao', token, undefined, 401);
        assert.equal((await api('/tarologos/1')).nome, 'Astra Tarot');
    } finally { io.close(); server.closeAllConnections(); server.close(); }
});

test('Atendimento protegido confere o papel na consulta quando a conta possui ambos os perfis', async () => {
    const { criarPrismaAtendimentoFake } = require('./fixtures/atendimento-prisma-fake.cjs');
    const { criarServicoPersistente } = require('../src/services/atendimento/servico-persistente');
    const f = criarPrismaAtendimentoFake();
    const servico = criarServicoPersistente({ prisma: f.prisma, habilitado: true,
        inicioPolitica: new Date(Math.min(f.inicio, Date.now()) - 86400000),
        geracaoProcesso: '11111111-1111-4111-8111-111111111111', agora: () => f.inicio - 1000 });
    f.adulterar(e => { e.usuario[1].tipo = 'CLIENTE'; });
    await f.prisma.$transaction(tx => servico.registrarNovaEmTransacao(tx, f.ler().consulta[0]), { isolationLevel: 'Serializable' });
    const ler = tipo => servico.consultar(7, { tipo, id: 2 });
    await ler('TAROLOGO');
    await assert.rejects(ler('CLIENTE'), e => e.status === 403);
    f.adulterar(e => { e.usuario[1].perfilTarologo.status = 'PENDENTE'; });
    await assert.rejects(ler('TAROLOGO'), e => e.status === 403);
});
