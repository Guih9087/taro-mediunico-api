'use strict';
const { test } = require('node:test'), assert = require('node:assert/strict'), jwt = require('jsonwebtoken'), { randomUUID } = require('node:crypto');
const { Server } = require('socket.io'), { createServer } = require('node:http');
const { criarPrismaMesaFake } = require('./fixtures/mesa-astral-prisma-fake.cjs');
const { criarServicoPersistente } = require('../src/services/mesa-astral/servico-persistente');
const { registrarMesaPersistente } = require('../src/services/mesa-astral/socket-persistente');
const { criarOutbox } = require('../src/services/mesa-astral/outbox');
const { conectarSocket } = require('./fixtures/socket-realtime.cjs');
test('Transporte candidato: JWT/Socket.IO reais, Prisma simulado; recuperação, outbox e histórico sem reabrir chat encerrado', async () => {
    const f = criarPrismaMesaFake(), segredo = 'FICTICIO_MESA_DURAVEL_SOCKET_123456789';
    const autenticar = async token => jwt.verify(token, segredo, { algorithms: ['HS256'] });
    let servico = criarServicoPersistente({ prisma: f.prisma, autenticar });
    const server = createServer(), io = new Server(server);
    io.use(async (socket, next) => { try { await autenticar(socket.handshake.auth?.token); socket.token = socket.handshake.auth.token; next(); } catch { next(new Error('JWT inválido')); } });
    io.on('connection', socket => {
        registrarMesaPersistente(socket, { exigirPronto: () => {}, servico: { obter: (...a) => servico.obter(...a), comandar: (...a) => servico.comandar(...a), historico: (...a) => servico.historico(...a) } });
        socket.on('entrar_sala', async (id, ack) => {
            try { const r = await servico.obter({ token: socket.token }, id); if (r.mesa.somenteLeitura) throw new Error('Encerrada'); await socket.join(`consulta_${id}`); ack({ ok: true }); }
            catch { ack({ ok: false }); }
        });
    });
    await new Promise(r => server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${server.address().port}`;
    const tokens = { prof: jwt.sign({ id: 2, tipo: 'TAROLOGO' }, segredo), cliente: jwt.sign({ id: 1, tipo: 'CLIENTE' }, segredo), terceiro: jwt.sign({ id: 3, tipo: 'CLIENTE' }, segredo) };
    const sockets = [], abrir = async token => { const s = await conectarSocket(base, token); sockets.push(s); return s; };
    const pausa = () => new Promise(r => setTimeout(r, 110));
    try {
        await assert.rejects(conectarSocket(base, 'invalido'));
        const prof = await abrir(tokens.prof); let cliente = await abrir(tokens.cliente); const terceiro = await abrir(tokens.terceiro);
        let mesa = (await prof.emitir('mesa_obter', { idConsulta: 7 })).mesa;
        const comando = (acao, extra = {}) => ({ idConsulta: 7, instancia: mesa.instancia, revisao: mesa.revisao, operacaoId: randomUUID(), acao, ...extra });
        assert.equal((await prof.emitir('mesa_comando', comando('selecionar', { sistema: 'petit-lenormand', metodo: 'linha-tres' }))).ok, false);
        for (const s of [prof, cliente]) assert.equal((await s.emitir('entrar_sala', 7)).ok, true);
        assert.equal((await terceiro.emitir('mesa_obter', { idConsulta: 7 })).ok, false);
        assert.equal((await cliente.emitir('mesa_comando', comando('revelar', { posicao: 0 }))).ok, false);
        for (const [acao, extra] of [['selecionar', { sistema: 'petit-lenormand', metodo: 'linha-tres' }], ['embaralhar', {}], ['distribuir', {}], ['revelar', { posicao: 0 }]]) {
            await pausa(); const r = await prof.emitir('mesa_comando', comando(acao, extra)); assert.equal(r.ok, true, r.mensagem); mesa = r.mesa;
        }
        assert.equal(cliente.recebidos.some(e => e.nome === 'mesa_atualizada'), false, 'Comando não faz broadcast antes do worker');
        const outbox = criarOutbox({ prisma: f.prisma, publicar: (sala, evento, payload) => { io.to(sala).emit(evento, payload); } });
        await outbox.processar();
        const e = await cliente.esperar('mesa_atualizada', e => e.revisao === 4); assert.deepEqual(e, mesa);
        assert.equal(e.cartas.filter(c => c.carta).length, 1);
        assert.equal(terceiro.recebidos.some(e => e.nome === 'mesa_atualizada'), false);
        cliente.fechar(); servico = criarServicoPersistente({ prisma: f.prisma, autenticar }); cliente = await abrir(tokens.cliente);
        assert.deepEqual((await cliente.emitir('mesa_obter', { idConsulta: 7 })).mesa, mesa);
        f.adulterar(s => { s.consulta[0].status = 'FINALIZADO'; });
        await f.prisma.$transaction(tx => servico.registrarEncerramentoEmTransacao(tx, 7), { isolationLevel: 'Serializable' });
        io.in('consulta_7').socketsLeave('consulta_7');
        assert.equal((await cliente.emitir('entrar_sala', 7)).ok, false);
        const historico = await cliente.emitir('mesa_historico_obter', { idConsulta: 7 });
        assert.equal(historico.ok, true); assert.equal(historico.tiragens[0].somenteLeitura, true);
        assert.equal(historico.tiragens[0].fase, 'ENCERRADA'); assert.equal(historico.tiragens[0].cartas.filter(c => c.carta).length, 1);
        assert.equal((await terceiro.emitir('mesa_historico_obter', { idConsulta: 7 })).ok, false);
        await pausa(); assert.equal((await prof.emitir('mesa_comando', comando('revelar', { posicao: 1 }))).ok, false);
    } finally { sockets.forEach(s => s.fechar()); await new Promise(r => io.close(r)); }
});
