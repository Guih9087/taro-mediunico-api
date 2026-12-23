'use strict';
process.env.NODE_ENV = 'test'; process.env.DATABASE_MODE = 'memory'; process.env.DEMO_MODE = 'true';
process.env.HOST = '127.0.0.1'; process.env.MESA_ASTRAL_DEV = 'true';
process.env.JWT_SECRET = 'FICTICIO_MESA_ASTRAL_REALTIME_1234567890';
process.env.DEMO_ADMIN_EMAIL = 'admin.mesa@example.test'; process.env.DEMO_ADMIN_PASSWORD = 'Ficticio-admin-mesa';
const { test } = require('node:test'), assert = require('node:assert/strict'), { randomUUID } = require('node:crypto');
const { conectarSocket } = require('./fixtures/socket-realtime.cjs');
const pausa = () => new Promise(r => setTimeout(r, 110));

test('Mesa Socket.IO real: isolamento, permissões, cartas ocultas, ordem, repetição, reconexão e encerramento', async t => {
    const { server, io } = require('../server'), { consultas } = require('../src/controllers/consultas.controller');
    consultas.push({ id: 7, idCliente: 1, idTarologo: 1, status: 'EM_ANDAMENTO', dataHora: new Date(Date.now() - 60000).toISOString(), duracaoMinutos: 30, valorTotal: 90 });
    consultas.push({ id: 8, idCliente: 2, idTarologo: 2, status: 'EM_ANDAMENTO' });
    await new Promise(r => server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${server.address().port}`;
    const api = async (rota, body, token, method = 'POST') => {
        const r = await fetch(base + rota, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) });
        return { status: r.status, body: await r.json() };
    };
    const login = async (email, senha = 'demo12345') => (await api('/auth/login', { email, senha })).body.token;
    const sockets = [], abrir = async token => { const s = await conectarSocket(base, token); sockets.push(s); return s; };
    try {
        const tc = await login('cliente.demo@exemplo.test'), tp = await login('astra@taro.com');
        let cliente = await abrir(tc); const prof = await abrir(tp), outraAba = await abrir(tp);
        const terceiro = await abrir(await login('cliente2.demo@exemplo.test'));
        const admin = await abrir(await login(process.env.DEMO_ADMIN_EMAIL, process.env.DEMO_ADMIN_PASSWORD));
        const outroProf = await abrir(await login('sol@taro.com'));
        let mesa;
        const comando = (acao, extra = {}) => ({ idConsulta: 7, operacaoId: randomUUID(), instancia: mesa.instancia, revisao: mesa.revisao, acao, ...extra });
        const agir = async (acao, extra) => { await pausa(); const r = await prof.emitir('mesa_comando', comando(acao, extra)); assert.equal(r.ok, true, r.mensagem); mesa = r.mesa; return r; };
        await t.test('Requer JWT, sala autenticada e participação; configuração é anunciada na entrada', async () => {
            await assert.rejects(conectarSocket(base, 'invalido'));
            assert.equal((await prof.emitir('mesa_obter', { idConsulta: 7 })).ok, false);
            assert.equal((await outroProf.emitir('entrar_sala', 8)).ok, false, 'profissional pendente');
            for (const s of [terceiro, admin, outroProf]) {
                assert.equal((await s.emitir('entrar_sala', 7)).ok, false);
                assert.equal((await s.emitir('mesa_obter', { idConsulta: 7 })).ok, false);
            }
            for (const s of [cliente, prof, outraAba]) assert.equal((await s.emitir('entrar_sala', 7)).mesaAstral, true);
            const resposta = await prof.emitir('mesa_obter', { idConsulta: 7 });
            assert.ok(resposta.sistemas.every(s => !Object.hasOwn(s, 'cartas')));
            assert.doesNotMatch(JSON.stringify(resposta), /lenormand-\d|marselha-maior-/);
            mesa = resposta.mesa;
            assert.equal(mesa.revisao, 0);
            for (const acao of ['selecionar', 'embaralhar', 'distribuir', 'revelar', 'encerrar']) {
                await pausa(); assert.equal((await cliente.emitir('mesa_comando', comando(acao, { sistema: 'petit-lenormand', metodo: 'linha-tres', posicao: 0 }))).ok, false);
            }
        });
        await t.test('Seleção validada; embaralhamento e distribuição não vazam identidades; eventos têm ordem e ID', async () => {
            await pausa(); assert.equal((await prof.emitir('mesa_comando', comando('selecionar', { sistema: 'tarot', metodo: 'linha-tres' }))).ok, false);
            await agir('selecionar', { sistema: 'petit-lenormand', metodo: 'linha-tres' });
            await agir('embaralhar'); assert.deepEqual(mesa.cartas, []);
            await agir('distribuir'); assert.equal(mesa.cartas.length, 3);
            mesa.cartas.forEach(c => assert.deepEqual(Object.keys(c), ['posicao', 'rotulo', 'revelada']));
            assert.equal('ordem' in mesa, false);
            assert.deepEqual(await cliente.esperar('mesa_atualizada', m => m.revisao === 3), mesa);
            assert.deepEqual(cliente.recebidos.filter(e => e.nome === 'mesa_atualizada').map(e => e.dados.revisao), [1, 2, 3]);
            assert.equal(new Set(cliente.recebidos.filter(e => e.nome === 'mesa_atualizada').map(e => e.dados.eventoId)).size, 3);
            for (const s of [terceiro, admin, outroProf]) assert.equal(s.recebidos.some(e => e.nome === 'mesa_atualizada'), false);
        });
        await t.test('Revelação individual sincronizada; ACK repetido não revela duas vezes; abas antigas são recusadas', async () => {
            const antigo = comando('revelar', { posicao: 2 }), revelar = comando('revelar', { posicao: 0 });
            await pausa(); const a = await prof.emitir('mesa_comando', revelar); assert.equal(a.ok, true); mesa = a.mesa;
            assert.deepEqual(await cliente.esperar('mesa_atualizada', m => m.revisao === 4), mesa);
            assert.ok(mesa.cartas[0].carta.imagem); assert.equal(mesa.cartas[1].carta, undefined);
            await pausa(); const b = await prof.emitir('mesa_comando', revelar); assert.deepEqual(b.mesa, mesa);
            assert.equal(cliente.recebidos.filter(e => e.nome === 'mesa_atualizada' && e.dados.revisao === 4).length, 1);
            const atrasada = await outraAba.emitir('mesa_comando', antigo); assert.equal(atrasada.codigo, 'REVISAO_DESATUALIZADA');
        });
        await t.test('Reconexão recupera mesma instância e revelações; sala diferente é recusada', async () => {
            cliente.fechar(); cliente = await abrir(tc); await cliente.emitir('entrar_sala', 7);
            const r = await cliente.emitir('mesa_obter', { idConsulta: 7 }); assert.deepEqual(r.mesa, mesa); assert.equal(r.sistemas[0].quantidade, 36);
            assert.equal((await cliente.emitir('mesa_obter', { idConsulta: 8 })).ok, false);
            await agir('revelar', { posicao: 1 }); await agir('revelar', { posicao: 2 });
            assert.equal(new Set(mesa.cartas.map(c => c.carta.id)).size, 3);
            await agir('encerrar'); assert.equal(mesa.fase, 'ENCERRADA');
        });
        await t.test('Identidade é revalidada em leitura e comando mesmo com socket já autorizado', async () => {
            const profissional = require('../src/controllers/tarologos.controller').tarologos[0];
            const anterior = profissional.ativo;
            try {
                profissional.ativo = false;
                assert.equal((await prof.emitir('mesa_obter', { idConsulta: 7 })).ok, false);
                await pausa();
                assert.equal((await prof.emitir('mesa_comando', comando('selecionar', { sistema: 'petit-lenormand', metodo: 'linha-tres' }))).ok, false);
            } finally { profissional.ativo = anterior; }
            assert.deepEqual((await prof.emitir('mesa_obter', { idConsulta: 7 })).mesa, mesa);
        });
        await t.test('Consulta finalizada remove sala e recusa leitura, comandos e reentrada', async () => {
            assert.equal((await api('/consultas/7/status', { status: 'FINALIZADO' }, tp, 'PATCH')).status, 200);
            assert.equal((await cliente.esperar('consulta_atualizada')).status, 'FINALIZADO');
            assert.equal(io.sockets.adapter.rooms.has('consulta_7'), false);
            for (const s of [cliente, prof, outraAba]) {
                assert.equal((await s.emitir('mesa_obter', { idConsulta: 7 })).ok, false);
                assert.equal((await s.emitir('mesa_comando', comando('selecionar', { sistema: 'petit-lenormand', metodo: 'linha-tres' }))).ok, false);
                assert.equal((await s.emitir('entrar_sala', 7)).ok, false);
            }
        });
        await t.test('CSP permanece restritiva e todos os assets são servidos localmente', async () => {
            const r = await fetch(base + '/index.html'); assert.match(r.headers.get('content-security-policy'), /script-src 'self'; style-src 'self'/);
            for (const url of ['/js/celestial/mesa-astral.mjs', '/css/mesa-astral.css', '/img/mesa-astral/verso.svg', '/img/mesa-astral/lenormand-36.svg'])
                assert.equal((await fetch(base + url)).status, 200);
        });
    } finally { sockets.forEach(s => s.fechar()); await new Promise(r => io.close(r)); }
});
