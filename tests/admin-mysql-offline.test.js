'use strict';
process.env.DATABASE_MODE = 'memory';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'FICTICIO_ADMIN_MYSQL_OFFLINE_312_123456789';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const g = require('../src/services/admin-usuarios.service');
const ator = { id: 1, tipo: 'ADMIN' };

// Driver simulado: sem URL, conexao ou acesso MySQL. Somente contrato transacional.
function bancoFake({ falharDepois = false, repetir = false } = {}) {
    let rows = [{ id: 1, tipo: 'ADMIN', ativo: true },
        { id: 2, tipo: 'CLIENTE', nome: 'Cliente', email: 'cliente@example.test', ativo: true, saldoCentavos: 999 },
        { id: 3, tipo: 'TAROLOGO', nome: 'Profissional', email: 'prof@example.test', ativo: true,
            perfilTarologo: { usuarioId: 3, status: 'APROVADO', valorMinutoCentavos: 300, valorConsultaCentavos: 9000 } }];
    const historico = { consultas: [{ id: 7, idCliente: 2 }], movimentos: [{ id: 8, valorCentavos: -300 }], avaliacoes: [{ id: 9, nota: 5 }] };
    let tentativas = 0, escritas = 0;
    return {
        get rows() { return rows; }, historico, get tentativas() { return tentativas; }, get escritas() { return escritas; },
        async $transaction(fn, opcoes) {
            tentativas++; assert.equal(opcoes.isolationLevel, 'Serializable');
            if (repetir && tentativas === 1) throw Object.assign(new Error('conflito simulado'), { code: 'P2034' });
            const copia = structuredClone(rows);
            const corresponde = (u, where) => Object.entries(where).every(([key,value]) => u[key] === value);
            const projetar = (u, select) => u ? Object.fromEntries(Object.keys(select).filter(k => k in u).map(k => [k, structuredClone(u[k])])) : null;
            const atualizar = (where, data, perfil = false) => {
                let count = 0;
                for (const u of copia) {
                    const alvo = perfil ? u.perfilTarologo : u;
                    if (alvo && corresponde(alvo, where)) { Object.assign(alvo, data); count++; escritas++; }
                }
                if (falharDepois) throw new Error('FALHA_SIMULADA_APOS_ESCRITA');
                return { count };
            };
            const tx = { eventoSeguranca: { create: async ({data}) => assert.equal(data.categoria,'ADMIN') }, usuario: { findFirst: async ({ where, select }) => projetar(copia.find(u => corresponde(u, where)), select),
                updateMany: async ({ where, data }) => atualizar(where, data) },
                perfilTarologo: { updateMany: async ({ where, data }) => atualizar(where, data, true) } };
            const retorno = await fn(tx); rows = copia; return retorno;
        }
    };
}
test('Admin MySQL simulado: bloqueio altera somente ativo e preserva finanças/relacionamentos', async () => {
    const banco = bancoFake(), historico = JSON.stringify(banco.historico);
    const r = await g.alterarMySQL(banco, ator, 2, 'CLIENTE', { status: 'BLOQUEADO', statusAnterior: 'ATIVO' });
    assert.equal(r.usuario.ativo, false); assert.equal(banco.rows[1].saldoCentavos, 999);
    assert.equal(JSON.stringify(banco.historico), historico); assert.equal(banco.rows[0].ativo, true);
    await g.alterarMySQL(banco, ator, 2, 'CLIENTE', { status: 'ATIVO', statusAnterior: 'BLOQUEADO' });
    assert.equal(banco.rows[1].ativo, true);
});
test('Admin MySQL simulado: ator inativo/não-admin e alvo de outro papel nunca são alterados', async () => {
    const banco = bancoFake();
    await assert.rejects(g.alterarMySQL(banco, { id: 2, tipo: 'CLIENTE' }, 2, 'CLIENTE', { status: 'BLOQUEADO' }), e => e.status === 403);
    await assert.rejects(g.alterarMySQL(banco, { id: 99, tipo: 'ADMIN' }, 2, 'CLIENTE', { status: 'BLOQUEADO' }), e => e.status === 403);
    await assert.rejects(g.alterarMySQL(banco, ator, 1, 'CLIENTE', { status: 'BLOQUEADO' }), e => e.status === 404);
    await assert.rejects(g.alterarMySQL(banco, ator, 1, 'ADMIN', { status: 'BLOQUEADO' }), e => e.status === 400);
    assert.equal(banco.escritas, 0); assert.equal(banco.rows[0].ativo, true);
    banco.rows[0].ativo = false;
    await assert.rejects(g.alterarMySQL(banco, ator, 2, 'CLIENTE', { status: 'BLOQUEADO' }), e => e.status === 403);
});
test('Admin MySQL simulado: estado divergente falha sem escrita e no-op não altera registro', async () => {
    const banco = bancoFake();
    await assert.rejects(g.alterarMySQL(banco, ator, 2, 'CLIENTE', { status: 'BLOQUEADO', statusAnterior: 'BLOQUEADO' }), e => e.status === 409);
    assert.equal(banco.escritas, 0);
    const r = await g.alterarMySQL(banco, ator, 2, 'CLIENTE', { status: 'ATIVO' });
    assert.equal(r.alterado, false); assert.equal(banco.escritas, 0);
});
test('Admin MySQL simulado: perfil profissional muda sem alterar tarifas ou reativar inativo', async () => {
    const banco = bancoFake();
    await g.alterarMySQL(banco, ator, 3, 'TAROLOGO', { status: 'BLOQUEADO' });
    assert.equal(banco.rows[2].perfilTarologo.status, 'BLOQUEADO');
    assert.equal(banco.rows[2].perfilTarologo.valorMinutoCentavos, 300);
    banco.rows[2].ativo = false;
    await assert.rejects(g.alterarMySQL(banco, ator, 3, 'TAROLOGO', { status: 'APROVADO' }), e => e.status === 409);
    assert.equal(banco.rows[2].ativo, false);
});
test('Admin MySQL simulado: erro após escrita reverte a alteração inteira', async () => {
    const banco = bancoFake({ falharDepois: true }), antes = JSON.stringify(banco.rows);
    await assert.rejects(g.alterarMySQL(banco, ator, 2, 'CLIENTE', { status: 'BLOQUEADO' }), /FALHA_SIMULADA/);
    assert.equal(JSON.stringify(banco.rows), antes);
});
test('Admin MySQL simulado: P2034 usa retry existente e audita uma vez após sucesso', async t => {
    const banco = bancoFake({ repetir: true }), logs = [];
    t.mock.method(console, 'info', msg => logs.push(msg));
    const { criarGestao } = require('../src/controllers/admin-usuarios.controller');
    let resposta;
    await criarGestao('CLIENTE', { banco }).alterar({ usuario: ator, params: { id: '2' }, body: { status: 'BLOQUEADO' } },
        { json: r => { resposta = r; } }, e => { throw e; });
    assert.equal(banco.tentativas, 2); assert.equal(logs.length, 1); assert.equal(resposta.cliente.status, 'BLOQUEADO');
});
test('Admin MySQL simulado: JWT e login rejeitam bloqueados; claims não substituem papel real', async () => {
    const bcrypt = require('bcryptjs'), jwt = require('jsonwebtoken');
    const modulo = require('../src/db/client');
    const anterior = { ...modulo };
    let usuario = {sessoes:require('./fixtures/sessao.cjs').lista(), id: 2, nome: 'Cliente', email: 'cliente@example.test', tipo: 'CLIENTE', ativo: false, senha: bcrypt.hashSync('ficticia-312', 4) };
    modulo.usandoMySQL = true; modulo.prisma = { eventoSeguranca: { create: async ({data}) => assert.equal(data.tipo,'LOGIN_FALHOU') }, usuario: { findUnique: async () => usuario } };
    const authPath = require.resolve('../src/middlewares/auth.middlewares'); delete require.cache[authPath];
    const loginPath = require.resolve('../src/controllers/mysql/auth.controller'); delete require.cache[loginPath];
    try {
        const { verificarToken } = require(authPath), { login } = require(loginPath);
        const token = tipo => jwt.sign({sid:require('./fixtures/sessao.cjs').sid, id: 2, tipo, email: usuario.email }, process.env.JWT_SECRET, {expiresIn:'1h'});
        await assert.rejects(verificarToken(token('CLIENTE')));
        let erro;
        await login({ body: { email: usuario.email, senha: 'ficticia-312' } }, { json() { throw new Error('Login indevido'); } }, e => { erro = e; });
        assert.equal(erro.status, 401);
        usuario.ativo = true; assert.equal((await verificarToken(token('CLIENTE'))).tipo, 'CLIENTE');
        await assert.rejects(verificarToken(token('ADMIN')));
        usuario.tipo = 'TAROLOGO'; usuario.perfilTarologo = { status: 'BLOQUEADO' };
        await assert.rejects(verificarToken(token('TAROLOGO')));
    } finally { Object.assign(modulo, anterior); delete require.cache[authPath]; delete require.cache[loginPath]; }
});

test('Admin MySQL simulado: estatísticas consultam contas ativas e convertem o total finalizado em reais', async t => {
    const modulo = require('../src/db/client');
    const anterior = modulo.prisma;
    const caminho = require.resolve('../src/controllers/mysql/admin.controller');
    let soma = 12575;
    modulo.prisma = {
        usuario: { async count({ where }) {
            assert.deepEqual(where, where.tipo === 'CLIENTE' ? { tipo: 'CLIENTE', ativo: true } :
                { tipo: { in: ['CLIENTE','TAROLOGO'] }, perfilTarologo: { isNot: null }, ativo: true });
            return where.tipo === 'CLIENTE' ? 3 : 2;
        } },
        consulta: { async aggregate(args) {
            assert.deepEqual(args, { where: { status: 'FINALIZADO' }, _sum: { valorCentavos: true } });
            return { _sum: { valorCentavos: soma } };
        } }
    };
    t.after(() => { modulo.prisma = anterior; delete require.cache[caminho]; });
    const { obterEstatisticas } = require(caminho);
    let resposta;
    const res = { json: dados => { resposta = dados; } };
    const next = erro => { throw erro; };
    await obterEstatisticas({}, res, next);
    assert.deepEqual(resposta, { totalClientes: 3, totalTarologos: 2, faturamentoGlobal: 125.75 });
    soma = null;
    await obterEstatisticas({}, res, next);
    assert.deepEqual(resposta, { totalClientes: 3, totalTarologos: 2, faturamentoGlobal: 0 });
});
