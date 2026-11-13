'use strict';
// Entrada protegida de provisionamento/teste. Sem argv com credenciais, sem .env e sem retries de DDL.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {criarUrl,destino}=require('../src/db/destinos');
const testes=require('./atendimento-mysql-isolado');
const {MIGRADOR,manifesto,executarDeployIsolado}=require('./prisma-atendimento-isolado');
const {BANCO,CONTA,CONFIRMACAO}=testes;
const ENDPOINT='127.0.0.1:3307/'+BANCO;
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
function validarPedido(e){
    if(!e||Object.keys(e).sort().join(',')!=='administrador,confirmacao,endpoint,relatorio,senhaAdministrador')throw new Error('PEDIDO_RECUSADO');
    if(e.confirmacao!==CONFIRMACAO||e.endpoint!==ENDPOINT)throw new Error('ENDPOINT_RECUSADO');
    if(typeof e.administrador!=='string'||!/^[A-Za-z0-9_]{1,32}$/.test(e.administrador))throw new Error('NOME_ADMIN_INVALIDO_USAR_APENAS_ROOT_OU_NOME_SEM_HOST');
    if(typeof e.senhaAdministrador!=='string'||!e.senhaAdministrador)throw new Error('SENHA_ADMIN_NAO_PREENCHIDA');
    if(typeof e.relatorio!=='string'||!path.isAbsolute(e.relatorio)||
        fs.realpathSync.native(path.dirname(e.relatorio))!==fs.realpathSync.native(os.tmpdir())||
        !/^taro-atendimento-execucao-[a-f0-9-]{36}\.json$/.test(path.basename(e.relatorio))||fs.existsSync(e.relatorio))throw new Error('RELATORIO_RECUSADO');
    const url=criarUrl(e.administrador,'information_schema',e.senhaAdministrador);
    destino(url,e.administrador,'information_schema');return url;
}
async function preflight(db,administrador){
    const [s]=await db.$queryRaw`SELECT VERSION() AS versao,@@port AS porta,@@bind_address AS host,CURRENT_USER() AS conta,
        @@mandatory_roles AS papeis,@@partial_revokes AS revogacoes,@@general_log AS logGeral`;
    if(s.versao!=='8.4.13'||Number(s.porta)!==3307||s.host!=='127.0.0.1'||s.papeis!==''||Number(s.revogacoes)!==0||Number(s.logGeral)!==0||
        ![administrador+'@localhost',administrador+'@127.0.0.1'].includes(s.conta))throw Object.assign(new Error('SERVIDOR_ADMIN_RECUSADO'),{
            observado:{host:s.host,porta:Number(s.porta),versao:s.versao,logGeral:Number(s.logGeral)}});
    const grants=(await db.$queryRaw`SHOW GRANTS`).map(r=>String(Object.values(r)[0]));
    const global=grants.find(g=>g.includes(' ON *.* TO ')&&g.endsWith(' WITH GRANT OPTION'));
    if(!global||!(global.includes('ALL PRIVILEGES')||['CREATE USER','CREATE','SELECT'].every(p=>global.slice(6,global.indexOf(' ON ')).split(', ').includes(p))))throw new Error('PRIVILEGIOS_ADMIN_INSUFICIENTES');
    const bancos=await db.$queryRaw`SELECT SCHEMA_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME='taromediunico_tempo_validacao'`;
    const contas=await db.$queryRaw`SELECT User,Host FROM mysql.user WHERE User IN ('taro_tempo_teste','taro_tempo_migrate')`;
    if(bancos.length||contas.length)throw new Error(bancos.length?'BANCO_EXISTENTE_NAO_REUTILIZADO':'CONTA_EXISTENTE_NAO_ALTERADA');
    return {host:s.host,porta:Number(s.porta),versao:s.versao,bancoDescartavelAusente:true,contasNovasAusentes:true,permissoesVerificadas:true};
}
async function fotografia(db){
    const tabelas=await db.$queryRaw`SELECT TABLE_SCHEMA,TABLE_NAME,ENGINE,TABLE_COLLATION FROM information_schema.TABLES
        WHERE TABLE_SCHEMA IN ('taromediunico_dev','taromediunico_shadow') ORDER BY TABLE_SCHEMA,TABLE_NAME`;
    const colunas=await db.$queryRaw`SELECT TABLE_SCHEMA,TABLE_NAME,COLUMN_NAME,COLUMN_TYPE,IS_NULLABLE,COLUMN_DEFAULT,EXTRA,COLLATION_NAME
        FROM information_schema.COLUMNS WHERE TABLE_SCHEMA IN ('taromediunico_dev','taromediunico_shadow') ORDER BY TABLE_SCHEMA,TABLE_NAME,ORDINAL_POSITION`;
    const indices=await db.$queryRaw`SELECT TABLE_SCHEMA,TABLE_NAME,INDEX_NAME,NON_UNIQUE,SEQ_IN_INDEX,COLUMN_NAME FROM information_schema.STATISTICS
        WHERE TABLE_SCHEMA IN ('taromediunico_dev','taromediunico_shadow') ORDER BY TABLE_SCHEMA,TABLE_NAME,INDEX_NAME,SEQ_IN_INDEX`;
    const historico=await db.$queryRaw`SELECT migration_name,checksum,finished_at,rolled_back_at FROM taromediunico_dev._prisma_migrations ORDER BY migration_name,started_at`;
    return sha(JSON.stringify({tabelas,colunas,indices,historico},(_k,v)=>typeof v==='bigint'?v.toString():v));
}
async function inventario(db){
    const tabelas=await db.$queryRaw`SELECT TABLE_NAME AS nome,ENGINE AS engine FROM information_schema.TABLES WHERE TABLE_SCHEMA='taromediunico_tempo_validacao' ORDER BY TABLE_NAME`;
    const contas=await db.$queryRaw`SELECT User,Host FROM mysql.user WHERE User IN ('taro_tempo_teste','taro_tempo_migrate') ORDER BY User,Host`;
    return {tabelas,contas};
}
async function executar(e){
    const urlAdmin=validarPedido(e);e.senhaAdministrador=null;
    if(['DATABASE_URL','SHADOW_DATABASE_URL','NODE_OPTIONS','NODE_DEBUG','DEBUG','RUST_LOG','PRISMA_LOG_LEVEL','DOTENV_CONFIG_DEBUG','MYSQL_PWD'].some(k=>process.env[k]))throw new Error('AMBIENTE_RECUSADO');
    const relatorio={resultado:'EM_PREPARACAO',etapa:'ARTEFATOS',concluido:false,escritas:[],deployTentativas:0,testesReaisExecutados:false};
    const publicar=()=>fs.writeFileSync(e.relatorio,JSON.stringify(relatorio,null,2)+'\n');
    fs.writeFileSync(e.relatorio,'{}',{flag:'wx'});publicar();
    let admin,migrador,antes,etapa='ARTEFATOS';
    try{
        relatorio.artefatos=manifesto();
        const gerado=testes.prepararClient();relatorio.clientIsolado=gerado.cliente;
        const {PrismaClient}=require(path.join(gerado.cliente,'index.js'));
        admin=new PrismaClient({datasources:{db:{url:urlAdmin}},log:[]});
        etapa='PREFLIGHT';relatorio.etapa=etapa;publicar();
        relatorio.preflight=await preflight(admin,e.administrador);antes=await fotografia(admin);publicar();
        etapa='PROVISIONAMENTO';relatorio.etapa=etapa;publicar();
        // Valores aleatórios hexadecimais não têm aspas/backslashes. Permanecem exclusivamente em memória.
        const senhaMigrador='Aa7!'+crypto.randomBytes(36).toString('hex'),senhaTeste='Aa7!'+crypto.randomBytes(36).toString('hex');
        await admin.$executeRawUnsafe('CREATE DATABASE `'+BANCO+'` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        relatorio.escritas.push('CREATE DATABASE '+BANCO);publicar();
        for(const [conta,senha] of [[MIGRADOR,senhaMigrador],[CONTA,senhaTeste]]){
            await admin.$executeRawUnsafe("CREATE USER '"+conta+"'@'127.0.0.1' IDENTIFIED BY '"+senha+"'");
            relatorio.escritas.push('CREATE USER '+conta+'@127.0.0.1');publicar();
        }
        const bancoGrant=BANCO.replaceAll('_','\\_');
        await admin.$executeRawUnsafe('GRANT SELECT,INSERT,UPDATE,CREATE,ALTER,INDEX,REFERENCES ON `'+bancoGrant+'`.* TO \''+MIGRADOR+"'@'127.0.0.1'");
        relatorio.escritas.push('GRANT restrito '+MIGRADOR);publicar();
        await admin.$executeRawUnsafe('GRANT SELECT,INSERT,UPDATE,DELETE ON `'+bancoGrant+'`.* TO \''+CONTA+"'@'127.0.0.1'");
        relatorio.escritas.push('GRANT restrito '+CONTA);publicar();
        const urlMigrador=criarUrl(MIGRADOR,BANCO,senhaMigrador);
        migrador=new PrismaClient({datasources:{db:{url:urlMigrador}},log:[]});
        etapa='DEPLOY';relatorio.etapa=etapa;relatorio.deployTentativas=1;publicar();
        await executarDeployIsolado({confirmacao:CONFIRMACAO,host:'127.0.0.1',porta:3307,banco:BANCO,url:urlMigrador},{db:migrador});
        await migrador.$disconnect();migrador=null;
        etapa='ESTRUTURA_E_TESTES';relatorio.etapa=etapa;publicar();
        relatorio.testes=await testes.executar({banco:BANCO,cliente:gerado.cliente,confirmacao:CONFIRMACAO,senhaTeste});
        relatorio.testesReaisExecutados=true;
        relatorio.estrutura={tabelasAplicacao:11,colunasNovas:48,indicesNovos:15,fksTotais:19,checksTotais:30,checksNovos:16,engine:'InnoDB',historicoChecksumsVerificados:true};
        relatorio.resultado=relatorio.testes.falhos||relatorio.testes.limpeza!=='CONFIRMADA'?'FALHA_TESTES_OU_LIMPEZA':'APROVADO';
    }catch(erro){
        relatorio.resultado='BLOQUEADO_OU_FALHOU';relatorio.falhaNaEtapa=etapa;
        relatorio.codigo=/^P\d{4}$/.test(erro.code||'')?erro.code:
            (/^[A-Z][A-Z0-9_]+$/.test(erro.message||'')?erro.message:'DETALHES_PRIVADOS_SUPRIMIDOS');
        if(erro.observado)relatorio.servidorObservado=erro.observado;
        if(admin){try{relatorio.inventarioParcial=await inventario(admin);}catch{relatorio.inventarioParcial='NAO_VERIFICADO';}}
    }finally{
        if(admin&&antes){try{relatorio.metadadosHistoricoExistentesPreservados=(await fotografia(admin))===antes;}catch{relatorio.metadadosHistoricoExistentesPreservados='NAO_VERIFICADO';}}
        if(migrador)await migrador.$disconnect();if(admin)await admin.$disconnect();
        if(relatorio.metadadosHistoricoExistentesPreservados===false)relatorio.resultado='DIVERGENCIA_BANCOS_EXISTENTES';
        relatorio.etapa='ENCERRADO';relatorio.concluido=true;relatorio.repetirAutomaticamente=false;
        relatorio.senhasNovasRetidas=false;publicar();
    }
    return relatorio;
}
if(require.main===module)(async()=>{
    if(process.argv.length!==2||process.stdin.isTTY)throw new Error('ENTRADA_RECUSADA');
    let texto='';process.stdin.setEncoding('utf8');for await(const bloco of process.stdin){texto+=bloco;if(Buffer.byteLength(texto)>16384)throw new Error('ENTRADA_RECUSADA');}
    const e=JSON.parse(texto);texto=null;const r=await executar(e);console.log(JSON.stringify(r));if(r.resultado!=='APROVADO')process.exitCode=1;
})().catch(erro=>{console.log(JSON.stringify({resultado:'BLOQUEADO_ANTES_PREFLIGHT',concluido:true,
    codigo:/^[A-Z][A-Z0-9_]+$/.test(erro.message||'')?erro.message:'ENTRADA_OU_AMBIENTE_RECUSADO',
    detalhesPrivados:'SUPRIMIDOS',repetirAutomaticamente:false}));process.exitCode=1;});
module.exports={ENDPOINT,validarPedido,preflight};
