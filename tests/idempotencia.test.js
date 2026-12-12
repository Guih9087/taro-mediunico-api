'use strict';
process.env.DATABASE_MODE = 'memory';
process.env.NODE_ENV = 'test';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { agendar } = require('../src/services/agendamento.service');
const { chaveDaRequisicao, identificarOperacao } = require('../src/services/idempotencia.service');
const { dadosAgendamento } = require('../src/utils/agendamento');
const { criarPrismaFake } = require('./fixtures/prisma-agendamento-fake.cjs');
const pedido = (extra = {}) => ({ idTarologo: 2, dataHora: new Date(Date.now() + 86400000).toISOString(), duracaoMinutos: 30, ...extra });

test('Agendamento sem header conserva resposta pública e conflito legado sem usar tabela idempotente', async () => {
    const db = criarPrismaFake(); const body = pedido();
    const resultado = await agendar(db, 1, body);
    assert.equal(resultado.statusHttp, 201);
    assert.deepEqual(Object.keys(resultado.resposta).sort(), ['consulta', 'mensagem', 'saldoRestante']);
    assert.deepEqual(Object.keys(resultado.resposta.consulta).sort(), ['criadoEm', 'dataHora', 'duracaoMinutos', 'id', 'idCliente', 'idTarologo', 'status', 'valorTotal']);
    assert.equal(resultado.resposta.consulta.valorTotal, 90);
    assert.equal(resultado.resposta.saldoRestante, 910);
    assert.equal(db.estado.consultas[0].valorMinutoCentavosAplicado, 300);
    assert.equal(db.estado.movimentos[0].valorCentavos, -9000);
    assert.equal(db.estado.operacoes.length, 0);
    await assert.rejects(agendar(db, 1, body), { status: 409 });
    assert.equal(db.estado.movimentos.length, 1);
    assert.ok(db.controle.transacoes.every(t => t.isolationLevel === 'Serializable'));
});

test('Mesma chave e payload equivalente recuperam JSON original após tarifa, saldo e prazo mudarem', async () => {
    const db = criarPrismaFake(); const body = pedido({ duracaoMinutos: undefined });
    const primeiro = await agendar(db, 1, body, 'operacao-1');
    db.estado.usuarios[0].saldoCentavos = 5;
    db.estado.usuarios[1].perfilTarologo.disponivel = false;
    db.estado.usuarios[1].perfilTarologo.valorMinutoCentavos = 99999;
    const agoraOriginal = Date.now;
    try {
        Date.now = () => new Date(body.dataHora).getTime() + 1;
        const repetido = await agendar(db, 1, { ...body, idTarologo: '2', duracaoMinutos: '30', dataHora: new Date(body.dataHora).toISOString().replace('Z', '+00:00') }, 'operacao-1');
        assert.deepEqual(repetido, primeiro);
    } finally { Date.now = agoraOriginal; }
    assert.equal(db.estado.consultas.length, 1);
    assert.equal(db.estado.movimentos.length, 1);
    assert.equal(db.estado.operacoes[0].estado, 'CONCLUIDA');
    assert.deepEqual(Object.keys(db.estado.operacoes[0]).sort(), ['chaveHash', 'escopo', 'estado', 'id', 'idConsulta', 'idUsuario', 'payloadHash', 'resposta', 'statusHttp']);
    assert.match(db.estado.operacoes[0].chaveHash, /^[a-f0-9]{64}$/);
    assert.ok(!JSON.stringify(db.estado.operacoes).includes('operacao-1'));
});

test('Mesma chave com payload diferente é 409 e não cobra novamente', async () => {
    const db = criarPrismaFake(); const body = pedido();
    await agendar(db, 1, body, 'fixa');
    await assert.rejects(agendar(db, 1, { ...body, duracaoMinutos: 40 }, 'fixa'), { status: 409 });
    assert.equal(db.estado.movimentos.length, 1);
    assert.equal(db.estado.usuarios[0].saldoCentavos, 91000);
});

test('A mesma chave em usuários diferentes cria operações independentes', async () => {
    const db = criarPrismaFake(); const body = pedido();
    await agendar(db, 1, body, 'compartilhada');
    await agendar(db, 3, { ...body, dataHora: new Date(new Date(body.dataHora).getTime() + 3600000).toISOString() }, 'compartilhada');
    assert.equal(db.estado.operacoes.length, 2);
    assert.deepEqual(db.estado.operacoes.map(o => o.idUsuario), [1, 3]);
    assert.equal(db.estado.movimentos.length, 2);
});

test('Identidade distingue usuários, caixa da chave e payloads UTC equivalentes', () => {
    const a = dadosAgendamento({ idTarologo: 2, dataHora: '2030-01-01T10:00:00-03:00' });
    const b = dadosAgendamento({ idTarologo: '2', dataHora: '2030-01-01T13:00:00.000Z', duracaoMinutos: '30' });
    assert.deepEqual(identificarOperacao(1, 'ABC', a), identificarOperacao(1, 'ABC', b));
    assert.notDeepEqual(identificarOperacao(1, 'ABC', a), identificarOperacao(3, 'ABC', a));
    assert.notEqual(identificarOperacao(1, 'ABC', a).chaveHash, identificarOperacao(1, 'abc', a).chaveHash);
});

test('Header inválido/duplicado é rejeitado antes de abrir transação', async () => {
    const db = criarPrismaFake();
    for (const chave of ['', ' ', 'a b', 'á', 'a'.repeat(192), ['x', 'y'], null, 'linha\n']) {
        await assert.rejects(agendar(db, 1, pedido(), chave), { status: 400 });
    }
    assert.equal(db.controle.transacoes.length, 0);
    assert.throws(() => chaveDaRequisicao({ rawHeaders: ['Idempotency-Key', 'a', 'idempotency-key', 'b'] }), { status: 400 });
    assert.equal(chaveDaRequisicao({ headers: {} }), undefined);
    assert.ok(identificarOperacao(1, 'x'.repeat(191), dadosAgendamento(pedido())));
});

test('Simulação: dez chamadas simultâneas da mesma operação produzem uma cobrança', async () => {
    const db = criarPrismaFake(); const body = pedido();
    const respostas = await Promise.all(Array.from({ length: 10 }, () => agendar(db, 1, body, 'concorrente')));
    for (const r of respostas) assert.deepEqual(r, respostas[0]);
    assert.equal(db.estado.movimentos.length, 1);
    assert.equal(db.estado.consultas.length, 1);
    assert.equal(db.estado.operacoes.length, 1);
});

test('Simulação: P2002 na reserva concorrente é recuperado fora da transação abortada', async () => {
    const db = criarPrismaFake(); const body = pedido();
    const original = await agendar(db, 1, body, 'disputa');
    db.controle.ocultarOperacao = true; // simula leitura anterior ao commit vencedor
    assert.deepEqual(await agendar(db, 1, body, 'disputa'), original);
    assert.equal(db.estado.movimentos.length, 1);
});

test('Simulação: resposta de commit perdida recupera operação concluída sem cobrar de novo', async () => {
    const db = criarPrismaFake(); db.controle.perderRespostaCommit = true;
    const resultado = await agendar(db, 1, pedido(), 'commit');
    assert.equal(resultado.statusHttp, 201);
    assert.equal(db.estado.movimentos.length, 1);
    assert.equal(db.controle.transacoes.length, 2);
});

test('Simulação: P2034 repete com a mesma identidade e confirmação única', async () => {
    const db = criarPrismaFake(); db.controle.p2034 = 2;
    await agendar(db, 1, pedido(), 'retry');
    assert.equal(db.estado.movimentos.length, 1);
    assert.equal(db.controle.transacoes.length, 3);
});

test('Falhas desconhecidas em cada gravação revertem registros sem classificação artificial', async () => {
    for (const ponto of ['reserva', 'saldo', 'consulta', 'movimento', 'resultado']) {
        const db = criarPrismaFake(); const body = pedido(); db.controle.falharEm = ponto;
        await assert.rejects(agendar(db, 1, body, 'rollback'), e => e.message === 'falha ficticia privada' && e.status === undefined);
        assert.equal(db.estado.usuarios[0].saldoCentavos, 100000, ponto);
        for (const registros of ['consultas', 'movimentos', 'operacoes']) assert.equal(db.estado[registros].length, 0, ponto);
        await agendar(db, 1, body, 'rollback');
        assert.equal(db.estado.movimentos.length, 1, ponto);
    }
});

test('Reserva pendente persistida ou resultado inconsistente falham sem nova cobrança', async () => {
    const db = criarPrismaFake(); const body = pedido();
    const identidade = identificarOperacao(1, 'pendente', dadosAgendamento(body));
    db.estado.operacoes.push({ id: 1, ...identidade, estado: 'PROCESSANDO' });
    await assert.rejects(agendar(db, 1, body, 'pendente'), { status: 409 });
    db.estado.operacoes[0].estado = 'CONCLUIDA';
    await assert.rejects(agendar(db, 1, body, 'pendente'), { status: 409 });
    assert.equal(db.estado.movimentos.length, 0);
});

test('Falha de recuperação retorna 503 sem expor erro privado', async () => {
    const db = criarPrismaFake(); db.controle.indisponivel = true;
    await assert.rejects(agendar(db, 1, pedido(), 'offline'), e => e.status === 503 && !e.message.includes('ficticio'));
});

test('Controller MySQL mantém status e corpo na primeira resposta e no replay', async () => {
    const { criarAgendamentoController } = require('../src/controllers/mysql/consultas.controller');
    const db = criarPrismaFake(); const controller = criarAgendamentoController(db);
    const req = { usuario: { id: 1 }, body: pedido(), headers: { 'idempotency-key': 'controller' } };
    const respostas = [];
    for (let i = 0; i < 2; i++) {
        const res = { status(code) { this.code = code; return this; }, json(body) { respostas.push({ code: this.code, body }); } };
        await controller(req, res, erro => { throw erro; });
    }
    assert.equal(respostas[0].code, 201);
    assert.deepEqual(respostas[1], respostas[0]);
    assert.equal(db.estado.movimentos.length, 1);
});
