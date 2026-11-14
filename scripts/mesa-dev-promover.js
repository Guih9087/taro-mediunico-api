'use strict';
const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
const o=require('./mesa-dev-operacoes'),g=require('./mesa-mysql-isolado');
const nomes=g.NOMES, fixos=['f36f1e78142ec70524dbdd0b873e0c6aabf7974f40584e2b64bd322fc15ca086','b342e8f695c5658631c4c74771b7979b58839a666e694bf4a6ce94015a747597','490b72938fe56f402b50453e9c2643edb929445aa536c0e0e62c6da3995f911a'];
function conferirArquivos(){
    for(let i=0;i<3;i++)if(o.sha(fs.readFileSync(g.arquivoMigration(nomes[i]),'utf8').replace(/\r\n/g,'\n'))!==fixos[i])throw Error('MIGRATION_DIVERGENTE');
    const esperado=['migration_lock.toml',...nomes.slice(0,2)].sort();
    if(JSON.stringify(fs.readdirSync(path.join(o.raiz,'prisma/migrations')).sort())!==JSON.stringify(esperado))throw Error('CADEIA_NAO_E_A_ANTERIOR');
    if(fs.readFileSync(path.join(o.raiz,'prisma/schema.prisma'),'utf8').replace(/\r/g,'')!==fs.readFileSync(path.join(o.raiz,'prisma/atendimento.schema.prisma'),'utf8').replace(/\r/g,''))throw Error('SCHEMA_ANTERIOR_DIVERGENTE');
}
function filho(args,env,input){
    const r=spawnSync(process.execPath,args,{cwd:o.raiz,env:{...o.ambiente(),...env},input,encoding:'utf8',windowsHide:true,timeout:600000,maxBuffer:4*1024*1024});
    if(r.error||r.status!==0)throw Error('SUBPROCESSO_PROTEGIDO_FALHOU');return r.stdout;
}
async function executar(e,r,gravar){
    conferirArquivos();const prova=JSON.parse(fs.readFileSync(path.join(e.pasta,'backup-resultado.json'),'utf8'));
    if(prova.resultado!=='BACKUP_RESTORE_COMPROVADOS'||prova.bancoRestaurado!==o.RESTORE||o.sha(fs.readFileSync(prova.backup.arquivo))!==prova.backup.sha256)throw Error('BACKUP_NAO_COMPROVADO');
    const artefatos=g.prepararClient(),{PrismaClient}=require(path.join(artefatos.client,'index.js'));
    const env={DATABASE_URL:g.criarUrl('taro_migrate',o.DEV,e.senha),SHADOW_DATABASE_URL:g.criarUrl('taro_migrate','taromediunico_shadow',e.senha)};
    require('../src/db/destinos').validarMigracao(env);
    const db=new PrismaClient({datasources:{db:{url:env.DATABASE_URL}},log:[]});let lock;
    try{
        r.identidade=await o.identidade(db,'taro_migrate');
        filho(['-e',"require('./scripts/mysql-readonly').verificarConexao(process.env.DATABASE_URL,'taro_migrate','taromediunico_dev').catch(()=>{process.exitCode=1})"],env);
        lock=await require('../src/services/atendimento/exclusividade').adquirirExclusividade(new PrismaClient({datasources:{db:{url:env.DATABASE_URL}},log:[]}));
        r.consultas=await o.agregado(db);await require('../src/services/atendimento/preflight').verificarBanco(db,{conta:'taro_migrate',inicioPolitica:o.cfg().ATENDIMENTO_INICIO_POLITICA});
        if(o.json(await o.fotografia(db,o.DEV))!==o.json(prova.origemAntes))throw Error('DEV_MUDOU_DESDE_BACKUP');
        r.fase='DEPLOY_UNICO';r.tentativasDeploy=0;gravar();await lock.validar(db);conferirArquivos();
        const pastaMig=path.join(o.raiz,'prisma/migrations',nomes[2]);fs.mkdirSync(pastaMig);
        fs.copyFileSync(g.arquivoMigration(nomes[2]),path.join(pastaMig,'migration.sql'));
        r.tentativasDeploy=1;gravar();
        const sucesso=require('./deploy-inicial').deployProtegido(Object.freeze(env));
        r.inventario=await db.$queryRaw`SELECT migration_name nome,finished_at fim,rolled_back_at revertida,checksum FROM _prisma_migrations ORDER BY migration_name`;gravar();
        if(!sucesso)throw Error('DEPLOY_INCERTO_NAO_REPETIR');
        r.estrutura=await require('../src/db/estrutura-mesa').verificarEstrutura(db,{banco:o.DEV});
        r.fase='PROMOCAO';gravar();
        fs.copyFileSync(path.join(o.raiz,'prisma/candidatos/mesa-astral-v1/schema.prisma'),path.join(o.raiz,'prisma/schema.prisma'));
        filho(['scripts/prisma-offline.js','generate'],{});
        filho(['-e',"require('./src/services/atendimento/preflight').verificarClient(new (require('@prisma/client').PrismaClient)(),require('@prisma/client').Prisma,{mesa:true})"],{});
        const envPath=path.join(o.raiz,'.env'),original=fs.readFileSync(envPath),config=o.cfg();
        if(config.MESA_ASTRAL_PERSISTENTE!==undefined||config.MESA_ASTRAL_CONFIRMACAO!==undefined)throw Error('CONFIGURACAO_MESA_JA_EXISTENTE');
        if(config.ATENDIMENTO_PROTEGIDO!=='true'||config.NODE_ENV!=='development')throw Error('PROTECAO_FINANCEIRA_NAO_ATIVA');
        const quebra=original.includes(Buffer.from('\r\n'))?'\r\n':'\n';
        fs.appendFileSync(envPath,(original.at(-1)===10?'':quebra)+'MESA_ASTRAL_PERSISTENTE=true'+quebra+'MESA_ASTRAL_CONFIRMACAO=ATIVAR_MESA_ASTRAL_NO_DEV'+quebra);
        if(!fs.readFileSync(envPath).subarray(0,original.length).equals(original))throw Error('ENV_ANTERIOR_DIVERGENTE');
        r.schemaPromovido=true;r.clientModelos=16;r.configuracaoLocalAtivada=true;
        await require('../src/services/atendimento/preflight').verificarBanco(db,{conta:'taro_migrate',mesa:true,inicioPolitica:config.ATENDIMENTO_INICIO_POLITICA});
        r.fase='TESTES_INTEGRADOS';gravar();
        await lock.encerrar();lock=null;await db.$disconnect();
        r.testes=JSON.parse(filho(['tests/mysql-real/mesa-dev-integrada.cjs'],{},o.json({senha:e.senha,pasta:e.pasta})));gravar();
        if(r.testes.resultado!=='APROVADO'||r.testes.limpeza!=='CONFIRMADA')throw Error('TESTES_OU_LIMPEZA_PENDENTES');
        r.resultado='ATIVACAO_VALIDADA';
    }finally{e.senha=null;if(lock)await lock.encerrar();await db.$disconnect();}
}
module.exports={executar,conferirArquivos,filho};
