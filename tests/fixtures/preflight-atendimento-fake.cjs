'use strict';
// Metadados SIMULADOS a partir do DDL versionado. Nenhum driver/conexão.
const fs = require('node:fs'), path = require('node:path');
const { estruturaEsperada } = require('../../scripts/estrutura-inicial');
const { MIGRATIONS, checksums, modelosEsperados } = require('../../src/services/atendimento/preflight');
function criarPreflightFake({ completo = true } = {}) {
    const sql = fs.readFileSync(path.join(__dirname, '../../prisma/migrations', MIGRATIONS[0], 'migration.sql'), 'utf8');
    const e = estruturaEsperada(sql);
    const estrutura = {
        tabelas: [...e.tabelas, '_prisma_migrations'].map(nome => ({ nome, engine: 'InnoDB', tipo: 'BASE TABLE', collation: 'utf8mb4_unicode_ci' })),
        colunas: e.colunas.map(c => ({ tabela: c.tabela, nome: c.nome, tipo: c.tipo, nulo: c.nulo ? 'YES' : 'NO', padrao: c.padrao, extra: c.auto ? 'auto_increment' : '', collation: c.collation })),
        indices: e.indices.flatMap(i => i.colunas.map((coluna, j) => ({ tabela: i.tabela, nome: i.nome, naoUnico: i.unico ? 0 : 1, ordem: j+1, coluna, prefixo: null, metodo: 'BTREE', direcao: 'A' }))),
        fks: e.fks.map(f => ({ ...f, bancoReferencia: 'taromediunico_dev' })),
        checks: e.checks.map(c => ({ ...c, efetivo: 'YES', expressao: 'CHECK_SIMULADO' })),
        historico: MIGRATIONS.slice(0, completo ? 2 : 1).map(nome => ({ nome, checksum: checksums(nome)[0], fim: new Date(), revertida: null, passos: 1 }))
    };
    const novos = { colunas: [], indices: [], fks: [] };
    if (completo) {
        const ddl = fs.readFileSync(path.join(__dirname, '../../prisma/migrations', MIGRATIONS[1], 'migration.sql'), 'utf8');
        for (const [, tabela, corpo] of ddl.matchAll(/CREATE TABLE `(\w+)` \(([\s\S]*?)\n\)/g)) {
            estrutura.tabelas.push({ nome: tabela, engine: 'InnoDB', tipo: 'BASE TABLE', collation: 'utf8mb4_unicode_ci' });
            for (const [, coluna, tipo, param, cauda] of corpo.matchAll(/^\s*`(\w+)` (\w+)(?:\(([^\n]*?)\))?([^\n]*)/gm)) {
                const def = /DEFAULT (false|\d+|'[^']*')/.exec(cauda)?.[1], ascii = cauda.includes('CHARACTER SET ascii'), texto = ['CHAR','VARCHAR','ENUM'].includes(tipo);
                novos.colunas.push({ tabela, coluna, tipo: { INTEGER:'int', BOOLEAN:'tinyint' }[tipo] || tipo.toLowerCase(),
                    tipoCompleto: tipo === 'ENUM' ? `enum(${param})` : tipo.toLowerCase(), nulo: cauda.includes('NOT NULL') ? 'NO':'YES',
                    padrao: def === undefined ? null : def === 'false' ? '0' : def.replace(/^'|'$/g,''), tamanho: /^(CHAR|VARCHAR)$/.test(tipo) ? Number(param) : null,
                    precisao: tipo === 'DATETIME' ? 3 : null, extra: cauda.includes('AUTO_INCREMENT') ? 'auto_increment' : '',
                    charset: texto ? ascii ? 'ascii' : 'utf8mb4' : null, collation: texto ? ascii ? 'ascii_bin' : 'utf8mb4_unicode_ci' : null });
            }
            for (const [, primaria, unica, nome, campos] of corpo.matchAll(/^\s*(?:(PRIMARY KEY)|(?:(UNIQUE )?INDEX `([^`]+)`)) \(([^\n]+)\)/gm)) {
                [...campos.matchAll(/`([^`]+)`/g)].forEach((m,j) => novos.indices.push({ tabela, nome: primaria ? 'PRIMARY' : nome, coluna: m[1], ordem: j+1, naoUnico: primaria || unica ? 0 : 1, tipo:'BTREE' }));
            }
        }
        for (const [, nome, coluna, refTabela, refColuna] of ddl.matchAll(/ADD CONSTRAINT `([^`]+)` FOREIGN KEY \(`([^`]+)`\) REFERENCES `([^`]+)` \(`([^`]+)`\)/g)) {
            const tabela = [...ddl.slice(0, ddl.indexOf('ADD CONSTRAINT `' + nome + '`')).matchAll(/ALTER TABLE `([^`]+)`/g)].at(-1)[1];
            novos.fks.push({ nome, tabela, coluna, refTabela, refColuna, atualizacao:'RESTRICT', exclusao:'RESTRICT' });
        }
        for (const m of ddl.matchAll(/ADD CONSTRAINT `([^`]+)` CHECK/g)) estrutura.checks.push({
            tabela: [...ddl.slice(0,m.index).matchAll(/ALTER TABLE `([^`]+)`/g)].at(-1)[1], nome:m[1], efetivo:'YES', expressao:'CHECK_SIMULADO' });
        estrutura.fks.push(...novos.fks.map(f => ({ nome:f.nome,tabela:f.tabela,coluna:f.coluna,destino:f.refTabela,referencia:f.refColuna,
            excluir:'RESTRICT',atualizar:'RESTRICT',bancoReferencia:'taromediunico_dev' })));
    }
    const controle = { identidade:{ banco:'taromediunico_dev',conta:'taro_dev@127.0.0.1',versao:'8.4.13',porta:3307,host:'127.0.0.1',papel:'NONE' },legados:0,reservas:0,politicas:0,estados:0,queries:[] };
    const db = Object.fromEntries(modelosEsperados().map(m=>[m.name[0].toLowerCase()+m.name.slice(1),{}]));
    db.$queryRaw = async strings => {
        const q=strings.join('?').replace(/\s+/g,' ');controle.queries.push(q);
        if(q.startsWith('SELECT DATABASE()'))return[controle.identidade];
        if(q.includes('information_schema.TABLES'))return q.includes('COUNT(*)')?[{quantidade:estrutura.tabelas.length}]:estrutura.tabelas;
        if(q.includes('information_schema.COLUMNS'))return q.includes('AS coluna')?novos.colunas:estrutura.colunas;
        if(q.includes('information_schema.STATISTICS'))return q.includes('AS tipo')?novos.indices:estrutura.indices;
        if(q.includes('information_schema.KEY_COLUMN_USAGE'))return q.includes('AS refTabela')?novos.fks:estrutura.fks;
        if(q.includes('information_schema.TABLE_CONSTRAINTS'))return estrutura.checks;
        if(q.includes('migration_name AS nome'))return estrutura.historico;
        if(q.includes("estado='PROCESSANDO'"))return[{quantidade:controle.reservas}];
        if(q.includes('FROM Consulta'))return[{quantidade:controle.legados}];
        if(q.includes('AtendimentoConsulta a JOIN Consulta'))return[{quantidade:q.includes('c.status <> CASE')?controle.estados:controle.politicas}];
        throw Error('SQL_NAO_PREVISTO_NO_FAKE');
    };
    const Prisma={prismaVersion:{client:'6.19.3'},dmmf:{datamodel:{models:modelosEsperados()}}};
    return {db,Prisma,estrutura,novos,controle};
}
module.exports={criarPreflightFake};
