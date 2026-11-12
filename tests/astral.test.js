'use strict';
process.env.DATABASE_MODE = 'memory';
process.env.NODE_ENV = 'test';
const { test } = require('node:test');
const assert = require('node:assert/strict');

class Alvo {
    constructor() { this.listeners = new Map(); }
    addEventListener(nome, fn) { if (!this.listeners.has(nome)) this.listeners.set(nome, new Set()); this.listeners.get(nome).add(fn); }
    removeEventListener(nome, fn) { this.listeners.get(nome)?.delete(fn); }
    emitir(nome, evento = {}) { for (const fn of this.listeners.get(nome) || []) fn(evento); }
    get total() { return [...this.listeners.values()].reduce((s, v) => s + v.size, 0); }
}
function ambiente({ reduzido = false, webgl = true } = {}) {
    const win = new Alvo(), doc = new Alvo(), media = new Alvo(), toque = new Alvo();
    media.matches = reduzido; toque.matches = false;
    Object.assign(win, { innerWidth: 1400, innerHeight: 900, devicePixelRatio: 2, navigator: { hardwareConcurrency: 8 }, location: { hash: '#/inicio' },
        matchMedia: q => q.includes('reduced-motion') ? media : toque });
    const raf = new Map(), idle = new Map(); let id = 0, contextos = 0;
    win.requestAnimationFrame = fn => { raf.set(++id, fn); return id; }; win.cancelAnimationFrame = n => raf.delete(n);
    win.setTimeout = fn => { idle.set(++id, fn); return id; }; win.clearTimeout = n => idle.delete(n);
    doc.hidden = false;
    const host = { dataset: {}, children: [], classList: { toggle(nome, valor) { host[nome] = valor; } }, append(canvas) { this.children.push(canvas); } };
    doc.createElement = () => Object.assign(new Alvo(), { setAttribute() {},
        getContext: () => { contextos++; return webgl ? { getExtension: () => ({ loseContext() {} }) } : null; },
        remove() { host.children = host.children.filter(c => c !== this); } });
    return { win, doc, media, toque, host, raf, idle, get contextos() { return contextos; },
        async preparar() { for (const fn of idle.values()) fn(); idle.clear(); await new Promise(resolve => setImmediate(resolve)); } };
}
test('Astral: quantidade, DPR e orcamento de pixels se adaptam ao dispositivo', async () => {
    const { qualidade, particulas } = await import('../public/js/astral/config.mjs');
    const desk = qualidade({ width: 1920, height: 1080, pixelRatio: 3 });
    const mobile = qualidade({ width: 390, height: 844, pixelRatio: 3, coarse: true });
    assert.ok(mobile.count < desk.count); assert.equal(mobile.pixelRatio, 1); assert.equal(mobile.parallax, false);
    assert.ok(1920 * 1080 * desk.pixelRatio ** 2 <= 1600001);
    const campo = particulas(80, 1.5);
    assert.equal(campo.positions.length, 240);
    assert.ok(campo.sizes.every(n => Number.isFinite(n) && n >= 2 && n <= 8.21));
    assert.ok(new Set(campo.phases).size > 60); assert.ok(new Set(campo.speeds).size > 60);
});
test('Astral: constelacoes ficam nas margens e mobile reduz vertices sem aumentar estrelas', async () => {
    const { constelacoes, qualidade } = await import('../public/js/astral/config.mjs');
    const desktop = constelacoes(1.5), mobile = constelacoes(.5, true);
    assert.equal(desktop.positions.length / 3, 22); assert.equal(mobile.positions.length / 3, 12);
    assert.ok(mobile.segments.length < desktop.segments.length);
    for (let i = 0; i < desktop.positions.length; i += 3) {
        const xNormal = desktop.positions[i] / (120 * Math.tan(Math.PI / 6) * 1.5);
        assert.ok(Math.abs(xNormal) >= .41 && Math.abs(xNormal) <= .96001);
    }
    for (let i = 0; i < mobile.positions.length; i += 3) {
        const escala = 120 * Math.tan(Math.PI / 6);
        assert.ok(Math.abs(mobile.positions[i] / (escala * .5)) >= .57);
        assert.ok(mobile.positions[i + 1] / escala > .5);
    }
    assert.equal(qualidade({ width: 1440, height: 900 }).count, 620);
    assert.equal(qualidade({ width: 390, height: 844 }).count, 190);
});
test('Astral: loop e idempotente, limita FPS e nao acumula tempo oculto', async () => {
    const { criarLoop } = await import('../public/js/astral/animation.mjs');
    const a = ambiente(), tempos = [];
    const loop = criarLoop({ request: a.win.requestAnimationFrame, cancel: a.win.cancelAnimationFrame, render: t => tempos.push(t), fps: 30 });
    loop.iniciar(); loop.iniciar(); assert.equal(a.raf.size, 1);
    const tick = t => { const fn = [...a.raf.values()][0]; a.raf.clear(); fn(t); };
    tick(0); tick(16); tick(34); assert.equal(tempos.length, 2);
    loop.parar(); assert.equal(a.raf.size, 0);
    loop.iniciar(); tick(50000); assert.equal(tempos.at(-1), tempos.at(-2)); loop.parar();
});

test('Astral: mouse suavizado independe do FPS, retorna ao repouso e desliga no mobile', async () => {
    const { criarInteracao } = await import('../public/js/astral/interaction.mjs');
    const simular = fps => {
        const mouse = criarInteracao(); mouse.apontar(4, -8);
        let estado;
        for (let i = 0; i < fps; i++) estado = mouse.atualizar(1 / fps);
        return { mouse, estado };
    };
    const a = simular(30), b = simular(60);
    assert.ok(Math.abs(a.estado.x - b.estado.x) < 1e-10);
    assert.ok(a.estado.x > .99 && a.estado.x <= 1);
    assert.ok(a.estado.y >= -1 && a.estado.y < -.99);
    a.mouse.apontar(0, 0, false);
    for (let i = 0; i < 60; i++) a.estado = a.mouse.atualizar(1 / 30);
    assert.ok(Math.abs(a.estado.x) < .001 && a.estado.forca < .001);
    b.mouse.apontar(1, 1);
    assert.deepEqual(b.mouse.atualizar(1, false), { x: 0, y: 0, forca: 0 });
    b.mouse.apontar(NaN, Infinity);
    const invalido = b.mouse.atualizar(NaN);
    assert.ok(Object.values(invalido).every(Number.isFinite));
});

test('Astral: apenas mouse desktop visivel interage e sair da pagina encerra a influencia', async () => {
    const { iniciarAstral } = await import('../public/js/astral/background.mjs');
    const a = ambiente(), movimentos = [];
    const c = iniciarAstral(a.host, { win: a.win, doc: a.doc, carregarCena: async () => () => ({
        render() {}, resize() {}, dispose() {}, pointer(...args) { movimentos.push(args); }
    }) });
    await a.preparar();
    const evento = { clientX: 1400, clientY: 900, pointerType: 'mouse' };
    a.win.emitir('pointermove', { ...evento, pointerType: 'touch' }); assert.equal(movimentos.length, 0);
    a.win.emitir('pointermove', evento); assert.deepEqual(movimentos, [[1, -1]]);
    a.doc.emitir('pointerleave'); assert.deepEqual(movimentos.at(-1), [0, 0, false]);
    a.doc.hidden = true; a.win.emitir('pointermove', evento); assert.equal(movimentos.length, 2);
    a.doc.hidden = false; a.toque.matches = true;
    a.win.emitir('pointermove', evento); assert.equal(movimentos.length, 2);
    c.dispose(); assert.equal(a.win.total + a.doc.total, 0);
});
test('Astral: uma instancia, pausa em aba oculta, retoma e descarta listeners/GPU', async () => {
    const { iniciarAstral } = await import('../public/js/astral/background.mjs');
    const a = ambiente(); let criacoes = 0, descartes = 0;
    const deps = { win: a.win, doc: a.doc, carregarCena: async () => () => { criacoes++; return { render() {}, pointer() {}, resize() {}, dispose() { descartes++; } }; } };
    const c = iniciarAstral(a.host, deps);
    assert.equal(iniciarAstral(a.host, deps), c); await a.preparar();
    assert.equal(criacoes, 1); assert.equal(a.raf.size, 1); assert.equal(a.host.children.length, 1);
    a.doc.hidden = true; a.doc.emitir('visibilitychange'); assert.equal(a.raf.size, 0);
    a.doc.hidden = false; a.doc.emitir('visibilitychange'); assert.equal(a.raf.size, 1); assert.equal(criacoes, 1);
    a.win.location.hash = '#/cliente'; a.win.emitir('hashchange'); assert.equal(a.host['astral-quiet'], true);
    c.dispose(); c.dispose(); assert.equal(descartes, 1); assert.equal(a.raf.size, 0);
    assert.equal(a.win.total + a.doc.total + a.media.total + a.toque.total, 0); assert.equal(a.host.children.length, 0);
});
test('Astral: movimento reduzido nao carrega Three e alternancia remove a cena', async () => {
    const { iniciarAstral } = await import('../public/js/astral/background.mjs');
    const a = ambiente({ reduzido: true }); let cargas = 0, descartes = 0;
    const c = iniciarAstral(a.host, { win: a.win, doc: a.doc, carregarCena: async () => {
        cargas++; return () => ({ render() {}, pointer() {}, resize() {}, dispose() { descartes++; } });
    } });
    await a.preparar(); assert.equal(cargas, 0); assert.equal(a.contextos, 0);
    a.media.matches = false; a.media.emitir('change'); await a.preparar(); assert.equal(cargas, 1);
    a.media.matches = true; a.media.emitir('change'); assert.equal(a.raf.size, 0); assert.equal(descartes, 1);
    assert.equal(a.host.dataset.state, 'fallback'); c.dispose();
});
test('Astral: WebGL ausente e erro de importacao mantem fallback sem loop', async () => {
    const { iniciarAstral } = await import('../public/js/astral/background.mjs');
    for (const webgl of [false, true]) {
        const a = ambiente({ webgl });
        const c = iniciarAstral(a.host, { win: a.win, doc: a.doc, carregarCena: async () => { throw new Error('falha de rede'); } });
        await a.preparar(); assert.equal(a.host.dataset.state, 'fallback'); assert.equal(a.raf.size, 0); c.dispose();
    }
});
test('Astral: cancelamento durante importacao nao cria cena obsoleta', async () => {
    const { iniciarAstral } = await import('../public/js/astral/background.mjs');
    const a = ambiente(); let concluir, criacoes = 0;
    const c = iniciarAstral(a.host, { win: a.win, doc: a.doc, carregarCena: () => new Promise(resolve => { concluir = resolve; }) });
    await a.preparar(); c.dispose(); concluir(() => { criacoes++; });
    await new Promise(resolve => setImmediate(resolve)); assert.equal(criacoes, 0); assert.equal(a.raf.size, 0);
});
test('Astral: perda de contexto e pagehide final descartam os recursos', async () => {
    const { iniciarAstral } = await import('../public/js/astral/background.mjs');
    for (const perder of [true, false]) {
        const a = ambiente(); let descartes = 0;
        const c = iniciarAstral(a.host, { win: a.win, doc: a.doc, carregarCena: async () => () => ({ render() {}, pointer() {}, resize() {}, dispose() { descartes++; } }) });
        await a.preparar();
        if (perder) a.host.children[0].emitir('webglcontextlost', { preventDefault() {} });
        else a.win.emitir('pagehide', { persisted: false });
        assert.equal(descartes, 1); assert.equal(a.raf.size, 0); assert.equal(a.host.dataset.state, 'fallback'); c.dispose();
    }
});

test('Astral: falha tardia de importacao descartada nao interfere na nova instancia', async () => {
    const { iniciarAstral } = await import('../public/js/astral/background.mjs');
    const a = ambiente(); let rejeitar;
    const antigo = iniciarAstral(a.host, { win: a.win, doc: a.doc, carregarCena: () => new Promise((_resolve, reject) => { rejeitar = reject; }) });
    await a.preparar(); antigo.dispose();
    const novo = iniciarAstral(a.host, { win: a.win, doc: a.doc, carregarCena: async () => () => ({ render() {}, resize() {}, pointer() {}, dispose() {} }) });
    await a.preparar(); rejeitar(new Error('carregamento antigo')); await new Promise(resolve => setImmediate(resolve));
    assert.equal(a.host.dataset.state, 'webgl'); assert.equal(a.host.children.length, 1); assert.equal(a.raf.size, 1); novo.dispose();
});
