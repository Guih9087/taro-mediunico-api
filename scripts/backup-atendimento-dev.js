'use strict';
// E2: backup privado e restauração SOMENTE no destino fixo. Sem ação ao importar.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {spawnSync}=require('node:child_process');
const {criarUrl,destino}=require('../src/db/destinos');
const DEV='taromediunico_dev',RESTORE='taromediunico_restore_validacao';
const CONFIRMACAO='BACKUP_E_RESTAURACAO_E2_SOMENTE_DEV';
const tabelas=['Usuario','PerfilTarologo','Consulta','Mensagem','MovimentoCarteira','Avaliacao','OperacaoIdempotente','_prisma_migrations'];
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const json=v=>JSON.stringify(v,(_,x)=>typeof x==='bigint'?x.toString():x instanceof Buffer?x.toString('hex'):x);
function validarPermissoes(grants){
    // MySQL 8.4 pode enumerar os privilégios de root em vez de ALL PRIVILEGES.
    // Não exige GRANT OPTION: esta operação não concede privilégios a ninguém.
    const exigidas=['SELECT','SHOW VIEW','TRIGGER','EVENT','CREATE','INSERT','ALTER','INDEX','REFERENCES'];
    const globais=new Set();let todos=false;
    for(const linha of grants){
        const m=/^GRANT (.+) ON \*\.\* TO /.exec(linha);
        if(m){for(const p of m[1].split(', ')){if(p==='ALL PRIVILEGES')todos=true;else globais.add(p);}}
    }
    const ausentes=exigidas.filter(p=>!todos&&!globais.has(p));
    const revogacoesDetectadas=grants.some(g=>/^REVOKE /.test(g));
    return {aprovado:!ausentes.length&&!revogacoesDetectadas,exigidas,ausentes,revogacoesDetectadas};
}
function conferirPasta(pasta){
    const base=fs.realpathSync.native(path.join(process.env.LOCALAPPDATA,'TaroMediunico','backups'));
    const real=fs.realpathSync.native(pasta),r=path.relative(base,real);
    if(!r||r.startsWith('..')||path.isAbsolute(r)||path.dirname(r)!=='.'||!/^e2-[a-zA-Z0-9-]+$/.test(r))throw Error('PASTA_RECUSADA');
    return real;
}
// Lexer: não interpreta palavras dentro dos dados/strings como comandos.
function tokensSQL(texto){
    const out=[];let i=0;
    while(i<texto.length){
        if(/\s/.test(texto[i])){i++;continue;}
        if(texto.startsWith('--',i)&&/\s/.test(texto[i+2]||' ')||texto[i]==='#'){while(i<texto.length&&texto[i]!=='\n')i++;continue;}
        if(texto.startsWith('/*',i)){
            const fim=texto.indexOf('*/',i+2);if(fim<0)throw Error('SQL_COMENTARIO_INVALIDO');
            if(texto[i+2]==='!')out.push(...tokensSQL(texto.slice(i+3,fim).replace(/^\d{5,6}\s*/,'')));
            i=fim+2;continue;
        }
        const aspas=texto[i];
        if(["'",'"','`'].includes(aspas)){
            let valor='',fechou=false;i++;
            while(i<texto.length){
                if(texto[i]==='\\'&&aspas!=='`'){valor+=texto.slice(i,i+2);i+=2;continue;}
                if(texto[i]===aspas){if(texto[i+1]===aspas){valor+=aspas;i+=2;continue;}i++;fechou=true;break;}
                valor+=texto[i++];
            }
            if(!fechou)throw Error('SQL_STRING_INVALIDA');
            out.push({tipo:aspas==='`'?'id':'literal',v:aspas==='`'?valor:'DADO'});continue;
        }
        const m=/^[A-Za-z_@][A-Za-z0-9_@$]*/.exec(texto.slice(i));
        if(m){out.push({tipo:'palavra',v:m[0]});i+=m[0].length;continue;}
        out.push({tipo:'simbolo',v:texto[i++]});
    }
    return out;
}
function validarDump(sql, nomesPermitidos=tabelas){
    const tokens=tokensSQL(sql),comandos=[];let atual=[];
    for(const t of tokens){if(t.v===';'&&t.tipo==='simbolo'){if(atual.length)comandos.push(atual);atual=[];}else atual.push(t);}
    if(atual.length)throw Error('SQL_SEM_TERMINADOR');
    const criadas=[];let inserts=0;
    const nomes=new Set(nomesPermitidos.map(t=>t.toLowerCase()));
    const vars=new Set(['names','@old_character_set_client','@old_character_set_results','@old_collation_connection','@old_time_zone',
        '@old_unique_checks','@old_foreign_key_checks','@old_sql_mode','@old_sql_notes','@saved_cs_client','character_set_client',
        'character_set_results','collation_connection','time_zone','unique_checks','foreign_key_checks','sql_mode','sql_notes']);
    for(const c of comandos){
        const palavras=c.filter(t=>t.tipo==='palavra').map(t=>t.v.toUpperCase());
        if(palavras.some(p=>['USE','DEFINER','DATABASE','OUTFILE','INFILE','GLOBAL','GRANT','REVOKE','TRUNCATE','CALL','SOURCE'].includes(p)))throw Error('SQL_FORA_ESCOPO');
        if(c.some((t,i)=>['id','palavra'].includes(t.tipo)&&c[i+1]?.v==='.')||c.some(t=>t.tipo!=='literal'&&[DEV,RESTORE,'taromediunico_shadow','taromediunico_tempo_validacao','mysql','sys','information_schema','performance_schema'].includes(t.v.toLowerCase())))throw Error('SQL_QUALIFICADO_RECUSADO');
        const primeiro=c[0]?.v.toUpperCase();
        if(primeiro==='SET'){
            if(c[1]?.tipo!=='palavra'||!vars.has(c[1].v.toLowerCase()))throw Error('SQL_SET_RECUSADO');
            if(c.some(t=>t.tipo==='palavra'&&t.v.startsWith('@@')&&!vars.has(t.v.slice(2).toLowerCase())))throw Error('SQL_VARIAVEL_RECUSADA');
            continue;
        }
        const pos=primeiro==='INSERT'?2:2,alvo=c[pos];
        if(!['CREATE','INSERT','ALTER'].includes(primeiro)||c[1]?.v.toUpperCase()!==(primeiro==='INSERT'?'INTO':'TABLE')||alvo?.tipo!=='id'||!nomes.has(alvo.v.toLowerCase())||c[pos+1]?.v==='.')throw Error('SQL_COMANDO_RECUSADO');
        if(primeiro==='CREATE'){if(c[pos+1]?.v!=='(')throw Error('SQL_CREATE_RECUSADO');criadas.push(alvo.v.toLowerCase());}
        if(primeiro==='INSERT'){if(c[pos+1]?.v.toUpperCase()!=='VALUES')throw Error('SQL_INSERT_RECUSADO');inserts++;}
        if(primeiro==='ALTER'&&!['DISABLE KEYS','ENABLE KEYS'].includes(c.slice(pos+1).map(t=>t.v.toUpperCase()).join(' ')))throw Error('SQL_ALTER_RECUSADO');
    }
    if(JSON.stringify(criadas.sort())!==JSON.stringify([...nomes].sort()))throw Error('SQL_TABELAS_DIVERGENTES');
    return {tabelas:criadas.length,inserts,comandos:comandos.length};
}
async function manifesto(db,banco){
    if(![DEV,RESTORE].includes(banco))throw Error('BANCO_RECUSADO');
    const tabelasDb=await db.$queryRaw`SELECT TABLE_NAME AS nome,TABLE_TYPE AS tipo,ENGINE AS engine,TABLE_COLLATION AS collation FROM information_schema.TABLES WHERE TABLE_SCHEMA=${banco} ORDER BY TABLE_NAME`;
    if(JSON.stringify(tabelasDb.map(t=>t.nome.toLowerCase()).sort())!==JSON.stringify(tabelas.map(t=>t.toLowerCase()).sort())||tabelasDb.some(t=>t.engine!=='InnoDB'||t.tipo!=='BASE TABLE'))throw Error('TABELAS_INESPERADAS');
    const colunas=await db.$queryRaw`SELECT TABLE_NAME,COLUMN_NAME,ORDINAL_POSITION,COLUMN_TYPE,IS_NULLABLE,COLUMN_DEFAULT,EXTRA,CHARACTER_SET_NAME,COLLATION_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=${banco} ORDER BY TABLE_NAME,ORDINAL_POSITION`;
    const indices=await db.$queryRaw`SELECT TABLE_NAME,INDEX_NAME,NON_UNIQUE,SEQ_IN_INDEX,COLUMN_NAME,SUB_PART,INDEX_TYPE,COLLATION FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=${banco} ORDER BY TABLE_NAME,INDEX_NAME,SEQ_IN_INDEX`;
    const fks=await db.$queryRaw`SELECT k.TABLE_NAME,k.CONSTRAINT_NAME,k.COLUMN_NAME,k.REFERENCED_TABLE_NAME,k.REFERENCED_COLUMN_NAME,k.REFERENCED_TABLE_SCHEMA,r.UPDATE_RULE,r.DELETE_RULE FROM information_schema.KEY_COLUMN_USAGE k JOIN information_schema.REFERENTIAL_CONSTRAINTS r ON r.CONSTRAINT_SCHEMA=k.CONSTRAINT_SCHEMA AND r.CONSTRAINT_NAME=k.CONSTRAINT_NAME AND r.TABLE_NAME=k.TABLE_NAME WHERE k.TABLE_SCHEMA=${banco} AND k.REFERENCED_TABLE_NAME IS NOT NULL ORDER BY k.TABLE_NAME,k.CONSTRAINT_NAME,k.ORDINAL_POSITION`;
    if(fks.some(f=>f.REFERENCED_TABLE_SCHEMA!==banco))throw Error('FK_EXTERNA');
    const checks=await db.$queryRaw`SELECT t.TABLE_NAME,t.CONSTRAINT_NAME,t.ENFORCED,c.CHECK_CLAUSE FROM information_schema.TABLE_CONSTRAINTS t JOIN information_schema.CHECK_CONSTRAINTS c ON c.CONSTRAINT_SCHEMA=t.CONSTRAINT_SCHEMA AND c.CONSTRAINT_NAME=t.CONSTRAINT_NAME WHERE t.TABLE_SCHEMA=${banco} AND t.CONSTRAINT_TYPE='CHECK' ORDER BY t.TABLE_NAME,t.CONSTRAINT_NAME`;
    const [{quantidade:triggers}]=await db.$queryRaw`SELECT COUNT(*) AS quantidade FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA=${banco}`;
    const [{quantidade:rotinas}]=await db.$queryRaw`SELECT COUNT(*) AS quantidade FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA=${banco}`;
    const [{quantidade:eventos}]=await db.$queryRaw`SELECT COUNT(*) AS quantidade FROM information_schema.EVENTS WHERE EVENT_SCHEMA=${banco}`;
    // O schema aprovado não possui esses objetos. Não importar definers/código externo.
    if(Number(triggers)||Number(rotinas)||Number(eventos))throw Error('OBJETOS_NAO_PREVISTOS');
    const {Prisma}=require('@prisma/client'),dados={};
    for(const tabela of tabelas){
        const chave=tabela==='PerfilTarologo'?'usuarioId':'id';
        const linhas=await db.$queryRaw(Prisma.sql`SELECT * FROM ${Prisma.raw('`'+tabela+'`')} ORDER BY ${Prisma.raw('`'+chave+'`')}`);
        dados[tabela]={quantidade:linhas.length,sha256:sha(json(linhas))};
    }
    const estrutura={tabelas:tabelasDb,colunas,indices,fks:fks.map(f=>({...f,REFERENCED_TABLE_SCHEMA:'PROPRIO'})),checks,triggers:Number(triggers),rotinas:Number(rotinas),eventos:Number(eventos)};
    return {estruturaSha256:sha(json(estrutura)),dados,objetos:{triggers:Number(triggers),rotinas:Number(rotinas),eventos:Number(eventos)}};
}
function ferramenta(nome,args,senha,{entrada}={}){
    const exe=path.join('C:/Program Files/MySQL/MySQL Server 8.4/bin',nome+'.exe');
    const env=Object.fromEntries(['PATH','Path','SystemRoot','WINDIR','COMSPEC','PATHEXT','TEMP','TMP'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]));
    env.MYSQL_PWD=senha; // Somente no processo filho, nunca argv, arquivo ou ambiente persistente.
    const r=spawnSync(exe,args,{env,input:entrada,encoding:'utf8',windowsHide:true,timeout:180000,maxBuffer:4*1024*1024});
    delete env.MYSQL_PWD;
    if(r.error||r.status!==0)throw Error('FERRAMENTA_MYSQL_FALHOU');
    return true;
}
async function executar(entrada){
    let db,restaurado,lock,fase='ENTRADA',backup;
    try{
        if(!entrada||Object.keys(entrada).sort().join(',')!=='administrador,confirmacao,pasta,senha'||entrada.confirmacao!==CONFIRMACAO||
            !/^[a-zA-Z0-9_]{1,32}$/.test(entrada.administrador)||typeof entrada.senha!=='string'||!entrada.senha)throw Error('ENTRADA_RECUSADA');
        const pasta=conferirPasta(entrada.pasta),admin=entrada.administrador,senha=entrada.senha;entrada.senha=null;
        const url=criarUrl(admin,DEV,senha);destino(url,admin,DEV);
        const {PrismaClient}=require('@prisma/client');db=new PrismaClient({datasources:{db:{url}},log:[]});
        fase='PREFLIGHT_ADMIN';
        const [id]=await db.$queryRaw`SELECT VERSION() AS versao,@@port AS porta,@@bind_address AS host,DATABASE() AS banco,CURRENT_USER() AS conta,@@general_log AS logGeral,CURRENT_ROLE() AS papel,@@partial_revokes AS revogacoes,@@mandatory_roles AS papeisObrigatorios`;
        if(id.versao!=='8.4.13'||Number(id.porta)!==3307||id.host!=='127.0.0.1'||id.banco!==DEV||Number(id.logGeral)!==0||id.papel!=='NONE'||Number(id.revogacoes)!==0||id.papeisObrigatorios!==''||![admin+'@localhost',admin+'@127.0.0.1'].includes(id.conta))throw Error('IDENTIDADE_RECUSADA');
        const grants=(await db.$queryRaw`SHOW GRANTS`).map(r=>String(Object.values(r)[0]));
        const permissoes=validarPermissoes(grants);
        if(!permissoes.aprovado)throw Object.assign(Error('PERMISSOES_BACKUP_RESTORE_NAO_COMPROVADAS'),{permissoes});
        const proprio=new PrismaClient({datasources:{db:{url}},log:[]});
        lock=await require('../src/services/atendimento/exclusividade').adquirirExclusividade(proprio);
        const [ativas]=await db.$queryRaw`SELECT COUNT(*) AS quantidade FROM Consulta WHERE status IN ('AGENDADO','EM_ANDAMENTO')`;
        if(Number(ativas.quantidade))throw Error('CONSULTAS_ATIVAS');
        require('./deploy-atendimento-dev').verificarLocal();
        const hist=await db.$queryRaw`SELECT migration_name AS nome,finished_at AS fim,rolled_back_at AS revertida,applied_steps_count AS passos,checksum FROM _prisma_migrations ORDER BY started_at`;
        require('../src/services/atendimento/preflight').verificarHistorico(hist,false);
        const [alvo]=await db.$queryRaw`SELECT COUNT(*) AS quantidade FROM information_schema.TABLES WHERE TABLE_SCHEMA='taromediunico_restore_validacao'`;
        const [outros]=await db.$queryRaw`SELECT (SELECT COUNT(*) FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA='taromediunico_restore_validacao')+(SELECT COUNT(*) FROM information_schema.EVENTS WHERE EVENT_SCHEMA='taromediunico_restore_validacao') AS quantidade`;
        if(Number(alvo.quantidade)||Number(outros.quantidade))throw Error('RESTORE_NAO_VAZIO');
        const antes=await manifesto(db,DEV);fs.writeFileSync(path.join(pasta,'manifesto-inicial.json'),json(antes),{flag:'wx'});
        fase='BACKUP';backup=path.join(pasta,'pre-atendimento.sql');if(fs.existsSync(backup))throw Error('BACKUP_JA_EXISTE');
        const args=['--no-defaults','--no-login-paths','--protocol=TCP','--host=127.0.0.1','--port=3307','--user='+admin,'--single-transaction','--quick','--no-tablespaces','--set-gtid-purged=OFF','--routines','--events','--triggers','--skip-add-drop-table','--skip-add-locks','--skip-lock-tables','--default-character-set=utf8mb4','--hex-blob','--result-file='+backup,DEV];
        ferramenta('mysqldump',args,senha);
        const bytes=fs.readFileSync(backup);if(!bytes.length)throw Error('BACKUP_VAZIO');const inspecao=validarDump(bytes.toString('utf8'));
        if(json(await manifesto(db,DEV))!==json(antes))throw Error('ORIGEM_MUDOU_DURANTE_BACKUP');
        fase='CRIAR_RESTORE';await lock.validar(db);
        // ÚNICO CREATE DATABASE autorizado, nome fixo. Sem DROP/ALTER de banco.
        await db.$executeRaw`CREATE DATABASE IF NOT EXISTS taromediunico_restore_validacao CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`;
        const [charset]=await db.$queryRaw`SELECT DEFAULT_CHARACTER_SET_NAME AS charset,DEFAULT_COLLATION_NAME AS collation FROM information_schema.SCHEMATA WHERE SCHEMA_NAME='taromediunico_restore_validacao'`;
        if(charset?.charset!=='utf8mb4'||charset.collation!=='utf8mb4_unicode_ci')throw Error('RESTORE_CODIFICACAO_RECUSADA');
        fase='RESTAURAR';
        ferramenta('mysql',['--no-defaults','--no-login-paths','--protocol=TCP','--host=127.0.0.1','--port=3307','--user='+admin,'--database='+RESTORE,'--default-character-set=utf8mb4','--binary-mode','--batch'],senha,{entrada:bytes});
        const restoreUrl=criarUrl(admin,RESTORE,senha);destino(restoreUrl,admin,RESTORE);restaurado=new PrismaClient({datasources:{db:{url:restoreUrl}},log:[]});
        fase='VALIDAR_RESTAURACAO';const depois=await manifesto(restaurado,RESTORE);
        if(json(antes)!==json(depois)||json(antes)!==json(await manifesto(db,DEV)))throw Error('RESTAURACAO_DIVERGENTE');
        const r={resultado:'BACKUP_E_RESTAURACAO_APROVADOS',backup:{arquivo:backup,bytes:bytes.length,sha256:sha(bytes),inspecao},bancoRestaurado:RESTORE,manifesto:antes,origemPreservada:true};
        fs.writeFileSync(path.join(pasta,'resultado.json'),JSON.stringify(r,null,2),{flag:'wx'});return r;
    }catch(e){return {resultado:'BLOQUEADO',fase,codigo:/^P\d{4}$/.test(e.code||e.errorCode||'')?(e.code||e.errorCode):/^[A-Z_]+$/.test(e.message||'')?e.message:'FALHA_PRIVADA_SUPRIMIDA',...(e.permissoes?{permissoes:e.permissoes}:{}),backupParcial:!!backup,repetirAutomaticamente:false};}
    finally{try{if(lock)await lock.encerrar();}finally{if(restaurado)await restaurado.$disconnect();if(db)await db.$disconnect();}}
}
if(require.main===module)(async()=>{
    if(process.argv.length!==2||process.stdin.isTTY)throw Error('ENTRADA_RECUSADA');let texto='';process.stdin.setEncoding('utf8');
    for await(const parte of process.stdin){texto+=parte;if(Buffer.byteLength(texto)>16384)throw Error('ENTRADA_RECUSADA');}
    const entrada=JSON.parse(texto);texto=null;const r=await executar(entrada);console.log(JSON.stringify(r));if(r.resultado!=='BACKUP_E_RESTAURACAO_APROVADOS')process.exitCode=1;
})().catch(()=>{console.error('Backup/restauracao bloqueados; detalhes privados suprimidos.');process.exitCode=1;});
module.exports={CONFIRMACAO,validarDump,tokensSQL,validarPermissoes,executar};
