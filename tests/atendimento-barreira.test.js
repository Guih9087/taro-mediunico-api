'use strict';
process.env.NODE_ENV='test';process.env.DATABASE_MODE='memory';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {criarCoordenador}=require('../src/services/atendimento/coordenador');
const {adquirirExclusividade}=require('../src/services/atendimento/exclusividade');
function sessoesFake() {
    let dono=0,proxima=0;
    const criar=()=>{
        const id=++proxima,c={fechado:0,falhar:false};
        c.$disconnect=async()=>{c.fechado++;if(dono===id)dono=0;};
        c.$transaction=async(fn,op)=>{assert.equal(op.isolationLevel,'ReadCommitted');return fn({$queryRaw:async s=>{
            if(c.falhar)throw Error('SESSAO_PERDIDA');
            const q=s.join('');
            if(q.includes('GET_LOCK')){const adquirido=dono?0:1;if(adquirido)dono=id;return[{adquirido,conexao:id}];}
            if(q.includes('RELEASE_LOCK')){if(dono===id)dono=0;return[{liberado:1}];}
            return[{valido:dono===id?1:0}];
        }});};return c;
    };
    return {criar,db:{$queryRaw:async()=>[{dono}]},perder(){dono=0;}};
}
test('Exclusividade simulada: sessão dedicada impede segunda instância e liberação permite próximo processo',async()=>{
    const f=sessoesFake(),c=f.criar(),l=await adquirirExclusividade(c);
    try{
        await l.validar(f.db);const outro=f.criar();await assert.rejects(adquirirExclusividade(outro),/recusada/);assert.equal(outro.fechado,1);
        await l.validar(f.db);
    }finally{await l.encerrar();}
    assert.equal(c.fechado,1);const proximo=await adquirirExclusividade(f.criar());await proximo.encerrar();
});
test('Exclusividade simulada: perda do dono invalida transações e notifica falha uma única vez',async()=>{
    const f=sessoesFake();let falhas=0;const l=await adquirirExclusividade(f.criar(),()=>{falhas++;});
    f.perder();await assert.rejects(l.validar(f.db),/INDISPONIVEL/);await assert.rejects(l.validar(f.db));assert.equal(falhas,1);await l.encerrar();
});
test('Exclusividade simulada: heartbeat detecta conexão morta, fecha client reservado e não mantém timer',async t=>{
    t.mock.timers.enable({apis:['setInterval']});const f=sessoesFake(),c=f.criar();let falhas=0;
    const l=await adquirirExclusividade(c,()=>{falhas++;});c.falhar=true;t.mock.timers.tick(5000);
    await new Promise(r=>setImmediate(r));assert.equal(falhas,1);assert.equal(c.fechado,1);
    await l.encerrar();t.mock.timers.tick(10000);assert.equal(falhas,1);
});
function coordenadorLotes(falhas=[]) {
    const vistos=[],paginas=[];const ids=Array.from({length:123},(_,i)=>i+1);
    const servico={listarTrabalho:async(apos,limite)=>{paginas.push(apos);return ids.filter(i=>i>apos).slice(0,limite).map(idConsulta=>({idConsulta}));},
        comandar:async({idConsulta})=>{vistos.push(idConsulta);if(falhas.includes(idConsulta))throw Error('FALHA_SIMULADA');},
        consultar:async idConsulta=>({idConsulta,estado:'PAUSADO',estadoLiquidacao:'AGUARDANDO'})};
    return {c:criarCoordenador({servico}),vistos,paginas};
}
test('Barreira simulada processa 123 atendimentos, todos os lotes, e inicializações simultâneas compartilham uma promessa',async()=>{
    const f=coordenadorLotes();try{
        const a=f.c.iniciarWorker(),b=f.c.iniciarWorker();assert.equal(a,b);assert.deepEqual(await a,{processados:123,pendentes:0});
        assert.equal(f.vistos.length,123);assert.deepEqual(f.paginas,[0,50,100]);assert.equal(new Set(f.vistos).size,123);
    }finally{f.c.dispose();}
});
test('Barreira simulada identifica falhas de todos os lotes e não inicia worker nem repete recuperação automaticamente',async t=>{
    t.mock.timers.enable({apis:['setInterval']});const f=coordenadorLotes([2,102]);try{
        const p=f.c.iniciarWorker();await assert.rejects(p,/2 pendencias em 123/);assert.equal(f.vistos.length,123);
        t.mock.timers.tick(10000);assert.equal(f.vistos.length,123);assert.equal(f.c.iniciarWorker(),p);
    }finally{f.c.dispose();}
});
test('Barreira simulada recusa liquidação pendente e falha de listagem sem abrir execução periódica',async()=>{
    for(const falhar of [false,true]){
        const c=criarCoordenador({servico:{listarTrabalho:async apos=>{if(falhar)throw Error('DB_PRIVADO');return apos?[]:[{idConsulta:1}];},
            comandar:async()=>{},consultar:async()=>({idConsulta:1,estado:'ENCERRADO',estadoLiquidacao:'PENDENTE'}),liquidar:async()=>{throw Error('SALDO_LIMITE');}}});
        try{await assert.rejects(c.iniciarWorker());}finally{c.dispose();}
    }
});
test('Fence do adaptador é verificado depois de lockar a consulta e falha reverte a transação simulada',async()=>{
    const {criarPrismaAtendimentoFake}=require('./fixtures/atendimento-prisma-fake.cjs');const f=criarPrismaAtendimentoFake();
    const {criarServicoPersistente}=require('../src/services/atendimento/servico-persistente');
    const antes=f.ler();const s=criarServicoPersistente({prisma:f.prisma,habilitado:true,inicioPolitica:new Date(f.inicio-20000),agora:()=>f.inicio-1000,
        validarExecucao:async()=>{assert.equal(f.controle.locks,1);throw Error('EXCLUSIVIDADE_PERDIDA');}});
    await assert.rejects(s.comandar({idConsulta:7,tipo:'ATUALIZAR'}),/EXCLUSIVIDADE/);assert.deepEqual(f.ler(),antes);
});
test('HTTP e Socket.IO ficam fechados antes da barreira; Client incompatível encerra servidor sem conectar MySQL',async()=>{
    const {spawnSync}=require('node:child_process');
    const script=`process.env.NODE_ENV='development';process.env.DATABASE_MODE='mysql';process.env.JWT_SECRET='FICTICIA_BARREIRA_E1_1234567890123456789';
    process.env.DATABASE_URL=require('./src/db/destinos').criarUrl('taro_dev','taromediunico_dev','FICTICIA');
    process.env.ATENDIMENTO_PROTEGIDO='true';process.env.ATENDIMENTO_CONFIRMACAO=require('./src/services/atendimento/runtime').CONFIRMACAO;process.env.ATENDIMENTO_INICIO_POLITICA='2000-01-01T00:00:00.000Z';
    const p=require.resolve('./src/db/client');require.cache[p]={id:p,filename:p,loaded:true,exports:{usandoMySQL:true,prisma:{$connect(){throw Error('NAO_CONECTAR');}},encerrarBanco:async()=>{}}};
    (async()=>{const assert=require('node:assert/strict'),s=require('./server');await new Promise(r=>s.server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+s.server.address().port;
    delete process.env.ATENDIMENTO_PROTEGIDO;assert.equal((await fetch(base+'/health')).status,503);
    await assert.rejects(require('./tests/fixtures/socket-realtime.cjs').conectarSocket(base,'fixture'));
    const a=s.inicializarAplicacao(),b=s.inicializarAplicacao();assert.equal(a,b);await assert.rejects(a);assert.equal(s.server.listening,false);console.log('BARREIRA_OK');})().catch(()=>{process.exitCode=1;});`;
    const r=spawnSync(process.execPath,['-e',script],{cwd:require('node:path').join(__dirname,'..'),encoding:'utf8',windowsHide:true,timeout:10000});
    assert.equal(r.status,0,r.stderr);assert.match(r.stdout,/BARREIRA_OK/);assert.doesNotMatch(r.stderr,/NAO_CONECTAR/);
});
