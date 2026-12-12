'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const registros = require('../docs/cartas/importacao-vitral-v1.json');
const { selecionarCatalogo } = require('../src/services/mesa-astral/catalogos');

test('Vitral associa cada URL ativa ao registro de importação e preserva as duas edições anteriores', () => {
    const cigano = selecionarCatalogo('petit-lenormand');
    const validar = (id, url) => {
        const r = registros.find(a => a.sistema === cigano.id && a.cartaId === id);
        assert.equal(r.exportacao, 'public' + url);
        assert.deepEqual(r.dimensoes, [1024,1536]);
        assert.deepEqual(r.dimensoesWeb, [800,1200]);
    };
    validar(null, cigano.verso);
    for (const carta of cigano.cartas) validar(carta.id, carta.imagem);
    assert.equal(selecionarCatalogo(cigano.id, 'svg-inicial').verso, '/img/mesa-astral/verso.svg');
    assert.equal(selecionarCatalogo('tarot-marselha').edicao, 'vitral-celestial-v1');
    for (const [id, nome] of [['mat','0 O louco'],['13','13 A morte'],['16','17 A torre'],['17','18 A estrela'],['18','18 Alua']])
        assert.ok(registros.find(a => a.cartaId === 'marselha-maior-' + id).origem.endsWith('/' + nome + '.png'));
});
