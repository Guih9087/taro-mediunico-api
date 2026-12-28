'use strict';
const assert=require('node:assert/strict');
const {PNG}=require('pngjs');
module.exports=async ({pedir,adm,tc})=>{
    const img=new PNG({width:88,height:44,fill:true});
    for (let i=0;i<88*44;i++) img.data.set(i%88<44?[105,55,130,255]:[240,193,96,255],4*i);
    const logo=PNG.sync.write(img).toString('base64');
    const rota='/admin/patrocinadores',publica='/tarologos/patrocinios?espaco=';
    const b={nome:'Exemplo sintético',destino:'https://exemplo.test/',ordem:2,ativo:true,logo,espacos:['inicio'],
        inicio:'2000-01-01T00:00:00.000Z',fim:'2099-01-01T00:00:00.000Z'};
    await pedir(tc,rota,b,403);
    await pedir(null,publica+'conta',undefined,400);
    await pedir(adm,rota,{...b,destino:'javascript:void(0)'},422);
    for (const c of [b,{...b,ordem:1,nome:'Primeiro'},{...b,fim:'2001-01-01T00:00:00.000Z'},{...b,inicio:'2098-01-01T00:00:00.000Z'}])
        await pedir(adm,rota,c,201);
    assert.equal((await pedir(adm,rota)).itens.length,4);
    const itens=await pedir(null,publica+'inicio');
    assert.deepEqual(itens.map(c=>c.nome),['Primeiro',b.nome]);
    assert.deepEqual(Object.keys(itens[0]).sort(),['destino','logo','nome']);
    assert.deepEqual(await pedir(null,publica+'catalogo'),[]);
    return Buffer.from(logo,'base64');
};
