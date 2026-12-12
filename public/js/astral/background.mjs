import { qualidade } from './config.mjs';
import { criarLoop } from './animation.mjs';

const instancias = new WeakMap();
const carregarPadrao = () => import('./scene.mjs').then(m => m.criarCena);

export function iniciarAstral(host, { win = window, doc = document, carregarCena = carregarPadrao } = {}) {
    if (instancias.has(host)) return instancias.get(host);
    const reduzir = win.matchMedia('(prefers-reduced-motion: reduce)');
    const toque = win.matchMedia('(pointer: coarse)');
    const eventos = [];
    let cena = null, canvas = null, context = null, idle = null, resizeFrame = null;
    let destruido = false, falhou = false, carregando = false, geracao = 0;
    const q = () => qualidade({ width: win.innerWidth, height: win.innerHeight, pixelRatio: win.devicePixelRatio,
        coarse: toque.matches, cores: win.navigator.hardwareConcurrency || 4 });
    const permitido = () => !destruido && !falhou && !reduzir.matches && !doc.hidden;
    const ouvir = (alvo, nome, fn) => { alvo.addEventListener(nome, fn); eventos.push(() => alvo.removeEventListener(nome, fn)); };
    const loop = criarLoop({ request: fn => win.requestAnimationFrame(fn), cancel: id => win.cancelAnimationFrame(id),
        fps: q().fps, render: tempo => {
            try { cena?.render(tempo); }
            catch { falhou = true; desmontar(); }
        } });

    function desmontar() {
        geracao++; loop.parar();
        cena?.dispose(); cena = null;
        canvas?.removeEventListener('webglcontextlost', perdeuContexto);
        canvas?.remove(); canvas = null;
        try { context?.getExtension('WEBGL_lose_context')?.loseContext(); } catch { /* Contexto ja perdido. */ }
        context = null; host.dataset.state = 'fallback';
    }
    function perdeuContexto(e) { e.preventDefault(); falhou = true; desmontar(); }
    async function preparar() {
        if (!permitido() || carregando) return;
        if (cena) { loop.iniciar(); return; }
        carregando = true;
        const versao = geracao;
        try {
            canvas = doc.createElement('canvas'); canvas.setAttribute('aria-hidden', 'true');
            context = canvas.getContext('webgl2', { alpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'low-power' });
            if (!context) { falhou = true; desmontar(); return; }
            host.dataset.state = 'loading';
            const criar = await carregarCena();
            if (versao !== geracao || !permitido()) return;
            cena = criar({ canvas, context, quality: q() });
            canvas.addEventListener('webglcontextlost', perdeuContexto);
            host.append(canvas); host.dataset.state = 'webgl';
            loop.setFPS(q().fps); loop.iniciar();
        } catch { if (!destruido && versao === geracao) { falhou = true; desmontar(); } }
        finally {
            carregando = false;
            if (!cena && canvas) desmontar();
            if (versao !== geracao && permitido()) programar();
        }
    }
    function cancelarIdle() {
        if (idle === null) return;
        if (win.cancelIdleCallback) win.cancelIdleCallback(idle); else win.clearTimeout(idle);
        idle = null;
    }
    function programar() {
        if (!permitido() || idle !== null || carregando) return;
        const executar = () => { idle = null; preparar(); };
        idle = win.requestIdleCallback ? win.requestIdleCallback(executar, { timeout: 1800 }) : win.setTimeout(executar, 150);
    }
    function sincronizar() {
        cancelarIdle();
        if (reduzir.matches) desmontar();
        else if (doc.hidden) {
            geracao++; loop.parar();
            if (resizeFrame !== null) win.cancelAnimationFrame(resizeFrame);
            resizeFrame = null;
        }
        else if (cena) loop.iniciar();
        else programar();
    }
    function redimensionar() {
        if (resizeFrame !== null || !cena || doc.hidden) return;
        resizeFrame = win.requestAnimationFrame(() => {
            resizeFrame = null;
            if (cena) { const config = q(); cena.resize(config); loop.setFPS(config.fps); }
        });
    }
    function rota() { host.classList.toggle('astral-quiet', /^#\/(cliente|tarologo|admin|atendimento)(?:$|[/?])/.test(win.location.hash)); }
    ouvir(doc, 'visibilitychange', sincronizar);
    ouvir(reduzir, 'change', sincronizar);
    ouvir(toque, 'change', redimensionar);
    ouvir(win, 'resize', redimensionar);
    ouvir(win, 'hashchange', rota);
    ouvir(win, 'pointermove', e => {
        if (cena && permitido() && q().parallax && e.pointerType === 'mouse') {
            cena.pointer(e.clientX / win.innerWidth * 2 - 1, 1 - e.clientY / win.innerHeight * 2);
        }
    });
    ouvir(doc, 'pointerleave', () => cena?.pointer(0, 0, false));
    ouvir(win, 'pagehide', e => {
        if (!e.persisted) { controle.dispose(); return; }
        cancelarIdle(); geracao++; loop.parar();
    });
    ouvir(win, 'pageshow', sincronizar);
    const controle = { dispose() {
        if (destruido) return;
        destruido = true; cancelarIdle();
        if (resizeFrame !== null) win.cancelAnimationFrame(resizeFrame);
        desmontar(); eventos.forEach(fn => fn()); instancias.delete(host);
    } };
    instancias.set(host, controle);
    host.dataset.state = 'fallback'; rota(); programar();
    return controle;
}

if (typeof document !== 'undefined') {
    const host = document.getElementById('astral-background');
    if (host) iniciarAstral(host);
}
