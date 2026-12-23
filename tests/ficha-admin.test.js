'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { opcao, pagina, periodo } = require('../src/services/ficha/filtros');
const { identidade } = require('../src/services/ficha/conta');
const { itensSolicitados } = require('../src/services/cadastro/historico');

test('Ficha · paginação limitada, sem parâmetros extras ou repetidos', () => {
    assert.deepEqual(pagina({ pagina: '3', limite: '15' }), { skip: 30, take: 15 });
    for (const p of [{ pagina: '0' },{ limite: '51' },{ pagina: ['1','1'] },{ email: 'x' }])
        assert.throws(() => pagina(p), { status: 400 });
    assert.throws(() => opcao('desc; DROP', ['desc','asc']), { status: 400 });
});
test('Ficha · período é semiaberto, válido e ordenado', () => {
    const inicio = '2026-02-01T03:00:00.000Z', fim = '2026-03-01T03:00:00.000Z';
    assert.deepEqual(periodo({ inicio,fim }), { gte: new Date(inicio), lt: new Date(fim) });
    for (const p of [{ inicio: fim, fim: inicio }, { inicio, fim: inicio }, { inicio: '2026-02-31T00:00:00.000Z' }])
        assert.throws(() => periodo(p), { status: 400 });
});
test('Ficha · a identidade de cliente nunca adota a edição de uma candidatura', () => {
    for (const estado of ['RASCUNHO','CORRECAO','RECUSADO','ENVIADO']) {
        const u = { nome: 'Cliente', tipo: 'CLIENTE', ativo: true, perfilTarologo: { status: 'PENDENTE' },
            cadastroProfissional: { estado, nomeProfissional: 'Privado', arquivos: [{}] } };
        assert.deepEqual(identidade(u), { nomeExibicao: 'Cliente', nomeProfissional: null, foto: null });
    }
});
test('Correção · lista vazia ou nula não recupera um item removido', () => {
    for (const itens of [null, [], [null], ['']]) assert.throws(() => itensSolicitados({ item: 'foto', itens }), { status: 422 });
});
