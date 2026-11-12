'use strict';
process.env.DATABASE_MODE = 'memory'; process.env.NODE_ENV = 'test';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const payload = { idTarologo: 2, dataHora: '2090-12-20T13:00:00.000Z', duracaoMinutos: 30 };
const armazenamento = () => {
    const dados = new Map();
    return { getItem: k => dados.get(k) || null, setItem: (k,v) => dados.set(k,v), removeItem: k => dados.delete(k), dados };
};
test('Agendamento visual: cliques simultâneos enviam uma vez, com chave e payload estáveis', async () => {
    const { criarOperacoes } = await import('../public/js/celestial/agendamento-operacao.mjs');
    let chamadas = 0, concluir;
    const o = criarOperacoes({ storage: armazenamento(), gerarChave: () => 'operacao-estavel', enviar: async (p,k) => {
        chamadas++; assert.deepEqual(p, payload); assert.equal(k, 'operacao-estavel');
        return new Promise(r => { concluir = r; });
    } });
    o.preparar(1, payload); const a = o.executar(1), b = o.executar(1);
    await new Promise(r => setImmediate(r)); assert.equal(chamadas, 1);
    concluir({ consulta: { id: 7 }, saldoRestante: 10 });
    assert.deepEqual(await a, await b); assert.equal(o.ler(1).estado, 'CONCLUIDA');
    await o.executar(1); assert.equal(chamadas, 1);
    assert.throws(() => o.preparar(1, payload)); o.nova(1); assert.equal(o.ler(1), null);
});
test('Agendamento visual: perda de resposta e reload conservam a operação; outro cliente não a vê', async () => {
    const { criarOperacoes } = await import('../public/js/celestial/agendamento-operacao.mjs');
    const storage = armazenamento(); let primeiro = true, geradas = 0;
    const enviar = async (p,k) => {
        assert.deepEqual(p, payload); assert.equal(k, 'chave-persistida');
        if (primeiro) { primeiro = false; throw Object.assign(new Error('rede'), { status: 0 }); }
        return { consulta: { id: 17 } };
    };
    const a = criarOperacoes({ storage, gerarChave: () => { geradas++; return 'chave-persistida'; }, enviar });
    a.preparar(1, payload); await assert.rejects(a.executar(1));
    assert.throws(() => a.nova(1)); assert.throws(() => a.preparar(1, { ...payload, duracaoMinutos: 40 }));
    const b = criarOperacoes({ storage, gerarChave: () => { throw new Error('Não gerar outra chave'); }, enviar });
    assert.equal(b.ler(2), null); assert.equal(b.ler(1).estado, 'PENDENTE');
    assert.equal((await b.executar(1)).consulta.id, 17); assert.equal(geradas, 1);
    const c = criarOperacoes({ storage }); assert.equal(c.ler(1).consultaId, 17);
});
for (const status of [0, 401, 409, 429, 500, 503]) test('Agendamento visual: confirmação incerta conserva chave sem retry automático, status ' + status, async () => {
    const { criarOperacoes } = await import('../public/js/celestial/agendamento-operacao.mjs'); let chamadas = 0;
    const o = criarOperacoes({ gerarChave: () => 'incerta', enviar: async () => { chamadas++; throw Object.assign(new Error('falha'), { status }); } });
    o.preparar(1, payload); await assert.rejects(o.executar(1));
    assert.equal(o.ler(1).chave, 'incerta'); assert.equal(chamadas, 1);
});
test('Agendamento visual: rejeição definitiva libera edição; conflito incerto não é confundido com horário ocupado', async () => {
    const { criarOperacoes } = await import('../public/js/celestial/agendamento-operacao.mjs');
    for (const erro of [{ status: 400 }, { status: 403 }, { status: 404 }, { status: 422 }, { status: 409, codigo: 'HORARIO_INDISPONIVEL' }]) {
        const o = criarOperacoes({ gerarChave: () => 'rejeitada', enviar: async () => { throw erro; } });
        o.preparar(1, payload); await assert.rejects(o.executar(1)); assert.equal(o.ler(1), null);
    }
});
test('Agendamento visual: storage restrito mantém recuperação em memória e conteúdo inválido falha fechado', async () => {
    const { criarOperacoes } = await import('../public/js/celestial/agendamento-operacao.mjs');
    const o = criarOperacoes({ storage: { setItem() { throw new Error('restrito'); } }, gerarChave: () => 'em-memoria' });
    o.preparar(1, payload); assert.equal(o.persistente, false); assert.equal(o.ler(1).chave, 'em-memoria');
    assert.throws(() => criarOperacoes({ storage: { getItem: () => '{' } }).ler(1));
    assert.throws(() => criarOperacoes({ storage: { getItem: () => JSON.stringify({ usuarioId: 2, payload }) } }).ler(1));
    assert.throws(() => o.preparar(0, payload));
    const antigo = JSON.stringify({ usuarioId: 1, payload, chave: 'concluida-antiga', estado: 'CONCLUIDA', consultaId: 7 });
    const restrito = criarOperacoes({ storage: { getItem: () => antigo, removeItem() { throw new Error('restrito'); }, setItem() { throw new Error('restrito'); } }, gerarChave: () => 'nova-em-memoria' });
    restrito.nova(1); assert.equal(restrito.ler(1), null);
    assert.equal(restrito.preparar(1, payload).chave, 'nova-em-memoria');
});
test('Agendamento visual: fuso local é convertido em instante, calendário inválido recusado, estimativa segue tarifa × minutos', async () => {
    const { horarioISO, estimativa } = await import('../public/js/celestial/agendamento-operacao.mjs');
    const iso = horarioISO('2090-06-20T10:30', 0), local = new Date(iso);
    assert.equal(local.getHours(), 10); assert.equal(local.getMinutes(), 30); assert.match(iso, /Z$/);
    assert.throws(() => horarioISO('2090-02-30T10:00', 0)); assert.throws(() => horarioISO('2000-01-01T00:00'));
    assert.equal(estimativa(.29, 10), 2.9); assert.equal(estimativa(3, 240), 720);
    assert.equal(estimativa(3, 9), null); assert.equal(estimativa(3, 10.5), null); assert.equal(estimativa(0, 10), null);
});
test('Consultas visuais: ações seguem papel, estado e horário; agendamento é exclusivo do cliente', async () => {
    const { acoesConsulta } = await import('../public/js/celestial/consultas.mjs');
    const { acesso } = await import('../public/js/celestial/session.mjs');
    const c = { status: 'AGENDADO', dataHora: '2090-01-01T00:00:00Z' };
    assert.deepEqual(acoesConsulta(c, 'CLIENTE').map(a => a.status), ['CANCELADO']);
    assert.equal(acoesConsulta(c, 'TAROLOGO', 0)[1].desabilitada, true);
    assert.equal(acoesConsulta(c, 'TAROLOGO', new Date('2091-01-01').getTime())[1].desabilitada, false);
    assert.deepEqual(acoesConsulta({ status: 'EM_ANDAMENTO' }, 'TAROLOGO').map(a => a.status), ['FINALIZADO']);
    for (const tipo of ['CLIENTE', 'TAROLOGO', 'ADMIN']) assert.deepEqual(acoesConsulta({ status: 'FINALIZADO' }, tipo), []);
    assert.equal(acesso('/agendar/2', null), '/entrar'); assert.equal(acesso('/agendar/2', { tipo: 'TAROLOGO' }), '/tarologo');
    assert.equal(acesso('/agendar/2', { tipo: 'ADMIN' }), '/admin'); assert.equal(acesso('/agendar/2', { tipo: 'CLIENTE' }), '/agendar/2');
});
test('API visual: envia Idempotency-Key validada e 401 tardio não encerra sessão de outro usuário', async t => {
    const { requisitar } = await import('../public/js/celestial/api.mjs');
    const { sessao } = await import('../public/js/celestial/session.mjs');
    const token = id => jwt.sign({ id, exp: Math.floor(Date.now()/1000)+3600 }, 'ficticio');
    const a = token(1), b = token(2); let responder, chamadas = 0;
    sessao.salvar({ token: a, usuario: { id: 1, tipo: 'CLIENTE' } });
    t.after(() => sessao.limpar());
    t.mock.method(globalThis, 'fetch', async (_url, opcoes) => {
        chamadas++; assert.equal(opcoes.headers['Idempotency-Key'], 'visual-estavel');
        return new Promise(r => { responder = r; });
    });
    const pedido = requisitar('/consultas', { method: 'POST', body: payload, auth: true, idempotencyKey: 'visual-estavel' });
    sessao.salvar({ token: b, usuario: { id: 2, tipo: 'CLIENTE' } });
    responder(new Response('{}', { status: 401 })); await assert.rejects(pedido); assert.equal(sessao.ler().usuario.id, 2);
    await assert.rejects(requisitar('/consultas', { idempotencyKey: 'chave inválida' })); assert.equal(chamadas, 1);
});
