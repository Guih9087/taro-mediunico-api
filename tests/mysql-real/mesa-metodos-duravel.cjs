'use strict';
// Commit real somente de fixtures identificadas. Sem bootstrap/worker global:
// nenhum atendimento anterior é processado. Limpeza pelo guardião já existente.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto'),o=require('../../scripts/mesa-dev-operacoes');
const {conectarSocket}=require('../fixtures/socket-realtime.cjs'),pausa=ms=>new Promise(r=>setTimeout(r,ms));
async function executar(e){
    if(!e||typeof e.senha!=='string'||!e.senha||typeof e.relatorio!=='string'||
        fs.realpathSync.native(path.dirname(path.resolve(e.relatorio)))!==fs.realpathSync.native(os.tmpdir())||
        !/^mesa333-real-[a-f0-9-]{36}\.json$/.test(path.basename(e.relatorio))||fs.existsSync(e.relatorio))throw Error('ENTRADA_RECUSADA');
    if(['DEBUG','NODE_DEBUG','RUST_LOG','NODE_OPTIONS','PRISMA_LOG_LEVEL','MYSQL_PWD'].some(k=>process.env[k]))throw Error('AMBIENTE_RECUSADO');
    const cfg=o.cfg(),{PrismaClient,Prisma}=require('@prisma/client');
    require('../../src/services/atendimento/preflight').verificarClient(Object.fromEntries(Prisma.dmmf.datamodel.models.map(m=>[m.name[0].toLowerCase()+m.name.slice(1),{}])),Prisma,{mesa:true});
    const url=require('../../src/db/destinos').criarUrl('taro_migrate','taromediunico_dev',e.senha);require('../../scripts/mysql-integration-safety').validarLimpeza(url);e.senha=null;
    process.env.NODE_ENV='test';process.env.DATABASE_MODE='memory';process.env.JWT_SECRET=randomUUID()+randomUUID();delete process.env.MESA_ASTRAL_DEV;
    const db=new PrismaClient({datasources:{db:{url:cfg.DATABASE_URL}},log:[]}),limpeza=new PrismaClient({datasources:{db:{url}},log:[]}),observador=new PrismaClient({datasources:{db:{url:cfg.DATABASE_URL}},log:[]});
    const prefixo='e331e1-'+randomUUID(),emails=[],sockets=[];
    const r={resultado:'EM_EXECUCAO',realMySQL:true,commitDuravel:false,prefixo,casos:[],limpeza:'NAO_EXECUTADA'};
    const gravar=()=>fs.writeFileSync(e.relatorio,JSON.stringify(r,null,2));gravar();
    let lock,http,io,coord,baseline,id,c,t,sc,st,mesa,heartbeat;
    async function caso(nome,fn){r.cenario=nome;gravar();const detalhes=await fn();r.casos.push({nome,resultado:'APROVADO',...(detalhes?{detalhes}:{})});gravar();}
    function token(u){return require('jsonwebtoken').sign({id:u.id,email:u.email,tipo:u.tipo},process.env.JWT_SECRET,{expiresIn:'1h'});}
    async function api(rota,usuario,body,chave,method=body?'POST':'GET'){
        const res=await fetch(http.base+rota,{method,headers:{Authorization:'Bearer '+token(usuario),...(body?{'Content-Type':'application/json'}:{}),...(chave?{'Idempotency-Key':chave}:{})},...(body?{body:JSON.stringify(body)}:{})});
        return{status:res.status,body:await res.json()};
    }
    async function entrar(u){const s=await conectarSocket(http.base,token(u),{timeoutAck:12000});sockets.push(s);const a=await s.emitir('entrar_sala',id);assert.equal(a.ok,true);s.geracao=a.geracaoSala;s.seq=0;return s;}
    async function pronto(s,valor){assert.equal((await s.emitir('atendimento_pronto',{idConsulta:id,geracaoSala:s.geracao,sequencia:++s.seq,pronto:valor})).ok,true);}
    const comando=(acao,extra={})=>({idConsulta:id,instancia:mesa.instancia,revisao:mesa.revisao,operacaoId:randomUUID(),acao,...extra});
    async function agir(acao,extra){await pausa(140);const a=await st.emitir('mesa_comando',comando(acao,extra));assert.equal(a.ok,true);mesa=a.mesa;return a;}
    async function recuperarEmProcessoNovo(){
        const filho=require('node:child_process').fork(path.join(__dirname,'mesa-dev-recuperar.cjs'),[],{env:o.ambiente(),windowsHide:true,stdio:['ignore','ignore','ignore','ipc']});
        let timer;try{return await new Promise((resolve,reject)=>{
            let recebido;timer=setTimeout(()=>{filho.kill();reject(Error('RECUPERACAO_TIMEOUT'));},15000);
            filho.once('message',r=>{recebido=r;});filho.once('error',()=>reject(Error('RECUPERACAO_PROCESSO')));
            filho.once('exit',codigo=>{if(codigo===0&&recebido?.ok)resolve(recebido.mesa);else reject(Error('RECUPERACAO_PROCESSO'));});
            filho.send({prefixo,idConsulta:id,token:token(c),jwtSecret:process.env.JWT_SECRET});
        });}finally{clearTimeout(timer);}
    }
    const seguro=m=>assert.ok(m.cartas.every(p=>p.revelada?!!p.carta:!Object.hasOwn(p,'carta')));
    try{
        await o.identidade(db,'taro_dev');await o.identidade(limpeza,'taro_migrate');
        await require('../../scripts/mysql-readonly').verificarConexao(url,'taro_migrate','taromediunico_dev');
        lock=await require('../../src/services/atendimento/exclusividade').adquirirExclusividade(new PrismaClient({datasources:{db:{url:cfg.DATABASE_URL}},log:[]}));
        baseline=await o.fotografia(limpeza,'taromediunico_dev');
        const autenticar=(...a)=>require('../../src/middlewares/auth.middlewares').verificarToken(...a);
        const criarMesa=extra=>require('../../src/services/mesa-astral/servico-persistente').criarServicoPersistente({prisma:db,autenticar,validarExecucao:lock.validar,...extra});
        const servico=criarMesa();
        const financeiro=require('../../src/services/atendimento/servico-persistente').criarServicoPersistente({prisma:db,habilitado:true,inicioPolitica:cfg.ATENDIMENTO_INICIO_POLITICA,
            validarExecucao:lock.validar,aoEncerrarEmTransacao:servico.registrarEncerramentoEmTransacao});
        const eventos=require('../../src/services/consulta-eventos.service');
        coord=require('../../src/services/atendimento/coordenador').criarCoordenador({servico:financeiro,publicar:eventos.publicarAtendimento,publicarConsulta:eventos.publicarEstadoConsulta});
        http=await require('../fixtures/agendamento-http-transacional.cjs').abrirHTTP({prisma:db,protegido:coord,mesa:servico});
        io=new(require('socket.io').Server)(http.server);require('../../src/services/chat.service').registrarChat(io,{exigirPronto:()=>{}});
        async function usuario(tipo,sufixo){const email=prefixo+'-'+sufixo+'@example.test';emails.push(email);return db.usuario.create({data:{nome:prefixo,email,senha:'SEM_LOGIN_SINTETICO',tipo,
            ...(tipo==='CLIENTE'?{saldoCentavos:100000}:{perfilTarologo:{create:{bio:'Sintetico Mesa 333A',status:'APROVADO',disponivel:true,valorMinutoCentavos:300}}})}});}
        c=await usuario('CLIENTE','cliente');t=await usuario('TAROLOGO','tarologo');
        await db.movimentoCarteira.create({data:{idUsuario:c.id,tipo:'CREDITO_DEMO',valorCentavos:100000,chaveIdempotencia:prefixo+':credito'}});
        await caso('Agendamento HTTP com commit durável, replay e leitura em outro PrismaClient',async()=>{
            const body={idTarologo:t.id,dataHora:new Date(Date.now()+2000).toISOString(),duracaoMinutos:10},chave=prefixo+':agendar';
            const a=await api('/consultas',c,body,chave);assert.equal(a.status,201);id=a.body.consulta.id;
            assert.deepEqual(await api('/consultas',c,body,chave),a);
            const lida=await observador.consulta.findUnique({where:{id}});assert.ok(lida);assert.equal(lida.criadoEm.toISOString(),a.body.consulta.criadoEm);
            assert.equal(await observador.movimentoCarteira.count({where:{idConsulta:id,tipo:'DEBITO_CONSULTA'}}),1);
            assert.ok(await observador.atendimentoConsulta.findUnique({where:{idConsulta:id}}));r.commitDuravel=true;
        });
        sc=await entrar(c);st=await entrar(t);await pronto(sc,true);await pronto(st,true);await pausa(2100);
        let a=await api(`/consultas/${id}/atendimento`,t);assert.equal((await api(`/consultas/${id}/status`,t,{status:'EM_ANDAMENTO',revisaoAtendimento:a.body.atendimento.revisao},null,'PATCH')).status,200);
        await pronto(sc,false);await pronto(st,false);
        heartbeat=setInterval(()=>{for(const s of[sc,st])if(s?.connected)s.emitir('atendimento_presenca',{idConsulta:id,geracaoSala:s.geracao,sequencia:++s.seq}).catch(()=>{});},2000);
        // Publica exclusivamente operações desta consulta; pendências anteriores não são tocadas.
        function escopoOutbox(cliente){return new Proxy(cliente,{get(alvo,k){
            if(k==='$transaction')return(fn,op)=>alvo.$transaction(tx=>fn(escopoOutbox(tx)),op);
            if(k==='operacaoMesaAstral')return new Proxy(alvo[k],{get(delegate,metodo){if(metodo==='findFirst')return args=>delegate.findFirst({...args,where:{...args.where,idConsulta:id}});const v=delegate[metodo];return typeof v==='function'?v.bind(delegate):v;}});
            const v=alvo[k];return typeof v==='function'?v.bind(alvo):v;}});}
        const outbox=require('../../src/services/mesa-astral/outbox').criarOutbox({prisma:escopoOutbox(db),validarExecucao:lock.validar,publicar:async(sala,evento,d)=>io.to(sala).emit(evento,d)});
        const ctx={token:token(t),salaAutorizada:q=>q===id};
        const antigo=criarMesa({catalogoAtual:()=>structuredClone(require('../fixtures/lenormand-catalogo-v1.json'))});
        mesa=(await antigo.obter(ctx,id)).mesa;
        for(const [acao,extra]of [['selecionar',{sistema:'petit-lenormand',metodo:'linha-tres'}],['embaralhar',{}],['distribuir',{}],['revelar',{posicao:1}],['encerrar',{}]])mesa=(await antigo.comandar(ctx,comando(acao,extra))).mesa;
        const legadoId=mesa.tiragemId,legado=await observador.tiragemAstral.findUnique({where:{id:legadoId}}),legadoCartas=await observador.cartaTiragemAstral.findMany({where:{idTiragem:legadoId},orderBy:{ordem:'asc'}});
        await outbox.processar();
        const saldoAntes=(await db.usuario.findUnique({where:{id:c.id}})).saldoCentavos;
        const tempoAntes=(await db.atendimentoConsulta.findUnique({where:{idConsulta:id}})).tempoFaturavelMs;
        for(const [sistema,metodo,n,total]of [
            ['petit-lenormand','carta-unica',1,36],['petit-lenormand','linha-tres',3,36],['petit-lenormand','linha-cinco',5,36],['petit-lenormand','quadro-nove',9,36],['petit-lenormand','mesa-real',36,36],
            ['tarot-marselha','marselha-carta-unica',1,78],['tarot-marselha','marselha-linha-tres',3,78],['tarot-marselha','marselha-linha-cinco',5,78],['tarot-marselha','marselha-cruz',5,78]])await caso(`${metodo}: persistência, sincronização, repetição, concorrência e reconexão`,async()=>{
            const inicial=await st.emitir('mesa_obter',{idConsulta:id});mesa=inicial.mesa;
            assert.equal(inicial.sistemasDisponiveis[0].metodos.length,5);
            assert.equal(inicial.sistemasDisponiveis.find(s=>s.id==='tarot-marselha').metodos.length,4);
            await agir('selecionar',{sistema,metodo});await agir('embaralhar');await agir('distribuir');
            assert.equal(mesa.cartas.length,n);seguro(mesa);
            const ordem=await observador.cartaTiragemAstral.findMany({where:{idTiragem:mesa.tiragemId}});assert.equal(ordem.length,total);assert.equal(new Set(ordem.map(p=>p.cartaId)).size,total);
            const pos=await observador.posicaoMesaAstral.findMany({where:{idTiragem:mesa.tiragemId}});assert.equal(new Set(pos.map(p=>p.cartaId)).size,n);
            await pausa(140);const cmd=comando('revelar',{posicao:0});const x=await st.emitir('mesa_comando',cmd);assert.equal(x.ok,true);mesa=x.mesa;
            await pausa(140);assert.equal((await st.emitir('mesa_comando',cmd)).alterou,false);
            await outbox.processar();const publico=await sc.esperar('mesa_atualizada',d=>d.eventoId===mesa.eventoId);assert.deepEqual(publico,mesa);seguro(publico);
            sc.fechar();sc=await entrar(c);const recuperado=await sc.emitir('mesa_obter',{idConsulta:id});assert.deepEqual(recuperado.mesa,mesa);
            assert.deepEqual((await criarMesa().obter(ctx,id)).mesa,mesa);
            if(sistema==='tarot-marselha'){
                assert.deepEqual(await recuperarEmProcessoNovo(),mesa);assert.deepEqual(await recuperarEmProcessoNovo(),mesa);
            }
            const outro=await entrar(t);await pausa(140);
            const acao=n===1?'encerrar':'revelar';const comandos=[comando(acao,n===1?{}:{posicao:1}),comando(acao,n===1?{}:{posicao:n-1})];
            const disputas=await Promise.all([st.emitir('mesa_comando',comandos[0]),outro.emitir('mesa_comando',comandos[1])]);
            assert.equal(disputas.filter(r=>r.ok).length,1);mesa=disputas.find(r=>r.ok).mesa;outro.fechar();
            assert.equal((await sc.emitir('mesa_comando',comando('selecionar',{sistema,metodo}))).ok,false);
            if(mesa.fase!=='ENCERRADA')await agir('encerrar');await outbox.processar();
            const hist=await servico.historico({token:token(c)},id);const tiragemHistorica=hist.tiragens.find(t=>t.id===mesa.tiragemId);assert.equal(tiragemHistorica.cartas.length,n);assert.equal(tiragemHistorica.metodoDetalhes.versao,1);seguro(tiragemHistorica);
        });
        await caso('Catálogo histórico 1 e registros financeiros anteriores às ações da Mesa preservados',async()=>{
            assert.deepEqual(await observador.tiragemAstral.findUnique({where:{id:legadoId}}),legado);
            assert.deepEqual(await observador.cartaTiragemAstral.findMany({where:{idTiragem:legadoId},orderBy:{ordem:'asc'}}),legadoCartas);
            assert.equal((await db.usuario.findUnique({where:{id:c.id}})).saldoCentavos,saldoAntes);
            assert.equal((await db.atendimentoConsulta.findUnique({where:{idConsulta:id}})).tempoFaturavelMs,tempoAntes);
        });
        await caso('Finalização protegida, estorno único e recusa de comandos/histórico somente leitura',async()=>{
            a=await api(`/consultas/${id}/atendimento`,t);
            const fim=await api(`/consultas/${id}/status`,t,{status:'FINALIZADO',revisaoAtendimento:a.body.atendimento.revisao},null,'PATCH');assert.equal(fim.status,200);
            assert.equal(fim.body.atendimento.estadoLiquidacao,'CONCLUIDA');assert.equal(await db.movimentoCarteira.count({where:{idConsulta:id,tipo:'ESTORNO_CONSULTA'}}),1);
            const s=await conectarSocket(http.base,token(t));sockets.push(s);assert.equal((await s.emitir('mesa_comando',comando('selecionar',{sistema:'petit-lenormand',metodo:'carta-unica'}))).ok,false);
            const h=await api(`/consultas/${id}/mesa/historico`,c);assert.equal(h.status,200);assert.equal(h.body.tiragens.length,10);assert.ok(h.body.tiragens.every(t=>t.somenteLeitura));
        });
        r.resultado='APROVADO';
    }catch(err){r.resultado='FALHOU';r.codigo=err.code||(/^[A-Z_]+$/.test(err.message||'')?err.message:'FALHA_PRIVADA_SUPRIMIDA');}
    finally{
        clearInterval(heartbeat);coord?.dispose();for(const s of sockets)s.fechar();
        if(io)await new Promise(resolve=>io.close(resolve));if(http)await http.encerrar();
        try{if(emails.length)await require('../../scripts/mysql-integration-safety').limparProprios(limpeza,emails,prefixo,{mesa:true});
            if(baseline)assert.equal(o.json(await o.fotografia(limpeza,'taromediunico_dev')),o.json(baseline));
            r.limpeza='CONFIRMADA';r.dadosPreexistentesPreservados=true;
        }catch(err){r.limpeza='PENDENTE_REVISAO';r.limpezaCodigo=err.code||'FALHA_LIMPEZA';}
        if(lock)await lock.encerrar();await db.$disconnect();await limpeza.$disconnect();await observador.$disconnect();r.concluido=true;gravar();
    }
    return r;
}
if(require.main===module)(async()=>{let s='';for await(const b of process.stdin){s+=b;if(Buffer.byteLength(s)>16384)throw Error('ENTRADA_RECUSADA');}const r=await executar(JSON.parse(s));console.log(JSON.stringify(r));if(r.resultado!=='APROVADO'||r.limpeza!=='CONFIRMADA')process.exitCode=1;})().catch(()=>{console.error('TESTE_DURAVEL_MESA_RECUSADO');process.exitCode=1;});
module.exports={executar};
