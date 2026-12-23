'use strict';
// Etapa D: backup/restore e deploy distintos, sem efeito ao importar.
const fs=require('node:fs'),path=require('node:path'),{randomUUID,createHash}=require('node:crypto');
const {spawnSync}=require('node:child_process'),{parseEnv}=require('node:util');
const {criarUrl,destino,validarApi}=require('../src/db/destinos');
const raiz=path.resolve(__dirname,'..'), DEV='taromediunico_dev', RESTORE='taromediunico_mesa_restore_332d';
const protegidos=['taromediunico_shadow','taromediunico_tempo_validacao','taromediunico_mesa_validacao'];
const sha=b=>createHash('sha256').update(b).digest('hex');
const json=v=>JSON.stringify(v,(_,x)=>typeof x==='bigint'?String(x):x);
const ambiente=()=>require('./mesa-mysql-isolado').ambienteLimpo();
const cfg=()=>{const e=parseEnv(fs.readFileSync(path.join(raiz,'.env'),'utf8'));validarApi(e);return e;};
function pastaPrivada(pasta){
    const base=fs.realpathSync.native(path.join(process.env.LOCALAPPDATA,'TaroMediunico/backups'));
    const real=fs.realpathSync.native(pasta),r=path.relative(base,real);
    if(path.isAbsolute(r)||!/^mesa-332d-[a-f0-9-]{36}$/.test(r))throw Error('PASTA_RECUSADA');return real;
}
async function fotografia(db,banco,apenas){
    if(![DEV,RESTORE,...protegidos].includes(banco))throw Error('BANCO_RECUSADO');
    let tabelas=await db.$queryRaw`SELECT TABLE_NAME nome,TABLE_TYPE tipo,ENGINE engine,TABLE_COLLATION collation FROM information_schema.TABLES WHERE TABLE_SCHEMA=${banco} ORDER BY TABLE_NAME`;
    if(apenas)tabelas=tabelas.filter(t=>apenas.includes(t.nome));
    const nomes=tabelas.map(t=>t.nome), dados=[];
    for(const nome of nomes){if(!/^[a-zA-Z0-9_]+$/.test(nome))throw Error('IDENTIFICADOR_RECUSADO');
        const rows=await db.$queryRawUnsafe(`SELECT * FROM \`${banco}\`.\`${nome}\` LIMIT 50001`);if(rows.length>50000)throw Error('INVENTARIO_LIMITE');
        dados.push({tabela:nome,quantidade:rows.length,sha256:sha(rows.map(r=>json(r)).sort().join('\n'))});}
    const meta=[];
    for(const [tabela,coluna] of [['COLUMNS','TABLE_NAME'],['STATISTICS','TABLE_NAME'],['TABLE_CONSTRAINTS','TABLE_NAME'],['KEY_COLUMN_USAGE','TABLE_NAME'],['REFERENTIAL_CONSTRAINTS','TABLE_NAME']]){
        const campo=tabela==='REFERENTIAL_CONSTRAINTS'?'CONSTRAINT_SCHEMA':'TABLE_SCHEMA';
        const rows=await db.$queryRawUnsafe(`SELECT * FROM information_schema.${tabela} WHERE ${campo}=?`,banco);
        const normal=rows.filter(r=>nomes.includes(r[coluna])).map(r=>Object.fromEntries(Object.entries(r).filter(([k])=>!['CARDINALITY'].includes(k)).map(([k,v])=>[k,v===banco?'PROPRIO':v])));
        meta.push({tabela,hash:sha(normal.map(r=>json(r)).sort().join('\n'))});
    }
    const extras=await db.$queryRaw`SELECT TRIGGER_NAME nome FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA=${banco} UNION ALL SELECT ROUTINE_NAME FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA=${banco} UNION ALL SELECT EVENT_NAME FROM information_schema.EVENTS WHERE EVENT_SCHEMA=${banco}`;
    if(extras.length)throw Error('OBJETOS_INESPERADOS');
    return {tabelas:nomes,quantidades:dados.map(d=>({tabela:d.tabela,quantidade:d.quantidade})),estruturaSha256:sha(json({tabelas,meta})),dadosSha256:sha(json(dados))};
}
async function identidade(db,conta){
    const [r]=await db.$queryRaw`SELECT DATABASE() banco,CURRENT_USER() conta,VERSION() versao,@@port porta,@@bind_address host,@@general_log logGeral,CURRENT_ROLE() papel`;
    if(r.banco!==DEV||r.versao!=='8.4.13'||Number(r.porta)!==3307||r.host!=='127.0.0.1'||Number(r.logGeral)!==0||r.papel!=='NONE'||![conta+'@localhost',conta+'@127.0.0.1'].includes(r.conta))throw Error('IDENTIDADE_RECUSADA');
    return {banco:r.banco,conta:r.conta,versao:r.versao,porta:Number(r.porta)};
}
async function agregado(db){
    const estados=await db.$queryRaw`SELECT status,COUNT(*) quantidade FROM Consulta GROUP BY status`;
    const [r]=await db.$queryRaw`SELECT COUNT(*) n FROM AtendimentoConsulta WHERE estado<>'ENCERRADO' OR estadoLiquidacao='PENDENTE'`;
    if(estados.some(e=>['AGENDADO','EM_ANDAMENTO'].includes(e.status)&&Number(e.quantidade))||Number(r.n))throw Error('TRABALHO_PREEXISTENTE');
    return estados.map(e=>({status:e.status,quantidade:Number(e.quantidade)}));
}
function ferramenta(nome,args,senha,input){
    const env={...ambiente(),MYSQL_PWD:senha};
    const r=spawnSync('C:/Program Files/MySQL/MySQL Server 8.4/bin/'+nome+'.exe',args,{env,input,encoding:'utf8',windowsHide:true,timeout:180000,maxBuffer:8*1024*1024});
    delete env.MYSQL_PWD;if(r.error||r.status!==0)throw Error('FERRAMENTA_MYSQL_FALHOU');
}
async function backup(e,r,gravar){
    const {PrismaClient}=require('@prisma/client'),url=criarUrl('root',DEV,e.senha);destino(url,'root',DEV);
    const db=new PrismaClient({datasources:{db:{url}},log:[]});let lock;
    try{
        r.identidade=await identidade(db,'root');
        const grants=(await db.$queryRaw`SHOW GRANTS`).map(x=>String(Object.values(x)[0]));
        if(!require('./backup-atendimento-dev').validarPermissoes(grants).aprovado)throw Error('PERMISSOES_RECUSADAS');
        const [existe]=await db.$queryRaw`SELECT COUNT(*) n FROM information_schema.SCHEMATA WHERE SCHEMA_NAME='taromediunico_mesa_restore_332d'`;
        if(Number(existe.n))throw Error('RESTORE_JA_EXISTENTE');
        lock=await require('../src/services/atendimento/exclusividade').adquirirExclusividade(new PrismaClient({datasources:{db:{url}},log:[]}));
        r.consultas=await agregado(db);
        const api=new PrismaClient({datasources:{db:{url:cfg().DATABASE_URL}},log:[]});
        try{await require('../src/services/atendimento/preflight').verificarBanco(api,{inicioPolitica:cfg().ATENDIMENTO_INICIO_POLITICA});}finally{await api.$disconnect();}
        r.origemAntes=await fotografia(db,DEV);r.outrosAntes={};
        for(const banco of protegidos)r.outrosAntes[banco]=await fotografia(db,banco);
        const contas=await db.$queryRaw`SELECT User,Host,authentication_string,account_locked,password_expired FROM mysql.user ORDER BY User,Host`;
        r.contasHash=sha(json(contas));r.fase='BACKUP';gravar();
        const arquivo=path.join(e.pasta,'pre-mesa-astral.sql');if(fs.existsSync(arquivo))throw Error('BACKUP_EXISTENTE');
        ferramenta('mysqldump',['--no-defaults','--no-login-paths','--protocol=TCP','--host=127.0.0.1','--port=3307','--user=root','--single-transaction','--quick','--no-tablespaces','--set-gtid-purged=OFF','--routines','--events','--triggers','--skip-add-drop-table','--skip-add-locks','--skip-lock-tables','--default-character-set=utf8mb4','--hex-blob','--result-file='+arquivo,DEV],e.senha);
        const bytes=fs.readFileSync(arquivo);if(!bytes.length)throw Error('BACKUP_VAZIO');
        r.backup={arquivo,bytes:bytes.length,sha256:sha(bytes),inspecao:require('./backup-atendimento-dev').validarDump(bytes.toString('utf8'),r.origemAntes.tabelas)};
        if(json(await fotografia(db,DEV))!==json(r.origemAntes))throw Error('ORIGEM_MUDOU');
        await lock.validar(db);r.fase='RESTAURACAO';gravar();
        await db.$executeRaw`CREATE DATABASE taromediunico_mesa_restore_332d CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`;
        ferramenta('mysql',['--no-defaults','--no-login-paths','--protocol=TCP','--host=127.0.0.1','--port=3307','--user=root','--database='+RESTORE,'--default-character-set=utf8mb4','--binary-mode','--batch'],e.senha,bytes);
        r.restauracao=await fotografia(db,RESTORE);
        if(json(r.restauracao)!==json(r.origemAntes))throw Error('RESTAURACAO_DIVERGENTE');
        for(const banco of protegidos)if(json(await fotografia(db,banco))!==json(r.outrosAntes[banco]))throw Error('OUTRO_BANCO_DIVERGENTE');
        if(sha(json(await db.$queryRaw`SELECT User,Host,authentication_string,account_locked,password_expired FROM mysql.user ORDER BY User,Host`))!==r.contasHash)throw Error('CONTAS_DIVERGENTES');
        r.resultado='BACKUP_RESTORE_COMPROVADOS';r.bancoRestaurado=RESTORE;
    }finally{e.senha=null;if(lock)await lock.encerrar();await db.$disconnect();}
}
async function entrada(e){
    if(!e||e.confirmacao!=='AUTORIZO_MESA_332D_NO_DEV'||!['backup','deploy','testar'].includes(e.acao)||typeof e.senha!=='string'||!e.senha)throw Error('ENTRADA_RECUSADA');
    e.pasta=pastaPrivada(e.pasta);const arquivo=path.join(e.pasta,e.acao+(e.acao==='testar'?'-'+randomUUID():'')+'-resultado.json');if(fs.existsSync(arquivo))throw Error('RELATORIO_EXISTENTE');
    const r={fase:'PREFLIGHT',resultado:'EM_EXECUCAO',acao:e.acao};const gravar=()=>fs.writeFileSync(arquivo,JSON.stringify(r,null,2));gravar();
    try{if(e.acao==='backup')await backup(e,r,gravar);else if(e.acao==='deploy')await require('./mesa-dev-promover').executar(e,r,gravar);else{
        r.fase='TESTES_SEM_DDL';gravar();const saida=require('./mesa-dev-promover').filho(['tests/mysql-real/mesa-dev-integrada.cjs'],{},json({senha:e.senha,pasta:e.pasta}));e.senha=null;r.testes=JSON.parse(saida);r.resultado='ATIVACAO_VALIDADA';}}
    catch(err){r.resultado='INTERROMPIDO';r.codigo=/^[A-Z_]+$/.test(err.message||'')?err.message:/^P\d{4}$/.test(err.code||'')?err.code:'ERRO_PRIVADO_SUPRIMIDO';r.repetirAutomaticamente=false;}
    r.concluido=true;gravar();console.log(json({resultado:r.resultado,fase:r.fase,codigo:r.codigo,relatorio:arquivo}));if(!['BACKUP_RESTORE_COMPROVADOS','ATIVACAO_VALIDADA'].includes(r.resultado))process.exitCode=1;
}
if(require.main===module)(async()=>{let s='';for await(const b of process.stdin){s+=b;if(Buffer.byteLength(s)>16384)throw Error('ENTRADA_RECUSADA');}await entrada(JSON.parse(s));})().catch(()=>{console.error('OPERACAO_DEV_RECUSADA');process.exitCode=1;});
module.exports={DEV,RESTORE,raiz,sha,json,ambiente,cfg,fotografia,identidade,agregado,pastaPrivada,entrada};
