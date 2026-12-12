'use strict';

// Consultas fixas; nenhuma entrada externa e interpretada como SQL.
const { criarUrl, validarMigracao } = require('../src/db/destinos');
const BANCOS = Object.freeze(['taromediunico_dev', 'taromediunico_shadow']);
const PERMISSOES = Object.freeze({
    taromediunico_dev: ['ALTER', 'CREATE', 'DELETE', 'DROP', 'INDEX', 'INSERT', 'REFERENCES', 'SELECT', 'UPDATE'],
    taromediunico_shadow: ['ALTER', 'CREATE', 'DROP', 'INDEX', 'REFERENCES']
});
const falha = () => { throw new Error('Preflight interrompido; detalhes privados suprimidos.'); };

async function consultar(db, nome) {
    switch (nome) {
        case 'identidade': return db.$queryRaw`SELECT VERSION() AS versao, @@version_comment AS edicao,
            @@port AS porta, @@bind_address AS endereco, CURRENT_USER() AS conta,
            USER() AS origem, DATABASE() AS banco, CURRENT_ROLE() AS roles,
            @@mandatory_roles AS rolesObrigatorias, @@partial_revokes AS revogacoes`;
        case 'global': return db.$queryRaw`SHOW GLOBAL VARIABLES WHERE Variable_name IN
            ('default_storage_engine','sql_mode','time_zone','system_time_zone','character_set_server',
             'collation_server','transaction_isolation','autocommit','foreign_key_checks','unique_checks',
             'check_constraint_checks','lower_case_table_names','bind_address')`;
        case 'sessao': return db.$queryRaw`SHOW SESSION VARIABLES WHERE Variable_name IN
            ('default_storage_engine','sql_mode','time_zone','transaction_isolation','autocommit',
             'foreign_key_checks','unique_checks','check_constraint_checks')`;
        case 'grants': return db.$queryRaw`SHOW GRANTS`;
        case 'bancos': return db.$queryRaw`SELECT SCHEMA_NAME AS banco,
            DEFAULT_CHARACTER_SET_NAME AS charset, DEFAULT_COLLATION_NAME AS collation
            FROM information_schema.SCHEMATA
            WHERE SCHEMA_NAME IN ('taromediunico_dev','taromediunico_shadow') ORDER BY SCHEMA_NAME`;
        case 'tabelas': return db.$queryRaw`SELECT TABLE_SCHEMA AS banco, TABLE_NAME AS nome,
            TABLE_TYPE AS tipo, ENGINE AS engine FROM information_schema.TABLES
            WHERE TABLE_SCHEMA IN ('taromediunico_dev','taromediunico_shadow') ORDER BY TABLE_SCHEMA,TABLE_NAME`;
        case 'triggers': return db.$queryRaw`SELECT TRIGGER_SCHEMA AS banco, TRIGGER_NAME AS nome
            FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA IN ('taromediunico_dev','taromediunico_shadow')`;
        case 'rotinas': return db.$queryRaw`SELECT ROUTINE_SCHEMA AS banco, ROUTINE_NAME AS nome, ROUTINE_TYPE AS tipo
            FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA IN ('taromediunico_dev','taromediunico_shadow')`;
        case 'eventos': return db.$queryRaw`SELECT EVENT_SCHEMA AS banco, EVENT_NAME AS nome
            FROM information_schema.EVENTS WHERE EVENT_SCHEMA IN ('taromediunico_dev','taromediunico_shadow')`;
        case 'historico': return db.$queryRaw`SELECT migration_name AS nome, started_at AS inicio,
            finished_at AS fim, rolled_back_at AS revertida, applied_steps_count AS passos
            FROM taromediunico_dev._prisma_migrations ORDER BY started_at`;
        default: return falha();
    }
}

function validarIdentidade(rows, banco) {
    const r = rows[0];
    if (rows.length !== 1 || r.versao !== '8.4.13' || Number(r.porta) !== 3307 ||
        r.endereco !== '127.0.0.1' || r.conta !== 'taro_migrate@127.0.0.1' ||
        !/^taro_migrate@(127\.0\.0\.1|localhost)$/.test(r.origem) || r.banco !== banco ||
        r.roles !== 'NONE' || r.rolesObrigatorias !== '' || Number(r.revogacoes) !== 0) falha();
    return { versao: r.versao, edicao: r.edicao, porta: Number(r.porta), host: r.endereco,
        conta: r.conta, origem: r.origem, banco: r.banco, roles: r.roles };
}

function validarGrants(rows) {
    const linhas = rows.map(r => String(Object.values(r)[0]));
    const conta = '`taro_migrate`@`127.0.0.1`';
    const permitidos = new Set(['GRANT USAGE ON *.* TO ' + conta]);
    for (const banco of BANCOS) {
        const fim = ' ON `' + banco.replaceAll('_', '\\_') + '`.* TO ' + conta;
        const linhasBanco = linhas.filter(l => l.endsWith(fim));
        if (linhasBanco.length !== 1 || !linhasBanco[0].startsWith('GRANT ') ||
            JSON.stringify(linhasBanco[0].slice(6, -fim.length).split(', ').sort()) !== JSON.stringify(PERMISSOES[banco])) falha();
        permitidos.add(linhasBanco[0]);
    }
    if (linhas.length !== permitidos.size || linhas.some(l => !permitidos.has(l))) falha();
    // Nunca devolver o texto nativo de SHOW GRANTS (pode conter dados inesperados).
    return Object.fromEntries(BANCOS.map(b => [b, [...PERMISSOES[b]]]));
}

function configuracoes(rows) {
    return Object.fromEntries(rows.map(r => [r.Variable_name, r.Value]));
}

function avaliarConfiguracoes(global, sessao) {
    const faltantes = [];
    const duplas = ['default_storage_engine', 'sql_mode', 'time_zone', 'transaction_isolation', 'autocommit', 'foreign_key_checks', 'unique_checks'];
    for (const [escopo, valores, exigidas] of [
        ['global', global, [...duplas, 'system_time_zone', 'character_set_server', 'collation_server', 'lower_case_table_names', 'bind_address']],
        ['sessao', sessao, duplas]
    ]) {
        for (const nome of exigidas) if (!Object.hasOwn(valores, nome)) faltantes.push(escopo + '.' + nome);
    }
    const problemas = [];
    for (const [escopo, valores] of [['global', global], ['sessao', sessao]]) {
        if (valores.default_storage_engine !== 'InnoDB') problemas.push(escopo + ': engine diferente de InnoDB ou nao verificada');
        if (!/(^|,)STRICT_(TRANS_TABLES|ALL_TABLES)(,|$)/.test(valores.sql_mode || '')) problemas.push(escopo + ': modo estrito ausente ou nao verificado');
        for (const nome of ['autocommit', 'foreign_key_checks', 'unique_checks']) {
            if (!['ON', '1'].includes(valores[nome])) problemas.push(escopo + '.' + nome + ': diferente de ON ou nao verificado');
        }
    }
    return { faltantes, problemas,
        checkConstraintChecks: Object.hasOwn(global, 'check_constraint_checks') || Object.hasOwn(sessao, 'check_constraint_checks')
            ? 'VARIAVEL_ENCONTRADA_REQUER_REVISAO' : 'NAO_EXPOSTA; CHECKs exigem verificacao por constraint apos aplicacao' };
}

async function inspecionar(env, criarCliente) {
    try {
        env = Object.freeze({ ...env });
        validarMigracao(env); // Antes de importar/instanciar o driver.
        if (!criarCliente) {
            const { PrismaClient } = require('@prisma/client');
            if (require('@prisma/client/package.json').version !== '6.19.3') falha();
            criarCliente = url => new PrismaClient({ datasources: { db: { url } }, log: [] });
        }
        const conexoes = [];
        for (const banco of BANCOS) {
            validarMigracao(env);
            const url = banco === BANCOS[0] ? env.DATABASE_URL : env.SHADOW_DATABASE_URL;
            const db = criarCliente(url);
            try {
                const identidade = validarIdentidade(await consultar(db, 'identidade'), banco);
                const permissoes = validarGrants(await consultar(db, 'grants'));
                const global = configuracoes(await consultar(db, 'global'));
                const sessao = configuracoes(await consultar(db, 'sessao'));
                const bancos = await consultar(db, 'bancos');
                if (JSON.stringify(bancos.map(b => b.banco).sort()) !== JSON.stringify(BANCOS) ||
                    bancos.some(b => b.charset !== 'utf8mb4' || b.collation !== 'utf8mb4_unicode_ci')) falha();
                const tabelas = await consultar(db, 'tabelas');
                const historico = banco === BANCOS[0] && tabelas.some(t => t.banco === BANCOS[0] && t.nome === '_prisma_migrations')
                    ? await consultar(db, 'historico') : null;
                const triggers = await consultar(db, 'triggers');
                const rotinas = await consultar(db, 'rotinas');
                const eventos = await consultar(db, 'eventos');
                // A identidade tambem deve continuar valida ao final da inspecao.
                validarIdentidade(await consultar(db, 'identidade'), banco);
                conexoes.push({ identidade, permissoes, global, sessao, configuracoesAvaliadas: avaliarConfiguracoes(global, sessao),
                    bancos, tabelas, triggers, rotinas, eventos, historico,
                    visibilidade: { tabelasViews: 'VERIFICADA',
                        triggers: tabelas.length === 0 ? 'AUSENTES_SEM_TABELAS' : 'NAO_VERIFICADA',
                        rotinas: 'NAO_VERIFICADA_SEM_PRIVILEGIOS_DE_ROTINA',
                        eventos: 'NAO_VERIFICADA_SEM_EVENT' },
                    objetosEncontrados: tabelas.length + triggers.length + rotinas.length + eventos.length });
                if (tabelas.length + triggers.length + rotinas.length + eventos.length > 0) break;
            } finally { await db.$disconnect(); }
        }
        // Privilegios provisionados nao garantem inventario completo de rotinas/eventos.
        return { parecer: 'BLOQUEADO', motivo: conexoes.some(c => c.objetosEncontrados > 0)
            ? 'Objetos inesperados encontrados; nenhuma remocao executada.'
            : 'Visibilidade de rotinas e eventos insuficiente.', conexoes };
    } catch { return falha(); }
}

async function executarEntrada(entrada, criarCliente) {
    try {
        if (!entrada || Object.keys(entrada).length !== 1 || typeof entrada.senha !== 'string' || !entrada.senha) falha();
        const env = Object.freeze({
            DATABASE_URL: criarUrl('taro_migrate', BANCOS[0], entrada.senha),
            SHADOW_DATABASE_URL: criarUrl('taro_migrate', BANCOS[1], entrada.senha)
        });
        entrada.senha = null;
        return await inspecionar(env, criarCliente);
    } catch { return falha(); }
}

if (require.main === module) {
    // Apenas stdin anonimo do iniciador revisado; nenhum argumento/arquivo de senha.
    (async () => {
        if (process.argv.length !== 2 || process.stdin.isTTY) falha();
        let texto = '';
        process.stdin.setEncoding('utf8');
        for await (const bloco of process.stdin) {
            texto += bloco.toString('utf8');
            if (Buffer.byteLength(texto) > 16384) falha();
        }
        const entrada = JSON.parse(texto); texto = null;
        const resultado = await executarEntrada(entrada);
        console.log(JSON.stringify(resultado, (_k, v) => typeof v === 'bigint' ? v.toString() : v, 2));
    })().catch(() => {
        console.error('Preflight interrompido; detalhes privados suprimidos.');
        process.exitCode = 1;
    });
}

module.exports = { inspecionar, executarEntrada };
