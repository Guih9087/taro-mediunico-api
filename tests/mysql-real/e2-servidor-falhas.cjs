'use strict';
// Somente filho IPC do runner E2. SQL real; injeta exclusivamente falha de estorno
// de uma consulta sintética verificada. Nenhuma rota/configuração da API permite isto.
if(!process.send||process.argv[2]!=='--e2-controlado')throw Error('ENTRADA_PRIVADA_E2_RECUSADA');
require('../../src/db/destinos').validarApi();
const modulo=require.resolve('../../src/db/client'),original=require(modulo),db=original.prisma;
let alvo=null;
const facade=new Proxy(db,{get(t,k){
    if(k==='$transaction')return(fn,op)=>t.$transaction(tx=>fn(new Proxy(tx,{get(b,c){
        if(c==='movimentoCarteira')return new Proxy(b[c],{get(d,m){
            if(m==='create')return async args=>{
                if(alvo&&args.data.tipo==='ESTORNO_CONSULTA'&&args.data.idConsulta===alvo.idConsulta){
                    const c=await b.consulta.findUnique({where:{id:alvo.idConsulta},include:{cliente:true,tarologo:true}});
                    if(c?.cliente.nome!==alvo.prefixo||c.tarologo.nome!==alvo.prefixo)throw Error('ESCOPO_FALHA_E2_RECUSADO');
                    throw Error('FALHA_ESTORNO_E2_CONTROLADA');
                }
                return d.create(args);
            };
            const v=d[m];return typeof v==='function'?v.bind(d):v;
        }});
        const v=b[c];return typeof v==='function'?v.bind(b):v;
    }})),op);
    const v=t[k];return typeof v==='function'?v.bind(t):v;
}});
require.cache[modulo].exports={...original,prisma:facade};
const app=require('../../server');
process.on('message',async m=>{
    if(m?.tipo==='ARMAR_ESTORNO_E2'){
        try{
            if(!/^e331e1-[a-f0-9-]{36}$/.test(m.prefixo)||!Number.isSafeInteger(m.idConsulta)||m.idConsulta<1)throw Error('RECUSADO');
            const c=await db.consulta.findUnique({where:{id:m.idConsulta},include:{cliente:true,tarologo:true}});
            if(c?.cliente.nome!==m.prefixo||c.tarologo.nome!==m.prefixo)throw Error('RECUSADO');
            alvo={prefixo:m.prefixo,idConsulta:m.idConsulta};process.send({armado:true});
        }catch{process.send({armado:false});}
    }
});
(async()=>{
    await app.inicializarAplicacao();await new Promise(r=>app.server.listen(Number(process.env.PORT||3000),'127.0.0.1',r));
    process.send({pronto:true});
})().catch(()=>{process.send({pronto:false});process.exitCode=1;app.encerrarAplicacao().catch(()=>{});});
process.on('SIGTERM',()=>{app.encerrarAplicacao().then(()=>process.disconnect?.()).catch(()=>{process.exitCode=1;});});
