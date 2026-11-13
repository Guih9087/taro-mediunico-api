'use strict';
// Não é chamado por npm start, test:offline ou db:deploy. Execução real só pelo lançador interativo.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { randomBytes, createHash } = require('node:crypto');
const { criarUrl, destino } = require('../src/db/destinos');
const BANCO = 'taromediunico_tempo_validacao', CONTA = 'taro_tempo_teste';
const CONFIRMACAO = 'AUTORIZO_SOMENTE_BANCO_DESCARTAVEL';
const raiz = path.resolve(__dirname, '..');
const migrations = ['20261110000000_inicial', '20261113000000_atendimento_tempo_v1'];
// Metadados de identificadores podem vir em minúsculas no Windows (lower_case_table_names).
// Não usar esta normalização em URLs, valores, enum labels ou hashes.
const nomeIgual=(a,b)=>String(a).toLowerCase()===String(b).toLowerCase();
function validarEntrada(entrada) {
    if (!entrada || Object.keys(entrada).sort().join(',') !== 'banco,cliente,confirmacao,senhaTeste' ||
        entrada.banco !== BANCO || entrada.confirmacao !== CONFIRMACAO ||
        typeof entrada.senhaTeste !== 'string' || !entrada.senhaTeste || /[\x00-\x1f\x7f]/.test(entrada.senhaTeste)) throw new Error('ENTRADA_RECUSADA');
    const solicitado = path.resolve(entrada.cliente || '');
    const cliente = fs.realpathSync.native(solicitado);
    const relativo = path.relative(fs.realpathSync.native(os.tmpdir()), cliente);
    if (!/^taro-atendimento-real-[^\\/]+[\\/]client$/.test(relativo) ||
        !fs.existsSync(path.join(cliente, 'index.js'))) throw new Error('CLIENTE_ISOLADO_RECUSADO');
    const url = criarUrl(CONTA, BANCO, entrada.senhaTeste);
    destino(url, CONTA, BANCO); return { cliente, url };
}
async function verificarIdentidade(db) {
    const [r] = await db.$queryRaw`SELECT DATABASE() AS banco, CURRENT_USER() AS conta, VERSION() AS versao,
        @@port AS porta, @@bind_address AS host, @@mandatory_roles AS papeis, @@partial_revokes AS revogacoes`;
    if (r.banco !== BANCO || r.conta !== CONTA + '@127.0.0.1' || r.versao !== '8.4.13' ||
        Number(r.porta) !== 3307 || r.host !== '127.0.0.1' || r.papeis !== '' || Number(r.revogacoes) !== 0) throw new Error('IDENTIDADE_RECUSADA');
    const grants = (await db.$queryRaw`SHOW GRANTS`).map(g => String(Object.values(g)[0]));
    const conta = '`' + CONTA + '`@`127.0.0.1`';
    const scope = BANCO.replaceAll('_', '\\_');
    const permitido = new Set(['GRANT USAGE ON *.* TO ' + conta,
        'GRANT SELECT, INSERT, UPDATE, DELETE ON `' + scope + '`.* TO ' + conta]);
    // SHOW GRANTS ordena as permissões; comparar como conjunto para não depender da ordem.
    let local = false;
    for (const g of grants) {
        if (g === 'GRANT USAGE ON *.* TO ' + conta) continue;
        const fim = ' ON `' + scope + '`.* TO ' + conta;
        if (local || !g.startsWith('GRANT ') || !g.endsWith(fim) ||
            g.slice(6, -fim.length).split(', ').sort().join(',') !== 'DELETE,INSERT,SELECT,UPDATE') throw new Error('PRIVILEGIOS_RECUSADOS');
        local = true;
    }
    if (!local || grants.length > permitido.size) throw new Error('PRIVILEGIOS_RECUSADOS');
}
async function verificarEstrutura(db) {
    const historico = await db.$queryRaw`SELECT migration_name, checksum, finished_at, rolled_back_at FROM _prisma_migrations ORDER BY migration_name`;
    if (historico.length !== 2 || historico.some((r,i) => r.migration_name !== migrations[i] || !r.finished_at || r.rolled_back_at ||
        r.checksum !== createHash('sha256').update(fs.readFileSync(path.join(raiz,'prisma/migrations',migrations[i],'migration.sql'))).digest('hex'))) throw new Error('HISTORICO_RECUSADO');
    const tabelas = await db.$queryRaw`SELECT TABLE_NAME AS nome, ENGINE AS engine FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()`;
    const esperadas = ['Usuario','PerfilTarologo','Consulta','Mensagem','MovimentoCarteira','Avaliacao','OperacaoIdempotente',
        'AtendimentoConsulta','PresencaAtendimento','IntervaloAtendimento','EventoAtendimento','_prisma_migrations'].sort();
    if (JSON.stringify(tabelas.map(t=>t.nome.toLowerCase()).sort()) !== JSON.stringify(esperadas.map(n=>n.toLowerCase()).sort()) || tabelas.some(t=>t.engine!=='InnoDB')) throw new Error('TABELAS_RECUSADAS');
    const checks = await db.$queryRaw`SELECT CONSTRAINT_NAME AS nome, ENFORCED AS enforced FROM information_schema.TABLE_CONSTRAINTS
        WHERE TABLE_SCHEMA = DATABASE() AND CONSTRAINT_TYPE = 'CHECK'`;
    const ddl=migrations.map(m=>fs.readFileSync(path.join(raiz,'prisma/migrations',m,'migration.sql'),'utf8')).join('\n');
    const nomesChecks=[...ddl.matchAll(/ADD CONSTRAINT `([^`]+)` CHECK/g)].map(m=>m[1].toLowerCase()).sort();
    if (checks.some(c=>c.enforced!=='YES') || JSON.stringify(checks.map(c=>c.nome.toLowerCase()).sort())!==JSON.stringify(nomesChecks)) throw new Error('CHECKS_RECUSADOS');
    const fks = await db.$queryRaw`SELECT CONSTRAINT_NAME FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE()`;
    if (fks.length !== 19) throw new Error('FKS_RECUSADAS');
    await verificarMetadadosNovos(db);
    // Banco dedicado vazio: qualquer resto de outra execução exige inspeção, nunca limpeza automática ampla.
    for (const nome of ['usuario','perfilTarologo','consulta','mensagem','movimentoCarteira','avaliacao','operacaoIdempotente',
        'atendimentoConsulta','presencaAtendimento','intervaloAtendimento','eventoAtendimento']) {
        if (await db[nome].count()) throw new Error('BANCO_NAO_VAZIO_RECUSADO');
    }
}
async function verificarMetadadosNovos(db){
    const sql=fs.readFileSync(path.join(raiz,'prisma/migrations',migrations[1],'migration.sql'),'utf8');
    const colunas=await db.$queryRaw`SELECT TABLE_NAME AS tabela,COLUMN_NAME AS coluna,DATA_TYPE AS tipo,
        COLUMN_TYPE AS tipoCompleto,IS_NULLABLE AS nulo,COLUMN_DEFAULT AS padrao,CHARACTER_MAXIMUM_LENGTH AS tamanho,
        CHARACTER_SET_NAME AS charset,COLLATION_NAME AS collation,DATETIME_PRECISION AS precisao,EXTRA AS extra
        FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN
        ('AtendimentoConsulta','PresencaAtendimento','IntervaloAtendimento','EventoAtendimento')`;
    const indices=await db.$queryRaw`SELECT TABLE_NAME AS tabela,INDEX_NAME AS nome,COLUMN_NAME AS coluna,
        SEQ_IN_INDEX AS ordem,NON_UNIQUE AS naoUnico,INDEX_TYPE AS tipo FROM information_schema.STATISTICS
        WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN ('AtendimentoConsulta','PresencaAtendimento','IntervaloAtendimento','EventoAtendimento')`;
    let nc=0,ni=0;
    for(const [,tabela,corpo]of sql.matchAll(/CREATE TABLE `(\w+)` \(([\s\S]*?)\n\)/g)){
        for(const [,coluna,tipo,param,cauda]of corpo.matchAll(/^\s*`(\w+)` (\w+)(?:\(([^\n]*?)\))?([^\n]*)/gm)){
            nc++;const r=colunas.find(c=>nomeIgual(c.tabela,tabela)&&nomeIgual(c.coluna,coluna));
            const base={INTEGER:'int',BOOLEAN:'tinyint'}[tipo]||tipo.toLowerCase();
            if(!r||r.tipo!==base||r.nulo!==(cauda.includes('NOT NULL')?'NO':'YES')||
                (/^(CHAR|VARCHAR)$/.test(tipo)&&Number(r.tamanho)!==Number(param))||
                (tipo==='DATETIME'&&Number(r.precisao)!==3)||
                (tipo==='ENUM'&&r.tipoCompleto!==`enum(${param})`)||
                Boolean(/AUTO_INCREMENT/.test(cauda))!==Boolean(r.extra.includes('auto_increment')))throw new Error('COLUNAS_RECUSADAS');
            if(['CHAR','VARCHAR','ENUM'].includes(tipo)){
                const ascii=cauda.includes('CHARACTER SET ascii');
                if(r.charset!==(ascii?'ascii':'utf8mb4')||r.collation!==(ascii?'ascii_bin':'utf8mb4_unicode_ci'))throw new Error('COLLATION_RECUSADA');
            }
            const def=/DEFAULT (false|\d+|'[^']*')/.exec(cauda)?.[1];
            const esperado=def===undefined?null:def==='false'?'0':def.replace(/^'|'$/g,'');
            if((r.padrao===null?null:String(r.padrao))!==esperado)throw new Error('DEFAULT_RECUSADO');
        }
        for(const [,primario,unico,nome,campos]of corpo.matchAll(/^\s*(?:(PRIMARY KEY)|(?:(UNIQUE )?INDEX `([^`]+)`)) \(([^\n]+)\)/gm)){
            ni++;const ns=primario?'PRIMARY':nome;
            const linhas=indices.filter(i=>nomeIgual(i.tabela,tabela)&&nomeIgual(i.nome,ns)).sort((a,b)=>Number(a.ordem)-Number(b.ordem));
            const cols=[...campos.matchAll(/`([^`]+)`/g)].map(m=>m[1]);
            if(JSON.stringify(linhas.map(i=>i.coluna.toLowerCase()))!==JSON.stringify(cols.map(c=>c.toLowerCase()))||linhas.some(i=>i.tipo!=='BTREE'||Number(i.naoUnico)!==(primario||unico?0:1)))throw new Error('INDICES_RECUSADOS');
        }
    }
    if(nc!==48||colunas.length!==nc||ni!==15||new Set(indices.map(i=>(i.tabela+':'+i.nome).toLowerCase())).size!==ni)throw new Error('ESTRUTURA_RECUSADA');
    const fks=await db.$queryRaw`SELECT k.CONSTRAINT_NAME AS nome,k.TABLE_NAME AS tabela,k.COLUMN_NAME AS coluna,
        k.REFERENCED_TABLE_NAME AS refTabela,k.REFERENCED_COLUMN_NAME AS refColuna,r.UPDATE_RULE AS atualizacao,r.DELETE_RULE AS exclusao
        FROM information_schema.KEY_COLUMN_USAGE k JOIN information_schema.REFERENTIAL_CONSTRAINTS r
        ON r.CONSTRAINT_SCHEMA=k.CONSTRAINT_SCHEMA AND r.CONSTRAINT_NAME=k.CONSTRAINT_NAME
        WHERE k.TABLE_SCHEMA=DATABASE() AND k.TABLE_NAME IN ('AtendimentoConsulta','PresencaAtendimento','IntervaloAtendimento','EventoAtendimento')`;
    for(const [,nome,coluna,refTabela,refColuna]of sql.matchAll(/ADD CONSTRAINT `([^`]+)` FOREIGN KEY \(`([^`]+)`\) REFERENCES `([^`]+)` \(`([^`]+)`\)/g)){
        if(!fks.some(f=>nomeIgual(f.nome,nome)&&nomeIgual(f.coluna,coluna)&&nomeIgual(f.refTabela,refTabela)&&nomeIgual(f.refColuna,refColuna)&&f.atualizacao==='RESTRICT'&&f.exclusao==='RESTRICT'))throw new Error('FK_RECUSADA');
    }
    if(fks.length!==7)throw new Error('FK_RECUSADA');
}
function prepararClient() {
    const { executarCli } = require('./prisma-local'), { spawnSync } = require('node:child_process');
    const pasta = fs.mkdtempSync(path.join(os.tmpdir(),'taro-atendimento-real-'));
    try {
        const client = path.join(pasta,'client');
        const gerador = path.join(path.dirname(require.resolve('@prisma/client/package.json')),'generator-build/index.js').replaceAll('\\','/');
        let schema = fs.readFileSync(path.join(raiz,'prisma/atendimento.schema.prisma'),'utf8');
        schema = schema.replace('provider = "prisma-client-js"',`provider = ${JSON.stringify(`node "${gerador}"`)}\n  output = ${JSON.stringify(client.replaceAll('\\','/'))}`);
        const arquivo = path.join(pasta,'schema.prisma'), bloqueio = path.join(pasta,'sem-rede.cjs');
        fs.writeFileSync(arquivo,schema);fs.writeFileSync(bloqueio,"require('node:net').Socket.prototype.connect=function(){throw new Error('offline_network_forbidden')};globalThis.fetch=function(){throw new Error('offline_network_forbidden')};");
        const env=Object.fromEntries(['PATH','Path','SystemRoot','WINDIR','COMSPEC','PATHEXT','TEMP','TMP'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]));
        const ficticia=randomBytes(32).toString('hex');Object.assign(env,{DATABASE_URL:criarUrl('taro_migrate','taromediunico_dev',ficticia),
            SHADOW_DATABASE_URL:criarUrl('taro_migrate','taromediunico_shadow',ficticia),PRISMA_GENERATE_SKIP_AUTOINSTALL:'1'});
        executarCli(['generate','--schema',arquivo],env,(node,args,opcoes)=>spawnSync(node,['--require',bloqueio,...args],{...opcoes,cwd:pasta}),()=>{});
        if(require(path.join(client,'index.js')).Prisma.dmmf.datamodel.models.length!==11)throw new Error('CLIENTE_RECUSADO');
        return { cliente:client, banco:BANCO, contasExistentesPreservadas:true, conexaoMySQL:false };
    } catch {
        // O diretório foi criado neste método sob TEMP, sem entrada de caminhos externos.
        if(path.dirname(pasta)!==path.resolve(os.tmpdir())||!path.basename(pasta).startsWith('taro-atendimento-real-'))throw new Error('TEMP_RECUSADO');
        fs.rmSync(pasta,{recursive:true,force:true});throw new Error('GERACAO_ISOLADA_FALHOU');
    }
}
async function executar(entrada) {
    if (['NODE_OPTIONS','NODE_DEBUG','DEBUG','RUST_LOG','PRISMA_LOG_LEVEL','DOTENV_CONFIG_DEBUG','MYSQL_PWD','DATABASE_URL','SHADOW_DATABASE_URL']
        .some(k=>process.env[k])) throw new Error('AMBIENTE_RECUSADO');
    const cfg=validarEntrada(entrada); entrada.senhaTeste=null;
    const { PrismaClient,Prisma }=require(path.join(cfg.cliente,'index.js'));
    if(Prisma.dmmf.datamodel.models.length!==11)throw new Error('CLIENTE_RECUSADO');
    const db=new PrismaClient({datasources:{db:{url:cfg.url}},log:[]});
    try {
        await verificarIdentidade(db); await verificarEstrutura(db);
        const { executarCenarios }=require('../tests/mysql-real/atendimento.cjs');
        const r=await executarCenarios(db,{criarConexao:async()=>{
            const outra=new PrismaClient({datasources:{db:{url:cfg.url}},log:[]});
            try{await verificarIdentidade(outra);return outra;}catch(e){await outra.$disconnect();throw e;}
        }});
        await verificarIdentidade(db); // detecção ao final; limpeza já limitada ao manifesto da execução.
        if(r.limpeza==='CONFIRMADA')await verificarEstrutura(db);
        return {banco:BANCO,realMySQL:true,...r};
    } finally {await db.$disconnect();}
}
if(require.main===module)(async()=>{
    const modo=process.argv.slice(2).join(' ');
    if(modo==='--preparar-client')return console.log(JSON.stringify(prepararClient()));
    if(modo!=='--executar'||process.stdin.isTTY)throw new Error('MODO_RECUSADO');
    let texto='';process.stdin.setEncoding('utf8');for await(const bloco of process.stdin){texto+=bloco;if(Buffer.byteLength(texto)>16384)throw new Error('ENTRADA_RECUSADA');}
    const entrada=JSON.parse(texto);texto=null;const r=await executar(entrada);console.log(JSON.stringify(r));
    if(r.falhos||r.limpeza!=='CONFIRMADA')process.exitCode=1;
})().catch(()=>{console.error(JSON.stringify({resultado:'BLOQUEADO_OU_FALHOU',detalhesPrivados:'SUPRIMIDOS',repetirAutomaticamente:false}));process.exitCode=1;});
module.exports={BANCO,CONTA,CONFIRMACAO,validarEntrada,verificarIdentidade,verificarEstrutura,prepararClient,executar};
