'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { criarUrl, validarMigracao } = require('../src/db/destinos');
const { verificarConexao } = require('./mysql-readonly');
const { estruturaEsperada, comparar, lerEstrutura } = require('./estrutura-inicial');
const raiz = path.resolve(__dirname, '..');
const migration = 'prisma/migrations/20261110000000_inicial/migration.sql';
const head = 'd2ecab2ad09f70376aecc5771b3901fba109df6e';
const interromper = () => { throw new Error('Execucao interrompida; detalhes privados suprimidos.'); };
const ambienteSistema = () => Object.fromEntries(['PATH','Path','SystemRoot','WINDIR','COMSPEC','PATHEXT','TEMP','TMP']
    .filter(k => process.env[k]).map(k => [k, process.env[k]]));

function verificarLocal() {
    const git = args => {
        const r = spawnSync('git', args, { cwd: raiz, env: ambienteSistema(), encoding: 'utf8', windowsHide: true, timeout: 10000 });
        if (r.error || r.status !== 0) interromper();
        return r.stdout.trim();
    };
    if (git(['rev-parse', 'HEAD']) !== head || git(['branch', '--show-current']) !== 'main') interromper();
    git(['diff', '--quiet', 'HEAD', '--', 'prisma', 'scripts/prisma-local.js', 'scripts/mysql-readonly.js',
        'src/db/destinos.js', 'package.json', 'package-lock.json']);
    const sql = fs.readFileSync(path.join(raiz, migration), 'utf8');
    const normalizado = sql.replaceAll('\r\n', '\n').trim();
    if (normalizado !== git(['show', 'HEAD:' + migration]).replaceAll('\r\n', '\n').trim()) interromper();
    const arquivos = fs.readdirSync(path.join(raiz, 'prisma/migrations')).sort();
    if (JSON.stringify(arquivos) !== JSON.stringify(['20261110000000_inicial','migration_lock.toml'])) interromper();
    const scripts = JSON.parse(fs.readFileSync(path.join(raiz, 'package.json'), 'utf8')).scripts;
    if (scripts['db:deploy'] !== 'node scripts/prisma-local.js deploy' || scripts['predb:deploy'] || scripts['postdb:deploy']) interromper();
    const ddl = sql.replace(/^--.*$/gm, '').replace(/ON (DELETE|UPDATE) RESTRICT/g, '');
    if (/\b(DROP|TRUNCATE|DELETE|UPDATE|INSERT|GRANT|REVOKE|USE|DATABASE|OUTFILE|CALL)\b/i.test(ddl)) interromper();
    return { sql, esperado: estruturaEsperada(sql), checksum: crypto.createHash('sha256').update(sql).digest('hex') };
}

function deployProtegido(env, iniciar = spawnSync) {
    validarMigracao(env);
    // Unico comando npm permitido, sem senha em argumentos; saida nativa capturada.
    const cmd = path.join(process.env.SystemRoot, 'System32/cmd.exe');
    const r = iniciar(cmd, ['/d', '/s', '/c', 'npm.cmd run db:deploy'], {
        cwd: raiz, env: { ...ambienteSistema(), ...env, CHECKPOINT_DISABLE: '1', PRISMA_HIDE_UPDATE_MESSAGE: '1',
            npm_config_ignore_scripts: 'true', npm_config_update_notifier: 'false' },
        encoding: 'utf8', windowsHide: true, timeout: 150000
    });
    // ignore-scripts preserva o comando run explicitamente solicitado, sem hooks pre/post.
    return !r.error && r.status === 0;
}

async function inventario(env) {
    validarMigracao(env);
    const { PrismaClient } = require('@prisma/client');
    const db = new PrismaClient({ datasources: { db: { url: env.DATABASE_URL } }, log: [] });
    try {
        const [r] = await db.$queryRaw`SELECT VERSION() AS versao, @@port AS porta, @@bind_address AS host,
            CURRENT_USER() AS conta, DATABASE() AS banco`;
        if (r.versao !== '8.4.13' || Number(r.porta) !== 3307 || r.host !== '127.0.0.1' ||
            r.conta !== 'taro_migrate@127.0.0.1' || r.banco !== 'taromediunico_dev') interromper();
        return { identidade: r, ...await lerEstrutura(db) };
    } finally { await db.$disconnect(); }
}

async function aplicar(env, { conferir = verificarLocal, preflight = verificarConexao,
    deploy = deployProtegido, ler = inventario } = {}) {
    env = Object.freeze({ ...env });
    let contrato;
    try {
        validarMigracao(env);
        contrato = conferir();
        const principal = await preflight(env.DATABASE_URL, 'taro_migrate', 'taromediunico_dev');
        const shadow = await preflight(env.SHADOW_DATABASE_URL, 'taro_migrate', 'taromediunico_shadow');
        if ([principal, shadow].some(r => r.tables.length !== 0)) interromper();
        // Conferir novamente os arquivos imediatamente antes da unica tentativa.
        contrato = conferir();
    } catch {
        return { resultado: 'INTERROMPIDO_ANTES_DO_DEPLOY', tentativasDeploy: 0,
            motivo: 'Destino, identidade, privilegios, tabelas ou arquivos divergentes; detalhes privados suprimidos.' };
    }
    let sucesso = false;
    try { sucesso = await deploy(env) === true; } catch { /* Resultado incerto: nunca repetir. */ }
    let estrutura;
    try { estrutura = await ler(env); } catch {
        return { resultado: 'RESULTADO_NAO_CONFIRMADO', tentativasDeploy: 1, deployRetornouSucesso: sucesso,
            motivo: 'Inspecao estrutural indisponivel; nao repetir nem corrigir automaticamente.' };
    }
    const validacao = comparar(contrato.esperado, estrutura, contrato.checksum);
    return { resultado: sucesso && validacao.aprovada ? 'APLICADA_E_VALIDADA' : 'FALHA_OU_DIVERGENCIA',
        tentativasDeploy: 1, deployRetornouSucesso: sucesso, validacao, estrutura,
        pendencias: ['Visibilidade de rotinas e eventos nao comprovada.', 'CHECKs sem teste de insercao.',
            'Rollback, concorrencia e idempotencia MySQL nao testados.', 'Nao repetir deploy automaticamente.'] };
}

async function executarEntrada(entrada, dependencias) {
    if (!entrada || Object.keys(entrada).length !== 1 || typeof entrada.senha !== 'string' || !entrada.senha) interromper();
    const env = Object.freeze({
        DATABASE_URL: criarUrl('taro_migrate', 'taromediunico_dev', entrada.senha),
        SHADOW_DATABASE_URL: criarUrl('taro_migrate', 'taromediunico_shadow', entrada.senha)
    });
    entrada.senha = null;
    return aplicar(env, dependencias);
}

if (require.main === module) {
    (async () => {
        if (process.argv.length !== 2 || process.stdin.isTTY) interromper();
        process.stdin.setEncoding('utf8');
        let texto = '';
        for await (const bloco of process.stdin) {
            texto += bloco;
            if (Buffer.byteLength(texto) > 16384) interromper();
        }
        const entrada = JSON.parse(texto); texto = null;
        const r = await executarEntrada(entrada);
        console.log(JSON.stringify(r, (_k, v) => typeof v === 'bigint' ? v.toString() : v, 2));
    })().catch(() => {
        console.error('Execucao interrompida; detalhes privados suprimidos.');
        process.exitCode = 1;
    });
}

module.exports = { aplicar, executarEntrada, verificarLocal, deployProtegido };
