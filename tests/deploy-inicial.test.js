'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { criarUrl } = require('../src/db/destinos');
const { aplicar, executarEntrada, deployProtegido } = require('../scripts/deploy-inicial');
const { estruturaEsperada, comparar, lerEstrutura } = require('../scripts/estrutura-inicial');
const sql = fs.readFileSync(path.resolve(__dirname, '../prisma/migrations/20261110000000_inicial/migration.sql'), 'utf8');
const esperado = estruturaEsperada(sql), checksum = 'a'.repeat(64);
const segredo = 'FIXTURE-NAO-REAL-@%$${NAO_EXPANDIR}';
const env = () => ({ DATABASE_URL: criarUrl('taro_migrate', 'taromediunico_dev', segredo),
    SHADOW_DATABASE_URL: criarUrl('taro_migrate', 'taromediunico_shadow', segredo) });
function estrutura() {
    return {
        tabelas: [...esperado.tabelas, '_prisma_migrations'].map(nome => ({ nome, engine: 'InnoDB', tipo: 'BASE TABLE', collation: 'utf8mb4_unicode_ci' })),
        colunas: esperado.colunas.map(c => ({ tabela: c.tabela, nome: c.nome, tipo: c.tipo,
            nulo: c.nulo ? 'YES' : 'NO', padrao: c.padrao, extra: c.auto ? 'auto_increment' : '', collation: c.collation })),
        indices: esperado.indices.flatMap(i => i.colunas.map((coluna, j) => ({ tabela: i.tabela, nome: i.nome,
            naoUnico: i.unico ? 0 : 1, ordem: j + 1, coluna, prefixo: null, metodo: 'BTREE', direcao: 'A' }))),
        fks: esperado.fks.map(f => ({ ...f, bancoReferencia: 'taromediunico_dev' })),
        checks: esperado.checks.map(c => ({ ...c, efetivo: 'YES', expressao: 'expressao_simulada' })),
        historico: [{ nome: '20261110000000_inicial', fim: new Date('2026-11-11T12:00:00Z'), revertida: null, passos: 1, checksum }]
    };
}
function dependencias(alteracoes = {}) {
    const eventos = [];
    return { eventos, dep: {
        conferir: () => { eventos.push('arquivos'); return { sql, esperado, checksum }; },
        preflight: async (_url, usuario, banco) => { assert.equal(usuario, 'taro_migrate'); eventos.push(banco); return { tables: [] }; },
        deploy: async () => { eventos.push('deploy'); return true; },
        ler: async () => { eventos.push('leitura'); return estrutura(); },
        ...alteracoes
    } };
}

test('Deploy inicial: contrato SQL offline independe do HEAD posterior ao checkpoint', () => {
    const r = { esperado: estruturaEsperada(sql) };
    assert.equal(r.esperado.tabelas.length, 7); assert.equal(r.esperado.colunas.length, 56);
    assert.equal(r.esperado.fks.length, 12); assert.equal(r.esperado.checks.length, 14);
    assert.equal(r.esperado.indices.length, 20);
    assert.equal(r.esperado.colunas.find(c => c.tabela === 'movimentocarteira' && c.nome === 'chaveidempotencia').collation, 'utf8mb4_0900_bin');
    assert.equal(r.esperado.colunas.find(c => c.tabela === 'operacaoidempotente' && c.nome === 'chavehash').collation, 'ascii_bin');
});

test('Deploy inicial: revalida arquivos, aplica uma vez e depois somente le', async () => {
    const { eventos, dep } = dependencias(); const r = await aplicar(env(), dep);
    assert.equal(r.resultado, 'APLICADA_E_VALIDADA');
    assert.equal(r.tentativasDeploy, 1);
    assert.deepEqual(eventos, ['arquivos','taromediunico_dev','taromediunico_shadow','arquivos','deploy','leitura']);
    assert.equal(r.validacao.checksEfetivos, 14);
});

test('Deploy inicial: destino invalido nao confere arquivos, conecta ou executa', async () => {
    const { eventos, dep } = dependencias(); const e = env(); e.DATABASE_URL = e.DATABASE_URL.replace(':3307', ':3306');
    assert.equal((await aplicar(e, dep)).tentativasDeploy, 0);
    assert.deepEqual(eventos, []);
});

test('Deploy inicial: tabelas existentes interrompem antes de qualquer deploy', async () => {
    let chamadas = 0;
    const { dep } = dependencias({ preflight: async () => ({ tables: [{ tabela: 'inesperada' }] }),
        deploy: () => { chamadas++; throw new Error(); } });
    assert.equal((await aplicar(env(), dep)).resultado, 'INTERROMPIDO_ANTES_DO_DEPLOY');
    assert.equal(chamadas, 0);
});

test('Deploy inicial: divergencia local ou falha de identidade nao executa', async () => {
    for (const etapa of ['conferir', 'preflight']) {
        const { eventos, dep } = dependencias({ [etapa]: () => { throw new Error(segredo); } });
        const r = await aplicar(env(), dep);
        assert.equal(r.tentativasDeploy, 0); assert.ok(!eventos.includes('deploy'));
        assert.ok(!JSON.stringify(r).includes(segredo));
    }
});

for (const modo of ['false', 'excecao']) {
    test('Deploy inicial: falha ' + modo + ' inventaria estado parcial sem repetir', async () => {
        let tentativas = 0;
        const { dep } = dependencias({ deploy: () => { tentativas++; if (modo === 'excecao') throw new Error(segredo); return false; },
            ler: async () => ({ tabelas: [], colunas: [], indices: [], fks: [], checks: [], historico: [] }) });
        const r = await aplicar(env(), dep);
        assert.equal(tentativas, 1); assert.equal(r.tentativasDeploy, 1);
        assert.equal(r.resultado, 'FALHA_OU_DIVERGENCIA');
        assert.deepEqual(r.estrutura.tabelas, []);
        assert.ok(!JSON.stringify(r).includes(segredo));
    });
}

test('Deploy inicial: falha de leitura apos tentativa deixa resultado nao confirmado', async () => {
    const { dep } = dependencias({ ler: () => { throw new Error(segredo); } });
    const r = await aplicar(env(), dep);
    assert.equal(r.resultado, 'RESULTADO_NAO_CONFIRMADO'); assert.equal(r.tentativasDeploy, 1);
    assert.ok(!JSON.stringify(r).includes(segredo));
});

for (const [nome, alterar] of [
    ['tabela extra', r => r.tabelas.push({ nome: 'extra', engine: 'InnoDB', tipo: 'BASE TABLE' })],
    ['engine', r => { r.tabelas[0].engine = 'MyISAM'; }],
    ['coluna ausente', r => r.colunas.pop()],
    ['tipo', r => { r.colunas[0].tipo = 'bigint'; }],
    ['default', r => { r.colunas[0].padrao = '5'; }],
    ['nulabilidade', r => { r.colunas[0].nulo = 'YES'; }],
    ['collation', r => { r.colunas.find(c => c.nome === 'chaveidempotencia').collation = 'utf8mb4_unicode_ci'; }],
    ['unicidade', r => { r.indices.find(i => i.nome.includes('chaveidempotencia')).naoUnico = 1; }],
    ['FK externa', r => { r.fks[0].bancoReferencia = 'outro'; }],
    ['FK com cascade', r => { r.fks[0].excluir = 'CASCADE'; }],
    ['CHECK nao enforced', r => { r.checks[0].efetivo = 'NO'; }],
    ['CHECK ausente', r => r.checks.pop()],
    ['historico pendente', r => { r.historico[0].fim = null; }],
    ['checksum diferente', r => { r.historico[0].checksum = 'outro'; }]
]) {
    test('Estrutura real simulada: detecta ' + nome, () => {
        const r = estrutura(); alterar(r); assert.equal(comparar(esperado, r, checksum).aprovada, false);
    });
}

test('Estrutura real simulada: aceita nomes de tabelas em minusculas de lower_case_table_names=1', () => {
    assert.equal(comparar(esperado, estrutura(), checksum).aprovada, true);
});

// Tipos independentes do gerador de expectativas, conforme o formato do catalogo real.
const enumsCatalogo = [
    ['usuario', 'tipo', "enum('CLIENTE','TAROLOGO','ADMIN')"],
    ['perfiltarologo', 'status', "enum('PENDENTE','APROVADO','BLOQUEADO')"],
    ['consulta', 'status', "enum('AGENDADO','EM_ANDAMENTO','FINALIZADO','CANCELADO')"],
    ['movimentocarteira', 'tipo', "enum('CREDITO_DEMO','DEBITO_CONSULTA','ESTORNO_CONSULTA','CREDITO_PAGAMENTO')"],
    ['operacaoidempotente', 'estado', "enum('PROCESSANDO','CONCLUIDA')"]
];
test('Regressao ENUM: aceita os cinco tipos do catalogo MySQL sem espacos entre valores', () => {
    const r = estrutura();
    for (const [tabela, nome, tipo] of enumsCatalogo) r.colunas.find(c => c.tabela === tabela && c.nome === nome).tipo = tipo;
    assert.equal(comparar(esperado, r, checksum).aprovada, true);
});

test('Regressao ENUM: ignora somente espacos de formatacao fora dos literais', () => {
    const r = estrutura();
    r.colunas.find(c => c.tabela === 'usuario' && c.nome === 'tipo').tipo = "ENUM( 'CLIENTE' ,\t'TAROLOGO' , 'ADMIN' )";
    assert.equal(comparar(esperado, r, checksum).aprovada, true);
});

for (const tipo of ["enum('cliente','TAROLOGO','ADMIN')", "enum('CLIENTE ','TAROLOGO','ADMIN')",
    "enum('TAROLOGO','CLIENTE','ADMIN')", "enum('CLIENTE','TAROLOGO')", "enum('CLIENTE','TAROLOGO','ADMIN','OUTRO')"]) {
    test('Regressao ENUM: detecta alteracao real de valores ou ordem: ' + tipo, () => {
        const r = estrutura();
        r.colunas.find(c => c.tabela === 'usuario' && c.nome === 'tipo').tipo = tipo;
        assert.equal(comparar(esperado, r, checksum).aprovada, false);
    });
}

test('Leitor estrutural: consultas fixas e somente leitura do principal', async () => {
    let consultas = 0;
    const r = await lerEstrutura({ async $queryRaw(strings, ...params) {
        const q = strings.join(''); consultas++;
        assert.equal(params.length, 0); assert.match(q.trim(), /^SELECT\s/);
        assert.ok(q.includes('taromediunico_dev')); assert.ok(!q.includes('taromediunico_shadow'));
        assert.doesNotMatch(q, /;|\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE)\b/i);
        return [];
    } });
    assert.equal(consultas, 5); assert.deepEqual(r.historico, []);
});

test('Executor protegido: comando unico, URLs apenas no ambiente filho e hooks desativados', () => {
    let chamadas = 0;
    assert.equal(deployProtegido(env(), (_cmd, args, opcoes) => {
        chamadas++; assert.deepEqual(args, ['/d','/s','/c','npm.cmd run db:deploy']);
        assert.ok(!args.join(' ').includes(segredo));
        assert.equal(opcoes.env.npm_config_ignore_scripts, 'true');
        assert.equal(opcoes.env.DATABASE_URL, env().DATABASE_URL);
        assert.equal(opcoes.env.NODE_OPTIONS, undefined);
        return { status: 0 };
    }), true);
    assert.equal(chamadas, 1);
});

test('Entrada protegida: nao aceita SQL, banco, usuario ou comando fornecido externamente', async () => {
    const entrada = { senha: segredo }, { dep } = dependencias();
    assert.equal((await executarEntrada(entrada, dep)).tentativasDeploy, 1);
    assert.equal(entrada.senha, null);
    for (const chave of ['sql', 'usuario', 'banco', 'comando']) {
        await assert.rejects(executarEntrada({ senha: segredo, [chave]: 'inesperado' }, dep));
    }
});
