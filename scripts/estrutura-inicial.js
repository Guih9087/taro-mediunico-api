'use strict';

// Comparador especifico do SQL inicial versionado; nao executa SQL.
const normalizar = valor => String(valor).toLowerCase();
// Espacos de formatacao nao alteram o tipo; literais ENUM conservam caixa e espacos.
function normalizarTipo(valor) {
    const texto = String(valor);
    let resultado = '', literal = false;
    for (let i = 0; i < texto.length; i++) {
        const caractere = texto[i];
        if (literal && caractere === '\\' && i + 1 < texto.length) {
            resultado += caractere + texto[++i];
            continue;
        }
        if (caractere === "'") literal = !literal;
        if (literal || caractere === "'") resultado += caractere;
        else if (!/\s/.test(caractere)) resultado += caractere.toLowerCase();
    }
    return resultado;
}
const colunasIndice = texto => [...texto.matchAll(/`([^`]+)`/g)].map(m => normalizar(m[1]));
function estruturaEsperada(sql) {
    const tabelas = [], colunas = [], indices = [], fks = [], checks = [];
    for (const m of sql.matchAll(/CREATE TABLE `([^`]+)` \(([\s\S]*?)\n\) ENGINE=InnoDB/g)) {
        const tabela = normalizar(m[1]); tabelas.push(tabela);
        for (const c of m[2].matchAll(/^\s+`([^`]+)` (.+?)(?:,)?$/gm)) {
            const nome = c[1], definicao = c[2].replace(/,$/, '');
            const tipo = definicao.match(/^(INTEGER|BOOLEAN|VARCHAR\(\d+\)|CHAR\(\d+\)|DATETIME\(3\)|TEXT|JSON|ENUM\([^)]*\))/)[0];
            const tipoMySQL = normalizarTipo(tipo.replace(/^INTEGER$/, 'int').replace(/^BOOLEAN$/, 'tinyint(1)'));
            const padrao = definicao.match(/ DEFAULT ('[^']*'|[^\s,]+)/)?.[1];
            const valorDefault = padrao === undefined ? null : padrao === 'true' ? '1' : padrao === 'false' ? '0' : padrao.replace(/^'|'$/g, '');
            let collation = /^(VARCHAR|CHAR|TEXT|ENUM)/.test(tipo) ? 'utf8mb4_unicode_ci' : null;
            if (tabela === 'operacaoidempotente' && ['escopo', 'chaveHash', 'payloadHash'].includes(nome)) collation = 'ascii_bin';
            if (tabela === 'movimentocarteira' && nome === 'chaveIdempotencia') collation = 'utf8mb4_0900_bin';
            colunas.push({ tabela, nome: normalizar(nome), tipo: tipoMySQL, nulo: !/ NOT NULL/.test(definicao),
                padrao: valorDefault, auto: /AUTO_INCREMENT/.test(definicao), collation });
        }
        const primaria = m[2].match(/PRIMARY KEY \(([^)]+)\)/);
        indices.push({ tabela, nome: 'primary', unico: true, colunas: colunasIndice(primaria[1]) });
        for (const i of m[2].matchAll(/(UNIQUE )?INDEX `([^`]+)`\(([^)]+)\)/g)) {
            indices.push({ tabela, nome: normalizar(i[2]), unico: Boolean(i[1]), colunas: colunasIndice(i[3]) });
        }
    }
    for (const m of sql.matchAll(/ALTER TABLE `([^`]+)` ADD CONSTRAINT `([^`]+)` FOREIGN KEY \(`([^`]+)`\) REFERENCES `([^`]+)`\(`([^`]+)`\) ON DELETE RESTRICT ON UPDATE RESTRICT/g)) {
        fks.push({ tabela: normalizar(m[1]), nome: normalizar(m[2]), coluna: normalizar(m[3]),
            destino: normalizar(m[4]), referencia: normalizar(m[5]), excluir: 'RESTRICT', atualizar: 'RESTRICT' });
    }
    for (const m of sql.matchAll(/ADD CONSTRAINT `([^`]+)` CHECK/g)) {
        const anteriores = [...sql.slice(0, m.index).matchAll(/ALTER TABLE `([^`]+)`/g)];
        checks.push({ tabela: normalizar(anteriores.at(-1)[1]), nome: normalizar(m[1]) });
    }
    if (tabelas.length !== 7 || colunas.length !== 56 || indices.length !== 20 || fks.length !== 12 || checks.length !== 14) {
        throw new Error('Contrato da migration inicial divergente.');
    }
    return { tabelas, colunas, indices, fks, checks };
}

function comparar(esperado, real, checksum) {
    const problemas = [];
    const iguais = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const tabelas = real.tabelas.filter(t => normalizar(t.nome) !== '_prisma_migrations');
    if (!iguais(tabelas.map(t => normalizar(t.nome)).sort(), [...esperado.tabelas].sort())) problemas.push('Tabelas inesperadas ou ausentes.');
    if (real.tabelas.some(t => t.tipo !== 'BASE TABLE' || t.engine !== 'InnoDB')) problemas.push('Engine ou tipo de tabela divergente.');
    if (tabelas.some(t => t.collation !== 'utf8mb4_unicode_ci')) problemas.push('Collation de tabela divergente.');
    const colunas = real.colunas.filter(c => normalizar(c.tabela) !== '_prisma_migrations');
    if (colunas.length !== esperado.colunas.length) problemas.push('Quantidade de colunas divergente.');
    for (const e of esperado.colunas) {
        const c = colunas.find(c => normalizar(c.tabela) === e.tabela && normalizar(c.nome) === e.nome);
        if (!c || normalizarTipo(c.tipo) !== e.tipo || (c.nulo === 'YES') !== e.nulo ||
            (c.padrao === null ? null : normalizar(c.padrao)) !== (e.padrao === null ? null : normalizar(e.padrao)) ||
            /auto_increment/i.test(c.extra || '') !== e.auto || c.collation !== e.collation) {
            problemas.push('Coluna divergente: ' + e.tabela + '.' + e.nome);
        }
    }
    const indices = new Map();
    for (const i of real.indices.filter(i => normalizar(i.tabela) !== '_prisma_migrations')) {
        const chave = normalizar(i.tabela) + '.' + normalizar(i.nome);
        if (!indices.has(chave)) indices.set(chave, { tabela: normalizar(i.tabela), nome: normalizar(i.nome), unico: Number(i.naoUnico) === 0, colunas: [] });
        indices.get(chave).colunas[Number(i.ordem) - 1] = normalizar(i.coluna);
        if (i.prefixo !== null || i.metodo !== 'BTREE' || i.direcao !== 'A') problemas.push('Indice com formato inesperado: ' + chave);
    }
    if (indices.size !== esperado.indices.length) problemas.push('Quantidade de indices divergente.');
    for (const i of esperado.indices) if (!iguais(indices.get(i.tabela + '.' + i.nome), i)) problemas.push('Indice divergente: ' + i.tabela + '.' + i.nome);
    if (real.fks.length !== esperado.fks.length) problemas.push('Quantidade de FKs divergente.');
    for (const f of esperado.fks) {
        const r = real.fks.find(r => normalizar(r.nome) === f.nome && normalizar(r.tabela) === f.tabela);
        if (!r || normalizar(r.coluna) !== f.coluna || normalizar(r.destino) !== f.destino ||
            normalizar(r.referencia) !== f.referencia || r.excluir !== f.excluir || r.atualizar !== f.atualizar ||
            r.bancoReferencia !== 'taromediunico_dev') problemas.push('FK divergente: ' + f.nome);
    }
    if (real.checks.length !== esperado.checks.length) problemas.push('Quantidade de CHECKs divergente.');
    for (const c of esperado.checks) {
        const r = real.checks.find(r => normalizar(r.nome) === c.nome && normalizar(r.tabela) === c.tabela);
        if (!r || r.efetivo !== 'YES' || !r.expressao) problemas.push('CHECK ausente ou nao efetivo: ' + c.nome);
    }
    if (real.historico.length !== 1 || real.historico[0].nome !== '20261110000000_inicial' ||
        !real.historico[0].fim || real.historico[0].revertida !== null ||
        Number(real.historico[0].passos) < 1 || real.historico[0].checksum !== checksum) problemas.push('Historico Prisma divergente ou migration incompleta.');
    return { aprovada: problemas.length === 0, problemas, tabelasAplicacao: tabelas.length,
        colunasAplicacao: colunas.length, indicesAplicacao: indices.size, fks: real.fks.length,
        checks: real.checks.length, checksEfetivos: real.checks.filter(c => c.efetivo === 'YES').length };
}

async function lerEstrutura(db) {
    const tabelas = await db.$queryRaw`SELECT TABLE_NAME AS nome, TABLE_TYPE AS tipo, ENGINE AS engine, TABLE_COLLATION AS collation
        FROM information_schema.TABLES WHERE TABLE_SCHEMA = 'taromediunico_dev' ORDER BY TABLE_NAME`;
    const colunas = await db.$queryRaw`SELECT TABLE_NAME AS tabela, COLUMN_NAME AS nome, COLUMN_TYPE AS tipo,
        IS_NULLABLE AS nulo, COLUMN_DEFAULT AS padrao, EXTRA AS extra, COLLATION_NAME AS collation
        FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = 'taromediunico_dev' ORDER BY TABLE_NAME,ORDINAL_POSITION`;
    const indices = await db.$queryRaw`SELECT TABLE_NAME AS tabela, INDEX_NAME AS nome, NON_UNIQUE AS naoUnico,
        SEQ_IN_INDEX AS ordem, COLUMN_NAME AS coluna, SUB_PART AS prefixo, INDEX_TYPE AS metodo, COLLATION AS direcao
        FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = 'taromediunico_dev' ORDER BY TABLE_NAME,INDEX_NAME,SEQ_IN_INDEX`;
    const fks = await db.$queryRaw`SELECT k.TABLE_NAME AS tabela, k.CONSTRAINT_NAME AS nome,
        k.COLUMN_NAME AS coluna, k.REFERENCED_TABLE_NAME AS destino, k.REFERENCED_COLUMN_NAME AS referencia,
        k.REFERENCED_TABLE_SCHEMA AS bancoReferencia, r.DELETE_RULE AS excluir, r.UPDATE_RULE AS atualizar
        FROM information_schema.KEY_COLUMN_USAGE k JOIN information_schema.REFERENTIAL_CONSTRAINTS r
        ON r.CONSTRAINT_SCHEMA=k.CONSTRAINT_SCHEMA AND r.CONSTRAINT_NAME=k.CONSTRAINT_NAME AND r.TABLE_NAME=k.TABLE_NAME
        WHERE k.TABLE_SCHEMA='taromediunico_dev' AND k.REFERENCED_TABLE_NAME IS NOT NULL`;
    const checks = await db.$queryRaw`SELECT t.TABLE_NAME AS tabela, t.CONSTRAINT_NAME AS nome, t.ENFORCED AS efetivo,
        c.CHECK_CLAUSE AS expressao FROM information_schema.TABLE_CONSTRAINTS t JOIN information_schema.CHECK_CONSTRAINTS c
        ON c.CONSTRAINT_SCHEMA=t.CONSTRAINT_SCHEMA AND c.CONSTRAINT_NAME=t.CONSTRAINT_NAME
        WHERE t.TABLE_SCHEMA='taromediunico_dev' AND t.CONSTRAINT_TYPE='CHECK'`;
    const historico = tabelas.some(t => normalizar(t.nome) === '_prisma_migrations')
        ? await db.$queryRaw`SELECT migration_name AS nome, finished_at AS fim, rolled_back_at AS revertida,
            applied_steps_count AS passos, checksum FROM taromediunico_dev._prisma_migrations ORDER BY started_at` : [];
    return { tabelas, colunas, indices, fks, checks, historico };
}

module.exports = { estruturaEsperada, comparar, lerEstrutura };
