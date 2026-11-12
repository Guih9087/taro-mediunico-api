'use strict';
process.env.DATABASE_MODE = 'memory';
process.env.NODE_ENV = 'test';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { criarUrl } = require('../src/db/destinos');
const { configuracaoTeste, validarLimpeza, identidade, limparProprios } = require('../scripts/mysql-integration-safety');
const api = criarUrl('taro_dev', 'taromediunico_dev', 'FICTICIA-SOMENTE-TESTE');
test('Integracao segura: destino e papel da API sao fixos antes de importar o driver', () => {
    assert.equal(configuracaoTeste({ DATABASE_MODE: 'mysql', DATABASE_URL: api }).DATABASE_URL, api);
    for (const url of [api.replace(':3307', ':3306'), api.replace('127.0.0.1', 'localhost'), api.replace('taromediunico_dev', 'taromediunico_shadow'), api.replace('taro_dev:', 'root:')]) {
        assert.throws(() => configuracaoTeste({ DATABASE_MODE: 'mysql', DATABASE_URL: url }));
    }
    assert.throws(() => configuracaoTeste({ DATABASE_MODE: 'memory', DATABASE_URL: api }));
});
test('Integracao segura: limpeza aceita apenas taro_migrate no dev sem parametros', () => {
    const url = criarUrl('taro_migrate', 'taromediunico_dev', 'FICTICIA-SOMENTE-TESTE');
    assert.equal(validarLimpeza(url).database, 'taromediunico_dev');
    for (const outra of [api, url.replace('taromediunico_dev', 'taromediunico_shadow'), url + '?socket=x']) assert.throws(() => validarLimpeza(outra));
});
test('Integracao segura: identidade inesperada falha sem escrita', async () => {
    await assert.rejects(identidade({ $queryRaw: async () => [{ versao: '8.4.13', porta: 3307, host: '127.0.0.1', conta: 'root@localhost', banco: 'taromediunico_dev' }] }, 'taro_dev'));
});
test('Integracao segura: recusa escopo generico antes de iniciar limpeza', async () => {
    const db = { $transaction() { assert.fail('nao iniciar transacao'); } };
    await assert.rejects(limparProprios(db, ['pessoa@example.test'], 'e27'));
    await assert.rejects(limparProprios(db, ['pessoa@example.test'], 'e27-12345678-1234-1234-1234-123456789abc'));
});
test('Integracao segura: relacao externa impede qualquer DELETE', async () => {
    const prefixo = 'e27-12345678-1234-1234-1234-123456789abc';
    const tx = { usuario: { findMany: async () => [{ id: 1, email: prefixo + '-1@example.test', nome: prefixo }] },
        consulta: { findMany: async () => [{ id: 5, idCliente: 1, idTarologo: 999 }] } };
    await assert.rejects(limparProprios({ $transaction: fn => fn(tx) }, [prefixo + '-1@example.test'], prefixo), /RELACAO_EXTERNA/);
});

test('Integracao segura: registro sem marca da execucao impede qualquer DELETE', async () => {
    const prefixo = 'e27-12345678-1234-1234-1234-123456789abc';
    const tx = { usuario: { findMany: async () => [{ id: 1, email: prefixo + '-1@example.test', nome: 'Pessoa preexistente' }] } };
    await assert.rejects(limparProprios({ $transaction: fn => fn(tx) }, [prefixo + '-1@example.test'], prefixo), /IDENTIDADE_DE_TESTE/);
});

test('Integracao segura: limpeza segue FKs e restringe cada DELETE aos IDs reconhecidos', async () => {
    const prefixo = 'e27-12345678-1234-1234-1234-123456789abc', emails = [prefixo + '-1@example.test', prefixo + '-2@example.test'];
    const chamadas = [];
    const apagar = modelo => async args => { chamadas.push({ modelo, args }); return { count: modelo === 'usuario' ? 2 : 1 }; };
    const tx = {
        usuario: { findMany: async () => emails.map((email, i) => ({ id: i + 1, email, nome: prefixo })), deleteMany: apagar('usuario') },
        consulta: { findMany: async () => [{ id: 10, idCliente: 1, idTarologo: 2 }], deleteMany: apagar('consulta') },
        mensagem: { count: async () => 0 }, avaliacao: { count: async () => 0 },
        movimentoCarteira: { findMany: async () => [{ id: 20, idUsuario: 1, idConsulta: 10, chaveIdempotencia: 'consulta:10:debito' }], deleteMany: apagar('movimento') },
        operacaoIdempotente: { findMany: async () => [{ id: 30, idUsuario: 1, idConsulta: 10 }], deleteMany: apagar('operacao') },
        perfilTarologo: { deleteMany: apagar('perfil') }
    };
    assert.equal(await limparProprios({ $transaction: fn => fn(tx) }, emails, prefixo), 2);
    assert.deepEqual(chamadas.map(c => c.modelo), ['operacao','movimento','consulta','perfil','usuario']);
    assert.deepEqual(chamadas.at(-1).args.where, { id: { in: [1, 2] }, email: { in: emails } });
    assert.ok(chamadas.every(c => Object.keys(c.args.where).length > 0));
});

test('Modo com commit seleciona somente cinco cenarios e tenta limpeza mesmo com falhas', async () => {
    const { executarFluxos } = require('./mysql-real/fluxos.cjs');
    let rollbacks = 0, limpezas = 0, criacoes = 0;
    const db = { usuario: { count: async () => 0, findMany: async () => [],
        create: async () => { criacoes++; throw new Error('FALHA_SINTETICA'); } } };
    const r = await executarFluxos({ db, comCommit: true,
        api: () => assert.fail('nao houve fixture para HTTP'),
        emRollback: () => { rollbacks++; assert.fail('nao repetir cenarios aprovados'); },
        limpar: async () => { limpezas++; } });
    assert.equal(rollbacks, 0); assert.equal(criacoes, 5); assert.equal(limpezas, 1);
    assert.equal(r.resultados.length, 6); // Cinco cenarios e o resultado da limpeza.
});

test('Falha depois de DELETE propaga para a fronteira transacional, sem commit parcial', async () => {
    const prefixo = 'e27-12345678-1234-1234-1234-123456789abc';
    let pendentes = [], confirmados = [], rollback = false;
    const tx = {
        usuario: { findMany: async () => [{ id: 1, email: prefixo + '-1@example.test', nome: prefixo }] },
        consulta: { findMany: async () => [] }, mensagem: { count: async () => 0 }, avaliacao: { count: async () => 0 },
        movimentoCarteira: { findMany: async () => [], deleteMany: async () => { throw new Error('FALHA_DELETE'); } },
        operacaoIdempotente: { findMany: async () => [], deleteMany: async () => { pendentes.push('operacoes'); } }
    };
    const db = { $transaction: async fn => {
        try { const r = await fn(tx); confirmados = [...pendentes]; return r; }
        catch (e) { pendentes = []; rollback = true; throw e; }
    } };
    await assert.rejects(limparProprios(db, [prefixo + '-1@example.test'], prefixo), /FALHA_DELETE/);
    assert.equal(rollback, true); assert.deepEqual(confirmados, []); assert.deepEqual(pendentes, []);
});

test('Modo com commit sem autenticacao de limpeza bloqueia os cinco casos sem repetir rollback', async () => {
    const { executarFluxos } = require('./mysql-real/fluxos.cjs');
    const r = await executarFluxos({ db: { usuario: { findMany: async () => [] } },
        comCommit: false, somenteCommit: true,
        api: () => assert.fail('nao executar HTTP'), emRollback: () => assert.fail('nao repetir rollback'),
        limpar: () => assert.fail('nao autenticar nem limpar') });
    assert.equal(r.resultados.length, 5);
    assert.ok(r.resultados.every(t => t.resultado === 'BLOQUEADO'));
});
