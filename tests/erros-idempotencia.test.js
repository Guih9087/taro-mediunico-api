'use strict';
process.env.DATABASE_MODE = 'memory';
process.env.NODE_ENV = 'test';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { criarAgendamentoController } = require('../src/controllers/mysql/consultas.controller');
const { agendar } = require('../src/services/agendamento.service');
const { excecaoBanco } = require('../src/db/helpers');
const erroMiddleware = require('../src/middlewares/erro.middleware');
const { criarPrismaFake } = require('./fixtures/prisma-agendamento-fake.cjs');
const pedido = () => ({ idTarologo: 2, dataHora: new Date(Date.now() + 86400000).toISOString(), duracaoMinutos: 30 });
const falha = (code, target) => Object.assign(new Error('detalhe_interno_ficticio'), { code, ...(target ? { meta: { target } } : {}) });

test('CHECK nativo MySQL 3819 do Prisma 6.19.3 recebe 409 sem expor mensagem privada', () => {
    const e = Object.assign(new Error('ConnectorError: Server(MysqlError { code: 3819, message: "Check constraint \'Usuario_saldo_intervalo_chk\' is violated.", state: "HY000" })'),
        { name: 'PrismaClientUnknownRequestError', clientVersion: '6.19.3' });
    const r = excecaoBanco(e);
    assert.equal(r.status, 409); assert.equal(r.message, 'Operação viola uma regra de integridade.');
    assert.notEqual(r, e);
    for (const alteracao of [{ name: 'Error' }, { clientVersion: 'outra' }, { message: 'Usuario digitou 3819' },
        { message: 'Server(MysqlError { code: 1452, message: "Check constraint \'x\' is violated." })' }]) {
        const outro = Object.assign(new Error(e.message), e, alteracao);
        assert.equal(excecaoBanco(outro), outro);
    }
    assert.equal(excecaoBanco({ code: 'P2010', meta: { code: '3819' } }).status, 409);
});

async function requisicao(db, chave, body = pedido()) {
    let resposta;
    const res = { status(status) { this.codigo = status; return this; }, json(json) { resposta = { status: this.codigo, json }; } };
    await criarAgendamentoController(db)({ usuario: { id: 1 }, body, headers: chave === undefined ? {} : { 'idempotency-key': chave } }, res,
        erro => erroMiddleware(erro, {}, res, () => { throw new Error('next inesperado'); }));
    return resposta;
}

for (const chave of [undefined, 'com-cabecalho']) {
    test(`P2004 ${chave ? 'com' : 'sem'} cabeçalho retorna 409 e reverte todo o agendamento`, async () => {
        const db = criarPrismaFake(); const body = pedido();
        db.controle.falharEm = 'movimento'; db.controle.erroInjetado = falha('P2004');
        const r = await requisicao(db, chave, body);
        assert.equal(r.status, 409);
        assert.equal(r.json.mensagem, 'Operação viola uma regra de integridade.');
        assert.ok(!JSON.stringify(r).includes('detalhe_interno'));
        assert.equal(db.controle.transacoes.length, 1, 'erro permanente não entra em recuperação/retry');
        assert.equal(db.estado.usuarios[0].saldoCentavos, 100000);
        for (const p of ['consultas', 'movimentos', 'operacoes']) assert.equal(db.estado[p].length, 0);
        assert.equal((await requisicao(db, chave, body)).status, 201);
        assert.equal(db.estado.movimentos.length, 1);
        assert.equal(db.estado.operacoes.length, chave ? 1 : 0);
    });
}

test('Erros permanentes de limite/registro mantêm classificação com e sem chave', async () => {
    for (const [code, status] of [['P2000', 400], ['P2020', 400], ['P2025', 404]]) {
        for (const chave of [undefined, 'permanente']) {
            const db = criarPrismaFake(); db.controle.falharEm = 'movimento'; db.controle.erroInjetado = falha(code);
            const r = await requisicao(db, chave);
            assert.equal(r.status, status, code);
            assert.equal(db.controle.transacoes.length, 1);
            assert.equal(db.estado.usuarios[0].saldoCentavos, 100000);
            assert.equal(db.estado.movimentos.length, 0);
        }
    }
});

test('P2002 de movimento ou PK da reserva é unique permanente, sem recuperação de disputa', async () => {
    for (const [ponto, target] of [['movimento', 'MovimentoCarteira_chaveIdempotencia_key'], ['reserva', 'PRIMARY']]) {
        const db = criarPrismaFake(); db.controle.falharEm = ponto; db.controle.erroInjetado = falha('P2002', target);
        const r = await requisicao(db, 'unique');
        assert.equal(r.status, 409);
        assert.match(r.json.mensagem, /Registro já existente/);
        assert.equal(db.controle.transacoes.length, 1);
        assert.equal(db.estado.movimentos.length, 0);
        assert.equal(db.estado.operacoes.length, 0);
    }
});

test('P2002 com nome do índice ou campos da reserva recupera a operação vencedora', async () => {
    for (const target of ['OperacaoIdempotente_usuario_escopo_chave_key', ['idUsuario', 'escopo', 'chaveHash']]) {
        const db = criarPrismaFake(); const body = pedido();
        const primeiro = await requisicao(db, 'disputa-realista', body);
        db.controle.ocultarOperacao = true;
        const transacao = db.$transaction.bind(db);
        db.$transaction = (fn, opcoes) => transacao(tx => fn({ ...tx, operacaoIdempotente: {
            ...tx.operacaoIdempotente,
            create: async args => {
                try { return await tx.operacaoIdempotente.create(args); }
                catch (erro) { erro.meta = { target }; throw erro; }
            }
        } }), opcoes);
        assert.deepEqual(await requisicao(db, 'disputa-realista', body), primeiro);
        assert.equal(db.estado.movimentos.length, 1);
        assert.equal(db.estado.operacoes.length, 1);
    }
});

test('P2002 na reserva sem vencedor confirmado retorna conflito e não repete a cobrança', async () => {
    const db = criarPrismaFake(); db.controle.falharEm = 'reserva';
    db.controle.erroInjetado = falha('P2002', 'OperacaoIdempotente_usuario_escopo_chave_key');
    const r = await requisicao(db, 'sem-vencedor');
    assert.equal(r.status, 409);
    assert.match(r.json.mensagem, /reserva/);
    assert.equal(db.controle.transacoes.length, 2);
    assert.equal(db.estado.movimentos.length, 0);
    assert.equal(db.estado.operacoes.length, 0);
});

test('P2034 esgotado retorna conflito centralizado após quatro tentativas, sem nova cobrança', async () => {
    for (const chave of [undefined, 'deadlock']) {
        const db = criarPrismaFake(); db.controle.p2034 = 4;
        const r = await requisicao(db, chave);
        assert.equal(r.status, 409);
        assert.match(r.json.mensagem, /Conflito de escrita/);
        assert.equal(db.controle.transacoes.length, 4);
        assert.equal(db.estado.movimentos.length, 0);
        assert.equal(db.estado.operacoes.length, 0);
    }
});

test('Falha desconhecida antes do commit é preservada internamente e exposta apenas como 500 genérico', async t => {
    const logs = [];
    t.mock.method(console, 'error', (...args) => logs.push(args));
    const db = criarPrismaFake(); const erro = new TypeError('detalhe_interno_ficticio');
    db.controle.falharEm = 'movimento'; db.controle.erroInjetado = erro;
    await assert.rejects(agendar(db, 1, pedido(), 'desconhecida'), e => e === erro);
    assert.equal(excecaoBanco(erro), erro);
    db.controle.falharEm = 'movimento';
    const r = await requisicao(db, 'desconhecida');
    assert.equal(r.status, 500);
    assert.equal(r.json.mensagem, 'Erro interno no servidor.');
    assert.ok(!JSON.stringify([logs, r]).includes('detalhe_interno_ficticio'));
    assert.equal(db.estado.movimentos.length, 0);
});

test('Erros de configuração, schema e API transacional não viram indisponibilidade transitória', async t => {
    t.mock.method(console, 'error', () => {});
    for (const code of ['P1000', 'P2021', 'P2028', 'P2999']) {
        const db = criarPrismaFake(); db.controle.falharEm = 'movimento'; db.controle.erroInjetado = falha(code);
        const r = await requisicao(db, 'erro-definitivo');
        assert.equal(r.status, 500, code);
        assert.equal(r.json.mensagem, 'Erro interno no servidor.');
        assert.equal(db.controle.transacoes.length, 1);
        assert.equal(db.estado.movimentos.length, 0);
    }
});

test('Indisponibilidade de inicialização usa errorCode sem expor detalhes do Prisma', () => {
    const erro = Object.assign(new Error('inicializacao_ficticia'), { errorCode: 'P1001' });
    const classificado = excecaoBanco(erro, { idempotencia: true });
    assert.equal(classificado.status, 503);
    assert.match(classificado.message, /mesma Idempotency-Key/);
    assert.ok(!classificado.message.includes('inicializacao_ficticia'));
});

test('Erro desconhecido após callback sem resultado recuperável não é convertido em 503', async t => {
    t.mock.method(console, 'error', () => {});
    const db = criarPrismaFake(); db.controle.perderRespostaCommit = true;
    const transacao = db.$transaction.bind(db); let chamadas = 0;
    db.$transaction = (fn, opcoes) => {
        chamadas++;
        return transacao(chamadas === 2 ? tx => fn({ ...tx, operacaoIdempotente: { ...tx.operacaoIdempotente, findUnique: async () => null } }) : fn, opcoes);
    };
    const body = pedido(); const r = await requisicao(db, 'commit-a-confirmar', body);
    assert.equal(r.status, 500);
    assert.equal((await requisicao(db, 'commit-a-confirmar', body)).status, 201);
    assert.equal(db.estado.movimentos.length, 1);
});

test('Falha transitória na recuperação de commit perdido retorna 503; retry recupera sem novo débito', async t => {
    t.mock.method(console, 'error', () => {});
    const db = criarPrismaFake(); db.controle.perderRespostaCommit = true;
    const transacao = db.$transaction.bind(db); let chamadas = 0;
    db.$transaction = (fn, opcoes) => {
        if (++chamadas === 2) throw falha('P1017');
        return transacao(fn, opcoes);
    };
    const body = pedido(); const r = await requisicao(db, 'commit-perdido', body);
    assert.equal(r.status, 503);
    assert.match(r.json.mensagem, /mesma Idempotency-Key/);
    const replay = await requisicao(db, 'commit-perdido', body);
    assert.equal(replay.status, 201);
    assert.equal(db.estado.movimentos.length, 1);
    assert.equal(db.estado.operacoes.length, 1);
});

test('Erro desconhecido na recuperação não é mascarado como indisponibilidade', async () => {
    const db = criarPrismaFake(); db.controle.perderRespostaCommit = true;
    const transacao = db.$transaction.bind(db); const desconhecido = new Error('recuperacao_ficticia'); let chamadas = 0;
    db.$transaction = (fn, opcoes) => {
        if (++chamadas === 2) throw desconhecido;
        return transacao(fn, opcoes);
    };
    await assert.rejects(agendar(db, 1, pedido(), 'recuperacao'), e => e === desconhecido);
    assert.equal(db.estado.movimentos.length, 1);
});
