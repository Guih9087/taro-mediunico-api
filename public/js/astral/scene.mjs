import { WebGLRenderer, Scene, PerspectiveCamera, BufferGeometry, BufferAttribute, ShaderMaterial, Points, AdditiveBlending, Color, LineSegments, LineBasicMaterial, PlaneGeometry, Mesh } from '/vendor/three/three.module.js';
import { particulas, constelacoes } from './config.mjs';
import { auroraVertex, auroraFragment } from './aurora.mjs';

const vertexShader = `
    attribute float aSize;
    attribute float aPhase;
    attribute float aSpeed;
    uniform float uTime;
    uniform float uRatio;
    varying float vGlow;
    void main() {
        vec4 p = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * p;
        gl_PointSize = clamp(aSize * uRatio * (145.0 / -p.z), 1.5, 11.0 * uRatio);
        float edge = smoothstep(0.18, 0.48, abs(gl_Position.x / gl_Position.w * 0.5));
        vGlow = (0.28 + 0.72 * (0.5 + 0.5 * sin(uTime * aSpeed + aPhase))) * mix(0.58, 1.0, edge);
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
    const pointer = { x: 0, y: 0 };
    function geometria(q) {
        const data = particulas(q.count, q.width / q.height);
        const constellation = constelacoes(q.width / q.height, !q.parallax);
        data.positions.set(constellation.positions);
        for (let i = 0; i < constellation.positions.length / 3; i++) data.sizes[i] = 6.8;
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
            blending: AdditiveBlending, uniforms: { uTime: { value: 0 }, uRatio: { value: quality.pixelRatio }, uGold: { value: new Color('#ffe0a3') } } });
        points = new Points(geometry, material); points.frustumCulled = false; scene.add(points);
        lineGeometry = new BufferGeometry();
        lineMaterial = new LineBasicMaterial({ color: '#dfbd7d', transparent: true, opacity: .3, depthTest: false, depthWrite: false });
        lines = new LineSegments(lineGeometry, lineMaterial); lines.renderOrder = -1; lines.frustumCulled = false; scene.add(lines);
        waveGeometry = new PlaneGeometry(2, 2);
        waveMaterial = new ShaderMaterial({ vertexShader: auroraVertex, fragmentShader: auroraFragment, transparent: true,
            depthTest: false, depthWrite: false, blending: AdditiveBlending, uniforms: { uTime: { value: 0 }, uBands: { value: 4 } } });
        const waves = new Mesh(waveGeometry, waveMaterial); waves.frustumCulled = false; waves.renderOrder = -2; scene.add(waves);
        resize(quality);
    } catch (e) { dispose(); throw e; }
    function resize(q) {
        quality = q;
        camera.aspect = q.width / q.height; camera.updateProjectionMatrix();
        renderer.setPixelRatio(q.pixelRatio); renderer.setSize(q.width, q.height, false);
        const nova = geometria(q); geometry.dispose(); geometry = nova; points.geometry = nova;
        material.uniforms.uRatio.value = q.pixelRatio;
        lineGeometry.dispose(); lineGeometry = new BufferGeometry();
        lineGeometry.setAttribute('position', new BufferAttribute(constelacoes(q.width / q.height, !q.parallax).segments, 3));
        lines.geometry = lineGeometry; waveMaterial.uniforms.uBands.value = q.parallax ? 4 : 2;
    }
    return {
        render(tempo) {
            material.uniforms.uTime.value = tempo;
            points.rotation.z = Math.sin(tempo * .025) * .015;
            points.position.y = Math.sin(tempo * .035) * 1.3;
            lines.rotation.z = points.rotation.z; lines.position.y = points.position.y;
            waveMaterial.uniforms.uTime.value = tempo;
            camera.position.x += ((quality.parallax ? pointer.x * 1.6 : 0) - camera.position.x) * .025;
            camera.position.y += ((quality.parallax ? pointer.y * 1.1 : 0) - camera.position.y) * .025;
            renderer.render(scene, camera);
        },
        resize,
        pointer(x, y) { pointer.x = x; pointer.y = y; },
        dispose
    };
}
