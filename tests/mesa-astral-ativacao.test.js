'use strict';
process.env.DATABASE_MODE='memory';process.env.NODE_ENV='test';
const {test}=require('node:test'),assert=require('node:assert/strict');
const runtime=require('../src/services/mesa-astral/runtime');
const env=()=>({NODE_ENV:'development',DATABASE_MODE:'mysql',DATABASE_URL:require('../src/db/destinos').criarUrl('taro_dev','taromediunico_dev','FICTICIA_332D'),ATENDIMENTO_PROTEGIDO:'true',MESA_ASTRAL_PERSISTENTE:'true',MESA_ASTRAL_CONFIRMACAO:runtime.CONFIRMACAO});
test('Mesa dev: ativação exige intenção explícita, proteção financeira, destino e host locais',()=>{
    assert.equal(runtime.validarConfiguracao(env()),true);assert.equal(runtime.validarConfiguracao({}),false);
    for(const x of [{NODE_ENV:'production'},{HOST:'0.0.0.0'},{ATENDIMENTO_PROTEGIDO:'false'},{DATABASE_MODE:'memory'},
        {MESA_ASTRAL_CONFIRMACAO:''},{MESA_ASTRAL_PERSISTENTE:'1'},{MESA_ASTRAL_PERSISTENTE:'false'},
        {DATABASE_URL:env().DATABASE_URL.replace('taromediunico_dev','taromediunico_shadow')}])assert.throws(()=>runtime.validarConfiguracao({...env(),...x}));
    assert.equal(runtime.obterMesa(),null);
});
test('Client promovido: DMMF e schema de 16 modelos; versão antiga não passa pela ativação',()=>{
    const {Prisma}=require('@prisma/client'),p=require('../src/services/atendimento/preflight');
    const db=Object.fromEntries(Prisma.dmmf.datamodel.models.map(m=>[m.name[0].toLowerCase()+m.name.slice(1),{}]));
    p.verificarClient(db,Prisma,{mesa:true});assert.throws(()=>p.verificarClient(db,Prisma),/NAO_PROMOVIDO/);
    assert.throws(()=>p.verificarClient(db,{...Prisma,dmmf:{datamodel:{models:Prisma.dmmf.datamodel.models.slice(0,11)}}},{mesa:true}));
});
test('Persistência da mesa: fence perdido impede acesso e criação, sem mutação parcial simulada',async()=>{
    const f=require('./fixtures/mesa-astral-prisma-fake.cjs').criarPrismaMesaFake();
    const antes=f.ler(),s=require('../src/services/mesa-astral/servico-persistente').criarServicoPersistente({prisma:f.prisma,
        autenticar:async()=>({id:2,tipo:'TAROLOGO'}),validarExecucao:async()=>{throw Error('FENCE_PERDIDO');}});
    await assert.rejects(s.obter({token:'FICTICIO'},7),/FENCE_PERDIDO/);assert.deepEqual(f.ler(),antes);
});
test('Modo financeiro desligado recusa banco com estrutura Mesa, mesmo sem linhas',async()=>{
    await assert.rejects(require('../src/services/atendimento/preflight').verificarInativo({$queryRaw:async()=>[{quantidade:1}]}),/EXIGE_PROTECAO/);
});
test('Frontend aceita mudança de status confirmada com mesma revisão sem repetir evento da mesa',async()=>{
    const {aceitarMesa}=await import('../public/js/celestial/mesa-astral.mjs');
    const m={idConsulta:7,instancia:'instancia',eventoId:'evento',revisao:0,fase:'PREPARADA',cartas:[],statusConsulta:'AGENDADO',somenteLeitura:true};
    const iniciado={...m,statusConsulta:'EM_ANDAMENTO',somenteLeitura:false};
    assert.equal(aceitarMesa(m,iniciado,7),false);assert.equal(aceitarMesa(m,iniciado,7,true),true);assert.equal(aceitarMesa(iniciado,iniciado,7,true),false);
});
test('Hook real de composição: falha reverte encerramento financeiro simulado sem alterar regra',async()=>{
    const f=require('./fixtures/atendimento-prisma-fake.cjs').criarPrismaAtendimentoFake();
    const s=require('../src/services/atendimento/servico-persistente').criarServicoPersistente({prisma:f.prisma,habilitado:true,
        inicioPolitica:new Date(f.inicio-20000),agora:()=>f.inicio-1000,aoEncerrarEmTransacao:async(tx,id)=>{assert.equal(id,7);assert.ok(tx.atendimentoConsulta);throw Error('HOOK_FALHOU');}});
    await f.prisma.$transaction(tx=>s.registrarNovaEmTransacao(tx,f.ler().consulta[0]),{isolationLevel:'Serializable'});
    const antes=f.ler();await assert.rejects(s.comandar({idConsulta:7,tipo:'CANCELAR',ator:{id:1,tipo:'CLIENTE'},comando:{revisao:Number(antes.atendimentoConsulta[0].revisao)}}),/HOOK_FALHOU/);
    assert.deepEqual(f.ler(),antes);
});
