'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {validar,listar}=require('../src/services/patrocinios');
const { PNG }=require('pngjs');
const logo=PNG.sync.write(new PNG({width:16,height:16,fill:true})).toString('base64');
const base={nome:'Exemplo',destino:'https://exemplo.test',ativo:true,ordem:0,logo,
    espacos:['inicio'],inicio:'2026-01-01T00:00:00.000Z',fim:'2027-01-01T00:00:00.000Z'};
test('Lista de campanhas respeita ativação, início inclusivo e fim exclusivo',async()=>{
    const {vigencia}=await import('../public/js/celestial/patrocinios.mjs');
    const inicio=Date.parse(base.inicio), fim=Date.parse(base.fim);
    assert.equal(vigencia(base,inicio-1),'Agendada');
    assert.equal(vigencia(base,inicio),'Dentro da vigência');
    assert.equal(vigencia(base,fim-1),'Dentro da vigência');
    assert.equal(vigencia(base,fim),'Encerrada');
    for(const agora of [inicio-1,inicio,fim]) assert.equal(vigencia({...base,ativo:false},agora),'Inativa');
});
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
