import { WebGLRenderer, Scene, PerspectiveCamera, BufferGeometry, BufferAttribute, ShaderMaterial, Points, AdditiveBlending, Color, LineSegments, PlaneGeometry, Mesh, Vector2 } from '/vendor/three/three.module.js';
import { particulas, constelacoes } from './config.mjs';
import { auroraVertex, auroraFragment } from './aurora.mjs';
import { criarInteracao, interactionVertex } from './interaction.mjs';

const vertexShader = `
    attribute float aSize;
    attribute float aPhase;
    attribute float aSpeed;
    uniform float uTime;
    uniform float uRatio;
    varying float vGlow;
    ${interactionVertex}
    void main() {
        float proximidade;
        vec4 p = posicaoAstral(proximidade);
        gl_Position = projectionMatrix * p;
        gl_PointSize = clamp(aSize * uRatio * (145.0 / -p.z), 1.5, 22.0 * uRatio);
        float edge = smoothstep(0.18, 0.48, abs(gl_Position.x / gl_Position.w * 0.5));
        vGlow = (0.28 + 0.72 * (0.5 + 0.5 * sin(uTime * aSpeed + aPhase))) * mix(0.58, 1.0, edge);
        vGlow += proximidade * 0.28;
    }
`;
const fragmentShader = `
    uniform vec3 uGold;
    varying float vGlow;
    void main() {
        vec2 p = gl_PointCoord - 0.5;
        float r = dot(p, p);
        float core = exp(-r * 42.0);
        float rays = exp(-abs(p.x) * 65.0) * exp(-abs(p.y) * 7.0)
                   + exp(-abs(p.y) * 65.0) * exp(-abs(p.x) * 7.0);
        float light = core + exp(-r * 10.0) * 0.36 + rays * 0.22;
        float alpha = min(light * vGlow * 1.2, 1.0);
        if (alpha < 0.025) discard;
        gl_FragColor = vec4(uGold, alpha);
    }
`;

export function criarCena({ canvas, context, quality }) {
    let renderer, geometry, material, points, lineGeometry, lineMaterial, lines, waveGeometry, waveMaterial;
    const scene = new Scene(), camera = new PerspectiveCamera(60, quality.width / quality.height, 1, 400);
    const interacao = criarInteracao();
    let anterior = 0;
    const interactionUniforms = { uPointer: { value: new Vector2() }, uInteraction: { value: 0 },
        uAspect: { value: quality.width / quality.height } };
    function geometria(q) {
        const data = particulas(q.count, q.width / q.height);
        const constellation = constelacoes(q.width / q.height, !q.parallax);
        data.positions.set(constellation.positions);
        for (let i = 0; i < constellation.positions.length / 3; i++) {
            const destaque = [6, 8, 12, 17].includes(i);
            data.sizes[i] = destaque ? (q.parallax ? 18 : 11) : 5;
        }
        const g = new BufferGeometry();
        for (const [nome, array, tamanho] of [['position', data.positions, 3], ['aSize', data.sizes, 1], ['aPhase', data.phases, 1], ['aSpeed', data.speeds, 1]]) {
            g.setAttribute(nome, new BufferAttribute(array, tamanho));
        }
        return g;
    }
    const dispose = () => {
        geometry?.dispose(); material?.dispose(); lineGeometry?.dispose(); lineMaterial?.dispose();
        waveGeometry?.dispose(); waveMaterial?.dispose(); renderer?.dispose();
    };
    try {
        renderer = new WebGLRenderer({ canvas, context, alpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'low-power' });
        renderer.setClearColor(0x110d20, 0);
        geometry = geometria(quality);
        material = new ShaderMaterial({ vertexShader, fragmentShader, transparent: true, depthWrite: false, depthTest: false,
            blending: AdditiveBlending, uniforms: { ...interactionUniforms, uTime: { value: 0 }, uRatio: { value: quality.pixelRatio }, uGold: { value: new Color('#ffe0a3') } } });
        points = new Points(geometry, material); points.frustumCulled = false; scene.add(points);
        lineGeometry = new BufferGeometry();
        lineMaterial = new ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false,
            uniforms: { ...interactionUniforms, uGold: { value: new Color('#e8ce8a') } },
            vertexShader: `${interactionVertex}
                void main() { float proximidade; gl_Position = projectionMatrix * posicaoAstral(proximidade); }`,
            fragmentShader: 'uniform vec3 uGold; void main() { gl_FragColor = vec4(uGold, 0.42); }' });
        lines = new LineSegments(lineGeometry, lineMaterial); lines.renderOrder = -1; lines.frustumCulled = false; scene.add(lines);
        waveGeometry = new PlaneGeometry(2, 2);
        waveMaterial = new ShaderMaterial({ vertexShader: auroraVertex, fragmentShader: auroraFragment, transparent: true,
            depthTest: false, depthWrite: false, blending: AdditiveBlending, uniforms: { ...interactionUniforms, uTime: { value: 0 }, uBands: { value: 4 } } });
        const waves = new Mesh(waveGeometry, waveMaterial); waves.frustumCulled = false; waves.renderOrder = -2; scene.add(waves);
        resize(quality);
    } catch (e) { dispose(); throw e; }
    function resize(q) {
        quality = q;
        camera.aspect = q.width / q.height; camera.updateProjectionMatrix();
        interactionUniforms.uAspect.value = camera.aspect;
        renderer.setPixelRatio(q.pixelRatio); renderer.setSize(q.width, q.height, false);
        const nova = geometria(q); geometry.dispose(); geometry = nova; points.geometry = nova;
        material.uniforms.uRatio.value = q.pixelRatio;
        lineGeometry.dispose(); lineGeometry = new BufferGeometry();
        lineGeometry.setAttribute('position', new BufferAttribute(constelacoes(q.width / q.height, !q.parallax).segments, 3));
        lines.geometry = lineGeometry; waveMaterial.uniforms.uBands.value = q.parallax ? 4 : 2;
    }
    return {
        render(tempo) {
            const movimento = interacao.atualizar(tempo - anterior, quality.parallax);
            anterior = tempo;
            interactionUniforms.uPointer.value.set(movimento.x, movimento.y);
            interactionUniforms.uInteraction.value = movimento.forca;
            material.uniforms.uTime.value = tempo;
            points.rotation.z = Math.sin(tempo * .025) * .015;
            points.position.y = Math.sin(tempo * .035) * 1.3;
            lines.rotation.z = points.rotation.z; lines.position.y = points.position.y;
            waveMaterial.uniforms.uTime.value = tempo;
            camera.position.x = movimento.x * 4.5;
            camera.position.y = movimento.y * 3;
            renderer.render(scene, camera);
        },
        resize,
        pointer(x, y, ativa = true) { interacao.apontar(x, y, ativa); },
        dispose
    };
}
