// Um unico plano, sem texturas ou pos-processamento. O centro e descartado cedo.
export const auroraVertex = `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = vec4(position.xy, 0.99, 1.0); }
`;
export const auroraFragment = `
    uniform float uTime;
    uniform float uBands;
    varying vec2 vUv;
    void main() {
        if (vUv.x > 0.24 && vUv.x < 0.76) discard;
        float edge = min(vUv.x, 1.0 - vUv.x);
        float side = step(0.5, vUv.x);
        float light = 0.0;
        for (int i = 0; i < 4; i++) {
            if (float(i) >= uBands) break;
            float phase = float(i) * 0.9 + side * 2.4;
            float curve = 0.018 + float(i) * 0.035
                + sin(vUv.y * 5.0 + phase + uTime * 0.045) * 0.027
                + sin(vUv.y * 10.0 - uTime * 0.025 + phase) * 0.009;
            float distanceToRibbon = (edge - curve) / (0.012 + float(i) * 0.004);
            light += exp(-distanceToRibbon * distanceToRibbon) * 0.14;
        }
        float fade = (1.0 - smoothstep(0.13, 0.24, edge)) * (0.65 + 0.35 * sin(vUv.y * 3.0 + 0.6));
        vec3 purple = mix(vec3(0.34, 0.12, 0.61), vec3(0.68, 0.39, 0.82), light);
        gl_FragColor = vec4(purple, light * fade);
    }
`;
