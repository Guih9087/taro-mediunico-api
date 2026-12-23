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
const { criarLimpezaFake } = require('./fixtures/limpeza-dev-fake.cjs');
test('Integracao segura: relacao externa impede qualquer DELETE', async () => {
    const f=criarLimpezaFake({novas:false});f.alterar(e=>{e.consulta[0].idTarologo=999;});
    await assert.rejects(limparProprios(f.db,f.emails,f.prefixo),/RELACAO_EXTERNA/);assert.deepEqual(f.controle.deletes,[]);
});
test('Integracao segura: registro sem marca da execucao impede qualquer DELETE', async () => {
    const f=criarLimpezaFake({novas:false});f.alterar(e=>{e.usuario[0].nome='Pessoa preexistente';});
    await assert.rejects(limparProprios(f.db,f.emails,f.prefixo),/IDENTIDADE_DE_TESTE/);assert.deepEqual(f.controle.deletes,[]);
});
test('Integracao segura: limpeza segue FKs e preserva registro preexistente nas sete tabelas', async () => {
    const f=criarLimpezaFake({novas:false});assert.equal(await limparProprios(f.db,f.emails,f.prefixo),2);
    assert.deepEqual(f.controle.deletes,['operacaoIdempotente','movimentoCarteira','consulta','perfilTarologo','usuario']);
    assert.equal(f.ler().usuario.length,1);assert.equal(f.ler().usuario[0].id,99);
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
    const f=criarLimpezaFake({novas:false}),antes=f.ler();f.controle.falharEm='movimentoCarteira';
    await assert.rejects(limparProprios(f.db,f.emails,f.prefixo),/FALHA_DELETE/);assert.deepEqual(f.ler(),antes);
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
