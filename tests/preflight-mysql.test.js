'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { criarUrl } = require('../src/db/destinos');
const { inspecionar, executarEntrada } = require('../scripts/preflight-mysql');
const segredo = 'SOMENTE-FIXTURE-@%$${NAO_EXPANDIR}-漢字';
const env = () => ({ DATABASE_URL: criarUrl('taro_migrate', 'taromediunico_dev', segredo),
    SHADOW_DATABASE_URL: criarUrl('taro_migrate', 'taromediunico_shadow', segredo) });
const nomes = ['taromediunico_dev', 'taromediunico_shadow'];
const perms = ['ALTER, CREATE, DELETE, DROP, INDEX, INSERT, REFERENCES, SELECT, UPDATE', 'ALTER, CREATE, DROP, INDEX, REFERENCES'];
function fake(opcoes = {}) {
    const controle = { criados: [], consultas: [], desconexoes: 0 };
    const criar = url => {
        const banco = new URL(url).pathname.slice(1);
        controle.criados.push(banco);
        let identidades = 0;
        return {
            async $queryRaw(strings, ...params) {
                assert.equal(params.length, 0, 'nenhum parametro ou SQL externo');
                const sql = strings.join(''); controle.consultas.push(sql);
                assert.match(sql.trim(), /^(SELECT|SHOW)\s/);
                assert.doesNotMatch(sql, /;|--|\/\*/);
                if (opcoes.erro) throw new Error(opcoes.erro);
                if (sql.includes('CURRENT_USER()')) {
                    identidades++;
                    return [{ versao: '8.4.13', edicao: 'MySQL Community Server - GPL', porta: 3307,
                        endereco: '127.0.0.1', conta: 'taro_migrate@127.0.0.1', origem: 'taro_migrate@localhost',
                        banco, roles: 'NONE', rolesObrigatorias: '', revogacoes: 0,
                        ...opcoes.identidade, ...(identidades === 2 ? opcoes.identidadeFinal : {}) }];
                }
                if (sql === 'SHOW GRANTS') return [
                    { grant: 'GRANT USAGE ON *.* TO `taro_migrate`@`127.0.0.1`' },
                    ...nomes.map((b, i) => ({ grant: 'GRANT ' + perms[i] + ' ON `' + b.replaceAll('_', '\\_') + '`.* TO `taro_migrate`@`127.0.0.1`' })),
                    ...(opcoes.grantExtra ? [{ grant: opcoes.grantExtra }] : [])
                ].filter((_row, i) => !opcoes.grantAusente || i !== 1);
                if (sql.startsWith('SHOW GLOBAL')) return [{ Variable_name: 'time_zone', Value: 'SYSTEM' }];
                if (sql.startsWith('SHOW SESSION')) return [{ Variable_name: 'time_zone', Value: '+00:00' }];
                if (sql.includes('information_schema.SCHEMATA')) return nomes.map(b => ({ banco: b, charset: 'utf8mb4', collation: 'utf8mb4_unicode_ci' }));
                if (sql.includes('information_schema.TABLES')) return opcoes.tabelas || [];
                if (sql.includes('FROM taromediunico_dev._prisma_migrations')) return [{ nome: 'inicial', passos: 1 }];
                if (/information_schema\.(TRIGGERS|ROUTINES|EVENTS)/.test(sql)) return [];
                assert.fail('Consulta fora do inventario previsto');
            },
            async $disconnect() { controle.desconexoes++; }
        };
    };
    return { controle, criar };
}

for (const [nome, alterar] of [
    ['host', e => { e.DATABASE_URL = e.DATABASE_URL.replace('127.0.0.1', '192.0.2.1'); }],
    ['porta', e => { e.DATABASE_URL = e.DATABASE_URL.replace(':3307', ':3306'); }],
    ['banco', e => { e.SHADOW_DATABASE_URL = e.SHADOW_DATABASE_URL.replace('taromediunico_shadow', 'outro'); }],
    ['usuario', e => { e.DATABASE_URL = e.DATABASE_URL.replace('taro_migrate:', 'root:'); }],
    ['shadow ausente', e => { delete e.SHADOW_DATABASE_URL; }],
    ['parametro socket', e => { e.DATABASE_URL += '?socket=outro'; }],
    ['referencia expansivel', e => { e.DATABASE_URL = e.DATABASE_URL.replace('SOMENTE', '${DESVIO}'); }]
]) {
    test('Preflight: rejeita ' + nome + ' antes de instanciar cliente', async () => {
        const f = fake(), e = env(); alterar(e);
        await assert.rejects(inspecionar(e, f.criar), /detalhes privados suprimidos/);
        assert.equal(f.controle.criados.length, 0);
    });
}

test('Preflight: usa somente consultas fixas de leitura e distingue global/sessao', async () => {
    const f = fake(); const r = await inspecionar(env(), f.criar);
    assert.deepEqual(f.controle.criados, nomes);
    assert.equal(f.controle.desconexoes, 2);
    assert.equal(f.controle.consultas.length, 20);
    assert.equal(r.conexoes[0].global.time_zone, 'SYSTEM');
    assert.equal(r.conexoes[0].sessao.time_zone, '+00:00');
    assert.equal(r.parecer, 'BLOQUEADO');
    assert.match(r.conexoes[0].visibilidade.rotinas, /NAO_VERIFICADA/);
    assert.match(r.conexoes[0].visibilidade.eventos, /NAO_VERIFICADA/);
    assert.ok(!JSON.stringify(r).includes(segredo));
    assert.ok(!JSON.stringify(r).includes('mysql://'));
});

for (const identidade of [{ conta: 'root@localhost' }, { porta: 3306 }, { endereco: '0.0.0.0' },
    { banco: 'producao' }, { origem: 'outro@localhost' }, { roles: '`administrador`@`%`' }, { versao: '8.0.0' }]) {
    test('Preflight: identidade divergente interrompe antes do inventario ' + JSON.stringify(identidade), async () => {
        const f = fake({ identidade });
        await assert.rejects(inspecionar(env(), f.criar));
        assert.equal(f.controle.consultas.length, 1);
        assert.equal(f.controle.desconexoes, 1);
        assert.equal(f.controle.criados.length, 1);
    });
}

test('Preflight: revalida identidade ao final e encerra conexao em falha', async () => {
    const f = fake({ identidadeFinal: { banco: 'outro' } });
    await assert.rejects(inspecionar(env(), f.criar));
    assert.equal(f.controle.desconexoes, 1);
    assert.equal(f.controle.criados.length, 1);
});

test('Preflight: privilegios globais extras bloqueiam sem imprimir SHOW GRANTS', async () => {
    const f = fake({ grantExtra: 'GRANT ALL PRIVILEGES ON *.* TO `taro_migrate`@`127.0.0.1`' });
    await assert.rejects(inspecionar(env(), f.criar));
    assert.equal(f.controle.consultas.length, 2);
    assert.equal(f.controle.desconexoes, 1);
});

test('Preflight: concessao ausente bloqueia e desconecta', async () => {
    const f = fake({ grantAusente: true });
    await assert.rejects(inspecionar(env(), f.criar));
    assert.equal(f.controle.desconexoes, 1);
});

test('Preflight: configuracoes ausentes nao recebem aprovacao implicita', async () => {
    const f = fake(); const r = await inspecionar(env(), f.criar);
    assert.ok(r.conexoes[0].configuracoesAvaliadas.faltantes.includes('global.foreign_key_checks'));
    assert.ok(r.conexoes[0].configuracoesAvaliadas.problemas.length > 0);
    assert.match(r.conexoes[0].configuracoesAvaliadas.checkConstraintChecks, /NAO_EXPOSTA/);
});

test('Preflight: falha na criacao do cliente nao expoe parametros de conexao', async () => {
    await assert.rejects(inspecionar(env(), () => { throw new Error(env().DATABASE_URL); }), err =>
        !err.stack.includes('mysql://') && !err.stack.includes(segredo));
});

test('Preflight: erros do driver com credenciais sao substituidos e desconectam', async () => {
    const f = fake({ erro: segredo + env().DATABASE_URL });
    await assert.rejects(inspecionar(env(), f.criar), err =>
        err.message === 'Preflight interrompido; detalhes privados suprimidos.' && !err.stack.includes(segredo));
    assert.equal(f.controle.desconexoes, 1);
});

test('Preflight: historico somente no principal e sem logs, checksum ou dados pessoais', async () => {
    const f = fake({ tabelas: [{ banco: nomes[0], nome: '_prisma_migrations', tipo: 'BASE TABLE', engine: 'InnoDB' }] });
    const r = await inspecionar(env(), f.criar);
    assert.equal(r.conexoes[0].historico[0].nome, 'inicial');
    assert.equal(f.controle.criados.length, 1, 'objetos inesperados impedem outra conexao');
    const consulta = f.controle.consultas.find(q => q.includes('FROM taromediunico_dev._prisma_migrations'));
    assert.doesNotMatch(consulta, /logs|checksum|SELECT \*/i);
    assert.match(r.motivo, /Objetos inesperados/);
});

test('Preflight: entrada aceita somente senha em memoria, sem URLs ou comandos externos', async () => {
    const entrada = { senha: segredo }, f = fake();
    await executarEntrada(entrada, f.criar);
    assert.equal(entrada.senha, null);
    for (const invalida of [{}, { senha: '' }, { senha: segredo, sql: 'DELETE FROM Usuario' }, { senha: segredo, usuario: 'root' }]) {
        const outra = fake(); await assert.rejects(executarEntrada(invalida, outra.criar));
        assert.equal(outra.controle.criados.length, 0);
    }
});

test('Preflight: CLI sanitiza entrada invalida sem conectar e sem expor senha', () => {
    const resultado = spawnSync(process.execPath, [path.resolve(__dirname, '../scripts/preflight-mysql.js')], {
        encoding: 'utf8', input: JSON.stringify({ senha: segredo + '\u0000' }),
        env: Object.fromEntries(['PATH','Path','SystemRoot','WINDIR','TEMP','TMP'].filter(k => process.env[k]).map(k => [k, process.env[k]]))
    });
    assert.equal(resultado.status, 1);
    assert.equal(resultado.stdout, '');
    assert.equal(resultado.stderr.trim(), 'Preflight interrompido; detalhes privados suprimidos.');
    assert.ok(!resultado.stderr.includes(segredo));
});

test('Preflight: modulo nao importa APIs de persistencia e iniciador usa entrada protegida', () => {
    const modulo = fs.readFileSync(path.resolve(__dirname, '../scripts/preflight-mysql.js'), 'utf8');
    assert.doesNotMatch(modulo, /require\(['"](?:node:)?fs['"]\)|writeFile|appendFile|\$executeRaw|\$queryRawUnsafe|dotenv/);
    const ps = fs.readFileSync(path.resolve(__dirname, '../scripts/Preflight-MySQL.ps1'), 'utf8');
    assert.match(ps, /Read-Host[^\n]+-AsSecureString/);
    assert.match(ps, /IsInputRedirected/);
    assert.match(ps, /EnvironmentVariables\.Clear\(\)/);
    assert.match(ps, /RedirectStandardInput = \$true/);
    assert.match(ps, /ZeroFreeBSTR/);
    assert.match(ps, /\[Array\]::Clear/);
    assert.doesNotMatch(ps, /Set-Content|Out-File|WriteAll|Set-Acl|SetAccessControl|-EncodedCommand/);
});
