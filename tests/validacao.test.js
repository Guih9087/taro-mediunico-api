'use strict';

// Mantém a suíte legada em memória mesmo ao herdar configuração de produção.
process.env.DATABASE_MODE = 'memory';
process.env.NODE_ENV = 'test';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { idPositivo, moedaEmCentavos, emailValido, publicoCliente, publicoTarologo, apenasCampos } = require('../src/utils/validacao');

test('IDs devem ser inteiros positivos', () => {
    assert.equal(idPositivo('8'), 8);
    for (const valor of [-1, 0, 1.5, 'xyz', null, true, [1], '0x10']) assert.throws(() => idPositivo(valor));
});
test('Valores monetários não aceitam negativos, frações de centavos ou Infinity', () => {
    assert.equal(moedaEmCentavos(3.75), 375);
    for (const valor of [-1, 1.999, Infinity, '2', NaN]) assert.throws(() => moedaEmCentavos(valor));
});
test('E-mails são normalizados e campos de privilégio rejeitados', () => {
    assert.equal(emailValido('  Pessoa@EXEMPLO.com  '), 'pessoa@exemplo.com');
    assert.throws(() => apenasCampos({ nome: 'Teste', saldo: 500 }, ['nome']));
    assert.throws(() => apenasCampos({ nome: 'Teste', tipo: 'ADMIN' }, ['nome']));
});
test('Respostas públicas removem senha e dados privados do catálogo', () => {
    const c = { id: 1, nome: 'Cliente', senha: 'HASH', saldo: 0 };
    const t = { id: 2, nome: 'Tarólogo', email: 'privado@exemplo.com', senha: 'HASH' };
    assert.equal(Object.hasOwn(publicoCliente(c), 'senha'), false);
    assert.equal(Object.hasOwn(publicoTarologo(t), 'senha'), false);
    assert.equal(Object.hasOwn(publicoTarologo(t), 'email'), false);
    assert.equal(publicoTarologo(t, true).email, t.email);
});
