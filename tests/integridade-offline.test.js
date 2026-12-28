'use strict';
process.env.DATABASE_MODE = 'memory';
process.env.NODE_ENV = 'test';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { idPositivo, moedaEmCentavos } = require('../src/utils/validacao');
const { dadosAgendamento } = require('../src/utils/agendamento');
const { INT_MAX, DATA_MAX } = require('../src/utils/limites');
const { calcularValorConsulta, estornarConsulta } = require('../src/services/carteira.service');
const { agendar } = require('../src/services/agendamento.service');
const { transacaoSegura } = require('../src/db/helpers');
const { criarPrismaFake } = require('./fixtures/prisma-agendamento-fake.cjs');
const pedido = (extra = {}) => ({ idTarologo: 2, dataHora: new Date(Date.now() + 86400000).toISOString(), duracaoMinutos: 10, ...extra });

test('Entrada offline recusa comandos de aplicação e argumentos arbitrários', () => {
    const { executarOffline } = require('../scripts/prisma-offline');
    for (const comando of ['migrate', 'dev', 'deploy', 'reset', 'push', 'seed', '--from-url', undefined]) {
        assert.throws(() => executarOffline(comando), /nao autorizado/);
    }
    const { spawnSync } = require('node:child_process');
    const resultado = spawnSync(process.execPath, ['scripts/prisma-offline.js', 'diff', '--from-url'], {
        cwd: path.join(__dirname, '..'), encoding: 'utf8', windowsHide: true
    });
    assert.equal(resultado.status, 1);
    assert.doesNotMatch(resultado.stdout + resultado.stderr, /mysql:\/\//);
});

test('IDs e valores monetários respeitam INT32 mesmo quando o limite configurável é maior', () => {
    assert.equal(idPositivo(String(INT_MAX)), INT_MAX);
    for (const n of [INT_MAX + 1, Number.MAX_SAFE_INTEGER, '99999999999999999999']) assert.throws(() => idPositivo(n), { status: 400 });
    assert.equal(moedaEmCentavos(21474836.47, { maximo: 1e9 }), INT_MAX);
    assert.throws(() => moedaEmCentavos(21474836.48, { maximo: 1e9 }), { status: 400 });
    assert.equal(calcularValorConsulta(100000, 240), 24000000);
    for (const [tarifa, minutos] of [[0, 10], [-1, 30], [100001, 10], [1.5, 10], [300, 241], [300, 9], [Infinity, 30]]) {
        assert.throws(() => calcularValorConsulta(tarifa, minutos), { status: 400 });
    }
});

test('Datas rejeitam normalização de calendário, fuso/precisão inválidos e fim além de DATETIME(3)', () => {
    for (const dataHora of ['2030-02-30T10:00:00Z', '2030-02-29T10:00:00Z', '2030-13-01T10:00:00Z',
        '2030-01-01T24:00:00Z', '2030-01-01T10:60:00Z', '2030-01-01T10:00:60Z',
        '2030-01-01T10:00:00+24:00', '2030-01-01T10:00:00+00:60', '2030-01-01T10:00:00.0001Z',
        '2030-01-01T10:00:00', '+010000-01-01T10:00:00Z', '9999-12-31T23:59:00Z', '1000-01-01T00:00:00+01:00']) {
        assert.throws(() => dadosAgendamento(pedido({ dataHora }), { exigirFuturo: false }), { status: 400 }, dataHora);
    }
    const ultimo = dadosAgendamento(pedido({ dataHora: '9999-12-31T23:49:59.999Z' }));
    assert.equal(ultimo.fim.getTime(), DATA_MAX);
    assert.equal(dadosAgendamento(pedido({ dataHora: '2032-02-29T10:00:00.1Z' })).inicio.toISOString(), '2032-02-29T10:00:00.100Z');
    assert.throws(() => dadosAgendamento(pedido({ duracaoMinutos: [10] })), { status: 400 });
});

test('Saldo insuficiente, conta inativa, tarifa inválida e prazo vencido não deixam reserva nem movimento', async () => {
    for (const caso of ['saldo', 'inativo', 'tarifa', 'passado']) {
        const db = criarPrismaFake(); const body = pedido();
        if (caso === 'saldo') db.estado.usuarios[0].saldoCentavos = 1;
        if (caso === 'inativo') db.estado.usuarios[0].ativo = false;
        if (caso === 'tarifa') db.estado.usuarios[1].perfilTarologo.valorMinutoCentavos = 100001;
        if (caso === 'passado') body.dataHora = '2020-01-01T00:00:00Z';
        await assert.rejects(agendar(db, 1, body, 'invalida'));
        for (const nome of ['consultas', 'movimentos', 'operacoes']) assert.equal(db.estado[nome].length, 0, caso);
    }
});

test('Simulação: conflito de saldo e agenda em chamadas paralelas não deixa débitos parciais', async () => {
    const db = criarPrismaFake({ saldo: 3000 }); const body = pedido();
    const resultados = await Promise.allSettled([
        agendar(db, 1, body, 'a'), agendar(db, 1, { ...body, dataHora: new Date(new Date(body.dataHora).getTime() + 3600000).toISOString() }, 'b')
    ]);
    assert.equal(resultados.filter(r => r.status === 'fulfilled').length, 1);
    assert.equal(db.estado.usuarios[0].saldoCentavos, 0);
    assert.equal(db.estado.movimentos.length, 1);
    const conflito = await Promise.allSettled([agendar(db, 3, body, 'c'), agendar(db, 3, body, 'd')]);
    assert.ok(conflito.every(r => r.status === 'rejected' && r.reason.status === 409));
});

async function cancelar(db, id = 1) {
    return transacaoSegura(db, async tx => {
        const consulta = structuredClone(db.estado.consultas.find(c => c.id === id));
        const cas = await tx.consulta.updateMany({ where: { id, status: 'AGENDADO' }, data: { status: 'CANCELADO' } });
        if (cas.count !== 1) throw Object.assign(new Error('estado alterado'), { status: 409 });
        await estornarConsulta(tx, consulta);
    });
}

test('Estorno integral confere débito original, preserva sinais e não repete crédito', async () => {
    const db = criarPrismaFake(); const body = pedido();
    const primeiraResposta = await agendar(db, 1, body, 'consulta');
    const resultados = await Promise.allSettled([cancelar(db), cancelar(db)]);
    assert.equal(resultados.filter(r => r.status === 'fulfilled').length, 1);
    assert.equal(db.estado.usuarios[0].saldoCentavos, 100000);
    assert.deepEqual(db.estado.movimentos.map(m => m.valorCentavos), [-3000, 3000]);
    assert.equal(db.estado.consultas[0].status, 'CANCELADO');
    assert.deepEqual(await agendar(db, 1, body, 'consulta'), primeiraResposta);
    assert.equal(db.estado.movimentos.length, 2);
});

test('Falha no estorno por teto ou débito inconsistente reverte também o cancelamento', async () => {
    for (const caso of ['teto', 'debito', 'snapshot', 'movimento']) {
        const db = criarPrismaFake(); await agendar(db, 1, pedido());
        if (caso === 'teto') db.estado.usuarios[0].saldoCentavos = INT_MAX;
        if (caso === 'debito') db.estado.movimentos[0].valorCentavos = -1;
        if (caso === 'snapshot') db.estado.consultas[0].valorMinutoCentavosAplicado = 301;
        if (caso === 'movimento') db.controle.falharEm = 'movimento';
        const saldo = db.estado.usuarios[0].saldoCentavos;
        await assert.rejects(cancelar(db));
        assert.equal(db.estado.consultas[0].status, 'AGENDADO', caso);
        assert.equal(db.estado.usuarios[0].saldoCentavos, saldo, caso);
        assert.equal(db.estado.movimentos.length, 1, caso);
    }
});

test('Estorno aceita exatamente o teto da carteira e preserva valorConsulta de referência', async () => {
    const db = criarPrismaFake();
    db.estado.usuarios[1].perfilTarologo.valorConsultaCentavos = 10000000;
    const resultado = await agendar(db, 1, pedido());
    assert.equal(resultado.resposta.consulta.valorTotal, 30);
    db.estado.usuarios[0].saldoCentavos = INT_MAX - 3000;
    await cancelar(db);
    assert.equal(db.estado.usuarios[0].saldoCentavos, INT_MAX);
});

test('Migration contém os sete modelos, restrições manuais e nenhuma gestão de contas ou remoção', () => {
    const base = path.join(__dirname, '../prisma/migrations');
    const pastas = fs.readdirSync(base).filter(p => fs.statSync(path.join(base, p)).isDirectory());
    assert.deepEqual(pastas, ['20261110000000_inicial', '20261113000000_atendimento_tempo_v1', '20261114000000_mesa_astral_v1', '20261216000000_cadastro_profissional', '20261221000000_acesso_conta', '20261221220000_historico_candidatura', '20261223000000_seguranca', '20261228000000_oferta', '20261228010000_moderacao', '20261228020000_favoritos', '20261228030000_agenda', '20261228040000_notificacoes', '20261228050000_patrocinadores']);
    const sql = fs.readFileSync(path.join(base, pastas[0], 'migration.sql'), 'utf8');
    assert.equal((sql.match(/CREATE TABLE/g) || []).length, 7);
    assert.equal((sql.match(/ENGINE=InnoDB/g) || []).length, 7);
    assert.equal((sql.match(/FOREIGN KEY/g) || []).length, 12);
    const checks = [...sql.matchAll(/ADD CONSTRAINT `([^`]+)` CHECK/g)].map(m => m[1]);
    assert.equal(checks.length, 14);
    assert.equal(new Set(checks).size, 14);
    assert.ok(!/\b(DROP|TRUNCATE|GRANT|REVOKE|CREATE\s+USER|ALTER\s+USER)\b/i.test(sql));
    assert.ok(!/ON UPDATE CASCADE|NOT ENFORCED/.test(sql));
    assert.match(sql, /utf8mb4_0900_bin/);
    assert.match(sql, /CHAR\(64\) CHARACTER SET ascii COLLATE ascii_bin NOT NULL/);
    assert.match(sql, /UNIQUE INDEX `MovimentoCarteira_idConsulta_tipo_key`/);
    const modelos=require('@prisma/client').Prisma.dmmf.datamodel.models.map(m=>m.name);
    assert.equal(modelos.length,28);
    for(const [,tabela]of sql.matchAll(/CREATE TABLE `(\w+)`/g))assert.ok(modelos.includes(tabela));
    assert.equal(require('../src/db/client').prisma, null);
});
