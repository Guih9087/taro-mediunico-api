// Um unico RAF pendente; tempo avanca somente enquanto o efeito esta ativo.
export function criarLoop({ request, cancel, render, fps = 30 }) {
    let frame = null, ativo = false, anterior = null, tempo = 0;
    function tick(agora) {
        frame = null;
        if (!ativo) return;
        if (anterior === null || agora - anterior >= 1000 / fps - .5) {
            tempo += anterior === null ? 0 : Math.min((agora - anterior) / 1000, .1);
            anterior = agora;
            render(tempo);
        }
        if (ativo) frame = request(tick);
    }
    return {
        iniciar() { if (ativo) return; ativo = true; anterior = null; frame = request(tick); },
        parar() { ativo = false; if (frame !== null) cancel(frame); frame = null; anterior = null; },
        setFPS(valor) { fps = valor; },
        get ativo() { return ativo; }
    };
}
