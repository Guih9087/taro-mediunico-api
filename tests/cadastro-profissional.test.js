'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { habilitado, revisor, editavel } = require('../src/services/cadastro/fluxo');
const { amostra, validarImagem, limite } = require('../src/services/cadastro/arquivos');
const { documentos, hash } = require('../src/services/cadastro/termos');
const { politica } = require('../src/services/cadastro/retencao');

test('Documentação requer desenvolvimento local, MySQL, ativação explícita e revisor designado', () => {
    const env = { NODE_ENV:'development', DATABASE_MODE:'mysql', HOST:'127.0.0.1', CADASTRO_SINTETICO:'true', CADASTRO_REVISORES:'5, 19' };
    assert.ok(habilitado(env));
    for (const patch of [{ HOST:'0.0.0.0' }, { NODE_ENV:'production' }, { DATABASE_MODE:'memory' }, { CADASTRO_SINTETICO:'' }])
        assert.equal(habilitado({ ...env, ...patch }), false);
    assert.doesNotThrow(() => revisor({ tipo:'ADMIN', id:19 }, env));
    for (const ator of [{ tipo:'ADMIN', id:1 },{ tipo:'TAROLOGO', id:5 }])
        assert.throws(() => revisor(ator, env), { status:403 });
    assert.throws(() => editavel({ usuario:{ email:'real@example.org' } }), { status:403 });
});

test('Termos e aviso têm versões derivadas do texto e prazos inválidos são rejeitados', () => {
    const anterior = documentos(politica({}));
    const novo = documentos(politica({ CADASTRO_APROVADO_IDENTIDADE_DIAS:'9' }));
    for (const t of [anterior.termos, anterior.aviso, novo.aviso]) {
        assert.ok(Object.isFrozen(t));
        assert.equal(t.sha256,hash(t.conteudo));
    }
    assert.equal(novo.termos.versao, anterior.termos.versao);
    assert.notEqual(novo.aviso.versao, anterior.aviso.versao);
    assert.notEqual(novo.versao, anterior.versao);
    for (const v of ['-1','0','1.2','muitos']) assert.throws(() => politica({CADASTRO_RECUSADO_COMPROVANTE_DIAS:v}));
});

test('Somente imagens de teste íntegras são aceitas para a finalidade correta', () => {
    const selfie = amostra('selfie',1);
    assert.equal(validarImagem('selfie',selfie).hash,hash(selfie));
    for (const bytes of [selfie.subarray(0,22),Buffer.concat([selfie,Buffer.from('extra')]),amostra('foto',1)])
        assert.throws(() => validarImagem('selfie',bytes), { status:422 });
    assert.throws(() => validarImagem('documento',Buffer.alloc(limite+1)), { status:413 });
});
