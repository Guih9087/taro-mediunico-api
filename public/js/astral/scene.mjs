import { WebGLRenderer, Scene, PerspectiveCamera, BufferGeometry, BufferAttribute, ShaderMaterial, Points, AdditiveBlending, Color } from '/vendor/three/three.module.js';
import { particulas } from './config.mjs';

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
        gl_PointSize = clamp(aSize * uRatio * (130.0 / -p.z), 1.0, 8.0 * uRatio);
        vGlow = 0.35 + 0.65 * (0.5 + 0.5 * sin(uTime * aSpeed + aPhase));
    }
`;
const fragmentShader = `
    uniform vec3 uGold;
    varying float vGlow;
    void main() {
        vec2 p = gl_PointCoord - 0.5;
        float r = dot(p, p);
        float light = exp(-r * 36.0) + exp(-r * 9.0) * 0.20;
        float alpha = light * vGlow * 0.78;
        if (alpha < 0.025) discard;
        gl_FragColor = vec4(uGold, alpha);
    }
`;

export function criarCena({ canvas, context, quality }) {
    let renderer, geometry, material, points;
    const scene = new Scene(), camera = new PerspectiveCamera(60, quality.width / quality.height, 1, 400);
    const pointer = { x: 0, y: 0 };
    function geometria(q) {
        const data = particulas(q.count, q.width / q.height);
        const g = new BufferGeometry();
        for (const [nome, array, tamanho] of [['position', data.positions, 3], ['aSize', data.sizes, 1], ['aPhase', data.phases, 1], ['aSpeed', data.speeds, 1]]) {
            g.setAttribute(nome, new BufferAttribute(array, tamanho));
        }
        return g;
    }
    const dispose = () => { geometry?.dispose(); material?.dispose(); renderer?.dispose(); };
    try {
        renderer = new WebGLRenderer({ canvas, context, alpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'low-power' });
        renderer.setClearColor(0x110d20, 0);
        geometry = geometria(quality);
        material = new ShaderMaterial({ vertexShader, fragmentShader, transparent: true, depthWrite: false, depthTest: false,
            blending: AdditiveBlending, uniforms: { uTime: { value: 0 }, uRatio: { value: quality.pixelRatio }, uGold: { value: new Color('#d7b782') } } });
        points = new Points(geometry, material); points.frustumCulled = false; scene.add(points);
        resize(quality);
    } catch (e) { dispose(); throw e; }
    function resize(q) {
        quality = q;
        camera.aspect = q.width / q.height; camera.updateProjectionMatrix();
        renderer.setPixelRatio(q.pixelRatio); renderer.setSize(q.width, q.height, false);
        const nova = geometria(q); geometry.dispose(); geometry = nova; points.geometry = nova;
        material.uniforms.uRatio.value = q.pixelRatio;
    }
    return {
        render(tempo) {
            material.uniforms.uTime.value = tempo;
            points.rotation.z = Math.sin(tempo * .025) * .015;
            points.position.y = Math.sin(tempo * .035) * 1.3;
            camera.position.x += ((quality.parallax ? pointer.x * 1.6 : 0) - camera.position.x) * .025;
            camera.position.y += ((quality.parallax ? pointer.y * 1.1 : 0) - camera.position.y) * .025;
            renderer.render(scene, camera);
        },
        resize,
        pointer(x, y) { pointer.x = x; pointer.y = y; },
        dispose
    };
}
