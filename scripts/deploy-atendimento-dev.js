'use strict';
// Entrada específica. Importar/testar não conecta nem executa npm/DDL.
const fs = require('node:fs'), path = require('node:path'), { execFileSync } = require('node:child_process');
const { criarUrl, validarMigracao } = require('../src/db/destinos');
const { verificarConexao } = require('./mysql-readonly');
const { deployProtegido } = require('./deploy-inicial');
const { verificarBanco, MIGRATIONS } = require('../src/services/atendimento/preflight');
const { adquirirExclusividade } = require('../src/services/atendimento/exclusividade');
const raiz = path.resolve(__dirname, '..');
const DESTINO = '127.0.0.1:3307/taromediunico_dev';
const CONFIRMACAO = 'APLICAR_ATENDIMENTO_TEMPO_V1_NO_DEV';
function verificarLocal() {
    const git = args => execFileSync('git', args, { cwd: raiz, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    const criticos = ['prisma', 'src/db', 'src/services/atendimento', 'scripts/prisma-local.js', 'scripts/mysql-readonly.js',
        'scripts/deploy-inicial.js', 'scripts/deploy-atendimento-dev.js', 'scripts/Deploy-Atendimento-Dev.ps1',
        'scripts/estrutura-inicial.js', 'package.json', 'package-lock.json'];
    if (git(['branch', '--show-current']) !== 'main') throw new Error('BRANCH_RECUSADA');
    git(['ls-files', '--error-unmatch', '--', 'scripts/deploy-atendimento-dev.js', 'scripts/Deploy-Atendimento-Dev.ps1',
        'prisma/atendimento.schema.prisma', ...MIGRATIONS.map(n => `prisma/migrations/${n}/migration.sql`)]);
    git(['diff', '--quiet', 'HEAD', '--', ...criticos]);
    if (JSON.stringify(fs.readdirSync(path.join(raiz, 'prisma/migrations')).sort()) !== JSON.stringify([...MIGRATIONS, 'migration_lock.toml'].sort())) throw new Error('MIGRATIONS_RECUSADAS');
    const sha = require('node:crypto').createHash;
    const fixos = ['f36f1e78142ec70524dbdd0b873e0c6aabf7974f40584e2b64bd322fc15ca086', 'b342e8f695c5658631c4c74771b7979b58839a666e694bf4a6ce94015a747597'];
    MIGRATIONS.forEach((n, i) => {
        const sql = fs.readFileSync(path.join(raiz, 'prisma/migrations', n, 'migration.sql'), 'utf8').replace(/\r\n/g, '\n');
        if (sha('sha256').update(sql).digest('hex') !== fixos[i]) throw new Error('SQL_DIVERGENTE');
    });
    const pkg = JSON.parse(fs.readFileSync(path.join(raiz, 'package.json'), 'utf8'));
    if (pkg.scripts['db:deploy'] !== 'node scripts/prisma-local.js deploy' || pkg.scripts['predb:deploy'] || pkg.scripts['postdb:deploy'] ||
        require('prisma/package.json').version !== '6.19.3') throw new Error('EXECUTOR_DIVERGENTE');
    return true;
}
async function inventariar(db) {
    const tabelas = await db.$queryRaw`SELECT COUNT(*) AS quantidade FROM information_schema.TABLES WHERE TABLE_SCHEMA='taromediunico_dev'`;
    const historico = await db.$queryRaw`SELECT migration_name AS nome,finished_at IS NOT NULL AS concluida,rolled_back_at IS NOT NULL AS revertida FROM _prisma_migrations ORDER BY started_at`;
    return { tabelas: Number(tabelas[0].quantidade), historico };
}
async function aplicar(env, portas = {}) {
    env = Object.freeze({ ...env });
    let db, lockClient, lock, tentativas = 0, fase = 'DESTINO_E_ARTEFATOS';
    try {
        validarMigracao(env);
        const conferir = portas.conferir || verificarLocal;
        conferir();
        const criar = portas.criarCliente || (url => {
            const { PrismaClient } = require('@prisma/client');
            return new PrismaClient({ datasources: { db: { url } }, log: [] });
        });
        db = criar(env.DATABASE_URL); lockClient = criar(env.DATABASE_URL);
        let perdeu = false;
        fase = 'CONEXAO_E_EXCLUSIVIDADE';
        lock = await (portas.adquirir || adquirirExclusividade)(lockClient, () => { perdeu = true; });
        fase = 'CONEXAO_E_PRIVILEGIOS';
        await (portas.permissoes || verificarConexao)(env.DATABASE_URL, 'taro_migrate', 'taromediunico_dev');
        fase = 'HISTORICO_E_ESTRUTURA';
        await (portas.verificar || verificarBanco)(db, { conta: 'taro_migrate', completo: false });
        fase = 'REVALIDACAO_ANTES_DO_DEPLOY';
        conferir(); await lock.validar(db);
        if (perdeu) throw new Error('EXCLUSIVIDADE_PERDIDA');
        tentativas = 1;
        fase = 'DEPLOY_UNICO';
        let sucesso = false;
        try { sucesso = await (portas.deploy || deployProtegido)(env) === true; } catch { /* Não repetir. */ }
        let inventario;
        try { inventario = await (portas.inventariar || inventariar)(db); }
        catch { return { resultado: 'RESULTADO_NAO_CONFIRMADO', tentativasDeploy: 1, repetirAutomaticamente: false }; }
        let validado = false;
        try {
            await lock.validar(db);
            await (portas.verificar || verificarBanco)(db, { conta: 'taro_migrate', completo: true });
            validado = !perdeu;
        } catch { /* Histórico/DDL parcial exige decisão humana. */ }
        return { resultado: sucesso && validado ? 'APLICADA_E_VALIDADA' : 'FALHA_OU_DIVERGENCIA',
            tentativasDeploy: 1, deployRetornouSucesso: sucesso, inventario, repetirAutomaticamente: false };
    } catch (erro) {
        const codigo = erro.code || erro.errorCode;
        const locais = {
            'Identidade MySQL inesperada.': 'IDENTIDADE_RECUSADA',
            'Bancos ou codificacao inesperados.': 'ESQUEMAS_OU_CODIFICACAO_DIVERGENTES',
            'Escopo de permissoes inesperado.': 'ESCOPO_GRANTS_DIVERGENTE',
            'Concessoes diferentes das autorizadas.': 'PRIVILEGIOS_DIVERGENTES',
            'Privilegios globais, roles ou concessoes adicionais detectados.': 'GRANTS_ADICIONAIS_RECUSADOS',
            HISTORICO_INCOMPATIVEL: 'HISTORICO_INCOMPATIVEL',
            TABELAS_INCOMPATIVEIS: 'TABELAS_INCOMPATIVEIS',
            ESTRUTURA_BASE_INCOMPATIVEL: 'ESTRUTURA_BASE_INCOMPATIVEL',
            LEGADOS_ATIVOS_EXIGEM_DECISAO: 'LEGADOS_ATIVOS_EXIGEM_DECISAO'
        };
        return { resultado: tentativas ? 'RESULTADO_NAO_CONFIRMADO' : 'INTERROMPIDO_ANTES_DO_DEPLOY',
            fase, codigo: /^P\d{4}$/.test(codigo || '') ? codigo : locais[erro.message] || 'VALIDACAO_NAO_COMPROVADA',
            tentativasDeploy: tentativas, repetirAutomaticamente: false };
    } finally {
        try { if (lock) await lock.encerrar(); else if (lockClient) await lockClient.$disconnect(); }
        finally { if (db) await db.$disconnect(); }
    }
}
async function executarEntrada(entrada, portas) {
    if (!entrada || Object.keys(entrada).sort().join(',') !== 'confirmacao,destino,senha' || entrada.destino !== DESTINO ||
        entrada.confirmacao !== CONFIRMACAO || typeof entrada.senha !== 'string' || !entrada.senha) throw new Error('ENTRADA_RECUSADA');
    const env = Object.freeze({ DATABASE_URL: criarUrl('taro_migrate', 'taromediunico_dev', entrada.senha),
        SHADOW_DATABASE_URL: criarUrl('taro_migrate', 'taromediunico_shadow', entrada.senha) });
    entrada.senha = null;
    return aplicar(env, portas);
}
if (require.main === module) (async () => {
    if (process.argv.length !== 2 || process.stdin.isTTY) throw new Error('ENTRADA_RECUSADA');
    let texto = ''; process.stdin.setEncoding('utf8');
    for await (const bloco of process.stdin) { texto += bloco; if (Buffer.byteLength(texto) > 16384) throw new Error('ENTRADA_RECUSADA'); }
    const entrada = JSON.parse(texto); texto = null;
    const r = await executarEntrada(entrada);
    console.log(JSON.stringify(r, (_k, v) => typeof v === 'bigint' ? v.toString() : v, 2));
    if (r.resultado !== 'APLICADA_E_VALIDADA') process.exitCode = 1;
})().catch(() => { console.error('Deploy recusado; detalhes privados suprimidos. Nenhuma repetição automática.'); process.exitCode = 1; });
module.exports = { DESTINO, CONFIRMACAO, verificarLocal, aplicar, executarEntrada };
