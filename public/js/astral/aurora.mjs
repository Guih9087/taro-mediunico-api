// Faixas diagonais sobrepostas, com filetes e focos de luz inspirados na referencia.
export const auroraVertex = `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = vec4(position.xy, 0.99, 1.0); }
`;
export const auroraFragment = `
    uniform float uTime;
    uniform float uBands;
    uniform vec2 uPointer;
    uniform float uInteraction;
    varying vec2 vUv;
    void main() {
        float x = vUv.x;
        float y = vUv.y;
        float top = 1.04 - 0.49 * smoothstep(0.43, 1.05, x)
            + sin(x * 13.0 + uTime * 0.18) * 0.041;
        float bottom = 0.63 - 1.42 * x
            + sin(x * 15.0 - uTime * 0.16) * 0.055;
        float bend = (uPointer.y + uPointer.x * sin(x * 6.0)) * uInteraction * 0.012;
        top += bend;
        bottom -= bend * 0.8;
        float topMask = smoothstep(0.43, 0.62, x);
        float bottomMask = 1.0 - smoothstep(0.38, 0.62, x);
        float fabric = 0.0;
        float rim = 0.0;
        for (int i = 0; i < 4; i++) {
            if (float(i) >= uBands) break;
            float layer = float(i);
            float fold = sin(x * 17.0 + layer * 1.9 + uTime * 0.13) * (0.014 + layer * 0.012)
                + sin(x * 8.0 - layer * 1.2 - uTime * 0.09) * 0.012;
            float shift = layer * 0.05 + fold;
            float a = y - top - shift;
            float b = y - bottom + shift;
            float width = 0.038 + layer * 0.012 + sin(x * 9.0 + uTime * 0.11 + layer) * 0.005;
            fabric += exp(-pow((a - width * 0.65) / width, 2.0)) * topMask * 0.2;
            fabric += exp(-pow((b + width * 0.65) / width, 2.0)) * bottomMask * 0.2;
            rim += exp(-pow(a / 0.0012, 2.0)) * topMask * 0.2;
            rim += exp(-pow(b / 0.0014, 2.0)) * bottomMask * 0.21;
        }
        float glowA = exp(-dot((vUv - vec2(0.76, top + 0.012)) / vec2(0.052, 0.095),
                              (vUv - vec2(0.76, top + 0.012)) / vec2(0.052, 0.095)));
        float glowB = exp(-dot((vUv - vec2(0.23, bottom - 0.015)) / vec2(0.055, 0.09),
                              (vUv - vec2(0.23, bottom - 0.015)) / vec2(0.055, 0.09)));
        float glow = (glowA + glowB) * 0.6;
        float sky = (1.0 - y) * 0.09;
        vec3 color = mix(vec3(0.52, 0.29, 0.72), vec3(1.0, 0.77, 0.5), clamp(rim + glow, 0.0, 1.0));
        gl_FragColor = vec4(color, clamp(fabric + rim + glow + sky, 0.0, 0.75));
    }
`;
