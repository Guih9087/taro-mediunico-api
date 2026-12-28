'use strict';
process.env.NODE_ENV = 'test'; process.env.DATABASE_MODE = 'memory'; process.env.DEMO_MODE = 'false';
process.env.JWT_SECRET = 'CHAVE_FICTICIA_INTEGRACAO_PROTEGIDA_331D_123456789';
const { test } = require('node:test'), assert = require('node:assert/strict'), jwt = require('jsonwebtoken');
const { prepararIntegracao } = require('./fixtures/atendimento-integrado.cjs');
const { conectarSocket } = require('./fixtures/socket-realtime.cjs');

test('HTTP e Socket.IO reais com adaptador Prisma SIMULADO: atendimento protegido ponta a ponta', async t => {
    const a = await prepararIntegracao();
    const { server, io } = require('../server');
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const base = 'http://127.0.0.1:' + server.address().port, sockets = [];
    const api = async (path, token, body) => {
        const r = await fetch(base + path, { method: body ? 'PATCH' : 'GET', headers: { authorization: 'Bearer ' + token,
            ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
        return { status: r.status, body: await r.json() };
    };
    const token = id => { const u = a.f.ler().usuario.find(u => u.id === id); return jwt.sign({ sid: require('./fixtures/sessao.cjs').sid, id, tipo: u.tipo, email: u.email }, process.env.JWT_SECRET, { expiresIn: '1h' }); };
    const cToken = token(1), tToken = token(2), terceiroToken = token(3);
    async function abrir(tok) { const s = await conectarSocket(base, tok); sockets.push(s); return s; }
    let c, p, cg, pg, cs = 0, ps = 0;
    const dto = async () => (await api('/consultas/7/atendimento', cToken)).body.atendimento;
    const mudar = async status => api('/consultas/7/status', tToken, { status, revisaoAtendimento: (await dto()).revisao });
    async function pronto(s, geracaoSala, sequencia) { return s.emitir('atendimento_pronto', { idConsulta: 7, geracaoSala, sequencia, pronto: true }); }
    async function pulsar(ms) {
        a.em(ms);
        assert.equal((await c.emitir('atendimento_presenca', { idConsulta: 7, geracaoSala: cg, sequencia: ++cs })).ok, true);
        assert.equal((await p.emitir('atendimento_presenca', { idConsulta: 7, geracaoSala: pg, sequencia: ++ps })).ok, true);
    }
    try {
        await t.test('Participantes entram; terceiro não lê estado nem recebe eventos; prontidão e início são autorizados no servidor', async () => {
            assert.equal((await api('/consultas/7/atendimento', terceiroToken)).status, 403);
            const intruso = await abrir(terceiroToken);
            assert.equal((await intruso.emitir('entrar_sala', 7)).ok, false);
            c = await abrir(cToken); p = await abrir(tToken);
            const ce = await c.emitir('entrar_sala', 7), pe = await p.emitir('entrar_sala', 7);
            assert.equal(ce.ok, true); assert.equal(pe.ok, true); cg = ce.geracaoSala; pg = pe.geracaoSala;
            assert.equal(ce.protecaoAtendimento, true);
            assert.equal(JSON.stringify(ce).includes('sessaoId'), false);
            assert.equal((await mudar('EM_ANDAMENTO')).status, 409);
            assert.equal((await pronto(c, cg, ++cs)).ok, true); assert.equal((await pronto(p, pg, ++ps)).ok, true);
            a.em(0);
            assert.equal((await api('/consultas/7/status', cToken, { status: 'EM_ANDAMENTO', revisaoAtendimento: (await dto()).revisao })).status, 409);
            assert.equal((await mudar('EM_ANDAMENTO')).status, 200);
            assert.equal((await dto()).estado, 'EM_ATENDIMENTO');
            assert.equal(intruso.recebidos.some(e => e.nome === 'atendimento_atualizado'), false);
        });
        await t.test('Tempo confirmado pelo servidor, mensagens persistidas com autoria real e histórico sem XSS executável', async () => {
            await pulsar(5000); await pulsar(10000);
            const d = await dto(); assert.equal(d.tempoFaturavelMs, 10000); assert.equal(d.tempoRestanteMs, 590000);
            const r = await c.emitir('enviar_mensagem', { idConsulta: 7, mensagem: '<img src=x onerror=alert(1)>', idEmissor: 3 });
            assert.equal(r.ok, true); assert.equal(r.mensagem.idEmissor, 1);
            assert.equal((await p.esperar('receber_mensagem')).mensagem, '<img src=x onerror=alert(1)>');
            assert.equal(a.f.ler().mensagem.length, 1);
        });
        await t.test('Desconexão pausa sem cobrar o intervalo; reconexão usa geração nova, exige nova prontidão e recupera histórico', async () => {
            c.fechar(); await new Promise(r => setTimeout(r, 30));
            assert.equal((await dto()).estado, 'PAUSADO');
            assert.equal((await p.emitir('enviar_mensagem', { idConsulta: 7, mensagem: 'Pausa' })).ok, false);
            a.em(15000);
            assert.equal((await p.emitir('atendimento_presenca', { idConsulta: 7, geracaoSala: pg, sequencia: ++ps })).ok, true);
            c = await abrir(cToken); const ce = await c.emitir('entrar_sala', 7); cg = ce.geracaoSala; cs = 0;
            assert.equal((await c.esperar('historico_mensagens')).length, 1);
            assert.equal((await dto()).estado, 'PAUSADO');
            assert.equal((await pronto(c, cg, ++cs)).ok, true);
            await pulsar(20000); assert.equal((await dto()).tempoFaturavelMs, 15000);
        });
        await t.test('Eventos repetidos têm replay; evento forjado/atrasado revoga presença; bloqueio invalida JWT e presença', async () => {
            const dados = { idConsulta: 7, geracaoSala: cg, sequencia: ++cs };
            const primeiro = await c.emitir('atendimento_presenca', dados), repetido = await c.emitir('atendimento_presenca', dados);
            assert.equal(repetido.ok, true); assert.equal(repetido.atendimento.revisao, primeiro.atendimento.revisao);
            assert.equal((await c.emitir('atendimento_presenca', { ...dados, sequencia: cs + 1, tempoFaturavelMs: 999999 })).ok, false);
            assert.equal((await dto()).estado, 'PAUSADO');
            const ce = await c.emitir('entrar_sala', 7); cg = ce.geracaoSala; cs = 0;
            await pronto(c, cg, ++cs);
            a.f.adulterar(e => { e.usuario[0].ativo = false; });
            assert.equal((await api('/consultas/7/atendimento', cToken)).status, 401);
            assert.equal((await c.emitir('atendimento_presenca', { idConsulta: 7, geracaoSala: cg, sequencia: ++cs })).ok, false);
            assert.equal((await a.servico.consultar(7)).estado, 'PAUSADO');
            a.f.adulterar(e => { e.usuario[0].ativo = true; });
        });
        await t.test('Finalizações concorrentes, falha financeira, HTTP 202 e recuperação após reinício: um único estorno confirmado', async () => {
            const ce = await c.emitir('entrar_sala', 7); cg = ce.geracaoSala; cs = 0; await pronto(c, cg, ++cs);
            await pulsar(25000);
            const revisao = (await dto()).revisao;
            // Mantém a falha em ambas as tentativas para inspecionar o estado durável pendente.
            const { criarCoordenador } = require('../src/services/atendimento/coordenador');
            // A falha de crédito é injetada no delegate real do adaptador, não no cálculo.
            a.f.adulterar(e => { e.usuario[0].saldoCentavos = 2147483647; });
            const rr = await Promise.all([1, 2].map(() => api('/consultas/7/status', tToken, { status: 'FINALIZADO', revisaoAtendimento: revisao })));
            assert.deepEqual(rr.map(r => r.status), [202, 202]);
            for (const r of rr) {
                assert.equal(r.body.atendimento.estadoLiquidacao, 'PENDENTE'); assert.equal(r.body.valorEstornado, undefined);
                assert.equal(r.body.atendimento.estornoCentavos, null); assert.equal(r.body.consulta.status, 'EM_ANDAMENTO');
            }
            assert.equal(a.f.ler().movimentoCarteira.length, 1);
            const encerrado = await dto(); assert.equal(encerrado.tempoFaturavelMs, 20000);
            a.f.adulterar(e => { e.usuario[0].saldoCentavos = 7000; });
            const novo = criarCoordenador({ servico: a.criarServico('22222222-2222-4222-8222-222222222222') });
            try {
                assert.equal((await novo.processar())[0].ok, true);
                assert.equal((await dto()).estadoLiquidacao, 'CONCLUIDA');
                assert.equal((await dto()).cobradoCentavos, 100); assert.equal((await dto()).estornoCentavos, 2900);
                assert.equal(a.f.ler().usuario[0].saldoCentavos, 9900);
                assert.equal(a.f.ler().consulta[0].valorCentavos, 3000);
                assert.equal((await mudar('FINALIZADO')).status, 200);
                assert.equal(a.f.ler().movimentoCarteira.filter(m => m.tipo === 'ESTORNO_CONSULTA').length, 1);
            } finally { novo.dispose(); }
        });
        await t.test('Consulta legada não desvia para finalização financeira antiga; marcação da política participa do rollback do agendamento', async t => {
            a.f.adulterar(e => { e.consulta.push({ ...e.consulta[0], id: 8, status: 'AGENDADO' }); });
            assert.equal((await api('/consultas/8/atendimento', cToken)).status, 409);
            assert.equal((await api('/consultas/8/status', cToken, { status: 'CANCELADO', revisaoAtendimento: 0 })).status, 409);
            const { agendar } = require('../src/services/agendamento.service');
            const agora = Date.now(); t.mock.method(Date, 'now', () => agora);
            a.emAbsoluto(agora);
            const body = { idTarologo: 2, duracaoMinutos: 10, dataHora: new Date(Date.now() + 3600000).toISOString() };
            const antes = a.f.ler(); a.f.controle.falharEm = 'atendimentoConsulta.create';
            await assert.rejects(agendar(a.f.prisma, 1, body));
            assert.deepEqual(a.f.ler(), antes);
            const r = await agendar(a.f.prisma, 1, body, 'fixture-331D-reserva-estavel');
            const replay = await agendar(a.f.prisma, 1, body, 'fixture-331D-reserva-estavel');
            assert.deepEqual(replay, r);
            assert.equal(a.f.ler().atendimentoConsulta.filter(c => c.idConsulta === r.resposta.consulta.id).length, 1);
        });
    } finally {
        sockets.forEach(s => s.fechar()); await new Promise(r => setTimeout(r, 30));
        a.restaurar(); await new Promise(r => io.close(r)); if (server.listening) await new Promise(r => server.close(r));
    }
});
