'use strict';
process.env.DATABASE_MODE = 'memory';
process.env.NODE_ENV = 'test';
process.env.DEMO_MODE = 'true';
process.env.JWT_SECRET = 'FICTICIO_EXCLUSIVO_TESTE_ADMIN_312_123456789';
process.env.DEMO_ADMIN_EMAIL = 'admin.gestao@example.test';
process.env.DEMO_ADMIN_PASSWORD = 'Ficticio-admin-312';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const gestao = require('../src/services/admin-usuarios.service');

for (const query of [{ pagina: '0' }, { pagina: '1.1' }, { pagina: '10001' }, { limite: '51' }, { limite: '-1' },
    { status: ['ATIVO', 'BLOQUEADO'] }, { busca: ['a', 'b'] }, { busca: '\0' }, { busca: 'a'.repeat(255) }, { ordenar: 'senha' }]) {
    test('Admin: filtro inválido é rejeitado: ' + JSON.stringify(query).slice(0, 65), () => {
        assert.throws(() => gestao.filtros(query, 'CLIENTE'), e => e.status === 400);
    });
}
test('Admin: busca por nome/e-mail/ID, acentos, status e páginas não expõem dados privados', () => {
    const lista = [{ id: 1, nome: 'Ágata', email: 'agata@example.test', senha: 'NAO_EXIBIR', saldo: 500 },
        { id: 2, nome: 'Bruno', email: 'bruno@example.test', ativo: false }, { id: 3, nome: 'Agata Nova', email: 'nova@example.test' }];
    const listar = query => gestao.listarMemoria(lista, 'CLIENTE', gestao.filtros(query, 'CLIENTE'));
    const p = listar({ busca: 'agata', limite: '1', pagina: '2' });
    assert.equal(p.total, 2); assert.equal(p.totalPaginas, 2); assert.equal(p.dados[0].id, 3);
    assert.equal(listar({ busca: 'BRUNO@' }).dados[0].id, 2);
    assert.equal(listar({ busca: '01' }).dados[0].id, 1);
    assert.equal(listar({ status: 'ATIVO' }).total, 2);
    assert.equal(listar({ status: 'BLOQUEADO' }).total, 1);
    assert.equal(listar({ pagina: '100' }).dados.length, 0);
    assert.equal(listar({ busca: '%' }).total, 0);
    for (const u of listar({}).dados) { assert.equal(u.senha, undefined); assert.equal(u.saldo, undefined); }
    const antes = JSON.stringify(lista);
    const repetida = gestao.alterarMemoria(lista, { id: 1, tipo: 'ADMIN' }, 3, 'CLIENTE', { status: 'ATIVO' });
    assert.equal(repetida.alterado, false); assert.equal(JSON.stringify(lista), antes);
    const profs = [{ id: 1, nome: 'P', email: 'p@example.test', status: 'APROVADO' }, { id: 2, nome: 'I', email: 'i@example.test', ativo: false, status: 'APROVADO' }];
    assert.equal(gestao.listarMemoria(profs, 'TAROLOGO', gestao.filtros({ status: 'INATIVO' }, 'TAROLOGO')).dados[0].id, 2);
    assert.equal(gestao.listarMemoria(profs, 'TAROLOGO', gestao.filtros({ status: 'APROVADO' }, 'TAROLOGO')).total, 1);
});
test('Admin MySQL simulado: paginação usa snapshot, seleção mínima, filtro tipado e escape de LIKE', async () => {
    const f = gestao.filtros({ busca: 'a%_\\', status: 'BLOQUEADO', pagina: '2', limite: '25' }, 'CLIENTE');
    let argumentos, contagem, opcoes;
    const banco = { $transaction: async (fn, options) => { opcoes = options; return fn({ usuario: {
        count: async args => { contagem = args; return 26; },
        findMany: async args => { argumentos = args; return [{ id: 26, nome: 'A', email: 'a@example.test', ativo: false }]; }
    } }); } };
    const p = await gestao.listarMySQL(banco, 'CLIENTE', f);
    assert.equal(opcoes.isolationLevel, 'RepeatableRead'); assert.equal(p.total, 26);
    assert.equal(argumentos.skip, 25); assert.equal(argumentos.take, 25);
    assert.deepEqual(contagem.where, argumentos.where);
    assert.equal(argumentos.where.tipo, 'CLIENTE'); assert.equal(argumentos.where.ativo, false);
    assert.equal(argumentos.where.OR[0].nome.contains, 'a\\%\\_\\\\');
    assert.equal(argumentos.select.senha, undefined); assert.equal(argumentos.select.saldoCentavos, undefined);
    assert.deepEqual(gestao.whereUsuarios('TAROLOGO', gestao.filtros({ status: 'BLOQUEADO', busca: '23' }, 'TAROLOGO')),
        { tipo: { in: ['CLIENTE','TAROLOGO'] }, ativo: true, perfilTarologo: { is: { status: 'BLOQUEADO' } }, OR: [{ nome: { contains: '23' } }, { email: { contains: '23' } }, { cadastroProfissional: { estado: { notIn: ['CORRECAO', 'RASCUNHO'] }, nomeProfissional: { contains: '23' } } }, { id: 23 }] });
});
test('Admin: revogação desconecta apenas sockets do perfil e ID bloqueados', () => {
    const { registrarSessao, revogarSessoes } = require('../src/services/sessoes.service');
    const socket = tipo => Object.assign(new EventEmitter(), { usuario: { tipo, id: 789 }, desconectado: false,
        disconnect() { this.desconectado = true; this.emit('disconnect'); } });
    const a = socket('CLIENTE'), b = socket('CLIENTE'), c = socket('TAROLOGO');
    [a,b,c].forEach(registrarSessao); revogarSessoes('CLIENTE', 789);
    assert.ok(a.desconectado && b.desconectado); assert.equal(c.desconectado, false);
    c.emit('disconnect'); revogarSessoes('TAROLOGO', 789); assert.equal(c.desconectado, false);
});
test('Admin: auditoria registra somente IDs/estados, sem dados pessoais e sem duplicar no-op', t => {
    const registros = []; t.mock.method(console, 'info', texto => registros.push(JSON.parse(texto)));
    const { registrarAcao } = require('../src/services/auditoria-admin.service');
    const ator = { id: 1, tipo: 'ADMIN', email: 'NAO_EXIBIR' };
    registrarAcao(ator, 2, 'CLIENTE', { alterado: true, anterior: 'ATIVO', atual: 'BLOQUEADO', senha: 'NAO_EXIBIR' });
    registrarAcao(ator, 2, 'CLIENTE', { alterado: false, anterior: 'BLOQUEADO', atual: 'BLOQUEADO' });
    assert.equal(registros.length, 1); assert.equal(registros[0].alvoId, 2);
    assert.equal(JSON.stringify(registros).includes('NAO_EXIBIR'), false);
});

test('Admin HTTP memory: permissões, busca, bloqueio, sessões e preservação de histórico', async t => {
    const { server, io } = require('../server');
    const { clientes } = require('../src/controllers/cliente.controller');
    const { tarologos } = require('../src/controllers/tarologos.controller');
    const { consultas } = require('../src/controllers/consultas.controller');
    const { avaliacoes } = require('../src/controllers/avaliacoes.controller');
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const base = 'http://127.0.0.1:' + server.address().port;
    const api = async (path, token, body, method = body ? 'PATCH' : 'GET') => {
        const r = await fetch(base + path, { method, headers: { ...(token ? { authorization: 'Bearer ' + token } : {}),
            ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
        return { status: r.status, body: await r.json() };
    };
    const login = (email, senha) => api('/auth/login', null, { email, senha }, 'POST');
    try {
        const ta = (await login(process.env.DEMO_ADMIN_EMAIL, process.env.DEMO_ADMIN_PASSWORD)).body.token;
        const tc = (await login('cliente.demo@exemplo.test', 'demo12345')).body.token;
        const tt = (await login('astra@taro.com', 'demo12345')).body.token;
        await t.test('Somente administrador pode listar e alterar; rota de administradores não existe', async () => {
            for (const path of ['/admin/clientes', '/admin/tarologos/paginados', '/admin/estatisticas']) {
                assert.equal((await api(path)).status, 401);
                assert.equal((await api(path, tc)).status, 403); assert.equal((await api(path, tt)).status, 403);
            }
            assert.equal((await api('/admin/clientes/1/status', tc, { status: 'BLOQUEADO' })).status, 403);
            assert.equal((await api('/admin/admins/1/status', ta, { status: 'BLOQUEADO' })).status, 404);
            assert.equal((await api('/admin/clientes/2147483647/status', ta, { status: 'BLOQUEADO' })).status, 404);
        });
        await t.test('Busca, página e contrato legado', async () => {
            const p = await api('/admin/clientes?busca=demo&limite=1&pagina=2', ta);
            assert.equal(p.body.total, 2); assert.equal(p.body.dados[0].id, 2);
            assert.equal((await api('/admin/tarologos/paginados?status=PENDENTE', ta)).body.total, 1);
            assert.ok(Array.isArray((await api('/admin/tarologos', ta)).body));
            assert.equal((await api('/admin/clientes?pagina=1&pagina=2', ta)).status, 400);
            assert.equal((await api('/admin/clientes/1/status', ta, { status: 'BLOQUEADO', tipo: 'ADMIN' })).status, 400);
        });
        await t.test('Bloqueio preserva saldo, consulta ativa e avaliação; JWT anterior é recusado', async () => {
            consultas.push({ id: 900, idCliente: 1, idTarologo: 1, status: 'AGENDADO', valorTotal: 30 });
            avaliacoes.push({ id: 901, idCliente: 1, idTarologo: 1, idConsulta: 899, nota: 5 });
            const historico = JSON.stringify({ consultas, avaliacoes }), saldo = clientes[0].saldo;
            assert.equal((await api('/admin/clientes/1/status', ta, { status: 'BLOQUEADO', statusAnterior: 'ATIVO' })).status, 200);
            assert.equal((await login('cliente.demo@exemplo.test', 'demo12345')).status, 401);
            assert.equal((await api('/clientes/saldo', tc)).status, 401);
            assert.equal((await api('/consultas', tc, {}, 'POST')).status, 401);
            assert.equal((await api('/avaliacoes', tc, {}, 'POST')).status, 401);
            assert.equal((await api('/clientes/1', tc, { nome: 'Nao alterar' }, 'PUT')).status, 401);
            await assert.rejects(require('../src/middlewares/auth.middlewares').verificarToken(tc));
            assert.equal(clientes[0].saldo, saldo); assert.equal(JSON.stringify({ consultas, avaliacoes }), historico);
            assert.equal((await api('/admin/clientes?status=BLOQUEADO', ta)).body.total, 1);
        });
        await t.test('Estado desatualizado recebe conflito, desbloqueio restaura acesso', async () => {
            assert.equal((await api('/admin/clientes/1/status', ta, { status: 'ATIVO', statusAnterior: 'ATIVO' })).status, 409);
            assert.equal(clientes[0].ativo, false);
            assert.equal((await api('/admin/clientes/1/status', ta, { status: 'ATIVO', statusAnterior: 'BLOQUEADO' })).status, 200);
            assert.equal((await login('cliente.demo@exemplo.test', 'demo12345')).status, 200);
            assert.equal((await api('/clientes/saldo', tc)).status, 200);
        });
        await t.test('Bloqueio de tarólogo revoga sessão anterior e aprovação mantém contrato', async () => {
            assert.equal((await api('/admin/tarologos/1/status', ta, { status: 'BLOQUEADO', statusAnterior: 'APROVADO' })).status, 200);
            assert.equal((await api('/tarologos/meu-perfil', tt)).status, 401);
            assert.equal((await login('astra@taro.com', 'demo12345')).status, 401);
            const r = await api('/admin/tarologos/1/status', ta, { status: 'APROVADO', statusAnterior: 'BLOQUEADO' });
            assert.equal(r.body.tarologo.valorMinuto, 3); assert.equal(r.body.tarologo.senha, undefined);
            assert.equal((await api('/tarologos/meu-perfil', tt)).status, 200);
            assert.equal(tarologos.length, 2);
        });
        await t.test('Desativação legada memory é lógica, sem apagar usuário nem histórico', async () => {
            const novo = (await api('/clientes', null, { celular: '(11) 90000-0001', nome: 'Sem saldo', email: 'sem.saldo@example.test', senha: 'senha-ficticia' }, 'POST')).body.cliente;
            const quantidade = clientes.length;
            assert.equal((await api('/clientes/1', ta, null, 'DELETE')).status, 409);
            assert.equal((await api('/clientes/' + novo.id, ta, null, 'DELETE')).status, 200);
            assert.equal(clientes.length, quantidade); assert.equal(clientes.find(c => c.id === novo.id).ativo, false);
            assert.equal((await login('sem.saldo@example.test', 'senha-ficticia')).status, 401);
            assert.equal(consultas[0].id, 900); assert.equal(avaliacoes[0].id, 901);
        });
        await t.test('Tarólogo desativado permanece no histórico e não pode receber agendamento ou reativação incidental', async () => {
            const novo = (await api('/tarologos', null, { celular: '(11) 90000-0001', nome: 'Perfil desativado', email: 'inativo@example.test', senha: 'senha-ficticia' }, 'POST')).body.tarologo;
            assert.equal((await api('/admin/tarologos/' + novo.id + '/status', ta, { status: 'APROVADO' })).status, 409);
            const quantidade = tarologos.length;
            assert.equal((await api('/admin/tarologos/' + novo.id, ta, null, 'DELETE')).status, 200);
            assert.equal(tarologos.length, quantidade);
            assert.equal((await api('/admin/tarologos/paginados?status=INATIVO', ta)).body.total, 1);
            assert.equal((await api('/admin/tarologos/' + novo.id + '/status', ta, { status: 'APROVADO' })).status, 409);
            assert.equal((await api('/tarologos/' + novo.id)).status, 404);
            assert.equal((await api('/consultas', tc, { idTarologo: novo.id, dataHora: new Date(Date.now() + 3600000).toISOString(), duracaoMinutos: 10 }, 'POST')).status, 404);
        });
        await t.test('Estatísticas retornam apenas agregados de contas ativas e consultas finalizadas', async () => {
            assert.deepEqual(await api('/admin/estatisticas', ta), {
                status: 200, body: { totalClientes: 2, totalTarologos: 2, faturamentoGlobal: 0 }
            });
            consultas.push(
                { status: 'FINALIZADO', valorTotal: 15.25 },
                { status: 'FINALIZADO', valorTotal: 10.5 },
                { status: 'CANCELADO', valorTotal: 70 },
                { status: 'EM_ANDAMENTO', valorTotal: 90 }
            );
            const esperado = { totalClientes: 2, totalTarologos: 2, faturamentoGlobal: 25.75 };
            assert.deepEqual(await api('/admin/estatisticas', ta), { status: 200, body: esperado });
            const { body: { estatisticas } } = await api('/admin/dashboard', ta);
            assert.equal(estatisticas.clientes, esperado.totalClientes);
            assert.equal(estatisticas.tarologos, esperado.totalTarologos);
            assert.equal(estatisticas.valorConsultasFinalizadas, esperado.faturamentoGlobal);
        });
    } finally { await new Promise(r => io.close(r)); }
});
