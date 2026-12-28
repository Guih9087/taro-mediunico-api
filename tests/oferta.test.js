'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {validar,opcoes}=require('../src/services/oferta');
const exemplo={anos:0,idiomas:['Libras'],areas:['Carreira'],metodos:['petit-lenormand/linha-tres']};
test('Oferta contém os métodos reais da Mesa e distingue zero de tempo desconhecido',async()=>{
    assert.deepEqual((await import('../public/js/celestial/opcoes-oferta.mjs')).opcoes,opcoes);
    assert.equal(opcoes.metodos.length,9);
    assert.deepEqual(validar(exemplo,'Cigano'),exemplo);
    assert.equal(validar({...exemplo,anos:null}).anos,null);
});
test('Oferta recusa combinações incompatíveis, duplicações e campos indevidos',()=>{
    assert.throws(()=>validar(exemplo,'Tarot de Marselha'));
    for(const parte of [{anos:-1},{anos:'4'},{anos:2.5},{idiomas:['Libras','Libras']},{areas:['X']},
        {metodos:['tarot-marselha/linha-tres']},{status:'APROVADO'}])
        assert.throws(()=>validar({...exemplo,...parte}));
});
