'use strict';
const fs = require('node:fs');
const { parseEnv } = require('node:util');
const { randomBytes } = require('node:crypto');
const { configuracaoTeste, identidade, validarLimpeza, limparProprios } = require('./mysql-integration-safety');
const { criarUrl } = require('../src/db/destinos');

async function executar(entrada = {}) {
    if (Object.keys(entrada).some(k => k !== 'senhaLimpeza')) throw new Error('ENTRADA_RECUSADA');
    const somenteCommit = Object.hasOwn(entrada, 'senhaLimpeza');
    const cfg = configuracaoTeste(parseEnv(fs.readFileSync(require('node:path').join(__dirname, '../.env'), 'utf8')));
    if (['NODE_OPTIONS','NODE_DEBUG','DEBUG','RUST_LOG','PRISMA_LOG_LEVEL','DOTENV_CONFIG_DEBUG','MYSQL_PWD','SHADOW_DATABASE_URL']
        .some(k => process.env[k])) throw new Error('AMBIENTE_RECUSADO');
    Object.assign(process.env, cfg, { NODE_ENV: 'test', JWT_SECRET: randomBytes(48).toString('hex'), DEMO_MODE: 'false', DOCS_ENABLED: 'false' });
    const { PrismaClient } = require('@prisma/client');
    if (require('@prisma/client/package.json').version !== '6.19.3') throw new Error('DRIVER_RECUSADO');
    const db = new PrismaClient({ datasources: { db: { url: cfg.DATABASE_URL } }, log: [] });
    let limpeza, servidor, autenticacaoLimpeza = 'NAO_FORNECIDA';
    const rollback = Symbol('rollback-teste');
    let atual;
    try {
        const destino = await identidade(db, 'taro_dev');
        const grants = (await db.$queryRaw`SHOW GRANTS`).map(r => String(Object.values(r)[0]));
        if (!grants.some(g => /GRANT .*\bSELECT\b/.test(g) && g.includes('taromediunico\\_dev'))) throw new Error('PRIVILEGIOS_RECUSADOS');
        if (entrada.senhaLimpeza !== undefined) {
            try {
                if (typeof entrada.senhaLimpeza !== 'string' || !entrada.senhaLimpeza) throw new Error('CREDENCIAL_AUSENTE');
                const url = criarUrl('taro_migrate', 'taromediunico_dev', entrada.senhaLimpeza); entrada.senhaLimpeza = null;
                validarLimpeza(url);
                limpeza = new PrismaClient({ datasources: { db: { url } }, log: [] });
                await identidade(limpeza, 'taro_migrate');
                const permissoes = (await limpeza.$queryRaw`SHOW GRANTS`).map(r => String(Object.values(r)[0]));
                if (!permissoes.some(g => g.startsWith('GRANT ') && /\bDELETE\b/.test(g) &&
                    g.endsWith(' ON `taromediunico\\_dev`.* TO `taro_migrate`@`127.0.0.1`'))) throw new Error('LIMPEZA_NAO_PERMITIDA');
                autenticacaoLimpeza = 'VERIFICADA';
            } catch {
                if (limpeza) await limpeza.$disconnect();
                limpeza = undefined;
                autenticacaoLimpeza = 'RECUSADA; CASOS COM COMMIT BLOQUEADOS';
            }
            entrada.senhaLimpeza = null;
        }
        // Redireciona somente a dependencia do banco no processo isolado dos testes.
        // O servidor, rotas, JWT, controllers e SQL sao reais. Nenhum modulo do app e alterado.
        const facade = new Proxy({}, { get(_alvo, campo) {
            if (campo === '$transaction') return (fn, opts) => atual ? fn(atual) : db.$transaction(fn, opts);
            const alvo = atual || db, valor = alvo[campo];
            return typeof valor === 'function' ? valor.bind(alvo) : valor;
        } });
        const modulo = require.resolve('../src/db/client');
        require.cache[modulo] = { id: modulo, filename: modulo, loaded: true,
            exports: { usandoMySQL: true, prisma: facade, encerrarBanco: async () => {} } };
        servidor = require('../server');
        await servidor.inicializarAplicacao();
        await new Promise((resolve, reject) => { servidor.server.once('error', reject); servidor.server.listen(0, '127.0.0.1', resolve); });
        const base = `http://127.0.0.1:${servidor.server.address().port}`;
        const api = async (caminho, method = 'GET', body, token, chave) => {
            const r = await fetch(base + caminho, { method, signal: AbortSignal.timeout(15000), headers: {
                ...(body === undefined ? {} : { 'content-type': 'application/json' }),
                ...(token ? { authorization: 'Bearer ' + token } : {}), ...(chave ? { 'idempotency-key': chave } : {})
            }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
            return { status: r.status, dados: await r.json() };
        };
        const emRollback = async fn => {
            try {
                await db.$transaction(async tx => {
                    atual = tx;
                    try { await fn(tx); } finally { atual = null; }
                    throw rollback;
                }, { isolationLevel: 'Serializable', maxWait: 5000, timeout: 25000 });
            } catch (e) { if (e !== rollback) throw e; }
        };
        const { executarFluxos } = require('../tests/mysql-real/fluxos.cjs');
        const r = await executarFluxos({ db, api, emRollback, comCommit: Boolean(limpeza), somenteCommit,
            limpar: (emails, prefixo) => limparProprios(limpeza, emails, prefixo) });
        return { destino, autenticacaoLimpeza, modo: limpeza ? 'ROLLBACK_E_COMMITS_ISOLADOS' : 'ROLLBACK_SEM_COMMITS', ...r,
            resumo: { aprovados: r.resultados.filter(t => t.resultado === 'APROVADO').length,
                falhos: r.resultados.filter(t => t.resultado === 'FALHOU').length, bloqueados: r.resultados.filter(t => t.resultado === 'BLOQUEADO').length },
            limites: ['Casos em rollback reutilizam a transacao externa; nao validam commits independentes ou concorrencia.',
                'Falha de aplicacao e perda de resposta sao injetadas sobre transacoes MySQL reais.', 'Nenhuma conexao ao shadow ou alteracao de schema.'] };
    } finally {
        if (servidor) await servidor.encerrarAplicacao();
        await db.$disconnect();
        if (limpeza) await limpeza.$disconnect();
    }
}

if (require.main === module) (async () => {
    if (process.argv.length !== 2 || process.stdin.isTTY) throw new Error('ENTRADA_RECUSADA');
    process.stdin.setEncoding('utf8'); let texto = '';
    for await (const bloco of process.stdin) { texto += bloco; if (Buffer.byteLength(texto) > 16384) throw new Error('ENTRADA_RECUSADA'); }
    const entrada = texto.trim() ? JSON.parse(texto) : {}; texto = null;
    const r = await executar(entrada);
    console.log(JSON.stringify(r, (_k, v) => typeof v === 'bigint' ? v.toString() : v, 2));
    if (r.resumo.falhos || r.remanescentes.length) process.exitCode = 1;
})().catch(e => {
    console.error(JSON.stringify({ resultado: 'INTERROMPIDO', codigo: /^P\d{4}$/.test(e.code || '') ? e.code : 'ERRO_PREPARACAO', detalhesPrivados: 'SUPRIMIDOS' }));
    process.exitCode = 1;
});
module.exports = { executar };
