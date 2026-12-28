'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {pagina,resumo,projetar}=require('../src/services/reputacao');
test('Reputação usa todas as notas, mesmo sem comentário, e pagina no servidor',()=>{
    assert.deepEqual(resumo([{nota:1,_count:2},{nota:5,_count:3}]),{
        distribuicao:[2,0,0,0,3],totalAvaliacoes:5,mediaNotas:3.4
    });
    assert.deepEqual(pagina({pagina:'3'}),{take:10,skip:20});
    for(const q of [{pagina:'0'},{pagina:'-1'},{idCliente:1}]) assert.throws(()=>pagina(q));
});
test('Histórico recebido e catálogo preservam identidade e dados da consulta',()=>{
    const a={id:7,idCliente:12,idTarologo:99,idConsulta:10,nota:4,comentario:'texto',motivoDenuncia:'SPAM'};
    for (const visao of ['TAROLOGO','PUBLICO']) {
        assert.deepEqual(projetar(a,visao),{id:7,nota:4,comentario:'texto',denunciavel:true});
        for (const moderacao of ['PENDENTE','OCULTO'])
            assert.deepEqual(projetar({...a,moderacao},visao),{id:7,nota:4,comentario:'',denunciavel:false});
    }
});
