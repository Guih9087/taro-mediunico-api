'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {validar,listar}=require('../src/services/patrocinios');
const { PNG }=require('pngjs');
const logo=PNG.sync.write(new PNG({width:16,height:16,fill:true})).toString('base64');
const base={nome:'Exemplo',destino:'https://exemplo.test',ativo:true,ordem:0,logo,
    espacos:['inicio'],inicio:'2026-01-01T00:00:00.000Z',fim:'2027-01-01T00:00:00.000Z'};
test('Campanhas limitam destino, imagem e datas',()=>{
    assert.equal(validar(base).destino,'https://exemplo.test/');
    for (const destino of ['http://exemplo.test','javascript:void(0)','https://a:b@exemplo.test','//exemplo.test','https://exemplo.test a'])
        assert.throws(()=>validar({...base,destino}));
    for (const d of [{logo:'png'},{ativo:1},{ordem:-1},{inicio:base.fim},{espacos:[]},{espacos:['inicio','inicio']}])
        assert.throws(()=>validar({...base,...d}));
});
test('Nenhum espaço reservado ou privado aceita campanhas',async()=>{
    for (const e of ['conta','mesa','documentos','atendimento','admin','recuperar']) {
        assert.throws(()=>validar({...base,espacos:[e]}));
        await assert.rejects(listar(null,e));
    }
});
