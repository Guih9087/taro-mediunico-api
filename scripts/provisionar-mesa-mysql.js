'use strict';
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { randomBytes } = require('node:crypto');
const g = require('./mesa-mysql-isolado');
const { verificarEstrutura } = require('./mesa-mysql-estrutura');
const CONFIRMACAO = 'AUTORIZO_MESA_VALIDACAO_332C';
const protegidos = ['taromediunico_dev','taromediunico_shadow','taromediunico_tempo_validacao'];
const json = v => JSON.stringify(v, (_k, x) => typeof x === 'bigint' ? String(x) : x);
async function inventario(db) {
    return { tabelas: await db.$queryRaw`SELECT TABLE_NAME AS nome,ENGINE AS engine FROM information_schema.TABLES WHERE TABLE_SCHEMA='taromediunico_mesa_validacao' ORDER BY TABLE_NAME`,
        contas: await db.$queryRaw`SELECT User,Host FROM mysql.user WHERE User IN ('taro_mesa_teste','taro_mesa_migrate') ORDER BY User,Host` };
}
async function preflight(db, administrador) {
    const [s] = await db.$queryRaw`SELECT VERSION() AS versao,@@port AS porta,@@bind_address AS host,CURRENT_USER() AS conta,@@mandatory_roles AS papeis,@@partial_revokes AS revogacoes,@@general_log AS logGeral`;
    if (s.versao !== '8.4.13' || Number(s.porta) !== 3307 || s.host !== '127.0.0.1' || s.papeis !== '' || Number(s.revogacoes) !== 0 || Number(s.logGeral) !== 0 ||
        ![`${administrador}@localhost`, `${administrador}@127.0.0.1`].includes(s.conta)) throw new Error('SERVIDOR_ADMIN_RECUSADO');
    const grants = (await db.$queryRaw`SHOW GRANTS`).map(r => String(Object.values(r)[0]));
    const global = grants.find(g => g.includes(' ON *.* TO ') && g.endsWith(' WITH GRANT OPTION'));
    if (!global || !(global.includes('ALL PRIVILEGES') || ['CREATE USER','CREATE','SELECT'].every(p => global.slice(6, global.indexOf(' ON ')).split(', ').includes(p)))) throw new Error('ADMIN_SEM_PRIVILEGIOS_NECESSARIOS');
    const banco = await db.$queryRaw`SELECT SCHEMA_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME='taromediunico_mesa_validacao'`;
    const contas = await db.$queryRaw`SELECT User,Host FROM mysql.user WHERE User IN ('taro_mesa_migrate','taro_mesa_teste')`;
    if (banco.length || contas.length) throw new Error(banco.length ? 'BANCO_EXISTENTE_NAO_ALTERADO' : 'CONTA_EXISTENTE_NAO_ALTERADA');
    return { banco: g.BANCO, host: s.host, porta: Number(s.porta), versao: s.versao, bancoAusente: true, contasNovasAusentes: true, generalLogDesligado: true };
}
async function fotografia(db) {
    const tabelas = await db.$queryRaw`SELECT TABLE_SCHEMA,TABLE_NAME,TABLE_TYPE,ENGINE,TABLE_COLLATION FROM information_schema.TABLES WHERE TABLE_SCHEMA IN ('taromediunico_dev','taromediunico_shadow','taromediunico_tempo_validacao') ORDER BY TABLE_SCHEMA,TABLE_NAME`;
    const colunas = await db.$queryRaw`SELECT TABLE_SCHEMA,TABLE_NAME,COLUMN_NAME,COLUMN_TYPE,IS_NULLABLE,COLUMN_DEFAULT,EXTRA,COLLATION_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA IN ('taromediunico_dev','taromediunico_shadow','taromediunico_tempo_validacao') ORDER BY TABLE_SCHEMA,TABLE_NAME,ORDINAL_POSITION`;
    const indices = await db.$queryRaw`SELECT TABLE_SCHEMA,TABLE_NAME,INDEX_NAME,NON_UNIQUE,SEQ_IN_INDEX,COLUMN_NAME FROM information_schema.STATISTICS WHERE TABLE_SCHEMA IN ('taromediunico_dev','taromediunico_shadow','taromediunico_tempo_validacao') ORDER BY TABLE_SCHEMA,TABLE_NAME,INDEX_NAME,SEQ_IN_INDEX`;
    const contas = await db.$queryRaw`SELECT User,Host,authentication_string,account_locked,password_expired FROM mysql.user WHERE User NOT IN ('taro_mesa_migrate','taro_mesa_teste') ORDER BY User,Host`;
    const dados = [];
    for (const t of tabelas) {
        if (!protegidos.includes(t.TABLE_SCHEMA) || !/^[a-zA-Z0-9_]+$/.test(t.TABLE_NAME)) throw new Error('TABELA_FOTOGRAFIA_RECUSADA');
        const rows = await db.$queryRawUnsafe(`SELECT * FROM \`${t.TABLE_SCHEMA}\`.\`${t.TABLE_NAME}\` LIMIT 50001`);
        if (rows.length > 50000) throw new Error('FOTOGRAFIA_EXIGE_REVISAO');
        dados.push({ banco: t.TABLE_SCHEMA, tabela: t.TABLE_NAME, quantidade: rows.length, hash: g.sha(rows.map(r => json(r)).sort().join('\n')) });
    }
    return { hash: g.sha(json({ tabelas, colunas, indices, contas, dados })), bancos: protegidos, tabelas: tabelas.length,
        conteudoComparado: true, contasPreexistentesComparadas: true };
}
function validarPedido(e) {
    if (!e || e.confirmacao !== CONFIRMACAO || e.endpoint !== `127.0.0.1:3307/${g.BANCO}` ||
        typeof e.administrador !== 'string' || !/^[A-Za-z0-9_]{1,32}$/.test(e.administrador) || typeof e.senhaAdministrador !== 'string' || !e.senhaAdministrador ||
        typeof e.relatorio !== 'string' || fs.realpathSync.native(path.dirname(path.resolve(e.relatorio))) !== fs.realpathSync.native(os.tmpdir()) ||
        !/^taro-mesa-mysql-[a-f0-9-]{36}\.json$/.test(path.basename(e.relatorio)) || fs.existsSync(e.relatorio)) throw new Error('PEDIDO_RECUSADO');
    const url = g.criarUrl(e.administrador, 'information_schema', e.senhaAdministrador);
    require('../src/db/destinos').destino(url, e.administrador, 'information_schema'); return url;
}
async function testar(runtime, artefatos, publicar = () => {}) {
    if (runtime.banco !== g.BANCO || runtime.conta !== g.CONTA) throw new Error('CONTEXTO_RUNTIME_RECUSADO');
    const url = g.criarUrl(g.CONTA, g.BANCO, runtime.senhaRuntime); g.validarUrl(url);
    const { PrismaClient } = require(path.join(artefatos.client, 'index.js'));
    const criarConexao = async () => { const d = new PrismaClient({ datasources: { db: { url } }, log: [] });
        try { await g.identidade(d, g.CONTA); return d; } catch (e) { await d.$disconnect(); throw e; } };
    const db = await criarConexao();
    try {
        await verificarEstrutura(db, { vazio: true }); publicar('TESTES_REAIS');
        const isolamento = [];
        for (const banco of protegidos) {
            try { await db.$queryRawUnsafe(`SELECT COUNT(*) AS n FROM \`${banco}\`.Usuario`); throw new Error('ACESSO_EXTERNO_INDEVIDO'); }
            catch (e) { if (e.message === 'ACESSO_EXTERNO_INDEVIDO' || !['1044','1142'].includes(String(e.meta?.code))) throw e; isolamento.push({ banco, acesso: 'NEGADO' }); }
        }
        const testes = await require('../tests/mysql-real/mesa-astral.cjs').executarCenarios(db, { criarConexao, client: artefatos.client, url });
        if (testes.limpeza === 'CONFIRMADA') testes.estruturaFinal = await verificarEstrutura(db, { vazio: true });
        return { ...testes, isolamento };
    } finally { await db.$disconnect(); }
}
async function executar(e) {
    const urlAdmin = validarPedido(e); e.senhaAdministrador = null;
    if (['DATABASE_URL','SHADOW_DATABASE_URL','NODE_OPTIONS','NODE_DEBUG','DEBUG','RUST_LOG','PRISMA_LOG_LEVEL','MYSQL_PWD'].some(k => process.env[k])) throw new Error('AMBIENTE_RECUSADO');
    const r = { etapa: 'ARTEFATOS', resultado: 'EM_EXECUCAO', banco: g.BANCO, escritas: [], deployTentativas: 0 };
    fs.writeFileSync(e.relatorio, '{}', { flag: 'wx' });
    const publicar = etapa => { if (etapa) r.etapa = etapa; fs.writeFileSync(e.relatorio, JSON.stringify(r, null, 2)); };
    let artefatos, admin, migrador, antes;
    try {
        const { execFileSync } = require('node:child_process');
        r.git = { head: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: g.raiz, encoding: 'utf8', windowsHide: true }).trim(),
            estadoAntes: execFileSync('git', ['status', '--short'], { cwd: g.raiz, encoding: 'utf8', windowsHide: true }).trim() };
        artefatos = g.prepararClient(); r.artefatos = artefatos.aprovado;
        const { PrismaClient } = require(path.join(artefatos.client, 'index.js'));
        admin = new PrismaClient({ datasources: { db: { url: urlAdmin } }, log: [] }); publicar('PREFLIGHT');
        r.preflight = await preflight(admin, e.administrador); antes = await fotografia(admin); r.protegidosAntes = antes; publicar();
        if (fs.existsSync(path.join(process.env.LOCALAPPDATA, 'TaroMediunico/mesa-validacao/acesso.dpapi'))) throw new Error('CREDENCIAL_LOCAL_EXISTENTE_NAO_SUBSTITUIDA');
        const senhaMigrador = 'Aa7!' + randomBytes(36).toString('hex'), senhaRuntime = 'Aa7!' + randomBytes(36).toString('hex');
        publicar('PROVISIONAMENTO');
        await admin.$executeRawUnsafe(`CREATE DATABASE \`${g.BANCO}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`); r.escritas.push('CREATE DATABASE ' + g.BANCO); publicar();
        for (const [conta, senha] of [[g.MIGRADOR, senhaMigrador], [g.CONTA, senhaRuntime]]) {
            await admin.$executeRawUnsafe(`CREATE USER '${conta}'@'127.0.0.1' IDENTIFIED BY '${senha}'`); r.escritas.push('CREATE USER ' + conta); publicar();
        }
        const escopo = g.BANCO.replaceAll('_', '\\_');
        await admin.$executeRawUnsafe(`GRANT SELECT,INSERT,UPDATE,CREATE,ALTER,INDEX,REFERENCES ON \`${escopo}\`.* TO '${g.MIGRADOR}'@'127.0.0.1'`);
        await admin.$executeRawUnsafe(`GRANT SELECT,INSERT,UPDATE,DELETE ON \`${escopo}\`.* TO '${g.CONTA}'@'127.0.0.1'`);
        r.escritas.push('GRANTS restritos ao banco de validação'); publicar();
        g.segredos('guardar', { versao: 1, banco: g.BANCO, conta: g.CONTA, senhaRuntime, criadoEm: new Date().toISOString(), artefatos: artefatos.aprovado });
        const url = g.criarUrl(g.MIGRADOR, g.BANCO, senhaMigrador); migrador = new PrismaClient({ datasources: { db: { url } }, log: [] });
        publicar('DEPLOY'); r.deployTentativas = 1; publicar(); await g.deploy(artefatos, url, migrador);
        r.estrutura = await verificarEstrutura(migrador, { vazio: true }); await migrador.$disconnect(); migrador = null;
        r.testes = await testar({ banco: g.BANCO, conta: g.CONTA, senhaRuntime }, artefatos, publicar);
        r.resultado = r.testes.falhos || r.testes.limpeza !== 'CONFIRMADA' ? 'FALHA_TESTES_OU_LIMPEZA' : 'APROVADO';
    } catch (erro) {
        r.resultado = 'BLOQUEADO_OU_FALHOU'; r.codigo = /^P\d{4}$/.test(erro.code || '') ? erro.code : /^[A-Z][A-Z0-9_]+$/.test(erro.message || '') ? erro.message : 'DETALHES_PRIVADOS_SUPRIMIDOS';
        if (admin && erro.code !== 'P1000' && erro.errorCode !== 'P1000') { try { r.inventarioParcial = await inventario(admin); } catch { r.inventarioParcial = 'INDISPONIVEL'; } }
    } finally {
        if (antes && admin) { try { r.protegidosDepois = await fotografia(admin); r.outrosBancosEContasPreservados = antes.hash === r.protegidosDepois.hash; if (!r.outrosBancosEContasPreservados) r.resultado = 'DIVERGENCIA_EXTERNA_EXIGE_REVISAO'; } catch { r.resultado = 'FOTOGRAFIA_FINAL_INDISPONIVEL'; } }
        if (migrador) await migrador.$disconnect().catch(() => {}); if (admin) await admin.$disconnect().catch(() => {});
        if (artefatos) {
            r.clientAtivoPreservado = g.manifesto().clientAtivo === artefatos.aprovado.clientAtivo;
            // Windows mantém a DLL nativa carregada até o processo sair, mesmo
            // depois de $disconnect. Reter o client sem segredos para inspeção.
            r.clientIsolado = artefatos.client; r.limpezaClient = 'DIRETORIO_TEMPORARIO_SEM_SEGREDOS_RETIDO';
        }
        r.concluido = true; publicar();
    }
    return r;
}
if (require.main === module) (async () => {
    if (['DATABASE_URL','SHADOW_DATABASE_URL','NODE_OPTIONS','NODE_DEBUG','DEBUG','RUST_LOG','PRISMA_LOG_LEVEL','MYSQL_PWD'].some(k => process.env[k])) throw new Error('AMBIENTE_RECUSADO');
    if (process.argv[2] === '--testar' && process.argv.length === 3) {
        const artefatos = g.prepararClient();
        const r = await testar(g.segredos('ler'), artefatos);
        const relatorio = path.join(os.tmpdir(), 'taro-mesa-mysql-' + require('node:crypto').randomUUID() + '.json');
        const final = { ...r, clientIsolado: artefatos.client, relatorio };
        fs.writeFileSync(relatorio, JSON.stringify(final, null, 2), { flag: 'wx' }); console.log(JSON.stringify(final));
        if (r.falhos || r.limpeza !== 'CONFIRMADA') process.exitCode = 1; return;
    }
    if (process.argv.length !== 2 || process.stdin.isTTY) throw new Error('MODO_RECUSADO');
    let texto = ''; for await (const bloco of process.stdin) { texto += bloco; if (Buffer.byteLength(texto) > 16384) throw new Error('ENTRADA_RECUSADA'); }
    const entrada = JSON.parse(texto); texto = null; const r = await executar(entrada); console.log(JSON.stringify(r)); if (r.resultado !== 'APROVADO') process.exitCode = 1;
})().catch(() => { console.error(JSON.stringify({ resultado: 'BLOQUEADO_OU_FALHOU', detalhesPrivados: 'SUPRIMIDOS', repetirAutomaticamente: false })); process.exitCode = 1; });
module.exports = { CONFIRMACAO, preflight, fotografia, validarPedido, executar, testar };
