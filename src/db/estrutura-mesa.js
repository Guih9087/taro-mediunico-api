'use strict';
const fs = require('node:fs'), path = require('node:path');
const raiz = path.resolve(__dirname, '../..');
const NOMES = ['20261110000000_inicial','20261113000000_atendimento_tempo_v1','20261114000000_mesa_astral_v1'];
const arquivoMigration = n => path.join(raiz, n === NOMES[2] ? 'prisma/candidatos/mesa-astral-v1/migrations' : 'prisma/migrations', n, 'migration.sql');
const sha = b => require('node:crypto').createHash('sha256').update(b).digest('hex');
const baixo = x => String(x).toLowerCase();
function normalizarTipo(tipo) {
    let resultado = '', literal = false;
    for (const c of String(tipo)) { if (c === "'") literal = !literal; if (literal || c === "'") resultado += c; else if (!/\s/.test(c)) resultado += c.toLowerCase(); }
    return resultado;
}
const cadeia = cadastro => cadastro ? [...NOMES, '20261216000000_cadastro_profissional', '20261221000000_acesso_conta', '20261221220000_historico_candidatura', '20261223000000_seguranca', '20261228000000_oferta', '20261228010000_moderacao', '20261228020000_favoritos', '20261228030000_agenda', '20261228040000_notificacoes', '20261228050000_patrocinadores'] : NOMES;
function contrato(cadastro = false) {
    const schema = fs.readFileSync(path.join(raiz, cadastro ? 'prisma/schema.prisma' : 'prisma/candidatos/mesa-astral-v1/schema.prisma'), 'utf8');
    const enums = new Map([...schema.matchAll(/^enum (\w+) \{([\s\S]*?)\n\}/gm)].map(m => [m[1], m[2].trim().split(/\s+/)]));
    const modelos = [...schema.matchAll(/^model (\w+) \{([\s\S]*?)\n\}/gm)], colunas = [];
    for (const [, tabela, corpo] of modelos) for (const linha of corpo.split('\n')) {
        const m = /^\s*(\w+)\s+(\w+)(\?)?\s*(.*)$/.exec(linha); if (!m) continue;
        const [, nome, t, opcional, atributos] = m; if (!['Int', 'BigInt', 'String', 'Boolean', 'Json', 'Bytes', 'DateTime'].includes(t) && !enums.has(t)) continue;
        const nativo = /@db\.(VarChar|Char|Text)\(?([0-9]*)\)?/.exec(atributos);
        const tipo = { Int: 'int', BigInt: 'bigint', Boolean: 'tinyint(1)', Json: 'json', Bytes: atributos.includes('@db.Blob') ? 'blob' : 'mediumblob', DateTime: 'datetime(3)' }[t] ||
            (enums.has(t) ? `enum(${enums.get(t).map(x => `'${x}'`).join(',')})` : nativo ? nativo[1].toLowerCase() + (nativo[2] ? `(${nativo[2]})` : '') : 'varchar(191)');
        let collation = t === 'String' || enums.has(t) ? (['MesaAstral','TiragemAstral','CartaTiragemAstral','PosicaoMesaAstral','OperacaoMesaAstral'].includes(tabela) ? 'utf8mb4_bin' : 'utf8mb4_unicode_ci') : null;
        if (tabela === 'OperacaoIdempotente' && ['escopo','chaveHash','payloadHash'].includes(nome) ||
            ['geracaoProcesso','chaveEvento'].includes(nome) || tabela === 'PresencaAtendimento' && nome === 'id') collation = 'ascii_bin';
        if (tabela === 'MovimentoCarteira' && nome === 'chaveIdempotencia') collation = 'utf8mb4_0900_bin';
        const def = /@default\((now\(\)|autoincrement\(\)|"[^"]*"|[\w-]+)\)/.exec(atributos)?.[1];
        const padrao = !def || def === 'autoincrement()' ? null : def === 'now()' ? 'current_timestamp(3)' : def === 'false' ? '0' : def === 'true' ? '1' : def.replace(/^"|"$/g, '');
        colunas.push({ tabela: baixo(tabela), nome: baixo(nome), tipo, nulo: !!opcional, auto: atributos.includes('@default(autoincrement())'), collation, padrao });
    }
    const indices = [], fks = [], checks = [];
    for (const nome of cadeia(cadastro)) {
        const sql = fs.readFileSync(arquivoMigration(nome), 'utf8');
        for (const [, tabela, corpo] of sql.matchAll(/CREATE TABLE `(\w+)` \(([\s\S]*?)\n\)/g))
            for (const [, primario, unico, indice, campos] of corpo.matchAll(/^\s*(?:(PRIMARY KEY)|(?:(UNIQUE )?INDEX `([^`]+)`))\s*\(([^\n]+)\)/gm))
                indices.push({ tabela: baixo(tabela), nome: primario ? 'primary' : baixo(indice), unico: !!(primario || unico), colunas: [...campos.matchAll(/`([^`]+)`/g)].map(m => baixo(m[1])) });
        for (const [, tabela, nome, campos, ref, cols] of sql.matchAll(/ALTER TABLE `([^`]+)`\s+ADD CONSTRAINT `([^`]+)` FOREIGN KEY \(([^)]+)\) REFERENCES `([^`]+)`\s*\(([^)]+)\)/g))
            fks.push({ tabela: baixo(tabela), nome: baixo(nome), colunas: [...campos.matchAll(/`([^`]+)`/g)].map(m => baixo(m[1])), ref: baixo(ref), refs: [...cols.matchAll(/`([^`]+)`/g)].map(m => baixo(m[1])) });
        // FKs adicionais em ALTERs agrupados do atendimento.
        for (const m of sql.matchAll(/ADD CONSTRAINT `([^`]+)` FOREIGN KEY \(([^)]+)\) REFERENCES `([^`]+)`\s*\(([^)]+)\)/g)) {
            if (fks.some(f => f.nome === baixo(m[1]))) continue;
            const anteriores = [...sql.slice(0, m.index).matchAll(/ALTER TABLE `([^`]+)`/g)];
            fks.push({ tabela: baixo(anteriores.at(-1)[1]), nome: baixo(m[1]), colunas: [...m[2].matchAll(/`([^`]+)`/g)].map(x => baixo(x[1])), ref: baixo(m[3]), refs: [...m[4].matchAll(/`([^`]+)`/g)].map(x => baixo(x[1])) });
        }
        for (const m of sql.matchAll(/ADD CONSTRAINT `([^`]+)` CHECK/g)) {
            const anteriores = [...sql.slice(0, m.index).matchAll(/ALTER TABLE `([^`]+)`/g)]; checks.push({ tabela: baixo(anteriores.at(-1)[1]), nome: baixo(m[1]) });
        }
    }
    return { tabelas: modelos.map(m => baixo(m[1])), colunas, indices, fks, checks };
}
async function verificarEstrutura(db, { vazio = false, cadastro = false, banco = 'taromediunico_mesa_validacao' } = {}) {
    if (!['taromediunico_dev','taromediunico_mesa_validacao'].includes(banco)) throw new Error('BANCO_RECUSADO');
    const [identidade] = await db.$queryRaw`SELECT DATABASE() AS banco`;
    if (identidade.banco !== banco) throw new Error('DESTINO_RECUSADO');
    const nomes = cadeia(cadastro), e = contrato(cadastro), exigir = (ok, codigo) => { if (!ok) throw new Error(codigo); };
    const historico = await db.$queryRaw`SELECT migration_name AS nome,checksum,finished_at AS fim,rolled_back_at AS revertida,applied_steps_count AS passos FROM _prisma_migrations ORDER BY migration_name`;
    exigir(historico.length === nomes.length && historico.every((m, i) => m.nome === nomes[i] && m.fim && !m.revertida && Number(m.passos) === 1 &&
        [fs.readFileSync(arquivoMigration(m.nome)), fs.readFileSync(arquivoMigration(m.nome), 'utf8').replace(/\r\n/g, '\n')].some(b => sha(b) === m.checksum)), 'HISTORICO_RECUSADO');
    const tabelas = await db.$queryRaw`SELECT TABLE_NAME AS nome,TABLE_TYPE AS tipo,ENGINE AS engine,TABLE_COLLATION AS collation FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE()`;
    exigir(JSON.stringify(tabelas.map(t => baixo(t.nome)).sort()) === JSON.stringify([...e.tabelas, '_prisma_migrations'].sort()) &&
        tabelas.every(t => t.tipo === 'BASE TABLE' && t.engine === 'InnoDB' && t.collation === (['mesaastral','tiragemastral','cartatiragemastral','posicaomesaastral','operacaomesaastral'].includes(baixo(t.nome)) ? 'utf8mb4_bin' : 'utf8mb4_unicode_ci')), 'TABELAS_RECUSADAS');
    const colunas = await db.$queryRaw`SELECT TABLE_NAME AS tabela,COLUMN_NAME AS nome,COLUMN_TYPE AS tipo,IS_NULLABLE AS nulo,EXTRA AS extra,COLLATION_NAME AS collation,COLUMN_DEFAULT AS padrao FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME<>'_prisma_migrations'`;
    exigir(colunas.length === e.colunas.length, 'CONTAGEM_COLUNAS_RECUSADA');
    for (const c of e.colunas) {
        const r = colunas.find(r => baixo(r.tabela) === c.tabela && baixo(r.nome) === c.nome);
        const padrao = r?.padrao === null ? null : typeof r?.padrao === 'string' && /^current_timestamp/i.test(r.padrao) ? baixo(r.padrao) : String(r?.padrao);
        exigir(r && normalizarTipo(r.tipo) === normalizarTipo(c.tipo) && (r.nulo === 'YES') === c.nulo && r.extra.includes('auto_increment') === c.auto && r.collation === c.collation && padrao === c.padrao, 'COLUNAS_RECUSADAS');
    }
    const indices = await db.$queryRaw`SELECT TABLE_NAME AS tabela,INDEX_NAME AS nome,COLUMN_NAME AS coluna,SEQ_IN_INDEX AS ordem,NON_UNIQUE AS naoUnico,INDEX_TYPE AS tipo,SUB_PART AS prefixo FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME<>'_prisma_migrations'`;
    exigir(new Set(indices.map(i => baixo(i.tabela + ':' + i.nome))).size === e.indices.length, 'CONTAGEM_INDICES_RECUSADA');
    for (const i of e.indices) {
        const r = indices.filter(r => baixo(r.tabela) === i.tabela && baixo(r.nome) === i.nome).sort((a,b) => Number(a.ordem)-Number(b.ordem));
        exigir(JSON.stringify(r.map(r => baixo(r.coluna))) === JSON.stringify(i.colunas) && r.every(r => (Number(r.naoUnico) === 0) === i.unico && r.tipo === 'BTREE' && r.prefixo === null), 'INDICES_RECUSADOS');
    }
    const fks = await db.$queryRaw`SELECT k.TABLE_NAME AS tabela,k.CONSTRAINT_NAME AS nome,k.COLUMN_NAME AS coluna,k.ORDINAL_POSITION AS ordem,k.REFERENCED_TABLE_NAME AS ref,k.REFERENCED_COLUMN_NAME AS refColuna,k.REFERENCED_TABLE_SCHEMA AS banco,r.UPDATE_RULE AS atualizacao,r.DELETE_RULE AS exclusao FROM information_schema.KEY_COLUMN_USAGE k JOIN information_schema.REFERENTIAL_CONSTRAINTS r ON r.CONSTRAINT_SCHEMA=k.CONSTRAINT_SCHEMA AND r.CONSTRAINT_NAME=k.CONSTRAINT_NAME AND r.TABLE_NAME=k.TABLE_NAME WHERE k.TABLE_SCHEMA=DATABASE()`;
    exigir(new Set(fks.map(f => baixo(f.nome))).size === e.fks.length, 'CONTAGEM_FKS_RECUSADA');
    for (const f of e.fks) {
        const rows = fks.filter(r => baixo(r.nome) === f.nome).sort((a,b) => Number(a.ordem)-Number(b.ordem));
        exigir(JSON.stringify(rows.map(r => baixo(r.coluna))) === JSON.stringify(f.colunas) && JSON.stringify(rows.map(r => baixo(r.refColuna))) === JSON.stringify(f.refs) &&
            rows.every(r => baixo(r.tabela) === f.tabela && baixo(r.ref) === f.ref && r.banco === banco && r.atualizacao === 'RESTRICT' && r.exclusao === 'RESTRICT'), 'FKS_RECUSADAS');
    }
    const checks = await db.$queryRaw`SELECT TABLE_NAME AS tabela,CONSTRAINT_NAME AS nome,ENFORCED AS efetivo FROM information_schema.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA=DATABASE() AND CONSTRAINT_TYPE='CHECK'`;
    exigir(checks.length === e.checks.length && e.checks.every(c => checks.some(r => baixo(r.tabela) === c.tabela && baixo(r.nome) === c.nome && r.efetivo === 'YES')), 'CHECKS_RECUSADOS');
    const objetos = await db.$queryRaw`SELECT TRIGGER_NAME AS nome FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA=DATABASE() UNION ALL SELECT ROUTINE_NAME FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA=DATABASE() UNION ALL SELECT EVENT_NAME FROM information_schema.EVENTS WHERE EVENT_SCHEMA=DATABASE()`;
    exigir(!objetos.length, 'OBJETOS_INESPERADOS');
    if (vazio) for (const modelo of e.tabelas) {
        const [r] = await db.$queryRawUnsafe(`SELECT COUNT(*) AS n FROM \`${modelo}\``); exigir(Number(r.n) === 0, 'DADOS_INESPERADOS');
    }
    return { tabelasAplicacao: e.tabelas.length, migrations: nomes.length, colunas: e.colunas.length, indices: e.indices.length, fks: e.fks.length, checks: e.checks.length, checksEfetivos: true };
}
module.exports = { contrato, verificarEstrutura };
