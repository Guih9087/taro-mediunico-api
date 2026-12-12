'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { criarFixtureAtendimento } = require('./fixtures/atendimento-memory.cjs');
const { criarMotorAtendimento, POLITICA } = require('../src/services/atendimento/motor');
const { calcularLiquidacao } = require('../src/services/atendimento/liquidacao');

function participantes(f) {
    const c = { ator: f.cliente, sessaoId: f.motor.abrirSessao(f.cliente).sessaoId, sequencia: 0 };
    const t = { ator: f.tarologo, sessaoId: f.motor.abrirSessao(f.tarologo).sessaoId, sequencia: 0 };
    const pronto = (p, valor = true) => f.motor.confirmarProntidao(p.ator, { sessaoId: p.sessaoId, sequencia: ++p.sequencia, pronto: valor });
    pronto(c); pronto(t);
    return { c, t, pronto,
        confirmar(...ps) { return f.motor.confirmarPresencas(ps.map(p => ({ ator: p.ator, comando: { sessaoId: p.sessaoId, sequencia: ++p.sequencia } }))); },
        sair(p) { return f.motor.sair(p.ator, { sessaoId: p.sessaoId, sequencia: ++p.sequencia }); }
    };
}
function iniciar(f) { const p = participantes(f); f.motor.iniciar(f.tarologo, { revisao: f.motor.snapshot().revisao }); return p; }
function avancar(f, p, de, ate, passo = 5000) {
    for (let ms = de + passo; ms <= ate; ms += passo) { f.em(ms); p.confirmar(p.c, p.t); }
}

test('Checkpoint preserva tempo ja confirmado quando sai a aba com confirmacao mais recente',()=>{
    const f=criarFixtureAtendimento(),p=iniciar(f);
    f.em(1000);const outra=f.motor.abrirSessao(f.cliente).sessaoId;
    f.motor.confirmarProntidao(f.cliente,{sessaoId:outra,sequencia:1,pronto:true});
    f.em(2000);p.confirmar(p.t);
    const s=f.motor.sair(f.cliente,{sessaoId:outra,sequencia:2});
    assert.equal(s.tempoFaturavelMs,1000);
    const novo=criarMotorAtendimento({consulta:{...f.consulta,status:'EM_ANDAMENTO'},debitoOriginalCentavos:3000,
        checkpoint:s,agora:()=>f.inicio+2500});
    assert.equal(novo.atualizar().tempoFaturavelMs,1000);
    const adulterado=structuredClone(s);
    adulterado.intervaloAberto.cursor+=100;adulterado.tempoFaturavelMs+=100;
    assert.throws(()=>criarMotorAtendimento({consulta:{...f.consulta,status:'EM_ANDAMENTO'},debitoOriginalCentavos:3000,
        checkpoint:adulterado,agora:()=>f.inicio+2500}),/inconsistente/);
});

test('Proteção: contagem exige horário, autorização e prontidão dos dois, sem tempo de espera', () => {
    const f = criarFixtureAtendimento({ deslocamento: -1000 });
    assert.throws(() => f.motor.iniciar(f.tarologo, { revisao: 0 }), /horário/);
    const p = participantes(f);
    assert.throws(() => f.motor.iniciar(f.cliente, { revisao: f.motor.snapshot().revisao }), /tarólogo/);
    assert.throws(() => f.motor.iniciar({ id: 99, tipo: 'TAROLOGO' }, { revisao: f.motor.snapshot().revisao }), /autorizado/);
    assert.throws(() => f.motor.iniciar(f.tarologo, { revisao: 0 }), /Revisão/);
    f.em(0); p.pronto(p.c, false);
    assert.throws(() => f.motor.iniciar(f.tarologo, { revisao: f.motor.snapshot().revisao }), /prontidão/);
    p.pronto(p.c); f.motor.iniciar(f.tarologo, { revisao: f.motor.snapshot().revisao });
    assert.equal(f.motor.snapshot().tempoFaturavelMs, 0);
    assert.equal(f.motor.snapshot().iniciadoEm, f.inicio);
});

test('Proteção: atendimento integral encerra automaticamente no limite e não cria estorno zero', async () => {
    const f = criarFixtureAtendimento(), p = iniciar(f); avancar(f, p, 0, 600000);
    const s = f.motor.snapshot(); assert.equal(s.estado, 'ENCERRADO'); assert.equal(s.encerramento.motivo, 'DURACAO_CONTRATADA');
    assert.equal(s.encerramento.cobradoCentavos, 3000); assert.equal(s.encerramento.estornoCentavos, 0);
    await f.liquidar(); assert.equal(f.banco().movimentos.length, 1); assert.equal(f.banco().saldoCentavos, 7000);
    assert.equal(f.consulta.valorCentavos, 3000); assert.equal(s.tempoFaturavelMs, 600000);
});

test('Proteção: finalização em três minutos cobra 900 e devolve 2100 centavos', async () => {
    const f = criarFixtureAtendimento(), p = iniciar(f); avancar(f, p, 0, 180000);
    const r = await f.encerrarELiquidar(f.tarologo, { revisao: f.motor.snapshot().revisao });
    assert.equal(r.cobradoCentavos, 900); assert.equal(r.estornoCentavos, 2100);
    assert.equal(f.banco().saldoCentavos, 9100); assert.equal(f.banco().movimentos.length, 2);
    assert.equal(f.banco().movimentos[1].valorCentavos, 2100);
});

test('Proteção: instante sem confirmação bilateral não é cobrado', () => {
    const f = criarFixtureAtendimento(), p = iniciar(f); f.em(9000); p.confirmar(p.c);
    assert.equal(f.motor.snapshot().tempoFaturavelMs, 0);
    p.confirmar(p.t); assert.equal(f.motor.snapshot().tempoFaturavelMs, 9000);
    f.em(12000); const s = f.motor.finalizar(f.tarologo, { revisao: f.motor.snapshot().revisao });
    assert.equal(s.tempoFaturavelMs, 9000); assert.equal(s.encerramento.cobradoCentavos, 45);
});

test('Proteção: ausência do tarólogo após cinco minutos estorna tudo', async () => {
    const f = criarFixtureAtendimento(); const id = f.motor.abrirSessao(f.cliente).sessaoId; let seq = 0;
    f.motor.confirmarProntidao(f.cliente, { sessaoId: id, sequencia: ++seq, pronto: true });
    for (let t = 5000; t < 300000; t += 5000) { f.em(t); f.motor.confirmarPresenca(f.cliente, { sessaoId: id, sequencia: ++seq }); }
    f.em(300000); const s = f.motor.atualizar(); assert.equal(s.encerramento.motivo, 'AUSENCIA_TAROLOGO');
    const r = await f.liquidar(); assert.equal(r.estornoCentavos, 3000); assert.equal(r.cobradoCentavos, 0);
});

test('Proteção: ausência do cliente não penaliza financeiramente nesta versão', () => {
    const f = criarFixtureAtendimento(); const id = f.motor.abrirSessao(f.tarologo).sessaoId; let seq = 0;
    f.motor.confirmarProntidao(f.tarologo, { sessaoId: id, sequencia: ++seq, pronto: true });
    for (let t = 5000; t < 300000; t += 5000) { f.em(t); f.motor.confirmarPresenca(f.tarologo, { sessaoId: id, sequencia: ++seq }); }
    f.em(300000); const s = f.motor.atualizar(); assert.equal(s.encerramento.motivo, 'AUSENCIA_CLIENTE');
    assert.equal(s.encerramento.estornoCentavos, 3000); assert.equal(s.encerramento.cobradoCentavos, 0);
});

test('Proteção: ausência de ambos e falta de início têm motivos explícitos', () => {
    const vazio = criarFixtureAtendimento(); vazio.em(300000); assert.equal(vazio.motor.atualizar().encerramento.motivo, 'AUSENCIA_AMBOS');
    const f = criarFixtureAtendimento(), p = participantes(f); avancar(f, p, 0, 295000);
    f.em(300000); assert.equal(f.motor.atualizar().encerramento.motivo, 'NAO_INICIADO');
});

test('Proteção: perda de presença pausa imediatamente; reconexão não cobra o intervalo', () => {
    const f = criarFixtureAtendimento(), p = iniciar(f); avancar(f, p, 0, 20000); p.sair(p.t);
    assert.equal(f.motor.snapshot().estado, 'PAUSADO'); assert.equal(f.motor.snapshot().tempoFaturavelMs, 20000);
    for (let t = 25000; t <= 70000; t += 5000) { f.em(t); p.confirmar(p.c); }
    const novo = { ator: f.tarologo, sessaoId: f.motor.abrirSessao(f.tarologo).sessaoId, sequencia: 0 };
    p.pronto(novo); assert.equal(f.motor.snapshot().estado, 'EM_ATENDIMENTO');
    f.em(75000); p.confirmar(p.c, novo); assert.equal(f.motor.snapshot().tempoFaturavelMs, 25000);
    const s = f.motor.finalizar(f.tarologo, { revisao: f.motor.snapshot().revisao });
    assert.equal(s.intervalos.length, 2); assert.equal(s.encerramento.cobradoCentavos, 125);
});

test('Proteção: pausa voluntária e perda de ambos também não consomem tempo', () => {
    const f = criarFixtureAtendimento(), p = iniciar(f); avancar(f, p, 0, 10000); p.pronto(p.c, false);
    assert.equal(f.motor.snapshot().estado, 'PAUSADO'); f.em(14000); p.pronto(p.c);
    f.em(19000); p.confirmar(p.c, p.t); assert.equal(f.motor.snapshot().tempoFaturavelMs, 15000);
    p.sair(p.c); p.sair(p.t); assert.equal(f.motor.snapshot().estado, 'PAUSADO');
    f.em(79000); assert.equal(f.motor.atualizar().encerramento.motivo, 'INTERRUPCAO_PROLONGADA');
    assert.equal(f.motor.snapshot().tempoFaturavelMs, 15000);
});

test('Proteção: reconexão exatamente aos 60 segundos não reabre atendimento', () => {
    const f = criarFixtureAtendimento(), p = iniciar(f); f.em(5000); p.confirmar(p.c, p.t); p.sair(p.t);
    for (let t = 10000; t < 65000; t += 5000) { f.em(t); p.confirmar(p.c); }
    f.em(65000); assert.throws(() => f.motor.abrirSessao(f.tarologo), /encerrado/);
    assert.equal(f.motor.snapshot().encerramento.encerradoEm, f.inicio + 65000);
});

test('Proteção: expiração não cobra a cauda sem heartbeat e avaliação tardia respeita prazos', () => {
    const f = criarFixtureAtendimento(), p = iniciar(f); f.em(5000); p.confirmar(p.c, p.t);
    f.em(600000); const s = f.motor.atualizar();
    assert.equal(s.encerramento.motivo, 'INTERRUPCAO_PROLONGADA');
    assert.equal(s.encerramento.encerradoEm, f.inicio + 5000 + POLITICA.validadePresencaMs + 60000);
    assert.equal(s.tempoFaturavelMs, 5000); assert.equal(s.encerramento.cobradoCentavos, 25);
});

test('Proteção: início atrasado não estende fimPrevisto nem cobra o período anterior', () => {
    const f = criarFixtureAtendimento({ deslocamento: 120000 }), p = iniciar(f);
    avancar(f, p, 120000, 600000); const s = f.motor.snapshot();
    assert.equal(s.encerramento.motivo, 'FIM_PREVISTO'); assert.equal(s.tempoFaturavelMs, 480000);
    assert.equal(s.encerramento.estornoCentavos, 600); assert.equal(s.encerramento.encerradoEm, f.inicio + 600000);
});

test('Proteção: múltiplas abas do mesmo papel não substituem o outro participante ou duplicam tempo', () => {
    const f = criarFixtureAtendimento(), p = iniciar(f);
    const aba = { ator: f.tarologo, sessaoId: f.motor.abrirSessao(f.tarologo).sessaoId, sequencia: 0 };
    p.pronto(aba); f.em(5000); p.confirmar(p.c, p.t, aba); p.sair(p.t);
    assert.equal(f.motor.snapshot().estado, 'EM_ATENDIMENTO'); f.em(10000); p.confirmar(p.c, aba);
    assert.equal(f.motor.snapshot().tempoFaturavelMs, 10000); p.sair(p.c);
    assert.equal(f.motor.snapshot().estado, 'PAUSADO');
});

test('Proteção: terceiro, admin, sessão trocada, evento atrasado e campos financeiros são recusados', () => {
    const f = criarFixtureAtendimento(), p = iniciar(f);
    for (const ator of [{ id: 99, tipo: 'CLIENTE' }, { id: 1, tipo: 'ADMIN' }]) assert.throws(() => f.motor.abrirSessao(ator), /autorizado/);
    assert.throws(() => f.motor.confirmarPresenca(f.cliente, { sessaoId: p.t.sessaoId, sequencia: 9 }), /Sessão/);
    assert.throws(() => f.motor.confirmarPresenca(f.cliente, { sessaoId: p.c.sessaoId, sequencia: p.c.sequencia }), /atrasado/);
    for (const extra of [{ agora: f.inicio + 10000 }, { valor: 0 }, { tempoFaturavelMs: 600000 }]) {
        assert.throws(() => f.motor.confirmarPresenca(f.cliente, { sessaoId: p.c.sessaoId, sequencia: 9, ...extra }), /Comando/);
    }
    assert.throws(() => f.motor.confirmarProntidao(f.cliente, { sessaoId: p.c.sessaoId, sequencia: 9, pronto: 'true' }), /Prontidão/);
    assert.equal(f.motor.snapshot().tempoFaturavelMs, 0);
});

test('Proteção: sessão expirada exige nova entrada; lote inválido não confirma parcialmente', () => {
    const f = criarFixtureAtendimento(), p = iniciar(f); f.em(15000);
    assert.throws(() => p.confirmar(p.c), /Sessão/); assert.equal(f.motor.snapshot().estado, 'PAUSADO');
    const novo = f.motor.abrirSessao(f.cliente); const antes = f.motor.snapshot();
    assert.throws(() => f.motor.confirmarPresencas([
        { ator: f.cliente, comando: { sessaoId: novo.sessaoId, sequencia: 1 } },
        { ator: f.tarologo, comando: { sessaoId: p.t.sessaoId, sequencia: 2 } }
    ]), /Sessão/);
    assert.deepEqual(f.motor.snapshot(), antes);
});

test('Proteção: revisão antiga não finaliza consulta retomada, e resultado terminal é imutável', () => {
    const f = criarFixtureAtendimento(), p = iniciar(f); const antiga = f.motor.snapshot().revisao;
    f.em(5000); p.confirmar(p.c, p.t); assert.throws(() => f.motor.finalizar(f.tarologo, { revisao: antiga }), /Revisão/);
    const s = f.motor.finalizar(f.tarologo, { revisao: f.motor.snapshot().revisao });
    assert.throws(() => { s.encerramento.estornoCentavos = 0; }, TypeError);
    assert.throws(() => { s.eventos.push({ tipo: 'FALSO' }); }, TypeError);
    f.em(999999); assert.deepEqual(f.motor.finalizar(f.tarologo, { revisao: antiga }).encerramento, s.encerramento);
    assert.deepEqual(f.motor.atualizar().encerramento, s.encerramento);
});

test('Proteção: aritmética exata e arredondamento único após vários intervalos', () => {
    const f = criarFixtureAtendimento({ tarifa: 1 }), p = iniciar(f); f.em(5000); p.confirmar(p.c, p.t); p.pronto(p.c, false);
    f.em(7000); p.pronto(p.c); f.em(12000); p.confirmar(p.c, p.t);
    const s = f.motor.finalizar(f.tarologo, { revisao: f.motor.snapshot().revisao });
    assert.equal(s.tempoFaturavelMs, 10000); assert.equal(s.encerramento.cobradoCentavos, 0); assert.equal(s.encerramento.estornoCentavos, 10);
    const r = calcularLiquidacao({ tarifaMinutoCentavos: 7, duracaoMinutos: 10, debitoOriginalCentavos: 70, tempoFaturavelMs: 10000 });
    assert.equal(r.cobradoCentavos, 1); assert.equal(r.estornoCentavos, 69);
    for (const tempo of [-1, 600001, 0.5, Infinity, NaN, '1000']) assert.throws(() => calcularLiquidacao({ tarifaMinutoCentavos: 7, duracaoMinutos: 10, debitoOriginalCentavos: 70, tempoFaturavelMs: tempo }));
});

test('Proteção: limites máximos e todos os resultados permanecem entre zero e o débito', () => {
    for (const tarifa of [1, 7, 300, 100000]) for (const minutos of [10, 240]) {
        const max = minutos * 60000, debito = tarifa * minutos;
        for (const tempo of [0, 1, 59999, 60000, max - 1, max]) {
            const r = calcularLiquidacao({ tarifaMinutoCentavos: tarifa, duracaoMinutos: minutos, debitoOriginalCentavos: debito, tempoFaturavelMs: tempo });
            assert.equal(r.cobradoCentavos + r.estornoCentavos, debito);
            assert.ok(r.cobradoCentavos >= 0 && r.estornoCentavos >= 0 && r.cobradoCentavos <= debito && r.estornoCentavos <= debito);
        }
    }
});

test('Proteção: contrato divergente, consulta encerrada e relógio regressivo são recusados', () => {
    const f = criarFixtureAtendimento();
    for (const mudar of [{ valorCentavos: 1 }, { fimPrevisto: f.consulta.dataHora }, { status: 'FINALIZADO' }, { valorMinutoCentavosAplicado: 0 }]) {
        assert.throws(() => criarMotorAtendimento({ consulta: { ...f.consulta, ...mudar }, debitoOriginalCentavos: 3000 }));
    }
    const antes = f.motor.snapshot(); f.motor.atualizar(); f.em(-1);
    assert.throws(() => f.motor.atualizar(), /regressivo/); assert.deepEqual(f.motor.snapshot(), antes);
});

test('Proteção memory simulada: finalizações concorrentes e repetições produzem um único estorno', async () => {
    const f = criarFixtureAtendimento(), p = iniciar(f); avancar(f, p, 0, 60000);
    const comando = { revisao: f.motor.snapshot().revisao };
    const resultados = await Promise.all(Array.from({ length: 12 }, () => f.encerrarELiquidar(f.tarologo, comando)));
    resultados.forEach(r => assert.deepEqual(r, resultados[0]));
    assert.equal(f.banco().saldoCentavos, 9700); assert.equal(f.banco().movimentos.filter(m => m.tipo === 'ESTORNO_CONSULTA').length, 1);
    assert.equal((await f.liquidar()).estadoLiquidacao, 'CONCLUIDA');
});

test('Proteção memory simulada: falhas de liquidação revertem tudo e preservam o corte do tempo', async () => {
    for (const ponto of ['apos-saldo', 'apos-movimento', 'antes-commit']) {
        const f = criarFixtureAtendimento(), p = iniciar(f); avancar(f, p, 0, 60000); const antes = f.banco(); f.injetarFalha(ponto);
        await assert.rejects(f.encerrarELiquidar(f.tarologo, { revisao: f.motor.snapshot().revisao }), /sintética/);
        assert.deepEqual(f.banco(), antes); assert.equal(f.motor.snapshot().encerramento.estadoLiquidacao, 'PENDENTE');
        f.em(999999); f.motor.atualizar(); const r = await f.liquidar(); assert.equal(r.tempoFaturavelMs, 60000); assert.equal(r.estornoCentavos, 2700);
    }
});

test('Proteção memory simulada: resposta perdida após commit recupera o mesmo resultado sem novo crédito', async () => {
    const f = criarFixtureAtendimento(), p = iniciar(f); avancar(f, p, 0, 60000); f.injetarFalha('resposta-perdida');
    await assert.rejects(f.encerrarELiquidar(f.tarologo, { revisao: f.motor.snapshot().revisao }), /resposta-perdida/);
    const antes = f.banco(); const r = await f.liquidar(); assert.deepEqual(f.banco(), antes); assert.deepEqual(r, antes.liquidacao);
});

test('Proteção memory simulada: limite de saldo e débito inconsistente não geram crédito', async () => {
    for (const config of [{ saldo: 2147483647 }, {}]) {
        const f = criarFixtureAtendimento(config); iniciar(f); if (!config.saldo) f.corromperDebito();
        const antes = f.banco(); await assert.rejects(f.encerrarELiquidar(f.tarologo, { revisao: f.motor.snapshot().revisao }));
        assert.deepEqual(f.banco(), antes); assert.equal(f.motor.snapshot().encerramento.cobradoCentavos, 0);
    }
});

test('Proteção: pausa perto do final respeita fimPrevisto antes da tolerância de reconexão', () => {
    const f = criarFixtureAtendimento(), p = iniciar(f); avancar(f, p, 0, 590000); p.sair(p.t);
    f.em(595000); p.confirmar(p.c); f.em(600000); const s = f.motor.atualizar();
    assert.equal(s.encerramento.motivo, 'FIM_PREVISTO'); assert.equal(s.encerramento.encerradoEm, f.inicio + 600000);
    assert.equal(s.tempoFaturavelMs, 590000); assert.equal(s.encerramento.estornoCentavos, 50);
});

test('Proteção: rejeita lotes repetidos, sessões em excesso, reutilização de sessão e entradas após fim', () => {
    const f = criarFixtureAtendimento(), p = iniciar(f);
    assert.throws(() => f.motor.confirmarPresencas([
        { ator: f.cliente, comando: { sessaoId: p.c.sessaoId, sequencia: 2 } },
        { ator: f.cliente, comando: { sessaoId: p.c.sessaoId, sequencia: 3 } }
    ]), /repetida/);
    for (let i = 1; i < 4; i++) f.motor.abrirSessao(f.cliente);
    assert.throws(() => f.motor.abrirSessao(f.cliente), /Limite/);
    p.sair(p.c); assert.throws(() => p.confirmar(p.c), /Sessão/);
    const g = criarFixtureAtendimento({ deslocamento: 600000 });
    assert.throws(() => g.motor.abrirSessao(g.cliente), /encerrado/);
    assert.equal(g.motor.snapshot().encerramento.estornoCentavos, 3000);
});

test('Proteção: acumula frações de centavo entre intervalos antes de arredondar', () => {
    const f = criarFixtureAtendimento({ tarifa: 7 }), p = iniciar(f);
    f.em(5000); p.confirmar(p.c, p.t); p.pronto(p.c, false); // 7*5000/60000 < 1 centavo
    f.em(6000); p.pronto(p.c); f.em(11000); p.confirmar(p.c, p.t);
    const s = f.motor.finalizar(f.tarologo, { revisao: f.motor.snapshot().revisao });
    assert.equal(s.encerramento.cobradoCentavos, 1); assert.equal(s.encerramento.estornoCentavos, 69);
});

test('Proteção memory simulada: cancelamento antes do início preserva devolução integral única', async () => {
    const f = criarFixtureAtendimento();
    const r = await Promise.all([f.cancelarELiquidar(f.cliente, { revisao: 0 }), f.cancelarELiquidar(f.tarologo, { revisao: 0 })]);
    assert.deepEqual(r[0], r[1]); assert.equal(r[0].motivo, 'CANCELAMENTO'); assert.equal(r[0].estornoCentavos, 3000);
    assert.equal(f.banco().saldoCentavos, 10000); assert.equal(f.banco().movimentos.length, 2);
    const g = criarFixtureAtendimento(); iniciar(g);
    assert.throws(() => g.motor.cancelar(g.cliente, { revisao: g.motor.snapshot().revisao }), /antes do início/);
});

test('Proteção memory simulada: encerramento automático e manual disputam o mesmo resultado', async () => {
    const f = criarFixtureAtendimento(), p = iniciar(f); avancar(f, p, 0, 595000); f.em(600000);
    const comando = { revisao: f.motor.snapshot().revisao };
    const [r1, r2] = await Promise.all([f.encerrarELiquidar(f.tarologo, comando), f.liquidar()]);
    assert.deepEqual(r1, r2); assert.equal(r1.motivo, 'FIM_PREVISTO'); assert.equal(r1.estornoCentavos, 25);
    assert.equal(f.banco().movimentos.length, 2);
});

test('Proteção: sequências determinísticas de presença preservam soma de intervalos, limites e imutabilidade', () => {
    for (let semente = 1; semente <= 6; semente++) {
        let x = semente;
        const aleatorio = () => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return x; };
        const f = criarFixtureAtendimento({ tarifa: 7 }), p = iniciar(f);
        let anterior = 0;
        for (let ms = 5000; ms <= 600000; ms += 5000) {
            f.em(ms); f.motor.atualizar();
            let atual = f.motor.snapshot();
            if (atual.estado === 'ENCERRADO') break;
            for (const participante of [p.c, p.t]) {
                if (!atual.presencas.some(s => s.id === participante.sessaoId)) {
                    participante.sessaoId = f.motor.abrirSessao(participante.ator).sessaoId; participante.sequencia = 0; p.pronto(participante);
                }
            }
            if (aleatorio() % 7 === 0) p.pronto(p.c, false);
            else if (aleatorio() % 4 === 0) p.pronto(p.c);
            else p.confirmar(p.c, p.t);
            atual = f.motor.snapshot();
            const soma = atual.intervalos.reduce((total, i) => total + i.fimEm - i.inicioEm, 0) +
                (atual.intervaloAberto ? atual.intervaloAberto.cursor - atual.intervaloAberto.inicio : 0);
            assert.equal(atual.tempoFaturavelMs, soma); assert.ok(soma >= anterior && soma <= 600000); anterior = soma;
            for (let i = 1; i < atual.intervalos.length; i++) assert.ok(atual.intervalos[i].inicioEm >= atual.intervalos[i - 1].fimEm);
        }
        const r = f.motor.snapshot().encerramento;
        assert.ok(r); assert.equal(r.cobradoCentavos + r.estornoCentavos, 70);
        f.em(900000); assert.deepEqual(f.motor.atualizar().encerramento, r);
    }
});
