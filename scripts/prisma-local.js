'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { criarUrl, validarApi, validarMigracao } = require('../src/db/destinos');
const { verificarConexao, verificarApiSemShadow } = require('./mysql-readonly');
const raiz = path.resolve(__dirname, '..');
const schema = path.join(raiz, 'prisma/schema.prisma');

function executarCli(args, env, iniciar = spawnSync, informar = console.log) {
    const filhoEnv = { ...env, CHECKPOINT_DISABLE: '1', PRISMA_HIDE_UPDATE_MESSAGE: '1' };
    // Não permitir logs de depuração contendo dados de conexão.
    for (const chave of Object.keys(filhoEnv)) {
        if (/^(DEBUG|DOTENV_CONFIG_DEBUG|PRISMA_LOG_LEVEL|RUST_LOG|NODE_OPTIONS|MYSQL_PWD)$/i.test(chave)) delete filhoEnv[chave];
    }
    // A garantia sobre dotenv/expansão é verificada para esta versão, sem atualizações implícitas.
    if (require('prisma/package.json').version !== '6.19.3') throw new Error('Versao Prisma exige nova revisao de seguranca.');
    // Última barreira: validar a cópia efetivamente enviada ao filho, após as transformações.
    // URLs canônicas não têm $ literal; dotenv preserva as duas variáveis já definidas
    // e dotenv-expand não pode reinterpretar %24 como referência a outra variável.
    validarMigracao(filhoEnv);
    Object.freeze(filhoEnv);
    const resultado = iniciar(process.execPath, [require.resolve('prisma/build/index.js'), ...args], {
        cwd: raiz, env: filhoEnv, encoding: 'utf8', windowsHide: true, timeout: 120000
    });
    // Saídas nativas podem conter URLs: nunca repassá-las ao terminal.
    if (resultado.error || resultado.status !== 0) throw new Error('Prisma CLI falhou; detalhes privados suprimidos.');
    informar('Prisma CLI: ' + args[0] + ' concluido.');
}

function textoApiExistente(buffer) {
    const texto = buffer.toString('utf8');
    if (/^\s*(?:export\s+)?(?:DATABASE_MODE|DATABASE_URL|SHADOW_DATABASE_URL)\s*=/m.test(texto)) {
        throw new Error('O .env ja contem configuracao de banco. Revisao manual necessaria; arquivo preservado.');
    }
    return texto;
}

function acrescentarApi(original, url) {
    validarApi({ DATABASE_URL: url });
    textoApiExistente(original);
    const arquivo = path.join(raiz, '.env');
    if (!fs.readFileSync(arquivo).equals(original)) throw new Error('O .env mudou durante a verificacao; arquivo preservado.');
    const quebra = original.includes(Buffer.from('\r\n')) ? '\r\n' : '\n';
    const separador = original.length && original[original.length - 1] !== 10 ? quebra : '';
    // Append preserva todos os bytes anteriores, inclusive valores que não pertencem ao banco.
    fs.appendFileSync(arquivo, separador + ['DATABASE_MODE=mysql', `DATABASE_URL="${url}"`, ''].join(quebra), 'utf8');
}

async function configurar(caminhoRelatorio) {
    if (!caminhoRelatorio || !path.isAbsolute(caminhoRelatorio) || fs.existsSync(caminhoRelatorio)) {
        throw new Error('Destino do relatorio privado invalido.');
    }
    const relatorio = { success: false, migrationOrSeedExecuted: false, environmentWritten: false };
    let etapa = 'ambiente';
    try {
        if (process.env.DATABASE_URL || process.env.SHADOW_DATABASE_URL || process.env.DATABASE_MODE) {
            throw new Error('Variaveis de banco herdadas: utilize um terminal limpo.');
        }
        if (fs.existsSync(path.join(raiz, 'prisma/.env'))) throw new Error('Arquivo prisma/.env conflitante.');
        const original = fs.readFileSync(path.join(raiz, '.env'));
        textoApiExistente(original);
        relatorio.originalEnvSha256 = crypto.createHash('sha256').update(original).digest('hex');
        etapa = 'entrada_credenciais';
        // JSON chega exclusivamente pela entrada padrão, sem argumentos ou arquivos com senhas.
        const entrada = fs.readFileSync(0, 'utf8');
        const senhas = JSON.parse(entrada);
        if (typeof senhas.api !== 'string' || typeof senhas.migracao !== 'string' ||
            senhas.api.length < 20 || senhas.migracao.length < 20 || senhas.api === senhas.migracao) {
            throw new Error('Credenciais ausentes, curtas ou iguais.');
        }
        etapa = 'destinos';
        const api = criarUrl('taro_dev', 'taromediunico_dev', senhas.api);
        const principal = criarUrl('taro_migrate', 'taromediunico_dev', senhas.migracao);
        const shadow = criarUrl('taro_migrate', 'taromediunico_shadow', senhas.migracao);
        validarApi({ DATABASE_URL: api });
        const envCli = { ...process.env, DATABASE_URL: principal, SHADOW_DATABASE_URL: shadow };
        validarMigracao(envCli);
        etapa = 'prisma';
        executarCli(['--version'], envCli);
        executarCli(['validate', '--schema', schema], envCli);
        relatorio.schemaValidated = true;
        executarCli(['generate', '--schema', schema], envCli);
        relatorio.clientGenerated = true;
        etapa = 'conexoes';
        relatorio.connections = [];
        relatorio.connections.push(await verificarConexao(api, 'taro_dev', 'taromediunico_dev'));
        relatorio.connections.push(await verificarConexao(principal, 'taro_migrate', 'taromediunico_dev'));
        relatorio.connections.push(await verificarConexao(shadow, 'taro_migrate', 'taromediunico_shadow'));
        relatorio.apiShadowDenied = await verificarApiSemShadow(criarUrl('taro_dev', 'taromediunico_shadow', senhas.api));
        if (relatorio.connections.some(c => c.tables.length !== 0)) throw new Error('Os bancos possuem tabelas; interrompido.');
        relatorio.noTables = true;
        // Repetir a leitura ao final para confirmar que continuam sem tabelas.
        const final = await verificarConexao(principal, 'taro_migrate', 'taromediunico_dev');
        if (final.tables.length !== 0) throw new Error('Inventario de tabelas mudou.');
        relatorio.tablesUnchanged = true;
        etapa = 'configuracao_api';
        acrescentarApi(original, api);
        relatorio.environmentWritten = true;
        relatorio.originalEnvPreserved = fs.readFileSync(path.join(raiz, '.env')).subarray(0, original.length).equals(original);
        relatorio.success = true;
        console.log('Validacao concluida. .env preservado e conexao da API acrescentada. Nenhuma migration ou seed executada.');
    } catch (erro) {
        relatorio.failedStage = etapa;
        const codigo = erro.code || erro.errorCode;
        if (/^P\d{4}$/.test(codigo || '')) relatorio.prismaErrorCode = codigo;
        console.error('Validacao interrompida na etapa ' + etapa + '; detalhes privados suprimidos.');
        process.exitCode = 1;
    } finally {
        // O diretório é criado com ACL exclusiva pelo iniciador PowerShell.
        fs.writeFileSync(caminhoRelatorio, JSON.stringify(relatorio, null, 2) + '\n', { flag: 'wx' });
    }
}

async function executarComandoLocal(comando, env, { conectar = verificarConexao, executar = executarCli } = {}) {
    // Migração não carrega o .env da API antes de verificar as duas URLs temporárias.
    validarMigracao(env);
    const comandos = {
        validate: ['validate', '--schema', schema], generate: ['generate', '--schema', schema],
        version: ['--version'],
        migrate: ['migrate', 'dev', '--name', 'inicial', '--skip-seed', '--schema', schema],
        deploy: ['migrate', 'deploy', '--schema', schema]
    };
    if (!Object.hasOwn(comandos, comando)) throw new Error('Comando Prisma nao autorizado.');
    if (comando === 'migrate' || comando === 'deploy') {
        await conectar(env.DATABASE_URL, 'taro_migrate', 'taromediunico_dev');
        await conectar(env.SHADOW_DATABASE_URL, 'taro_migrate', 'taromediunico_shadow');
    }
    executar(comandos[comando], env);
}

async function main() {
    const [comando, extra, ...resto] = process.argv.slice(2);
    if (comando === 'configure' && resto.length === 0) return configurar(extra);
    if (resto.length || extra) throw new Error('Argumentos adicionais nao autorizados.');
    await executarComandoLocal(comando, { ...process.env });
}

if (require.main === module) main().catch(() => {
    console.error('Operacao Prisma recusada ou falhou. Confira destinos e variaveis temporarias; detalhes privados suprimidos.');
    process.exitCode = 1;
});
module.exports = { textoApiExistente, acrescentarApi, executarCli, executarComandoLocal };
