'use strict';
// HTTP/rotas/JWT reais; Prisma simulado. MySQL é validado separadamente.
process.env.NODE_ENV='test';process.env.DATABASE_MODE='memory';
process.env.JWT_SECRET='FICTICIA_PRECISAO_HTTP_123456789012345678901234567890';
const {test}=require('node:test'),assert=require('node:assert/strict'),jwt=require('jsonwebtoken');
const T=Date.UTC(2027,10,14,23,59,59,123);
async function ambiente(t,{latencia=0,politicaReal=false}={}){
    let agora=T; t.mock.method(Date,'now',()=>agora);
    const db=require('./fixtures/prisma-agendamento-fake.cjs').criarPrismaFake();
    for(const u of db.estado.usuarios)Object.assign(u,{sessoes:require('./fixtures/sessao.cjs').lista(),email:`precisao-${u.id}@example.test`,nome:'Sintético precisão'});
    let delegados;await db.$transaction(tx=>{delegados=tx;});
    const prisma=new Proxy(db,{get(alvo,k){if(k!=='$transaction'){const v=alvo[k]??delegados[k];return typeof v==='function'?v.bind(alvo):v;}
        return (fn,opcoes)=>db.$transaction(tx=>fn({...tx,
            usuario:{...tx.usuario,findFirst:async args=>{agora+=latencia;return tx.usuario.findFirst(args);}},
            consulta:{...tx.consulta,create:args=>tx.consulta.create({...args,data:{criadoEm:new Date(agora+5),...args.data}})}
        }),opcoes);}});
    const registros=[];
    const protegido=politicaReal?require('../src/services/atendimento/servico-persistente').criarServicoPersistente({
        prisma:{atendimentoConsulta:{},presencaAtendimento:{},intervaloAtendimento:{},eventoAtendimento:{}},habilitado:true,
        inicioPolitica:new Date(T-86400000),agora:()=>agora}):{registrarNovaEmTransacao:async(_tx,c)=>{registros.push(structuredClone(c));}};
    const http=await require('./fixtures/agendamento-http-transacional.cjs').abrirHTTP({prisma,protegido});
    t.after(()=>http.encerrar());
    const cliente=db.estado.usuarios[0];
    const token=jwt.sign({sid:require('./fixtures/sessao.cjs').sid,id:cliente.id,tipo:cliente.tipo,email:cliente.email},process.env.JWT_SECRET,{expiresIn:'1h'});
    async function post(body,chave='regressao-precisao'){
        const r=await fetch(http.base+'/consultas',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token,'Idempotency-Key':chave},body:JSON.stringify(body)});
        return {status:r.status,body:await r.json()};
    }
    return {db,post,registros,em:ms=>{agora=T+ms;},get agora(){return agora;}};
}
test('HTTP: criadoEm usa relógio da aplicação na gravação e ignora metadados temporais do cliente',async t=>{
    const a=await ambiente(t,{latencia:7});
    const r=await a.post({idTarologo:2,dataHora:new Date(T+3600000).toISOString(),duracaoMinutos:10,
        criadoEm:new Date(T-86400000).toISOString(),iniciadoEm:new Date(T-1).toISOString()});
    assert.equal(r.status,201);assert.equal(r.body.consulta.criadoEm,new Date(T+7).toISOString());
    const c=a.db.estado.consultas[0];assert.equal(c.criadoEm.getTime(),T+7);assert.equal(c.dataHora.getTime(),T+3600000);
    assert.equal(c.fimPrevisto.getTime(),T+4200000);assert.equal(c.valorCentavos,3000);assert.equal(c.iniciadoEm,undefined);
    assert.equal(a.registros[0].criadoEm.getTime(),T+7);assert.equal(a.db.estado.movimentos.length,1);
});
test('HTTP: replay vencido e fuso equivalente conservam resposta, débito e criadoEm originais',async t=>{
    const a=await ambiente(t),inicio=T+10000;
    const body={idTarologo:2,dataHora:new Date(inicio).toISOString(),duracaoMinutos:10};
    const primeiro=await a.post(body);assert.equal(primeiro.status,201);
    a.em(11000);
    const local=new Date(inicio-3*3600000).toISOString().replace('Z','-03:00');
    assert.deepEqual(await a.post({...body,dataHora:local}),primeiro);
    assert.equal(a.db.estado.movimentos.length,1);assert.equal(a.registros.length,1);
    assert.equal(a.db.estado.usuarios[0].saldoCentavos,97000);
});
test('HTTP: passado, agora e precisão acima de DATETIME(3) são recusados sem efeitos',async t=>{
    const a=await ambiente(t),antes=structuredClone(a.db.estado);
    for(const dataHora of [new Date(T-1).toISOString(),new Date(T).toISOString(),'2027-11-15T00:00:00.1234Z','2027-11-15T00:00:00']){
        const r=await a.post({idTarologo:2,dataHora,duracaoMinutos:10});assert.equal(r.status,400);assert.deepEqual(a.db.estado,antes);
    }
    const r=await a.post({idTarologo:2,dataHora:new Date(T+1).toISOString(),duracaoMinutos:10});
    assert.equal(r.status,201);assert.equal(r.body.consulta.dataHora,new Date(T+1).toISOString());
});
test('Guardião mantém recusa estrita a criadoEm futuro por 1ms e início vencido',async()=>{
    const delegados={atendimentoConsulta:{},presencaAtendimento:{},intervaloAtendimento:{},eventoAtendimento:{}};
    const s=require('../src/services/atendimento/servico-persistente').criarServicoPersistente({prisma:delegados,habilitado:true,
        inicioPolitica:new Date(T-86400000),agora:()=>T});
    const tx=new Proxy({}, {get(){throw Error('Nao deve acessar persistencia apos recusa temporal');}});
    for(const c of [{criadoEm:new Date(T+1),dataHora:new Date(T+3600000)},
        {criadoEm:new Date(T),dataHora:new Date(T)},{criadoEm:new Date(T),dataHora:new Date(T-1)},
        {criadoEm:new Date(T-86400001),dataHora:new Date(T+3600000)}])
        await assert.rejects(s.registrarNovaEmTransacao(tx,c),{status:409});
});
test('HTTP: horário que vence durante persistência é recusado pelo guardião real com rollback',async t=>{
    const a=await ambiente(t,{latencia:7,politicaReal:true}),antes=structuredClone(a.db.estado);
    const r=await a.post({idTarologo:2,dataHora:new Date(T+1).toISOString(),duracaoMinutos:10});
    assert.equal(r.status,409);assert.deepEqual(a.db.estado,antes);
});
