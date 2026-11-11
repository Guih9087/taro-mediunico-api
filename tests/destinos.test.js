'use strict';

// Testes offline: não importar nem instanciar Prisma e não abrir conexões.
process.env.DATABASE_MODE = 'memory';
process.env.NODE_ENV = 'test';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { parseEnv } = require('node:util');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { criarUrl, validarApi, validarMigracao } = require('../src/db/destinos');
const { textoApiExistente, executarCli, executarComandoLocal } = require('../scripts/prisma-local');
const { simularCarregamento } = require('./fixtures/prisma-env-harness.cjs');
const { verificarApiSemShadow } = require('../scripts/mysql-readonly');
const api = criarUrl('taro_dev', 'taromediunico_dev', 'senha-ficticia-apenas-offline');
const principal = criarUrl('taro_migrate', 'taromediunico_dev', 'senha-ficticia-apenas-offline');
const shadow = criarUrl('taro_migrate', 'taromediunico_shadow', 'senha-ficticia-apenas-offline');

test('Destinos: aceita exclusivamente as contas e os três destinos autorizados', () => {
    assert.equal(validarApi({ DATABASE_URL: api }).account, 'taro_dev@127.0.0.1');
    const resultado = validarMigracao({ DATABASE_URL: principal, SHADOW_DATABASE_URL: shadow });
    assert.notEqual(resultado.principal.database, resultado.shadow.database);
});

test('Destinos: recusa host, porta, banco, root, parâmetros e valores ausentes', () => {
    for (const url of [undefined, '', api.replace('127.0.0.1', 'localhost'), api.replace(':3307', ':3306'),
        api.replace(':3307', ''), api.replace('taro_dev:', 'root:'), api.replace('/taromediunico_dev', '/outro'),
        api + '?socket=/tmp/mysql.sock', api + '#oculto', api.replace('mysql:', 'postgresql:'),
        api.replace('127.0.0.1', '192.168.1.2'), api.replace('/taromediunico_dev', '/taromediunico%5fdev')]) {
        assert.throws(() => validarApi({ DATABASE_URL: url }));
    }
});

test('Destinos: bloqueia credencial de migração ou shadow no ambiente da API', () => {
    assert.throws(() => validarApi({ DATABASE_URL: principal }));
    assert.throws(() => validarApi({ DATABASE_URL: api, SHADOW_DATABASE_URL: shadow }));
});

test('Destinos: recusa o mesmo banco mesmo com senhas e URLs diferentes', () => {
    const mesmoBanco = criarUrl('taro_migrate', 'taromediunico_dev', 'outra-senha-offline');
    for (const env of [{ DATABASE_URL: principal, SHADOW_DATABASE_URL: mesmoBanco },
        { DATABASE_URL: api, SHADOW_DATABASE_URL: shadow }, { DATABASE_URL: principal },
        { DATABASE_URL: shadow, SHADOW_DATABASE_URL: principal }]) assert.throws(() => validarMigracao(env));
});

test('Destinos: codificação preserva caracteres especiais sem expansão de variáveis', () => {
    const senha = 'A@:#/%$${HOME}\\"\'!()*+ espaço漢字';
    const url = criarUrl('taro_dev', 'taromediunico_dev', senha);
    assert.equal(decodeURIComponent(new URL(url).password), senha);
    assert.equal(parseEnv(`DATABASE_URL="${url}"`).DATABASE_URL, url);
    assert.doesNotMatch(url, /[$!'()*\\\s]/);
    assert.doesNotThrow(() => validarApi({ DATABASE_URL: url }));
});

test('Configuração: recusa variáveis de banco preexistentes sem revelar valores', () => {
    assert.equal(textoApiExistente(Buffer.from('JWT_SECRET=exemplo\r\nPORT=3000\r\n')), 'JWT_SECRET=exemplo\r\nPORT=3000\r\n');
    for (const chave of ['DATABASE_URL', 'DATABASE_MODE', 'SHADOW_DATABASE_URL']) {
        assert.throws(() => textoApiExistente(Buffer.from(`JWT_SECRET=exemplo\nexport ${chave}=nao-exibir\n`)),
            erro => !erro.message.includes('nao-exibir'));
    }
});

test('CLI: migração recusa destino inválido antes de carregar o Prisma CLI', async () => {
    // Mesmo dispatcher usado pelo main, sem possibilidade de usar dependências reais.
    let conexoes = 0, execucoes = 0;
    const dependencias = {
        conectar: async () => { conexoes++; throw new Error('conexao_nao_autorizada_no_teste'); },
        executar: () => { execucoes++; throw new Error('CLI_nao_autorizado_no_teste'); }
    };
    for (const env of [
        { DATABASE_URL: api, SHADOW_DATABASE_URL: shadow },
        { DATABASE_URL: principal, SHADOW_DATABASE_URL: principal },
        { DATABASE_URL: principal.replace(':3307', ':3306'), SHADOW_DATABASE_URL: shadow }, {}
    ]) {
        await assert.rejects(executarComandoLocal('migrate', env, dependencias),
            erro => /Destino MySQL/.test(erro.message) && !erro.message.includes('mysql://'));
    }
    assert.equal(conexoes, 0);
    assert.equal(execucoes, 0);
});

test('CLI: dispatcher usa os executores injetados e recusa falha de preflight antes do CLI', async () => {
    const eventos = [];
    const env = { DATABASE_URL: principal, SHADOW_DATABASE_URL: shadow };
    await assert.rejects(executarComandoLocal('migrate', env, {
        conectar: async () => { eventos.push('preflight'); throw new Error('preflight_simulado'); },
        executar: () => { eventos.push('CLI'); }
    }), /preflight_simulado/);
    assert.deepEqual(eventos, ['preflight']);
    eventos.length = 0;
    await executarComandoLocal('validate', env, {
        conectar: async () => { throw new Error('validate_nao_deve_conectar'); },
        executar: args => { eventos.push(args[0]); }
    });
    assert.deepEqual(eventos, ['validate']);
});

test('Memória: URLs de banco herdadas não importam o Prisma nem abrem conexão', () => {
    const resultado = spawnSync(process.execPath, ['-e',
        'const assert=require("node:assert/strict");const db=require("./src/db/client");assert.equal(db.prisma,null);assert.equal(db.usandoMySQL,false);assert.equal(Object.keys(require.cache).some(p=>p.includes("@prisma")),false);'], {
        cwd: require('node:path').resolve(__dirname, '..'), encoding: 'utf8',
        env: { ...process.env, DATABASE_MODE: 'memory', DATABASE_URL: 'invalida', SHADOW_DATABASE_URL: 'invalida' }
    });
    assert.equal(resultado.status, 0);
});

test('API: bloqueia taro_migrate antes de importar Prisma', () => {
    const resultado = spawnSync(process.execPath, ['-e',
        'const assert=require("node:assert/strict");assert.throws(()=>require("./src/db/client"),/Destino MySQL/);assert.equal(Object.keys(require.cache).some(p=>p.includes("@prisma")),false);'], {
        cwd: require('node:path').resolve(__dirname, '..'), encoding: 'utf8',
        env: { ...process.env, DATABASE_MODE: 'mysql', DATABASE_URL: principal, SHADOW_DATABASE_URL: '' }
    });
    assert.equal(resultado.status, 0);
});

test('Shadow: diferencia acesso negado de senha incorreta ou servidor indisponível', async () => {
    let erro, desconexoes = 0;
    class ClienteOffline {
        async $queryRaw() { if (erro) throw erro; return [{ ok: 1 }]; }
        async $disconnect() { desconexoes++; }
    }
    for (erro of [{ errorCode: 'P1010' }, { code: 'P2010', meta: { code: '1044' } },
        { name: 'PrismaClientInitializationError', message: '\nUser was denied access on the database `taromediunico_shadow`' }]) {
        assert.equal(await verificarApiSemShadow('offline', ClienteOffline), true);
    }
    for (erro of [{ errorCode: 'P1000' }, { errorCode: 'P1001' },
        { name: 'PrismaClientInitializationError', message: 'User was denied access on the database `outro_banco`' }, null]) {
        await assert.rejects(() => verificarApiSemShadow('offline', ClienteOffline));
    }
    assert.equal(desconexoes, 7);
});

test('Regressão: referências expansíveis cruas são recusadas em ambas as URLs', () => {
    for (const referencia of ['${VARIAVEL}', '${}', '$VARIAVEL']) {
        const insegura = principal.replace('senha-ficticia-apenas-offline', 'prefixo' + referencia);
        const shadowInseguro = shadow.replace('senha-ficticia-apenas-offline', 'prefixo' + referencia);
        assert.throws(() => validarMigracao({ DATABASE_URL: insegura, SHADOW_DATABASE_URL: shadow }));
        assert.throws(() => validarMigracao({ DATABASE_URL: principal, SHADOW_DATABASE_URL: shadowInseguro }));
        assert.throws(() => validarApi({ DATABASE_URL: api.replace('senha-ficticia-apenas-offline', referencia) }));
    }
});

test('Regressão: URLs malformadas e serializações ambíguas são recusadas', () => {
    for (const url of ['nao-e-url', 'mysql://[', principal.replace(':3307', ':03307'),
        principal.replace('mysql:', 'MYSQL:'), principal.replace('/taromediunico_dev', '/./taromediunico_dev'),
        principal.replace('taro_migrate:', '%74aro_migrate:'), principal.replace('senha-ficticia-apenas-offline', ''),
        principal.replace('senha-ficticia-apenas-offline', '%ZZ'),
        principal.replace('senha-ficticia-apenas-offline', 'senha:sem-codificacao'),
        principal.replace('senha-ficticia-apenas-offline', 'senha@sem-codificacao')]) {
        assert.throws(() => validarMigracao({ DATABASE_URL: url, SHADOW_DATABASE_URL: shadow }));
    }
});

test('Regressão: executor não inicia Prisma quando qualquer destino é inválido', () => {
    let iniciados = 0;
    const iniciar = () => { iniciados++; throw new Error('processo_nao_deveria_iniciar'); };
    const matriz = [
        { DATABASE_URL: principal.replace('senha-ficticia-apenas-offline', '${REDIRECIONAR}'), SHADOW_DATABASE_URL: shadow },
        { DATABASE_URL: principal, SHADOW_DATABASE_URL: shadow.replace('senha-ficticia-apenas-offline', '${REDIRECIONAR}') },
        { DATABASE_URL: principal.replace('taro_migrate:', 'root:'), SHADOW_DATABASE_URL: shadow },
        { DATABASE_URL: api, SHADOW_DATABASE_URL: shadow },
        { DATABASE_URL: principal, SHADOW_DATABASE_URL: principal },
        { DATABASE_URL: principal.replace(':3307', ':3306'), SHADOW_DATABASE_URL: shadow },
        { DATABASE_URL: principal + '?socket=/tmp/mysql.sock', SHADOW_DATABASE_URL: shadow },
        { DATABASE_URL: principal.replace('127.0.0.1', '203.0.113.9'), SHADOW_DATABASE_URL: shadow },
        {}, { DATABASE_URL: principal }
    ];
    for (const env of matriz) assert.throws(() => executarCli(['validate'], {
        ...env, REDIRECIONAR: '@203.0.113.9:3307/banco_inesperado?resto='
    }, iniciar), erro => !erro.message.includes('mysql://'));
    assert.equal(iniciados, 0);
});

test('Regressão: executor revalida o ambiente que sofreu alteração após a primeira validação', () => {
    const env = { DATABASE_URL: principal, SHADOW_DATABASE_URL: shadow };
    validarMigracao(env);
    env.SHADOW_DATABASE_URL = shadow.replace('senha-ficticia-apenas-offline', '${MUDAR_BANCO}');
    let iniciou = false;
    assert.throws(() => executarCli(['validate'], env, () => { iniciou = true; }));
    assert.equal(iniciou, false);
});

function comAmbientePrismaOffline(operacao) {
    const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'taro-prisma-env-'));
    try {
        fs.mkdirSync(path.join(pasta, 'prisma'));
        fs.writeFileSync(path.join(pasta, 'package.json'), JSON.stringify({ name: 'taro-prisma-offline', version: '0.0.0' }));
        fs.writeFileSync(path.join(pasta, 'prisma/schema.prisma'), [
            'datasource db {', ' provider = "mysql"', ' url = env("DATABASE_URL")',
            ' shadowDatabaseUrl = env("SHADOW_DATABASE_URL")', '}', 'model Exemplo {', ' id Int @id', '}'
        ].join('\n'));
        // Estes arquivos contêm somente marcadores fictícios, nunca a configuração local.
        fs.writeFileSync(path.join(pasta, '.env'),
            'DATABASE_URL="mysql://root:fake@203.0.113.9:3306/outro"\nTARO_ROOT_MARKER=root\n');
        fs.writeFileSync(path.join(pasta, 'prisma/.env'),
            'SHADOW_DATABASE_URL="mysql://root:fake@203.0.113.9:3306/outro"\nTARO_SCHEMA_MARKER=schema\n');
        const env = Object.fromEntries(['PATH', 'Path', 'SystemRoot', 'WINDIR', 'COMSPEC', 'PATHEXT', 'TEMP', 'TMP']
            .filter(k => process.env[k]).map(k => [k, process.env[k]]));
        Object.assign(env, {
            CHECKPOINT_DISABLE: '1', PRISMA_HIDE_UPDATE_MESSAGE: '1',
            TARO_OFFLINE_REPORT: path.join(pasta, 'observado.json'),
            TARO_DESTINOS_MODULE: require.resolve('../src/db/destinos')
        });
        operacao(pasta, env);
    } finally {
        // Exclusivamente o diretório criado por este teste, dentro do TEMP resolvido.
        const relativo = path.relative(path.resolve(os.tmpdir()), path.resolve(pasta));
        if (relativo.startsWith('..') || path.isAbsolute(relativo) || !/^taro-prisma-env-[^\\/]+$/.test(relativo)) {
            throw new Error('Diretorio de teste fora do destino autorizado.');
        }
        fs.rmSync(pasta, { recursive: true, force: true });
    }
}

test('Harness simulado: carregador reproduz a expansão perigosa e o guardião impede a execução', () => {
    const inseguro = {
        DATABASE_URL: principal.replace('senha-ficticia-apenas-offline', 'prefixo${REDIRECIONAR}'),
        SHADOW_DATABASE_URL: shadow,
        REDIRECIONAR: '@203.0.113.9:3307/banco_inesperado?resto='
    };
    // Demonstrar em memória o efeito da expansão crua, sem iniciar o CLI.
    const alterado = simularCarregamento(inseguro);
    assert.notEqual(new URL(alterado.DATABASE_URL).hostname, '127.0.0.1');
    assert.notEqual(new URL(alterado.DATABASE_URL).pathname, '/taromediunico_dev');
    assert.throws(() => validarMigracao(alterado));
    let iniciados = 0;
    assert.throws(() => executarCli(['validate'], inseguro, () => { iniciados++; }));
    assert.equal(iniciados, 0);

    const protegido = {
        ...inseguro, DATABASE_URL: criarUrl('taro_migrate', 'taromediunico_dev', 'prefixo${REDIRECIONAR}')
    };
    executarCli(['validate'], protegido, (_node, _args, opcoes) => {
        iniciados++;
        assert.equal(Object.isFrozen(opcoes.env), true);
        const carregado = simularCarregamento(opcoes.env, 'MARCADOR_RAIZ=root', 'MARCADOR_SCHEMA=schema');
        assert.equal(carregado.DATABASE_URL, opcoes.env.DATABASE_URL);
        assert.equal(carregado.SHADOW_DATABASE_URL, opcoes.env.SHADOW_DATABASE_URL);
        assert.equal(carregado.MARCADOR_RAIZ, 'root');
        assert.equal(carregado.MARCADOR_SCHEMA, 'schema');
        validarMigracao(carregado);
        return { status: 0, stdout: '', stderr: '' };
    });
    assert.equal(iniciados, 1); // Somente executor simulado, nunca Prisma CLI.
});

test('Prisma 6 real: ambiente protegido permanece idêntico após carregar .env da raiz e do schema', () => {
    comAmbientePrismaOffline((pasta, env) => {
        const senha = 'Ficticia-@:#/%$${REDIRECIONAR}\\"\'!()*+ espaço漢字';
        Object.assign(env, {
            DATABASE_URL: criarUrl('taro_migrate', 'taromediunico_dev', senha),
            SHADOW_DATABASE_URL: criarUrl('taro_migrate', 'taromediunico_shadow', senha),
            REDIRECIONAR: '@203.0.113.9:3307/banco_inesperado?resto=', TARO_OFFLINE_MODE: 'safe'
        });
        env.TARO_EXPECTED_MAIN = env.DATABASE_URL;
        env.TARO_EXPECTED_SHADOW = env.SHADOW_DATABASE_URL;
        executarCli(['validate', '--schema', path.join(pasta, 'prisma/schema.prisma')], env, (node, args, opcoes) => {
            assert.equal(Object.isFrozen(opcoes.env), true);
            return spawnSync(node, ['--require', require.resolve('./fixtures/prisma-env-observer.cjs'), ...args],
                { ...opcoes, cwd: pasta });
        });
        const observado = JSON.parse(fs.readFileSync(env.TARO_OFFLINE_REPORT, 'utf8'));
        assert.equal(observado.version, '6.19.3');
        assert.equal(observado.loaderExecuted, true);
        assert.equal(observado.urlsUnchanged, true);
        assert.equal(observado.rootEnvLoaded, true);
        assert.equal(observado.schemaEnvLoaded, true);
        assert.equal(observado.networkAttempts, 0);
    });
});
