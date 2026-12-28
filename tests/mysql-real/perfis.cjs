'use strict';
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { conectarSocket } = require('../fixtures/socket-realtime.cjs');

module.exports = async function validarPerfis({ db, base, pedir, tc, tb, adm, credenciais, id, outroId }) {
    const entrar = perfil => pedir(null, '/auth/login', { ...credenciais, perfil });
    const pro = await entrar('TAROLOGO');
    const cliente = await entrar('CLIENTE');
    assert.equal(pro.usuario.id, cliente.usuario.id);
    assert.equal(pro.usuario.nome, 'Lua');
    assert.equal(cliente.usuario.nome, 'Cliente');
    const tp = pro.token;
    assert.equal((await pedir(tp, '/auth/area', { perfil: 'CLIENTE' })).usuario.id, id);
    assert.equal((await pedir(tc, '/auth/area', { perfil: 'TAROLOGO' })).usuario.statusProfissional, 'APROVADO');
    const area = (await pedir(tp,'/auth/area',{perfil:'CLIENTE'})).token;
    const atual = async token => (await pedir(token,'/auth/seguranca')).sessoes.find(s=>s.atual).id;
    assert.equal(await atual(tp),await atual(area));
    assert.deepEqual(await pedir(tp, '/consultas/minhas'), []);
    await pedir(tp, '/clientes/saldo', undefined, 403);
    await pedir(tp, '/tarologos/' + id, { valorMinuto: 2, disponivel: true }, 200, 'PUT');
    const busca = await pedir(adm, '/admin/tarologos/paginados?busca=Lua');
    assert.ok(busca.dados.some(t => t.id === id && t.nome === 'Lua'));
    const agendar = { idTarologo: id, dataHora: new Date(Date.now() + 86400000).toISOString(), duracaoMinutos: 10 };
    await pedir(tc, '/consultas', agendar, 409);
    assert.equal((await pedir(tc, '/clientes/saldo')).saldo, 123.45);
    await db.usuario.update({ where: { id: outroId }, data: { saldoCentavos: 5000 } });
    const { consulta } = await pedir(tb, '/consultas', agendar, 201);
    assert.equal((await pedir(tb, '/clientes/saldo')).saldo, 30);
    assert.equal((await pedir(tb, '/consultas/minhas'))[0].nomeTarologo, 'Lua');
    assert.equal((await pedir(tp, '/consultas/minhas'))[0].id, consulta.id);
    await pedir(tc, '/consultas', { ...agendar, idTarologo: 1 }, 409);
    await pedir(tc, '/consultas/' + consulta.id + '/status', { status: 'CANCELADO' }, 403, 'PATCH');
    const mesa = require('../../src/services/mesa-astral/servico-persistente').criarServicoPersistente({
        prisma: db, autenticar: require('../../src/middlewares/auth.middlewares').verificarToken
    });
    await assert.rejects(mesa.obter({ token: tc }, consulta.id), e => e.codigo === 'ACESSO_NEGADO');
    await assert.rejects(mesa.obter({ token: tp }, 1), e => e.codigo === 'ACESSO_NEGADO');
    assert.ok((await mesa.obter({ token: tc }, 1)).mesa);
    await db.consulta.update({ where: { id: consulta.id }, data: { status: 'EM_ANDAMENTO' } });
    const inicial = (await mesa.obter({ token: tp }, consulta.id)).mesa;
    const comando = { idConsulta: consulta.id, operacaoId: randomUUID(), instancia: inicial.instancia,
        revisao: inicial.revisao, acao: 'selecionar', sistema: 'petit-lenormand', metodo: 'linha-tres' };
    const contexto = token => ({ token, salaAutorizada: () => true });
    await assert.rejects(mesa.comandar(contexto(tb), comando), e => e.codigo === 'CONSULTA_INATIVA');
    assert.equal((await mesa.comandar(contexto(tp), comando)).alterou, true);
    const c = await conectarSocket(base, tc), p = await conectarSocket(base, tp), b = await conectarSocket(base, tb);
    try {
        assert.equal((await c.emitir('entrar_sala', consulta.id)).ok, false);
        assert.equal((await p.emitir('entrar_sala', 1)).ok, false);
        assert.equal((await c.emitir('entrar_sala', 1)).ok, true);
        assert.equal((await c.esperar('historico_mensagens'))[0].tipoEmissor, 'CLIENTE');
        assert.equal((await p.emitir('entrar_sala', consulta.id)).ok, true);
        const envio = await p.emitir('enviar_mensagem', { idConsulta: consulta.id, mensagem: 'Mensagem de teste' });
        assert.equal(envio.mensagem.emissor, 'Lua');
        assert.equal((await b.emitir('entrar_sala', consulta.id)).ok, true);
        const [m] = await b.esperar('historico_mensagens');
        assert.equal(m.emissor, 'Lua');
        assert.equal(m.tipoEmissor, 'TAROLOGO');
        const mudar = (grupo, status) => pedir(adm, '/admin/' + grupo + '/' + id + '/status', { status }, 200, 'PATCH');
        await mudar('tarologos', 'BLOQUEADO');
        await pedir(tp, '/auth/sessao', undefined, 401);
        await pedir(tc, '/auth/candidatura', {}, 403);
        await pedir(tc, '/clientes/saldo');
        await mudar('tarologos', 'APROVADO');
        await mudar('clientes', 'BLOQUEADO');
        for (const token of [tc,tp]) await pedir(token, '/auth/sessao', undefined, 401);
        await mudar('clientes', 'ATIVO');
        await pedir(tc, '/clientes/saldo');
        await pedir(tp, '/consultas/minhas');
    } finally { c.fechar(); p.fechar(); b.fechar(); }
    const servico = require('../../src/services/atendimento/servico-persistente').criarServicoPersistente({
        prisma: db, habilitado: true, inicioPolitica: new Date(Date.now() - 86400000)
    });
    const segunda = await pedir(tb, '/consultas', { ...agendar, dataHora: new Date(Date.now() + 172800000).toISOString() }, 201);
    const idConsulta = segunda.consulta.id;
    await db.$transaction(async tx => {
        const c = await tx.consulta.findUnique({ where: { id: idConsulta } });
        await servico.registrarNovaEmTransacao(tx, c);
    });
    await servico.consultar(idConsulta, { id, tipo: 'TAROLOGO' });
    await assert.rejects(servico.consultar(idConsulta, { id, tipo: 'CLIENTE' }), e => e.status === 403);
    console.log('OK atendimento protegido em MySQL isolado');
    console.log('OK carteira, autoria, conflito entre áreas, autoagendamento, salas Socket.IO, Mesa persistente e bloqueios');
};
