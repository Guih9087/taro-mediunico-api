'use strict';
const { test } = require('node:test'), assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { criarRepositorio, executar, projetar } = require('../src/services/mesa-astral/motor');
const { sistemas } = require('../src/services/mesa-astral/biblioteca');
const { habilitada } = require('../src/services/mesa-astral/socket');
const consulta = { id: 7, idCliente: 1, idTarologo: 1, status: 'EM_ANDAMENTO' };
const tarologo = { id: 1, tipo: 'TAROLOGO' };
const selecao = { sistema: 'petit-lenormand', metodo: 'linha-tres' };
function fixture() {
    const mesa = criarRepositorio().obter(7);
    const comando = (acao, extra = {}) => ({ idConsulta: 7, operacaoId: randomUUID(), instancia: mesa.instancia, revisao: mesa.revisao, acao, ...extra });
    const agir = (acao, extra) => executar(mesa, tarologo, consulta, comando(acao, extra));
    return { mesa, comando, agir };
}
test('Mesa temporária: opt-in recusa MySQL, produção, configuração parcial e host público', () => {
    assert.equal(habilitada({ DATABASE_MODE: 'mysql' }), false);
    assert.equal(habilitada({ MESA_ASTRAL_DEV: 'false' }), false);
    const env = { MESA_ASTRAL_DEV: 'true', DATABASE_MODE: 'memory', NODE_ENV: 'development', HOST: '127.0.0.1' };
    assert.equal(habilitada(env), true);
    for (const alteracao of [{ DATABASE_MODE: 'mysql' }, { NODE_ENV: 'production' }, { NODE_ENV: undefined }, { HOST: '0.0.0.0' }, { MESA_ASTRAL_DEV: '1' }])
        assert.throws(() => habilitada({ ...env, ...alteracao }));
});
test('Biblioteca: 36 identidades e imagens locais únicas; método e regras pertencem ao Lenormand', () => {
    const s = sistemas[0]; assert.equal(s.quantidade, 36); assert.equal(s.cartas.length, 36);
    assert.equal(new Set(s.cartas.map(c => c.id)).size, 36);
    assert.equal(new Set(s.cartas.map(c => c.imagem)).size, 36);
    assert.equal(s.metodos[0].posicoes.length, s.metodos[0].quantidade);
    assert.equal(s.regras.invertidas, false); assert.equal(Object.isFrozen(s.cartas), true);
    const fs = require('node:fs'), path = require('node:path');
    for (const imagem of [s.verso, ...s.cartas.map(c => c.imagem)]) {
        const web = fs.readFileSync(path.join(__dirname, '../public', imagem));
        assert.deepEqual(require('../scripts/cartas/arquivos.cjs').dimensoesVitral(web, '.webp', true), [800,1200]);
    }
    const antiga = require('../src/services/mesa-astral/biblioteca').lenormandAnterior;
    for (const imagem of [antiga.verso, ...antiga.cartas.map(c => c.imagem)]) {
        const svg = fs.readFileSync(path.join(__dirname, '../public', imagem), 'utf8');
        assert.match(svg, /<svg/); assert.doesNotMatch(svg, /<script|\bon\w+=|(?:href|src)=["']https?:/i);
    }
});
test('Motor: todos os comandos exigem tarólogo atribuído e consulta em andamento', () => {
    const f = fixture();
    for (const usuario of [{ id: 1, tipo: 'CLIENTE' }, { id: 1, tipo: 'ADMIN' }, { id: 2, tipo: 'TAROLOGO' }])
        for (const acao of ['selecionar', 'embaralhar', 'distribuir', 'revelar', 'encerrar'])
            assert.throws(() => executar(f.mesa, usuario, consulta, f.comando(acao, selecao)), { codigo: 'PROIBIDO' });
    for (const status of ['AGENDADO', 'FINALIZADO', 'CANCELADO'])
        assert.throws(() => executar(f.mesa, tarologo, { ...consulta, status }, f.comando('selecionar', selecao)), { codigo: 'CONSULTA_INATIVA' });
    assert.equal(f.mesa.revisao, 0);
});
test('Motor: valida sistema/método, fases, índices e encerra sem revelar cartas restantes', () => {
    const f = fixture();
    for (const s of [{ sistema: 'tarot', metodo: 'linha-tres' }, { ...selecao, metodo: 'cruz-celta' }])
        assert.throws(() => f.agir('selecionar', s), { codigo: 'SISTEMA_INVALIDO' });
    assert.throws(() => f.agir('distribuir'));
    f.agir('selecionar', selecao); f.agir('embaralhar'); f.agir('distribuir');
    assert.throws(() => f.agir('selecionar', selecao)); assert.throws(() => f.agir('embaralhar'));
    for (const posicao of [-1, 3, '0', null]) assert.throws(() => f.agir('revelar', { posicao }));
    f.agir('revelar', { posicao: 1 }); assert.throws(() => f.agir('revelar', { posicao: 1 }));
    f.agir('encerrar'); assert.equal(f.mesa.cartas[0].id, undefined);
    assert.equal(projetar(f.mesa).cartas.filter(c => c.carta).length, 1);
    assert.throws(() => f.agir('revelar', { posicao: 0 }));
    f.agir('selecionar', selecao); assert.deepEqual(projetar(f.mesa).cartas, []);
});
test('Sorteio: 100 tiragens sem duplicação; projeções antes/depois da revelação não expõem ordem oculta', () => {
    const f = fixture(), tiragens = new Set();
    for (let i = 0; i < 100; i++) {
        f.agir('selecionar', selecao); f.agir('embaralhar');
        assert.equal(new Set(f.mesa.ordem).size, 36);
        const embaralhada = projetar(f.mesa); assert.equal('ordem' in embaralhada, false); assert.deepEqual(embaralhada.cartas, []);
        f.agir('distribuir'); tiragens.add(f.mesa.tiragemId);
        assert.equal(new Set(f.mesa.cartas.map(c => c.id)).size, 3);
        assert.equal('operacoes' in projetar(f.mesa), false);
        for (const c of projetar(f.mesa).cartas) assert.deepEqual(Object.keys(c), ['posicao', 'rotulo', 'revelada']);
        f.agir('revelar', { posicao: 0 });
        assert.equal(projetar(f.mesa).cartas[0].carta.id, f.mesa.cartas[0].id);
        assert.equal(projetar(f.mesa).cartas[1].carta, undefined);
        f.agir('encerrar');
    }
    assert.equal(tiragens.size, 100);
});
test('Eventos repetidos são idempotentes; colisão de ID, revisão antiga e instância antiga são recusadas', () => {
    const f = fixture(), c = f.comando('selecionar', selecao);
    const a = executar(f.mesa, tarologo, consulta, c);
    assert.equal(a.alterou, true);
    const b = executar(f.mesa, tarologo, consulta, c);
    assert.equal(b.alterou, false); assert.deepEqual(b.mesa, a.mesa);
    assert.throws(() => executar(f.mesa, tarologo, consulta, { ...c, acao: 'embaralhar' }), { codigo: 'OPERACAO_REUTILIZADA' });
    assert.throws(() => executar(f.mesa, tarologo, consulta, { ...c, operacaoId: randomUUID() }), { codigo: 'REVISAO_DESATUALIZADA' });
    for (const alteracao of [{ instancia: randomUUID() }, { operacaoId: 'a' }, { revisao: NaN }, { carta: 'lenormand-1' }])
        assert.throws(() => executar(f.mesa, tarologo, consulta, { ...f.comando('embaralhar'), ...alteracao }), { codigo: 'COMANDO_INVALIDO' });
    f.agir('embaralhar');
    assert.equal(executar(f.mesa, tarologo, consulta, c).mesa.revisao, 2);
    assert.throws(() => executar(f.mesa, tarologo, { ...consulta, status: 'FINALIZADO' }, c), { codigo: 'CONSULTA_INATIVA' });
});
test('Repositório: reconexão conserva instância; TTL e reinício descartam estado; capacidade limitada', () => {
    let agora = 0; const r = criarRepositorio({ agora: () => agora, ttlMs: 1000, limite: 1 });
    const m = r.obter(7); assert.equal(r.obter(7), m); assert.throws(() => r.obter(8), { codigo: 'LIMITE' });
    agora = 1000; assert.notEqual(r.obter(7).instancia, m.instancia);
    const antes = r.obter(7).instancia; r.limpar(); assert.notEqual(r.obter(7).instancia, antes);
});
test('Frontend: descarta eventos antigos, repetidos e de outra consulta; instância nova exige snapshot', async () => {
    const { aceitarMesa } = await import('../public/js/celestial/mesa-astral.mjs');
    const m = projetar(fixture().mesa);
    assert.equal(aceitarMesa(null, m, 7), false); assert.equal(aceitarMesa(null, m, 7, true), true);
    assert.equal(aceitarMesa(m, m, 7), false);
    assert.equal(aceitarMesa(m, { ...m, revisao: 1 }, 7), true);
    assert.equal(aceitarMesa(m, { ...m, idConsulta: 8, revisao: 1 }, 7), false);
    assert.equal(aceitarMesa(m, { ...m, instancia: randomUUID() }, 7), false);
    assert.equal(aceitarMesa(m, { ...m, instancia: randomUUID() }, 7, true), true);
});
test('Sala: enviar chat não suspende a autorização da mesa e disconnect a revoga', async () => {
    const { EventEmitter } = require('node:events');
    const { criarConexaoSala } = await import('../public/js/celestial/atendimento-conexao.mjs');
    class Socket extends EventEmitter {
        constructor() { super(); this.io = new EventEmitter(); this.connected = true; this.saidas = []; }
        get volatile() { return this; }
        timeout() { return this; }
        emit(nome, dados, ack) { this.saidas.push({ nome, dados, ack }); }
        connect() { super.emit('connect'); }
        disconnect() { this.connected = false; super.emit('disconnect'); }
    }
    const s = new Socket(), estados = [];
    const c = criarConexaoSala({ socket: s, idConsulta: 7, verificar: async () => ({ status: 'EM_ANDAMENTO' }),
        aoEstado: d => estados.push(d), aoMensagens() {}, aoConsulta() {} });
    c.conectar(); await new Promise(r => setImmediate(r));
    s.saidas[0].ack(null, { ok: true, idConsulta: 7 });
    const envio = c.enviar('Mensagem durante a mesa');
    assert.equal(estados.at(-1).pronta, false); assert.equal(estados.at(-1).salaAutorizada, true);
    s.saidas[1].ack(null, { ok: true }); await envio;
    s.disconnect(); assert.equal(estados.at(-1).salaAutorizada, false); c.dispose();
});
