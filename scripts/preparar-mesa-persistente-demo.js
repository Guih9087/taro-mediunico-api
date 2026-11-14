'use strict';
// Fixtures identificadas apenas no dev autorizado; usa agendamento/financeiro normais.
const {spawnSync}=require('node:child_process'),path=require('node:path'),{randomUUID}=require('node:crypto');
const o=require('./mesa-dev-operacoes');
function privado(acao,dados){const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',path.join(__dirname,'Mesa-Persistente-Demo-Acesso.ps1'),'-Acao',acao],{env:o.ambiente(),input:dados?JSON.stringify(dados):'',encoding:'utf8',windowsHide:true,timeout:10000});if(r.status!==0||r.error)throw Error('ACESSO_LOCAL_RECUSADO');return JSON.parse(r.stdout);}
async function executar(){
    const cfg=o.cfg();if(!require('../src/services/mesa-astral/runtime').validarConfiguracao(cfg))throw Error('MESA_NAO_ATIVADA');
    const base='http://127.0.0.1:'+Number(cfg.PORT||3000);
    const h=await fetch(base+'/health',{signal:AbortSignal.timeout(5000)});if(h.status!==200||(await h.json()).persistencia!=='mysql')throw Error('SERVIDOR_MYSQL_NAO_ATIVO');
    const db=new(require('@prisma/client').PrismaClient)({datasources:{db:{url:cfg.DATABASE_URL}},log:[]});
    async function http(rota,token,body,chave){const res=await fetch(base+rota,{method:body?'POST':'GET',signal:AbortSignal.timeout(15000),headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{}),...(chave?{'Idempotency-Key':chave}:{})},...(body?{body:JSON.stringify(body)}:{})});const dados=await res.json();if(!res.ok)throw Object.assign(Error('OPERACAO_DEMO_RECUSADA'),{status:res.status,temporal:res.status===409&&dados.mensagem==='Registro reservado a novos agendamentos da política.'});return dados;}
    try{
        await o.identidade(db,'taro_dev');let d=privado('ler');
        if(!d){
            const prefixo='mesa332d-demo-'+randomUUID();d={versao:1,prefixo};
            for(const [papel,tipo]of [['cliente','CLIENTE'],['tarologo','TAROLOGO']]){
                const email=prefixo+'-'+papel+'@example.test',senha=randomUUID()+'!Aa9';
                const u=await db.usuario.create({data:{nome:prefixo,email,senha:require('bcryptjs').hashSync(senha,10),tipo,
                    ...(tipo==='CLIENTE'?{saldoCentavos:100000}:{perfilTarologo:{create:{bio:'Demonstracao identificada Mesa 332D',status:'APROVADO',disponivel:true,valorMinutoCentavos:300}}})}});
                d[papel]={id:u.id,email,senha};
                // Salva o manifesto antes de qualquer próximo passo; nunca cria contas anônimas.
                privado('guardar',d);
                if(tipo==='CLIENTE')await db.movimentoCarteira.create({data:{idUsuario:u.id,tipo:'CREDITO_DEMO',valorCentavos:100000,chaveIdempotencia:prefixo+':credito'}});
            }
        }
        if(!d.cliente||!d.tarologo||!/^mesa332d-demo-[a-f0-9-]{36}$/.test(d.prefixo))throw Error('MANIFESTO_DEMO_INCOMPLETO');
        for(const a of [d.cliente,d.tarologo]){const u=await db.usuario.findUnique({where:{id:a.id}});if(!u||u.email!==a.email||u.nome!==d.prefixo||!u.ativo)throw Error('CONTA_DEMO_DIVERGENTE');}
        const login=await http('/auth/login',null,{email:d.cliente.email,senha:d.cliente.senha});
        const lista=await http('/consultas/minhas',login.token),ativa=lista.find(c=>c.idCliente===d.cliente.id&&c.idTarologo===d.tarologo.id&&['AGENDADO','EM_ANDAMENTO'].includes(c.status));
        let consulta=ativa;
        if(!consulta){
            // Fixture local: usa o relógio JS também em criadoEm. Nenhuma tolerância
            // é acrescentada ao guardião financeiro ou à API de agendamento.
            const [lock]=await db.$queryRaw`SELECT IS_USED_LOCK('taromediunico_dev:atendimento:TEMPO_V1') dono`;
            if(!lock.dono)throw Error('SERVIDOR_PROTEGIDO_SEM_LOCK');
            const financeiro=require('../src/services/atendimento/servico-persistente').criarServicoPersistente({prisma:db,habilitado:true,inicioPolitica:cfg.ATENDIMENTO_INICIO_POLITICA,
                validarExecucao:async tx=>{const [r]=await tx.$queryRaw`SELECT IS_USED_LOCK('taromediunico_dev:atendimento:TEMPO_V1') dono`;if(String(r.dono)!==String(lock.dono))throw Error('GERACAO_SERVIDOR_MUDOU');}});
            const fixture=new Proxy(db,{get(alvo,k){if(k!=='$transaction'){const v=alvo[k];return typeof v==='function'?v.bind(alvo):v;}
                return (fn,opts)=>db.$transaction(async tx=>{
                    let criada;
                    const escopo=new Proxy(tx,{get(a,key){if(key!=='consulta'){const v=a[key];return typeof v==='function'?v.bind(a):v;}
                        return new Proxy(tx.consulta,{get(delegate,metodo){if(metodo!=='create'){const v=delegate[metodo];return typeof v==='function'?v.bind(delegate):v;}
                            return async args=>{if(args.data.idCliente!==d.cliente.id||args.data.idTarologo!==d.tarologo.id)throw Error('FIXTURE_FORA_ESCOPO');
                                criada=await delegate.create({...args,data:{...args.data,criadoEm:new Date(Date.now())}});return criada;};}});}});
                    const resultado=await fn(escopo);
                    if(criada)await financeiro.registrarNovaEmTransacao(tx,criada);
                    return resultado;
                },opts);}});
            const ag=await require('../src/services/agendamento.service').agendar(fixture,d.cliente.id,{idTarologo:d.tarologo.id,dataHora:new Date(Date.now()+10000).toISOString(),duracaoMinutos:10},d.prefixo+':'+randomUUID());
            consulta=ag.resposta.consulta;
        }
        d.idConsulta=consulta.id;d.url=base+'/#/atendimento/'+consulta.id;d.inicio=consulta.dataHora;privado('guardar',d);
        console.log(JSON.stringify({resultado:'DEMO_PERSISTENTE_PREPARADA',persistencia:'MYSQL_DEV_REAL',url:d.url,inicio:d.inicio,credenciais:path.join(process.env.LOCALAPPDATA,'TaroMediunico/mesa-persistente-demo/acesso-local.txt'),dados:'Contas/consulta sintéticas retidas para acesso do desenvolvedor'}));
    }finally{await db.$disconnect();}
}
if(require.main===module){if(process.argv.length!==2)throw Error('ARGUMENTOS_RECUSADOS');executar().catch(e=>{console.error(JSON.stringify({codigo:/^[A-Z_]+$/.test(e.message)?e.message:'DEMO_PERSISTENTE_RECUSADA',status:e.status,recusaTemporal:e.temporal}));process.exitCode=1;});}
module.exports={executar};
