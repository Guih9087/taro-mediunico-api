'use strict';

// Mantém a suíte legada em memória mesmo ao herdar configuração de produção.
process.env.DATABASE_MODE = 'memory';
process.env.NODE_ENV = 'test';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { idPositivo, moedaEmCentavos, emailValido, celularValido, senhaValida, publicoCliente, publicoTarologo, apenasCampos } = require('../src/utils/validacao');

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
test('Celular exige DDD brasileiro e dígito nove, com ou sem prefixo internacional', () => {
    for (const fone of ['(11) 90000-0001', '11900000001', '+55 11 90000-0001', '5511900000001'])
        assert.ok(celularValido(fone) === '+5511900000001');
    for (const fone of [null, 1, '', '900000001', '(00) 90000-0001', '23900000001', '11800000001', '+1 11900000001'])
        assert.throws(() => celularValido(fone), e => e.status === 400);
});
test('Novas senhas respeitam o tamanho em bytes aceito pelo bcrypt', () => {
    assert.doesNotThrow(() => senhaValida('á'.repeat(36)));
    assert.throws(() => senhaValida('á'.repeat(37)));
});
test('Transporte de desenvolvimento não simula em produção ou fora do endereço local', () => {
    const { simulacao } = require('../src/services/entrega.service');
    assert.equal(simulacao({ NODE_ENV: 'production', HOST: 'localhost' }), false);
    assert.equal(simulacao({ NODE_ENV: 'development', HOST: '0.0.0.0' }), false);
    assert.equal(simulacao({ NODE_ENV: 'test', HOST: '127.0.0.1' }), true);
});
test('Respostas públicas removem senha e dados privados do catálogo', () => {
    const c = { id: 1, nome: 'Cliente', senha: 'HASH', saldo: 0 };
    const t = { id: 2, nome: 'Tarólogo', email: 'privado@exemplo.com', senha: 'HASH' };
    c.acessoConta = t.acessoConta = { desafios: {}, versaoSessao: 2 };
    assert.equal(Object.hasOwn(publicoCliente(c), 'acessoConta'), false);
    assert.equal(Object.hasOwn(publicoTarologo(t), 'acessoConta'), false);
    assert.equal(Object.hasOwn(publicoCliente(c), 'senha'), false);
    assert.equal(Object.hasOwn(publicoTarologo(t), 'senha'), false);
    assert.equal(Object.hasOwn(publicoTarologo(t), 'email'), false);
    assert.equal(publicoTarologo(t, true).email, t.email);
});
