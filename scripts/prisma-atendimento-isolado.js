'use strict';
// Guardião ADICIONAL: somente deploy das duas migrations no descartável. Não altera dev/shadow.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {spawnSync,execFileSync}=require('node:child_process');
const {destino}=require('../src/db/destinos');
const {BANCO,CONFIRMACAO}=require('./atendimento-mysql-isolado');
const MIGRADOR='taro_tempo_migrate';
const NOMES=['20261110000000_inicial','20261113000000_atendimento_tempo_v1'];
const raiz=path.resolve(__dirname,'..');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
function validarContexto(ctx){
    if(!ctx||Object.keys(ctx).sort().join(',')!=='banco,confirmacao,host,porta,url'||ctx.confirmacao!==CONFIRMACAO||
        ctx.host!=='127.0.0.1'||ctx.porta!==3307||ctx.banco!==BANCO)throw new Error('DESTINO_ISOLADO_RECUSADO');
    return destino(ctx.url,MIGRADOR,BANCO);
}
function manifesto(){
    const pasta=path.join(raiz,'prisma/migrations');
    const nomes=fs.readdirSync(pasta).filter(p=>fs.statSync(path.join(pasta,p)).isDirectory()).sort();
    if(JSON.stringify(nomes)!==JSON.stringify(NOMES))throw new Error('MIGRATIONS_DIVERGENTES');
    const arquivos=['prisma/atendimento.schema.prisma','prisma/migrations/migration_lock.toml',...NOMES.map(n=>`prisma/migrations/${n}/migration.sql`)];
    // Somente artefatos já versionados e sem alterações locais, inclusive da migration inicial.
    execFileSync('git',['ls-files','--error-unmatch','--',...arquivos],{cwd:raiz,stdio:'pipe',windowsHide:true});
    if(execFileSync('git',['diff','HEAD','--',...arquivos],{cwd:raiz,encoding:'utf8',windowsHide:true}).trim())throw new Error('ARTEFATOS_NAO_APROVADOS');
    return {schema:sha(fs.readFileSync(path.join(raiz,arquivos[0]))),migrations:NOMES.map(nome=>({nome,checksum:sha(fs.readFileSync(path.join(pasta,nome,'migration.sql')))}))};
}
async function verificarMigrador(db){
    const [r]=await db.$queryRaw`SELECT DATABASE() AS banco,CURRENT_USER() AS conta,VERSION() AS versao,@@port AS porta,@@bind_address AS host`;
    if(r.banco!==BANCO||r.conta!==MIGRADOR+'@127.0.0.1'||r.versao!=='8.4.13'||Number(r.porta)!==3307||r.host!=='127.0.0.1')throw new Error('MIGRADOR_RECUSADO');
    const grants=(await db.$queryRaw`SHOW GRANTS`).map(r=>String(Object.values(r)[0]));let achou=false;
    for(const g of grants){
        if(g==='GRANT USAGE ON *.* TO `'+MIGRADOR+'`@`127.0.0.1`')continue;
        const fim=' ON `'+BANCO.replaceAll('_','\\_')+'`.* TO `'+MIGRADOR+'`@`127.0.0.1`';
        if(achou||!g.startsWith('GRANT ')||!g.endsWith(fim)||g.slice(6,-fim.length).split(', ').sort().join(',')!=='ALTER,CREATE,INDEX,INSERT,REFERENCES,SELECT,UPDATE')throw new Error('GRANTS_MIGRADOR_RECUSADOS');
        achou=true;
    }
    if(!achou||grants.length>2)throw new Error('GRANTS_MIGRADOR_RECUSADOS');
    const tabelas=await db.$queryRaw`SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE()`;
    if(tabelas.length)throw new Error('DESTINO_DEPLOY_NAO_VAZIO');
}
async function executarDeployIsolado(ctx,{db,iniciar=spawnSync}={}){
    validarContexto(ctx);if(require('prisma/package.json').version!=='6.19.3')throw new Error('PRISMA_RECUSADO');
    const aprovado=manifesto();await verificarMigrador(db);
    const pasta=fs.mkdtempSync(path.join(os.tmpdir(),'taro-deploy-atendimento-'));
    try{
        let schema=fs.readFileSync(path.join(raiz,'prisma/atendimento.schema.prisma'),'utf8');
        // migrate deploy não usa shadow. Remover apenas essa configuração da cópia, nunca do candidato.
        schema=schema.replace(/^\s*shadowDatabaseUrl\s*=.*\r?\n/gm,'');
        fs.writeFileSync(path.join(pasta,'schema.prisma'),schema);fs.mkdirSync(path.join(pasta,'migrations'));
        fs.copyFileSync(path.join(raiz,'prisma/migrations/migration_lock.toml'),path.join(pasta,'migrations/migration_lock.toml'));
        for(const m of aprovado.migrations){
            const bytes=fs.readFileSync(path.join(raiz,'prisma/migrations',m.nome,'migration.sql'));
            if(sha(bytes)!==m.checksum)throw new Error('MIGRATION_MUDOU');
            fs.mkdirSync(path.join(pasta,'migrations',m.nome));fs.writeFileSync(path.join(pasta,'migrations',m.nome,'migration.sql'),bytes);
        }
        if(JSON.stringify(manifesto())!==JSON.stringify(aprovado))throw new Error('ARTEFATOS_MUDARAM');
        const env=Object.fromEntries(['PATH','Path','SystemRoot','WINDIR','COMSPEC','PATHEXT','TEMP','TMP'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]));
        Object.assign(env,{DATABASE_URL:ctx.url,CHECKPOINT_DISABLE:'1',PRISMA_HIDE_UPDATE_MESSAGE:'1',PRISMA_GENERATE_SKIP_AUTOINSTALL:'1'});
        validarContexto({...ctx,url:env.DATABASE_URL});Object.freeze(env);
        const r=iniciar(process.execPath,[require.resolve('prisma/build/index.js'),'migrate','deploy','--schema',path.join(pasta,'schema.prisma')],
            {cwd:pasta,env,encoding:'utf8',windowsHide:true,timeout:120000});
        if(r.error||r.status!==0)throw new Error('DEPLOY_ISOLADO_FALHOU_SEM_RETRY');
        return aprovado;
    }finally{
        if(path.dirname(pasta)!==path.resolve(os.tmpdir())||!path.basename(pasta).startsWith('taro-deploy-atendimento-'))throw new Error('TEMP_RECUSADO');
        fs.rmSync(pasta,{recursive:true,force:true});
    }
}
module.exports={MIGRADOR,NOMES,validarContexto,manifesto,executarDeployIsolado};
