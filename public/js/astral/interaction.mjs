// A cena consome este estado no unico loop de renderizacao existente.
export function criarInteracao() {
    let x = 0, y = 0, forca = 0, alvoX = 0, alvoY = 0, ativa = false;
    const limitar = valor => Number.isFinite(valor) ? Math.max(-1, Math.min(1, valor)) : 0;
    return {
        apontar(px, py, presente = true) {
            ativa = presente;
            alvoX = presente ? limitar(px) : 0;
            alvoY = presente ? limitar(py) : 0;
        },
        atualizar(delta, habilitada = true) {
            if (!habilitada) { x = y = forca = alvoX = alvoY = 0; ativa = false; }
            const passo = 1 - Math.exp(-Math.max(0, Math.min(Number.isFinite(delta) ? delta : 0, .1)) * 5);
            x += (alvoX - x) * passo;
            y += (alvoY - y) * passo;
            forca += ((ativa ? 1 : 0) - forca) * passo;
            return { x, y, forca };
        }
    };
}

// Particulas e extremidades das linhas recebem exatamente a mesma deformacao.
export const interactionVertex = `
    uniform vec2 uPointer;
    uniform float uInteraction;
    uniform float uAspect;
    vec4 posicaoAstral(out float proximidade) {
        vec4 p = modelViewMatrix * vec4(position, 1.0);
        vec4 clip = projectionMatrix * p;
        vec2 delta = clip.xy / clip.w - uPointer;
        delta.x *= uAspect;
        proximidade = (1.0 - smoothstep(0.0, 0.32, length(delta))) * uInteraction;
        p.xy += vec2(delta.x / uAspect, delta.y) * proximidade * 8.0;
        return p;
    }
`;
