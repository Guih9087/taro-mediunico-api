'use strict';
process.env.NODE_ENV = 'test'; process.env.DATABASE_MODE = 'memory';
const { test } = require('node:test'), assert = require('node:assert/strict');
const { criarPrismaAtendimentoFake } = require('./fixtures/atendimento-prisma-fake.cjs');
const { criarServicoPersistente } = require('../src/services/atendimento/servico-persistente');
const { criarCoordenador } = require('../src/services/atendimento/coordenador');
const { validarIntencaoAtivacao, obterAtendimento, instalarFixture } = require('../src/services/atendimento/runtime');
async function ambiente() {
    const f = criarPrismaAtendimentoFake(); let tempo = f.inicio - 1000;
    const criar = g => criarServicoPersistente({ prisma: f.prisma, habilitado: true,
        inicioPolitica: new Date(f.inicio - 20000), geracaoProcesso: g, agora: () => tempo });
    const servico = criar('11111111-1111-4111-8111-111111111111'), publicados = [];
    const coord = criarCoordenador({ servico, publicar(d) { publicados.push(d); }, publicarConsulta(c) { publicados.push(c); } });
    await f.prisma.$transaction(tx => servico.registrarNovaEmTransacao(tx, f.ler().consulta[0]), { isolationLevel: 'Serializable' });
    const cliente = { id: 1, tipo: 'CLIENTE' }, tarologo = { id: 2, tipo: 'TAROLOGO' }, validar = async () => {};
    let c, p, cs = 0, ps = 0;
    const ler = () => servico.consultar(7, cliente);
    async function entrar() {
        c = await coord.entrar('cliente', 7, cliente, validar); p = await coord.entrar('tarologo', 7, tarologo, validar);
        await coord.evento('cliente', 'PRONTO', { idConsulta: 7, geracaoSala: c.geracaoSala, sequencia: ++cs, pronto: true }, validar);
        await coord.evento('tarologo', 'PRONTO', { idConsulta: 7, geracaoSala: p.geracaoSala, sequencia: ++ps, pronto: true }, validar);
        tempo = f.inicio;
        await coord.alterarStatus(7, 'EM_ANDAMENTO', tarologo, (await ler()).revisao, validar);
    }
    async function confirmar(ms) {
        tempo = f.inicio + ms;
        await coord.evento('cliente', 'PRESENCA', { idConsulta: 7, geracaoSala: c.geracaoSala, sequencia: ++cs }, validar);
        await coord.evento('tarologo', 'PRESENCA', { idConsulta: 7, geracaoSala: p.geracaoSala, sequencia: ++ps }, validar);
    }
    return { f, servico, coord, criar, ler, entrar, confirmar, publicados, cliente, tarologo, validar, em(ms) { tempo = f.inicio + ms; } };
}
test('Ativação bloqueada antes de importar client; fixture impossível fora de test/memory', () => {
    assert.equal(obterAtendimento(), null);
    validarIntencaoAtivacao({}); validarIntencaoAtivacao({ ATENDIMENTO_PROTEGIDO: 'false' });
    for (const v of ['true', '1', '', 'FALSE']) assert.throws(() => validarIntencaoAtivacao({ ATENDIMENTO_PROTEGIDO: v }), /autorização/);
    const modo = process.env.DATABASE_MODE;
    try { process.env.DATABASE_MODE = 'mysql'; assert.throws(() => instalarFixture({}), /isoladas/); }
    finally { process.env.DATABASE_MODE = modo; }
    const { spawnSync } = require('node:child_process');
    const r = spawnSync(process.execPath, ['-e', `require.cache[require.resolve('./src/db/client')]={get exports(){throw Error('CLIENT_ACESSADO');}};require('./server');`],
        { cwd: require('node:path').join(__dirname, '..'), env: { ...process.env, ATENDIMENTO_PROTEGIDO: 'true' }, encoding: 'utf8', windowsHide: true });
    assert.equal(r.status, 1); assert.match(r.stderr, /autorização posterior/); assert.doesNotMatch(r.stderr, /CLIENT_ACESSADO/);
});
test('Worker simulado encerra ausência aos cinco minutos e confirma estorno integral uma única vez', async () => {
    const a = await ambiente();
    try {
        a.em(300000); const r = await a.coord.processar();
        assert.equal(r[0].ok, true); assert.equal(r[0].atendimento.estadoLiquidacao, 'CONCLUIDA');
        assert.equal(r[0].atendimento.estornoCentavos, 3000); assert.equal(r[0].atendimento.cobradoCentavos, 0);
        assert.equal(a.f.ler().consulta[0].status, 'CANCELADO');
        assert.deepEqual(await a.coord.processar(), []); assert.equal(a.f.ler().movimentoCarteira.length, 2);
        assert.equal(a.publicados.at(-2).estadoLiquidacao, 'CONCLUIDA'); assert.equal(a.publicados.at(-1).status, 'CANCELADO');
    } finally { a.coord.dispose(); }
});
test('Worker simulado limita ao fim previsto e não cobra a cauda de presença ainda não confirmada', async () => {
    const a = await ambiente();
    try {
        await a.entrar(); for (let ms = 5000; ms < 600000; ms += 5000) await a.confirmar(ms);
        a.em(600000); await a.coord.processar();
        const d = await a.ler();
        assert.equal(d.estado, 'ENCERRADO'); assert.equal(d.tempoFaturavelMs, 595000); assert.equal(d.tempoRestanteMs, 0);
        assert.equal(d.cobradoCentavos, 2975); assert.equal(d.estornoCentavos, 25);
        assert.equal(a.f.ler().consulta[0].valorCentavos, 3000);
    } finally { a.coord.dispose(); }
});
test('Reinício simulado revoga geração antiga, conserva tempo confirmado, pausa e encerra interrupção sem cobrar offline', async () => {
    const a = await ambiente(); let novo;
    try {
        await a.entrar(); await a.confirmar(5000); await a.confirmar(10000); a.coord.dispose();
        a.em(20000); novo = criarCoordenador({ servico: a.criar('22222222-2222-4222-8222-222222222222') });
        assert.equal((await novo.processar())[0].ok, true);
        const d = await a.ler(); assert.equal(d.estado, 'PAUSADO'); assert.equal(d.tempoFaturavelMs, 10000);
        assert.equal(d.presencas.some(p => p.pronto), false);
        a.em(70000); await novo.processar();
        const fim = await a.ler(); assert.equal(fim.estadoLiquidacao, 'CONCLUIDA');
        assert.equal(fim.cobradoCentavos, 50); assert.equal(fim.estornoCentavos, 2950);
        assert.equal(a.f.ler().eventoAtendimento.some(e => e.tipo === 'RECUPERADO_REINICIO'), true);
    } finally { a.coord.dispose(); novo?.dispose(); }
});
test('Revogação por expiração e bloqueio sem heartbeat é durável; nenhuma cobrança da pausa', async () => {
    const a = await ambiente();
    try {
        await a.entrar(); await a.confirmar(5000);
        a.f.adulterar(e => { e.usuario[0].ativo = false; });
        a.em(6000); await a.coord.processar();
        const d = await a.servico.consultar(7); assert.equal(d.estado, 'PAUSADO'); assert.equal(d.tempoFaturavelMs, 5000);
        a.em(30000); await a.coord.sair('tarologo'); // lease já expirada; saída continua segura.
        const r = await a.servico.consultar(7); assert.equal(r.tempoFaturavelMs, 5000); assert.equal(r.presencas.some(p => p.presente), false);
    } finally { a.coord.dispose(); }
});
test('Falha de persistência não emite início confirmado; transação revertida e comando com revisão atrasada é recusado', async () => {
    const a = await ambiente();
    try {
        const cliente = await a.coord.entrar('cliente', 7, a.cliente, a.validar);
        a.f.controle.falharEm = 'presencaAtendimento.update';
        const n = a.publicados.length;
        await assert.rejects(a.coord.evento('cliente', 'PRONTO', { idConsulta: 7, geracaoSala: cliente.geracaoSala, sequencia: 1, pronto: true }, a.validar));
        assert.equal(a.publicados.slice(n).some(d => d.podeIniciar || d.estado === 'EM_ATENDIMENTO'), false);
        assert.equal((await a.ler()).tempoFaturavelMs, 0);
        await assert.rejects(a.coord.alterarStatus(7, 'EM_ANDAMENTO', a.tarologo, 0, a.validar), e => e.status === 409);
        assert.equal(a.f.ler().movimentoCarteira.length, 1);
    } finally { a.coord.dispose(); }
});
