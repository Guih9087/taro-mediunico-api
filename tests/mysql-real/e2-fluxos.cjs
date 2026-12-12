'use strict';
// Runner E2 real, explícito e privado. Não descoberto pela suíte offline.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {spawn}=require('node:child_process'),{parseEnv}=require('node:util');
const raiz=path.resolve(__dirname,'../..');
const {criarUrl,validarApi}=require('../../src/db/destinos');
const {identidade,validarLimpeza,limparProprios}=require('../../scripts/mysql-integration-safety');
const {conectarSocket}=require('../fixtures/socket-realtime.cjs');
const CONFIRMACAO='TESTES_FINANCEIROS_SINTETICOS_E2_NO_DEV';
function validarIsolamentoInicial({consultasAtivas,atendimentosPendentes}){
    if(consultasAtivas!==0||atendimentosPendentes!==0)throw Error('TRABALHO_PREEXISTENTE_RECUSADO');
}
function validarResultadosAnteriores(previa){
    if(previa?.realMySQL!==true||previa.limpeza!=='CONFIRMADA'||previa.dadosPreexistentesPreservados!==true)throw Error('RESULTADOS_ANTERIORES_RECUSADOS');
    const casos=Array.from({length:10},(_,i)=>previa.casos?.find(c=>c.nome.startsWith((i+1)+'. ')));
    if(casos.some(c=>c?.resultado!=='APROVADO'))throw Error('RESULTADOS_ANTERIORES_RECUSADOS');
    return structuredClone(casos);
}
const pausa=ms=>new Promise(r=>setTimeout(r,ms));
const json=v=>JSON.stringify(v,(_,x)=>typeof x==='bigint'?x.toString():x);
async function executar(entrada){
    if(!entrada||Object.keys(entrada).filter(k=>k!=='somentePrazos').sort().join(',')!=='confirmacao,relatorio,senhaLimpeza'||
        Object.hasOwn(entrada,'somentePrazos')&&entrada.somentePrazos!==true||entrada.confirmacao!==CONFIRMACAO||typeof entrada.senhaLimpeza!=='string'||!entrada.senhaLimpeza)throw Error('ENTRADA_E2_RECUSADA');
    const somentePrazos=entrada.somentePrazos===true;
    const pasta=path.dirname(entrada.relatorio),basePrivada=fs.realpathSync.native(path.join(process.env.LOCALAPPDATA,'TaroMediunico','backups'));
    const rPasta=path.relative(basePrivada,fs.realpathSync.native(pasta));
    if(rPasta.startsWith('..')||path.isAbsolute(rPasta)||path.dirname(rPasta)!=='.'||!/^e2-[\w-]+$/.test(rPasta)||path.basename(entrada.relatorio)!==(somentePrazos?'testes-e2-prazos-resultado.json':'testes-e2-resultado.json')||fs.existsSync(entrada.relatorio))throw Error('RELATORIO_E2_RECUSADO');
    const backup=JSON.parse(fs.readFileSync(path.join(pasta,'resultado.json'),'utf8'));
    if(backup.resultado!=='BACKUP_E_RESTAURACAO_APROVADOS')throw Error('BACKUP_NAO_COMPROVADO');
    const cfg=parseEnv(fs.readFileSync(path.join(raiz,'.env'),'utf8'));validarApi(cfg);
    if(cfg.DATABASE_MODE!=='mysql'||!require('../../src/services/atendimento/runtime').validarIntencaoAtivacao(cfg))throw Error('ATIVACAO_NAO_CONFIGURADA');
    const {PrismaClient,Prisma}=require('@prisma/client');
    const db=new PrismaClient({datasources:{db:{url:cfg.DATABASE_URL}},log:[]});
    const limparUrl=criarUrl('taro_migrate','taromediunico_dev',entrada.senhaLimpeza);validarLimpeza(limparUrl);entrada.senhaLimpeza=null;
    const limpeza=new PrismaClient({datasources:{db:{url:limparUrl}},log:[]});
    const prefixo='e331e1-'+crypto.randomUUID(),emails=[],salas=[];
    const resultado={resultado:'EM_EXECUCAO',prefixo,realMySQL:true,casos:[],limpeza:'NAO_INICIADA',ativacaoConcluida:false};
    const progresso=()=>fs.writeFileSync(path.join(pasta,'testes-e2-progresso.json'),JSON.stringify(resultado,null,2));
    let apiChild=null,admin=null,baseline,finalPid;
    const systemEnv=()=>Object.fromEntries(['PATH','Path','SystemRoot','WINDIR','COMSPEC','PATHEXT','TEMP','TMP','LOCALAPPDATA'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]));
    const porta=Number(cfg.PORT||3000),base='http://127.0.0.1:'+porta;
    async function api(caminho,{method='GET',body,token,chave}={}){
        resultado.ultimaRequisicao={metodo:method,rota:caminho.replace(/\d+/g,':id'),status:null};
        const r=await fetch(base+caminho,{method,signal:AbortSignal.timeout(15000),headers:{...(body?{'content-type':'application/json'}:{}),...(token?{authorization:'Bearer '+token}:{}),...(chave?{'idempotency-key':chave}:{})},...(body?{body:JSON.stringify(body)}:{})});
        resultado.ultimaRequisicao.status=r.status;
        return {status:r.status,body:await r.json()};
    }
    async function livre(){for(let i=0;i<100;i++){const [r]=await db.$queryRaw`SELECT COALESCE(IS_USED_LOCK('taromediunico_dev:atendimento:TEMPO_V1'),0) AS dono`;if(Number(r.dono)===0)return;await pausa(100);}throw Error('EXCLUSIVIDADE_AINDA_OCUPADA');}
    async function iniciar(falhas=false,definitivo=false){
        await livre();
        await new Promise((resolve,reject)=>{
            const s=require('node:net').connect({host:'127.0.0.1',port:porta});
            s.once('connect',()=>{s.destroy();reject(Error('PORTA_OCUPADA'));});
            s.once('error',e=>{s.destroy();e.code==='ECONNREFUSED'?resolve():reject(Error('PORTA_NAO_VERIFICADA'));});
            s.setTimeout(2000,()=>{s.destroy();reject(Error('PORTA_NAO_VERIFICADA'));});
        });
        apiChild=spawn(process.execPath,['--env-file=.env',falhas?path.join(__dirname,'e2-servidor-falhas.cjs'):'server.js',...(falhas?['--e2-controlado']:[])],
            {cwd:raiz,env:systemEnv(),windowsHide:true,stdio:falhas?['ignore','ignore','ignore','ipc']:'ignore',detached:definitivo});
        for(let i=0;i<150;i++){
            if(apiChild.exitCode!==null||apiChild.signalCode!==null)throw Error('BOOTSTRAP_REAL_FALHOU');
            try{const r=await api('/health');if(r.status===200&&r.body.persistencia==='mysql')return;}catch{}
            await pausa(100);
        }
        throw Error('BOOTSTRAP_REAL_TIMEOUT');
    }
    async function parar(){
        for(const s of salas)s.fechar();
        if(!apiChild)return;
        const c=apiChild;apiChild=null;
        if(c.exitCode===null&&c.signalCode===null){c.kill('SIGTERM');for(let i=0;i<100&&c.exitCode===null&&c.signalCode===null;i++)await pausa(100);if(c.exitCode===null&&c.signalCode===null)throw Error('API_NAO_ENCERROU');}
        await livre();
    }
    async function caso(nome,fn){
        resultado.cenarioAtual=nome;progresso();
        try{const detalhes=await fn();resultado.casos.push({nome,resultado:'APROVADO',...(detalhes?{detalhes}:{})});progresso();return detalhes;}
        catch(e){const simples=v=>typeof v==='number'||typeof v==='boolean'||typeof v==='string'&&/^[A-Z_]{1,40}$/.test(v);resultado.casos.push({nome,resultado:'FALHOU',codigo:/^P\d{4}$/.test(e.code||'')?e.code:e.code==='ERR_ASSERTION'?'ERR_ASSERTION':'FALHA_CONTROLADA',...(e.code==='ERR_ASSERTION'&&simples(e.actual)&&simples(e.expected)?{obtido:e.actual,esperado:e.expected}:{})});progresso();throw e;}
    }
    async function assinaturaOriginal(){
        const dados={};
        for(const nome of ['usuario','perfilTarologo','consulta','mensagem','movimentoCarteira','avaliacao','operacaoIdempotente','atendimentoConsulta','presencaAtendimento','intervaloAtendimento','eventoAtendimento']){
            const linhas=await db[nome].findMany({orderBy:{[nome==='perfilTarologo'?'usuarioId':nome==='atendimentoConsulta'?'idConsulta':'id']:'asc'}});
            dados[nome]={quantidade:linhas.length,sha256:crypto.createHash('sha256').update(json(linhas)).digest('hex')};
        }
        return dados;
    }
    async function login(conta){const r=await api('/auth/login',{method:'POST',body:{email:conta.email,senha:conta.senha}});assert.equal(r.status,200);conta.token=r.body.token;conta.id=r.body.usuario.id;return conta;}
    let numero=0;
    async function par(rotulo){
        const c={email:`${prefixo}-${++numero}-cliente@example.test`,senha:crypto.randomBytes(32).toString('base64url')},t={email:`${prefixo}-${++numero}-tarologo@example.test`,senha:crypto.randomBytes(32).toString('base64url')};
        assert.equal(await db.usuario.count({where:{email:{in:[c.email,t.email]}}}),0);emails.push(c.email,t.email);
        assert.equal((await api('/clientes',{method:'POST',body:{nome:prefixo,email:c.email,senha:c.senha}})).status,201);
        assert.equal((await api('/tarologos',{method:'POST',body:{nome:prefixo,email:t.email,senha:t.senha,valorMinuto:3,valorConsulta:30}})).status,201);
        await login(c);await login(t);
        assert.equal((await api('/admin/tarologos/'+t.id+'/status',{method:'PATCH',token:admin.token,body:{status:'APROVADO',statusAnterior:'PENDENTE'}})).status,200);
        assert.equal((await api('/tarologos/'+t.id,{method:'PUT',token:t.token,body:{disponivel:true}})).status,200);
        await db.$transaction(async tx=>{
            const u=await tx.usuario.findUnique({where:{id:c.id}});assert.equal(u.nome,prefixo);assert.equal(u.email,c.email);assert.equal(u.saldoCentavos,0);
            await tx.movimentoCarteira.create({data:{idUsuario:c.id,idConsulta:null,tipo:'CREDITO_DEMO',valorCentavos:10000,chaveIdempotencia:`${prefixo}:${c.id}:credito`}});
            assert.equal((await tx.usuario.updateMany({where:{id:c.id,nome:prefixo,email:c.email,tipo:'CLIENTE',saldoCentavos:0},data:{saldoCentavos:{increment:10000}}})).count,1);
        },{isolationLevel:'Serializable'});
        return {c,t,rotulo};
    }
    async function agendar(p,{concorrente=false}={}){
        const inicio=Date.now()+4000,body={idTarologo:p.t.id,dataHora:new Date(inicio).toISOString(),duracaoMinutos:10},chave=`${prefixo}:${p.rotulo}:agendar`;
        const rr=await Promise.all(Array.from({length:concorrente?2:1},()=>api('/consultas',{method:'POST',token:p.c.token,body,chave})));
        const r=rr.find(r=>r.status===201);assert.ok(r);assert.ok(rr.every(x=>[201,409].includes(x.status)));
        const replay=await api('/consultas',{method:'POST',token:p.c.token,body,chave});assert.equal(replay.status,201);assert.deepEqual(replay.body,r.body);
        const id=r.body.consulta.id;assert.equal(await db.consulta.count({where:{idCliente:p.c.id}}),1);assert.equal(await db.movimentoCarteira.count({where:{idConsulta:id,tipo:'DEBITO_CONSULTA'}}),1);
        assert.ok(await db.atendimentoConsulta.findUnique({where:{idConsulta:id}}));
        return {p,id,inicio,fim:inicio+600000};
    }
    const estado=async f=>(await api(`/consultas/${f.id}/atendimento`,{token:f.p.c.token})).body.atendimento;
    async function mudar(f,status,rev){return api(`/consultas/${f.id}/status`,{method:'PATCH',token:f.p.t.token,body:{status,revisaoAtendimento:rev??(await estado(f)).revisao}});}
    async function sala(f,conta){
        const s=await conectarSocket(base,conta.token,{timeoutAck:12000}),entrada=await s.emitir('entrar_sala',f.id);assert.equal(entrada.ok,true);assert.equal(entrada.protecaoAtendimento,true);
        let seq=0,timer=null,ocupado=false,ultima=Promise.resolve();
        const evento=(nome,extra={})=>{ultima=ultima.catch(()=>{}).then(()=>s.emitir(nome,{idConsulta:f.id,geracaoSala:entrada.geracaoSala,sequencia:++seq,...extra}));return ultima;};
        const falhaHeartbeat=async codigo=>{
            clearInterval(timer);let encerrado=false;
            try{encerrado=(await estado(f))?.estado==='ENCERRADO';}catch{}
            if(!encerrado){(resultado.falhasHeartbeat??=[]).push({idConsulta:f.id,codigo,em:new Date().toISOString()});progresso();}
        };
        const r={socket:s,async pronto(){assert.equal((await evento('atendimento_pronto',{pronto:true})).ok,true);},
            iniciarHeartbeat(){timer=setInterval(async()=>{if(ocupado||!s.connected)return;ocupado=true;try{const a=await evento('atendimento_presenca');if(!a.ok)await falhaHeartbeat('ACK_RECUSADO');}catch(e){await falhaHeartbeat(e.message==='ACK ausente.'?'ACK_TIMEOUT':'SOCKET_INTERROMPIDO');}finally{ocupado=false;}},2000);},
            async pausarHeartbeat(){clearInterval(timer);await ultima.catch(()=>{});},fechar(){clearInterval(timer);s.fechar();}};
        salas.push(r);return r;
    }
    async function prepararInicio(f){
        f.sc=await sala(f,f.p.c);f.st=await sala(f,f.p.t);await f.sc.pronto();await f.st.pronto();f.sc.iniciarHeartbeat();f.st.iniciarHeartbeat();
        if(Date.now()<f.inicio-200){const antecipado=await mudar(f,'EM_ANDAMENTO');assert.equal(antecipado.status,409);}
        while(Date.now()<f.inicio+30)await pausa(Math.min(100,f.inicio+30-Date.now()));
        let r;for(let i=0;i<3;i++){r=await mudar(f,'EM_ANDAMENTO');if(r.status===200)break;assert.equal(r.status,409);await pausa(100);}assert.equal(r.status,200);
        assert.equal((await estado(f)).estado,'EM_ATENDIMENTO');
    }
    async function verificarFinancas(f){
        const c=await db.consulta.findUnique({where:{id:f.id}}),a=await db.atendimentoConsulta.findUnique({where:{idConsulta:f.id}}),ms=await db.movimentoCarteira.findMany({where:{idConsulta:f.id}});
        assert.equal(a.estadoLiquidacao,'CONCLUIDA');assert.equal(c.valorCentavos,3000);assert.equal(c.valorMinutoCentavosAplicado,300);
        const cobrado=Number(BigInt(c.valorMinutoCentavosAplicado)*BigInt(a.tempoFaturavelMs)/60000n);
        assert.equal(a.cobradoCentavos,cobrado);assert.equal(a.estornoCentavos,3000-cobrado);assert.ok(a.tempoFaturavelMs>=0&&a.tempoFaturavelMs<=600000);
        assert.equal(ms.filter(m=>m.tipo==='DEBITO_CONSULTA').length,1);const es=ms.filter(m=>m.tipo==='ESTORNO_CONSULTA');assert.equal(es.length,a.estornoCentavos?1:0);if(es.length)assert.equal(es[0].valorCentavos,a.estornoCentavos);
        const u=await db.usuario.findUnique({where:{id:f.p.c.id}}),carteira=await db.movimentoCarteira.aggregate({where:{idUsuario:u.id},_sum:{valorCentavos:true}});assert.equal(u.saldoCentavos,carteira._sum.valorCentavos);assert.equal(u.saldoCentavos,10000-a.cobradoCentavos);
        return {idConsulta:f.id,debitoCentavos:3000,tempoFaturavelMs:a.tempoFaturavelMs,cobradoCentavos:a.cobradoCentavos,estornoCentavos:a.estornoCentavos,saldoCentavos:u.saldoCentavos};
    }
    try{
        await identidade(db,'taro_dev');await identidade(limpeza,'taro_migrate');require('../../src/services/atendimento/preflight').verificarClient(db,Prisma);
        await require('../../src/services/atendimento/preflight').verificarBanco(db,{inicioPolitica:cfg.ATENDIMENTO_INICIO_POLITICA});
        const [consultasAtivas,atendimentosPendentes]=await Promise.all([
            db.consulta.count({where:{status:{in:['AGENDADO','EM_ANDAMENTO']}}}),
            db.atendimentoConsulta.count({where:{OR:[{estado:{not:'ENCERRADO'}},{estadoLiquidacao:'PENDENTE'}]}})
        ]);
        validarIsolamentoInicial({consultasAtivas,atendimentosPendentes});
        baseline=await assinaturaOriginal();await iniciar();
        const prepararAdmin=async()=>{
            admin={email:prefixo+'-admin@example.test',senha:crypto.randomBytes(32).toString('base64url')};assert.equal(await db.usuario.count({where:{email:admin.email}}),0);
            admin.id=(await db.usuario.create({data:{nome:prefixo,email:admin.email,senha:require('bcryptjs').hashSync(admin.senha,10),tipo:'ADMIN',ativo:true}})).id;
            await login(admin);assert.equal((await api('/admin/dashboard',{token:admin.token})).status,200);assert.equal((await api('/admin/dashboard',{token:'invalido'})).status,401);
        };
        let cedo,fr;
        if(somentePrazos){
            const previa=JSON.parse(fs.readFileSync(path.join(pasta,'testes-e2-resultado.json'),'utf8'));
            resultado.casos=validarResultadosAnteriores(previa);resultado.resultadosReutilizados=10;resultado.exemploFinanceiro=previa.exemploFinanceiro;
            await prepararAdmin();
        }else{
        await caso('1. Bootstrap real, autenticacao e cadastro sintetico',prepararAdmin);
        const p=await par('precoce');
        await caso('2. Agendamento concorrente, debito unico e replay idempotente',async()=>{cedo=await agendar(p,{concorrente:true});});
        await caso('3. Prontidao bilateral e inicio somente no horario',async()=>{await prepararInicio(cedo);});
        await caso('4. Tempo confirmado, mensagem e cronometro entre sessoes reais',async()=>{
            await pausa(6500);const d=await estado(cedo);assert.ok(d.tempoFaturavelMs>0);const m=await cedo.sc.socket.emitir('enviar_mensagem',{idConsulta:cedo.id,mensagem:'Mensagem sintetica E2'});assert.equal(m.ok,true);
            assert.equal((await cedo.st.socket.esperar('receber_mensagem')).mensagem,'Mensagem sintetica E2');
            return require('./e2-browser.cjs').verificarBrowser({base,cliente:p.c,tarologo:p.t,idConsulta:cedo.id});
        });
        await caso('5. Desconexao pausa e reconexao exige nova prontidao sem cobrar intervalo',async()=>{
            cedo.sc.fechar();await pausa(1000);assert.equal((await estado(cedo)).estado,'PAUSADO');const antes=(await estado(cedo)).tempoFaturavelMs;await pausa(2500);
            assert.equal((await estado(cedo)).tempoFaturavelMs,antes);cedo.sc=await sala(cedo,p.c);assert.equal((await estado(cedo)).estado,'PAUSADO');await cedo.sc.pronto();cedo.sc.iniciarHeartbeat();await pausa(2500);assert.equal((await estado(cedo)).estado,'EM_ATENDIMENTO');
        });
        await caso('6. Finalizacoes concorrentes, estorno proporcional unico e resposta descartada',async()=>{
            await cedo.sc.pausarHeartbeat();await cedo.st.pausarHeartbeat();const rev=(await estado(cedo)).revisao;
            const rr=await Promise.all([mudar(cedo,'FINALIZADO',rev),mudar(cedo,'FINALIZADO',rev)]);assert.ok(rr.every(r=>r.status===200));
            const outra=await mudar(cedo,'FINALIZADO',rev);assert.equal(outra.status,200);const f=await verificarFinancas(cedo);assert.ok(f.cobradoCentavos>0&&f.estornoCentavos>0);resultado.exemploFinanceiro=f;return f;
        });
        const pa=await par('reinicio');fr=await agendar(pa);await prepararInicio(fr);await pausa(6500);
        await caso('7. Reinicio fisico recupera intervalo e invalida presencas antigas',async()=>{
            await parar();const confirmado=(await db.atendimentoConsulta.findUnique({where:{idConsulta:fr.id}})).tempoFaturavelMs;
            await pausa(1500);await iniciar(true);const d=await estado(fr);assert.equal(d.estado,'PAUSADO');assert.equal(d.tempoFaturavelMs,confirmado);assert.ok(d.presencas.every(p=>!p.pronto));
            fr.sc=await sala(fr,pa.c);fr.st=await sala(fr,pa.t);await fr.sc.pronto();await fr.st.pronto();fr.sc.iniciarHeartbeat();fr.st.iniciarHeartbeat();await pausa(2500);
        });
        await caso('8. Falha de estorno injetada sobre MySQL real preserva resultado PENDENTE',async()=>{
            const c=apiChild;const armado=new Promise((r,j)=>{const timer=setTimeout(()=>j(Error('IPC_TIMEOUT')),5000);const h=m=>{if(m.armado!==undefined){clearTimeout(timer);c.off('message',h);r(m.armado);}};c.on('message',h);});
            c.send({tipo:'ARMAR_ESTORNO_E2',idConsulta:fr.id,prefixo});assert.equal(await armado,true);
            await fr.sc.pausarHeartbeat();await fr.st.pausarHeartbeat();const r=await mudar(fr,'FINALIZADO');assert.equal(r.status,202);assert.equal(r.body.atendimento.estornoCentavos,null);
            const a=await db.atendimentoConsulta.findUnique({where:{idConsulta:fr.id}});assert.equal(a.estadoLiquidacao,'PENDENTE');assert.equal(await db.movimentoCarteira.count({where:{idConsulta:fr.id,tipo:'ESTORNO_CONSULTA'}}),0);
        });
        await caso('9. Reinicio recupera liquidacao pendente com credito unico e historico duravel',async()=>{
            await parar();await iniciar();const f=await verificarFinancas(fr);assert.ok(f.estornoCentavos>0);assert.equal((await mudar(fr,'FINALIZADO',0)).status,200);return f;
        });
        const pb=await par('bloqueio'),fb=await agendar(pb);
        await caso('10. Terceiros, perfis e JWT invalido sao recusados; bloqueio revoga a sessao',async()=>{
            assert.equal((await api('/admin/dashboard',{token:pb.c.token})).status,403);
            assert.equal((await api(`/consultas/${fb.id}/atendimento`,{token:pa.c.token})).status,403);
            const sb=await sala(fb,pb.c);assert.equal((await api('/admin/clientes/'+pb.c.id+'/status',{method:'PATCH',token:admin.token,body:{status:'BLOQUEADO',statusAnterior:'ATIVO'}})).status,200);
            await pausa(100);assert.equal((await api('/consultas/minhas',{token:pb.c.token})).status,401);assert.equal(sb.socket.connected,false);
            assert.equal((await api('/admin/clientes/'+pb.c.id+'/status',{method:'PATCH',token:admin.token,body:{status:'ATIVO',statusAnterior:'BLOQUEADO'}})).status,200);
            const r=await api('/consultas/'+fb.id+'/status',{method:'PATCH',token:pb.c.token,body:{status:'CANCELADO',revisaoAtendimento:(await estado(fb)).revisao}});assert.equal(r.status,200);return verificarFinancas(fb);
        });
        }
        const integral=await agendar(await par('integral')),semTarologo=await agendar(await par('ausencia-tarologo')),semCliente=await agendar(await par('ausencia-cliente'));
        const sc=await sala(semTarologo,semTarologo.p.c);await sc.pronto();sc.iniciarHeartbeat();const st=await sala(semCliente,semCliente.p.t);await st.pronto();st.iniciarHeartbeat();await prepararInicio(integral);
        resultado.prazoIntegralUTC=new Date(integral.fim).toISOString();progresso();
        while(Date.now()<Math.max(integral.fim,semTarologo.inicio+300000,semCliente.inicio+300000)+2500){
            await pausa(10000);resultado.segundosRestantesIntegral=Math.max(0,Math.ceil((integral.fim-Date.now())/1000));progresso();
            if(resultado.falhasHeartbeat?.length)throw Error('HEARTBEAT_DO_TESTE_FALHOU');
        }
        await caso('11. Ausencia do tarologo apos cinco minutos encerra e estorna integralmente',async()=>{const f=await verificarFinancas(semTarologo);assert.equal(f.cobradoCentavos,0);assert.equal(f.estornoCentavos,3000);assert.equal((await estado(semTarologo)).motivo,'AUSENCIA_TAROLOGO');return f;});
        await caso('12. Ausencia do cliente nao aplica penalidade automatica',async()=>{const f=await verificarFinancas(semCliente);assert.equal(f.cobradoCentavos,0);assert.equal(f.estornoCentavos,3000);assert.equal((await estado(semCliente)).motivo,'AUSENCIA_CLIENTE');return f;});
        await caso('13. Atendimento integral respeita fim e formula sem estorno alem do tempo nao confirmado',async()=>{const f=await verificarFinancas(integral);assert.ok(f.tempoFaturavelMs>=580000);return f;});
        await caso('14. Historico e carteira permanecem consistentes apos novo reinicio',async()=>{
            await parar();await iniciar();if(cedo)await verificarFinancas(cedo);if(fr)await verificarFinancas(fr);await verificarFinancas(integral);
            assert.equal(await db.atendimentoConsulta.count({where:{estadoLiquidacao:'PENDENTE'}}),0);
        });
        resultado.resultado='TESTES_APROVADOS';
    }catch(e){resultado.resultado='FALHA_OU_BLOQUEIO';resultado.codigo=/^P\d{4}$/.test(e.code||'')?e.code:e.code==='ERR_ASSERTION'?'ERR_ASSERTION':'FALHA_PRIVADA_SUPRIMIDA';resultado.tipoErro=/^[A-Za-z]{1,50}$/.test(e.name||'')?e.name:'ERRO';resultado.origem=(e.stack||'').split('\n').filter(l=>/^\s+at /.test(l)).map(l=>/([\w-]+\.(?:cjs|js):\d+:\d+)/.exec(l)?.[1]).filter(Boolean).slice(0,3);}
    finally{
        try{
            await parar();
            if(resultado.resultado==='FALHA_OU_BLOQUEIO'&&emails.length){
                resultado.estadosNaFalha=await db.atendimentoConsulta.findMany({
                    where:{consulta:{cliente:{email:{in:emails},nome:prefixo}}},
                    select:{idConsulta:true,estado:true,estadoLiquidacao:true,tempoFaturavelMs:true,motivoEncerramento:true,
                        presencas:{select:{papel:true,confirmadoEm:true,revogadaEm:true}},
                        eventos:{take:4,orderBy:{sequencia:'desc'},select:{tipo:true,ocorridoEm:true}}}
                });
            }
            if(emails.length)await limparProprios(limpeza,emails,prefixo);
            if(admin){
                await limpeza.$transaction(async tx=>{
                    const u=await tx.usuario.findUnique({where:{id:admin.id}});if(!u)return;
                    assert.equal(u.nome,prefixo);assert.equal(u.email,admin.email);assert.equal(u.tipo,'ADMIN');
                    for(const [modelo,campos]of [['perfilTarologo',['usuarioId']],['consulta',['idCliente','idTarologo']],['mensagem',['idEmissor']],['avaliacao',['idCliente','idTarologo']],['movimentoCarteira',['idUsuario']],['operacaoIdempotente',['idUsuario']],['presencaAtendimento',['idUsuario']],['eventoAtendimento',['idAtor']]])assert.equal(await tx[modelo].count({where:{OR:campos.map(k=>({[k]:admin.id}))}}),0);
                    assert.ok(await tx.usuario.count({where:{tipo:'ADMIN',id:{not:admin.id}}}));
                    assert.equal((await tx.usuario.deleteMany({where:{id:admin.id,email:admin.email,nome:prefixo,tipo:'ADMIN'}})).count,1);
                },{isolationLevel:'Serializable'});
            }
            assert.equal(await db.usuario.count({where:{email:{in:[...emails,...(admin?[admin.email]:[])]}}}),0);
            if(baseline)assert.deepEqual(await assinaturaOriginal(),baseline);
            resultado.limpeza='CONFIRMADA';resultado.dadosPreexistentesPreservados=true;
            if(resultado.resultado==='TESTES_APROVADOS'){
                await iniciar(false,true);finalPid=apiChild.pid;apiChild.unref();apiChild=null;
                resultado.ativacaoConcluida=true;resultado.apiFinalPid=finalPid;resultado.casos.push({nome:'15. Limpeza restrita e bootstrap final sem pendencias',resultado:'APROVADO'});
            }
        }catch{resultado.limpeza='PENDENTE_REVISAO';resultado.ativacaoConcluida=false;resultado.resultado='FALHA_OU_BLOQUEIO';}
        resultado.aprovados=resultado.casos.filter(c=>c.resultado==='APROVADO').length;resultado.falhos=resultado.casos.filter(c=>c.resultado==='FALHOU').length;
        resultado.concluidoUTC=new Date().toISOString();progresso();fs.writeFileSync(entrada.relatorio,JSON.stringify(resultado,null,2),{flag:'wx'});
        await db.$disconnect();await limpeza.$disconnect();
    }
    return resultado;
}
if(require.main===module)(async()=>{
    if(process.argv.length!==2||process.stdin.isTTY)throw Error('ENTRADA_PRIVADA_E2_RECUSADA');let texto='';process.stdin.setEncoding('utf8');
    for await(const b of process.stdin){texto+=b;if(Buffer.byteLength(texto)>16384)throw Error('ENTRADA_PRIVADA_E2_RECUSADA');}
    const entrada=JSON.parse(texto);texto=null;const r=await executar(entrada);console.log(JSON.stringify(r));if(!r.ativacaoConcluida)process.exitCode=1;
})().catch(()=>{console.error('Execucao E2 bloqueada; detalhes privados suprimidos.');process.exitCode=1;});
module.exports={CONFIRMACAO,executar,validarIsolamentoInicial,validarResultadosAnteriores};
