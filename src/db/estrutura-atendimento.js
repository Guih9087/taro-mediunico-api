'use strict';
// Validador de leitura extra?do do harness MySQL j? aprovado; sem conex?o pr?pria.
const fs=require('node:fs'),path=require('node:path');
const raiz=path.resolve(__dirname,'../..');
const migrations=['20261110000000_inicial','20261113000000_atendimento_tempo_v1'];
const nomeIgual=(a,b)=>String(a).toLowerCase()===String(b).toLowerCase();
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
module.exports={verificarMetadadosNovos};
