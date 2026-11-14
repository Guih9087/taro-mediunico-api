'use strict';
process.env.NODE_ENV='test';process.env.DATABASE_MODE='memory';
const {test}=require('node:test'),assert=require('node:assert/strict');
test('Preparador Mesa usa POST HTTP normal e persiste a consulta recebida, sem adaptador financeiro privado',async t=>{
    const o=require('../scripts/mesa-dev-operacoes'),cp=require('node:child_process'),client=require('@prisma/client');
    const prefixo='mesa332d-demo-11111111-1111-4111-8111-111111111111';
    const manifesto={prefixo,cliente:{id:90,email:'cliente-ficticio@example.test',senha:'FICTICIA'},tarologo:{id:91,email:'tarologo-ficticio@example.test',senha:'FICTICIA'}};
    const cfg={DATABASE_MODE:'mysql',DATABASE_URL:require('../src/db/destinos').criarUrl('taro_dev','taromediunico_dev','FICTICIA'),NODE_ENV:'development',
        ATENDIMENTO_PROTEGIDO:'true',MESA_ASTRAL_PERSISTENTE:'true',MESA_ASTRAL_CONFIRMACAO:'ATIVAR_MESA_ASTRAL_NO_DEV'};
    t.mock.method(o,'cfg',()=>cfg);t.mock.method(o,'identidade',async()=>{});
    let desconectou=0,gravado;const chamadas=[];
    t.mock.method(client,'PrismaClient',function(){return{usuario:{findUnique:async({where})=>({...Object.values(manifesto).find(x=>x?.id===where.id),nome:prefixo,ativo:true})},
        $disconnect:async()=>{desconectou++;},$transaction:()=>{throw Error('Sem escrita financeira direta no preparador');}};});
    t.mock.method(cp,'spawnSync',(_exe,args,opcoes)=>{
        if(args.at(-1)==='ler')return{status:0,stdout:JSON.stringify(manifesto)};
        gravado=JSON.parse(opcoes.input);return{status:0,stdout:'{"acessoGravado":true}'};
    });
    t.mock.method(globalThis,'fetch',async(url,opcoes={})=>{
        chamadas.push({url,opcoes});let body;
        if(url.endsWith('/health'))body={persistencia:'mysql'};
        else if(url.endsWith('/auth/login'))body={token:'FICTICIO'};
        else if(opcoes.method==='GET')body=[];
        else body={consulta:{id:123,status:'AGENDADO',dataHora:'2027-01-01T12:00:00.000Z'}};
        return{status:200,ok:true,json:async()=>body};
    });
    t.mock.method(console,'log',()=>{});
    const caminho=require.resolve('../scripts/preparar-mesa-persistente-demo');delete require.cache[caminho];
    try{await require(caminho).executar();}finally{delete require.cache[caminho];}
    const post=chamadas.find(c=>c.url.endsWith('/consultas'));assert.equal(post.opcoes.method,'POST');
    assert.ok(post.opcoes.headers['Idempotency-Key']);assert.equal(JSON.parse(post.opcoes.body).idTarologo,91);
    assert.equal(gravado.idConsulta,123);assert.equal(gravado.url,'http://127.0.0.1:3000/#/atendimento/123');assert.equal(desconectou,1);
});
