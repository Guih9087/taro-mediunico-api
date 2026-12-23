'use strict';

// Este teste valida argumentos do controller, sem criar uma conexão MySQL.
process.env.DATABASE_MODE = 'memory';
process.env.NODE_ENV = 'test';

const { test } = require('node:test');
const assert = require('node:assert/strict');
let deps = true;
try { require.resolve('@prisma/client'); } catch { deps = false; }
test('Validação de agendamento MySQL recusa duração inválida, data sem fuso e ID incorreto',
    { skip: !deps && 'Instale as dependências primeiro com npm install' }, () => {
        const { usandoMySQL, prisma } = require('../src/db/client');
        assert.equal(usandoMySQL, false);
        assert.equal(prisma, null);
        const { dadosAgendamento } = require('../src/controllers/mysql/consultas.controller');
        const future = new Date(Date.now() + 86400000).toISOString();
        for (const duracaoMinutos of [-10, 0, 9, 241, 1.5, 'invalido']) {
            assert.throws(() => dadosAgendamento({ idTarologo: 1, dataHora: future, duracaoMinutos }));
        }
        assert.throws(() => dadosAgendamento({ idTarologo: 1, dataHora: '2027-12-10T12:00:00' }));
        assert.throws(() => dadosAgendamento({ idTarologo: -1, dataHora: future }));
        assert.equal(dadosAgendamento({ idTarologo: 3, dataHora: future, duracaoMinutos: 10 }).minutos, 10);
    });
