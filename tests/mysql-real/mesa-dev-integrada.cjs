'use strict';
// Integração explícita: servidor real, HTTP, JWT, Socket.IO, Edge e MySQL dev.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto'),{spawn}=require('node:child_process');
const o=require('../../scripts/mesa-dev-operacoes'),{conectarSocket}=require('../fixtures/socket-realtime.cjs');
const pausa=ms=>new Promise(r=>setTimeout(r,ms));
async function executar(e){
    o.pastaPrivada(e.pasta);const cfg=o.cfg();
    if(!require('../../src/services/atendimento/runtime').validarIntencaoAtivacao(cfg)||!require('../../src/services/mesa-astral/runtime').validarConfiguracao(cfg))throw Error('ATIVACAO_INCOMPLETA');
    const {PrismaClient}=require('@prisma/client');
    const db=new PrismaClient({datasources:{db:{url:cfg.DATABASE_URL}},log:[]});
    const limparURL=require('../../src/db/destinos').criarUrl('taro_migrate',o.DEV,e.senha);require('../../scripts/mysql-integration-safety').validarLimpeza(limparURL);e.senha=null;
    const limpeza=new PrismaClient({datasources:{db:{url:limparURL}},log:[]});
    const prefixo='e331e1-'+randomUUID(),emails=[],sockets=[];
    const r={resultado:'EM_EXECUCAO',realMySQL:true,prefixo,casos:[],limpeza:'NAO_EXECUTADA'};
    const arquivo=path.join(e.pasta,'testes-integrados-'+randomUUID()+'.json');r.relatorio=arquivo;
    const gravar=()=>fs.writeFileSync(arquivo,JSON.stringify(r,null,2));
    let processo,baseline,c,t,terceiro,id,sc,st,mesa,heartbeat;
    const base='http://127.0.0.1:'+Number(cfg.PORT||3000);
    async function http(rota,{token,method='GET',body,chave}={}){
        const res=await fetch(base+rota,{method,signal:AbortSignal.timeout(15000),headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{}),...(chave?{'Idempotency-Key':chave}:{})},...(body?{body:JSON.stringify(body)}:{})});
        return {status:res.status,body:await res.json()};
    }
    async function iniciar(){
        await new Promise((resolve,reject)=>{const s=require('node:net').connect({host:'127.0.0.1',port:Number(cfg.PORT||3000)});s.on('connect',()=>{s.destroy();reject(Error('PORTA_OCUPADA'));});s.on('error',err=>{s.destroy();err.code==='ECONNREFUSED'?resolve():reject(Error('PORTA_NAO_VERIFICADA'));});});
        processo=spawn(process.execPath,['--env-file=.env','server.js'],{cwd:o.raiz,env:o.ambiente(),windowsHide:true,stdio:'ignore'});
        for(let i=0;i<150;i++){if(processo.exitCode!==null)throw Error('BOOTSTRAP_REAL_FALHOU');try{const h=await http('/health');if(h.status===200&&h.body.persistencia==='mysql')return;}catch{}await pausa(100);}throw Error('BOOTSTRAP_TIMEOUT');
    }
    async function parar(){
        clearInterval(heartbeat);for(const s of sockets)s.fechar();
        if(processo&&processo.exitCode===null&&processo.signalCode===null){processo.kill('SIGTERM');await Promise.race([new Promise(resolve=>processo.once('exit',resolve)),pausa(15000).then(()=>{throw Error('ENCERRAMENTO_TIMEOUT');})]);}
        processo=null;
        for(let i=0;i<100;i++){const [l]=await db.$queryRaw`SELECT IS_USED_LOCK('taromediunico_dev:atendimento:TEMPO_V1') dono`;if(!l.dono)return;await pausa(100);}throw Error('LOCK_NAO_LIBERADO');
    }
    async function caso(nome,fn){r.cenarioAtual=nome;gravar();const detalhes=await fn();r.casos.push({nome,resultado:'APROVADO',...(detalhes?{detalhes}:{})});gravar();}
    async function conta(tipo){
        const email=`${prefixo}-${emails.length}@example.test`,senha=randomUUID()+'!Aa9';emails.push(email);
        const u=await db.usuario.create({data:{nome:prefixo,email,senha:require('bcryptjs').hashSync(senha,10),tipo,
            ...(tipo==='CLIENTE'?{saldoCentavos:100000}:{perfilTarologo:{create:{bio:'Teste identificado Mesa 332D',status:'APROVADO',disponivel:true,valorMinutoCentavos:300}}})}});
        if(tipo==='CLIENTE')await db.movimentoCarteira.create({data:{idUsuario:u.id,tipo:'CREDITO_DEMO',valorCentavos:100000,chaveIdempotencia:prefixo+':credito:'+u.id}});
        const login=await http('/auth/login',{method:'POST',body:{email,senha}});assert.equal(login.status,200);return {...u,senha,token:login.body.token};
    }
    async function entrar(conta){const s=await conectarSocket(base,conta.token,{timeoutAck:12000});sockets.push(s);const entrada=await s.emitir('entrar_sala',id);assert.equal(entrada.ok,true);assert.equal(entrada.mesaAstral,true);
        s.geracao=entrada.geracaoSala;s.seq=0;return s;}
    async function pronto(s){const x=await s.emitir('atendimento_pronto',{idConsulta:id,geracaoSala:s.geracao,sequencia:++s.seq,pronto:true});assert.equal(x.ok,true);}
    function pulsar(){clearInterval(heartbeat);heartbeat=setInterval(()=>{for(const s of[sc,st])if(s.connected)s.emitir('atendimento_presenca',{idConsulta:id,geracaoSala:s.geracao,sequencia:++s.seq}).catch(()=>{});},2000);}
    const comando=(acao,extra={})=>({idConsulta:id,operacaoId:randomUUID(),instancia:mesa.instancia,revisao:mesa.revisao,acao,...extra});
    async function agir(acao,extra={}){await pausa(140);const x=await st.emitir('mesa_comando',comando(acao,extra));assert.equal(x.ok,true);mesa=x.mesa;return x;}
    const semOcultas=m=>assert.ok(m.cartas.every(k=>k.revelada?!!k.carta:!Object.hasOwn(k,'carta')));
    try{
        await o.identidade(db,'taro_dev');await o.identidade(limpeza,'taro_migrate');await o.agregado(db);
        baseline=await o.fotografia(limpeza,o.DEV);await iniciar();
        await caso('1. Servidor principal protegido e agendamento real com contas sintéticas',async()=>{
            c=await conta('CLIENTE');t=await conta('TAROLOGO');terceiro=await conta('CLIENTE');
            const ag=await http('/consultas',{method:'POST',token:c.token,chave:prefixo+':agendar',body:{idTarologo:t.id,dataHora:new Date(Date.now()+2500).toISOString(),duracaoMinutos:10}});assert.equal(ag.status,201);id=ag.body.consulta.id;
            assert.ok(await db.atendimentoConsulta.findUnique({where:{idConsulta:id}}));
            sc=await entrar(c);st=await entrar(t);await pronto(sc);await pronto(st);pulsar();await pausa(2600);
            const a=await http(`/consultas/${id}/atendimento`,{token:t.token});assert.equal(a.body.atendimento.podeIniciar,true);
            const start=await http(`/consultas/${id}/status`,{method:'PATCH',token:t.token,body:{status:'EM_ANDAMENTO',revisaoAtendimento:a.body.atendimento.revisao}});assert.equal(start.status,200);assert.equal(start.body.consulta.status,'EM_ANDAMENTO');
        });
        await caso('2. Petit Lenormand, método compatível, sorteio privado e distribuição sem repetição',async()=>{
            mesa=(await st.emitir('mesa_obter',{idConsulta:id})).mesa;
            await agir('selecionar',{sistema:'petit-lenormand',metodo:'linha-tres'});await agir('embaralhar');await agir('distribuir');semOcultas(mesa);
            const cartas=await db.cartaTiragemAstral.findMany({where:{idTiragem:mesa.tiragemId},orderBy:{ordem:'asc'}});assert.equal(cartas.length,36);assert.equal(new Set(cartas.map(c=>c.cartaId)).size,36);
            const pos=await db.posicaoMesaAstral.findMany({where:{idTiragem:mesa.tiragemId},orderBy:{posicao:'asc'}});assert.deepEqual(pos.map(c=>c.cartaId),cartas.slice(0,3).map(c=>c.cartaId));
        });
        await caso('3. Revelação individual sincronizada pela outbox confirmada',async()=>{
            await agir('revelar',{posicao:0});const ev=await sc.esperar('mesa_atualizada',m=>m.revisao===mesa.revisao);assert.deepEqual(ev,mesa);semOcultas(ev);
            const op=await db.operacaoMesaAstral.findUnique({where:{idConsulta_revisao:{idConsulta:id,revisao:mesa.revisao}}});assert.equal(op.eventoId,ev.eventoId);
            assert.equal(mesa.cartas.filter(c=>c.revelada).length,1);
        });
        await caso('4. Cliente, terceiro, JWT inválido, método incompatível e falta de sala recusados',async()=>{
            assert.equal((await sc.emitir('mesa_comando',comando('revelar',{posicao:1}))).ok,false);
            assert.equal((await http(`/consultas/${id}/mesa`,{token:terceiro.token})).status,403);
            assert.equal((await http(`/consultas/${id}/mesa`,{token:'invalido'})).status,401);
            const fora=await conectarSocket(base,t.token);sockets.push(fora);assert.equal((await fora.emitir('mesa_comando',comando('revelar',{posicao:1}))).ok,false);
            await pausa(140);assert.equal((await st.emitir('mesa_comando',comando('selecionar',{sistema:'tarot',metodo:'inexistente'}))).ok,false);
            const a=await sc.emitir('enviar_mensagem',{idConsulta:id,mensagem:'Teste identificado '+prefixo});assert.equal(a.ok,true);await st.esperar('receber_mensagem',x=>x.mensagem.includes(prefixo));
        });
        await caso('5. Refresh, responsividade, linhas e cronômetro no Edge com MySQL real',async()=>
            require('./mesa-dev-browser.cjs').verificarBrowser({base,cliente:c,tarologo:t,idConsulta:id}));
        await caso('6. Retentativa idempotente, colisão de UUID e revisão antiga',async()=>{
            const op=await db.operacaoMesaAstral.findFirst({where:{idConsulta:id,acao:'revelar'},orderBy:{revisao:'desc'}});
            const cmd={idConsulta:id,instancia:mesa.instancia,revisao:op.revisao-1,operacaoId:op.operacaoId,acao:'revelar',posicao:0};
            await pausa(140);assert.equal((await st.emitir('mesa_comando',cmd)).alterou,false);
            await pausa(140);assert.equal((await st.emitir('mesa_comando',{...cmd,posicao:2})).codigo,'OPERACAO_REUTILIZADA');
            await pausa(140);assert.equal((await st.emitir('mesa_comando',comando('revelar',{revisao:0,posicao:2}))).ok,false);
        });
        await caso('7. MySQL concorrente: bloqueio real e dois sockets disputando a revisão',async()=>{
            await pausa(140); // A tentativa inválida anterior também consome o limite do socket.
            let liberar,entrado;const entrada=new Promise(r=>{entrado=r;}),sinal=new Promise(r=>{liberar=r;});
            const lock=db.$transaction(async tx=>{await tx.$queryRaw`SELECT id FROM Consulta WHERE id=${id} FOR UPDATE`;entrado();await sinal;},{timeout:15000});await entrada;
            const outro=await conectarSocket(base,t.token,{timeoutAck:12000});sockets.push(outro);
            let respondeu=false;const p=st.emitir('mesa_comando',comando('revelar',{posicao:1})).then(x=>{respondeu=true;return x;});await pausa(200);assert.equal(respondeu,false);liberar();await lock;const x=await p;assert.equal(x.ok,true);mesa=x.mesa;
            const outroEntrada=await outro.emitir('entrar_sala',id);assert.equal(outroEntrada.ok,true);
            await pausa(140);const a=comando('revelar',{posicao:2}),b=comando('revelar',{posicao:2});
            const ambos=await Promise.all([st.emitir('mesa_comando',a),outro.emitir('mesa_comando',b)]);assert.equal(ambos.filter(r=>r.ok).length,1);mesa=ambos.find(r=>r.ok).mesa;outro.fechar();
        });
        await caso('8. Recuperação da mesma tiragem após reinício real do processo Node',async()=>{
            const antes=structuredClone(mesa),pidAntes=processo.pid;await parar();await iniciar();assert.notEqual(processo.pid,pidAntes);
            sc=await entrar(c);st=await entrar(t);const atual=await st.emitir('mesa_obter',{idConsulta:id});assert.deepEqual(atual.mesa,antes);semOcultas(atual.mesa);
            const a=await http(`/consultas/${id}/atendimento`,{token:t.token});assert.equal(a.body.atendimento.podeEnviar,false);
            await pronto(sc);await pronto(st);pulsar();mesa=atual.mesa;
        });
        await caso('9. Nova tiragem preserva histórico e cartas ocultas',async()=>{
            await agir('encerrar');await agir('selecionar',{sistema:'petit-lenormand',metodo:'linha-tres'});await agir('embaralhar');await agir('distribuir');await agir('revelar',{posicao:0});
            const h=await http(`/consultas/${id}/mesa/historico`,{token:c.token});assert.equal(h.status,200);assert.equal(h.body.tiragens.length,2);semOcultas(h.body.tiragens[0]);assert.ok(h.body.tiragens.every(t=>t.somenteLeitura));
        });
        await caso('10. Encerramento integrado: hook, liquidação, estorno único e cronômetro real',async()=>{
            const a=await http(`/consultas/${id}/atendimento`,{token:t.token});const x=await http(`/consultas/${id}/status`,{token:t.token,method:'PATCH',body:{status:'FINALIZADO',revisaoAtendimento:a.body.atendimento.revisao}});assert.equal(x.status,200);assert.equal(x.body.atendimento.estadoLiquidacao,'CONCLUIDA');
            const at=await db.atendimentoConsulta.findUnique({where:{idConsulta:id}});assert.ok(at.tempoFaturavelMs>0);assert.equal(at.cobradoCentavos,Math.min(3000,Math.floor(at.tempoFaturavelMs*300/60000)));assert.equal(at.estornoCentavos,3000-at.cobradoCentavos);
            assert.equal(await db.movimentoCarteira.count({where:{idConsulta:id,tipo:'ESTORNO_CONSULTA'}}),at.estornoCentavos>0?1:0);
            const tir=await db.tiragemAstral.findUnique({where:{id:mesa.tiragemId}});assert.equal(tir.fase,'ENCERRADA');assert.ok(tir.encerradaEm);
            const novo=await http(`/consultas/${id}/status`,{token:t.token,method:'PATCH',body:{status:'FINALIZADO',revisaoAtendimento:at.revisao===undefined?0:Number(at.revisao)}});assert.equal(novo.status,200);
            return {tempoFaturavelMs:at.tempoFaturavelMs,cobradoCentavos:at.cobradoCentavos,estornoCentavos:at.estornoCentavos};
        });
        await caso('11. Histórico visual após encerramento sem presença faturável ou comando',async()=>{
            const a=await db.atendimentoConsulta.findUnique({where:{idConsulta:id}}),n=await db.presencaAtendimento.count({where:{idConsulta:id}});
            const browser=await require('./mesa-dev-browser.cjs').verificarBrowser({base,cliente:c,tarologo:t,idConsulta:id,historico:true});
            assert.equal(await db.presencaAtendimento.count({where:{idConsulta:id}}),n);const depois=await db.atendimentoConsulta.findUnique({where:{idConsulta:id}});assert.equal(depois.tempoFaturavelMs,a.tempoFaturavelMs);
            const s=await conectarSocket(base,t.token);sockets.push(s);assert.equal((await s.emitir('entrar_sala',id)).ok,false);assert.equal((await s.emitir('mesa_comando',comando('revelar',{posicao:1}))).ok,false);
            const h=await s.emitir('mesa_historico_obter',{idConsulta:id});assert.equal(h.ok,true);semOcultas(h.tiragens[0]);return browser;
        });
        await caso('12. Reinício conserva encerramento e snapshots somente leitura',async()=>{
            await parar();await iniciar();const m=await http(`/consultas/${id}/mesa`,{token:c.token});assert.equal(m.status,200);assert.equal(m.body.mesa.somenteLeitura,true);semOcultas(m.body.mesa);assert.equal(m.body.mesa.fase,'ENCERRADA');
        });
        r.resultado='APROVADO';
    }catch(err){r.resultado='FALHOU';r.casos.push({nome:r.cenarioAtual,resultado:'FALHOU',codigo:/^[A-Z_0-9]+$/.test(err.code||err.message||'')?(err.code||err.message):'FALHA_PRIVADA_SUPRIMIDA',
        ...(err.code==='ERR_ASSERTION'?{asserção:{operador:err.operator,esperado:['number','boolean'].includes(typeof err.expected)?err.expected:'VALOR_SUPRIMIDO',observado:['number','boolean'].includes(typeof err.actual)?err.actual:'VALOR_SUPRIMIDO'}}:{})});}
    finally{
        try{await parar();await require('../../scripts/mysql-integration-safety').limparProprios(limpeza,emails,prefixo,{mesa:true});
            if(o.json(await o.fotografia(limpeza,o.DEV))!==o.json(baseline))throw Error('BASELINE_DIVERGENTE');r.limpeza='CONFIRMADA';r.dadosPreexistentesPreservados=true;
        }catch(err){r.limpeza='PENDENTE_REVISAO';r.limpezaCodigo=/^[A-Z_]+$/.test(err.message||'')?err.message:err.code||'FALHA_SUPRIMIDA';}
        await db.$disconnect();await limpeza.$disconnect();gravar();
    }
    return r;
}
if(require.main===module)(async()=>{let s='';for await(const b of process.stdin){s+=b;if(Buffer.byteLength(s)>16384)throw Error('ENTRADA_RECUSADA');}const r=await executar(JSON.parse(s));console.log(JSON.stringify(r));if(r.resultado!=='APROVADO'||r.limpeza!=='CONFIRMADA')process.exitCode=1;})().catch(()=>{console.error('TESTE_DEV_INTEGRADO_RECUSADO');process.exitCode=1;});
module.exports={executar};
