export function qualidade({ width, height, pixelRatio = 1, coarse = false, cores = 8 }) {
    const mobile = coarse || width < 768 || cores <= 4;
    const w = Math.max(1, width), h = Math.max(1, height);
    return {
        width: w, height: h,
        count: mobile ? 190 : 620,
        fps: mobile ? 24 : 30,
        pixelRatio: Math.min(pixelRatio || 1, mobile ? 1 : 1.5, Math.sqrt(1600000 / (w * h))),
        parallax: !mobile
    };
}

export function particulas(count, aspect, random = Math.random) {
    const positions = new Float32Array(count * 3), sizes = new Float32Array(count);
    const phases = new Float32Array(count), speeds = new Float32Array(count);
    for (let i = 0; i < count; i++) {
        const depth = 80 + random() * 160;
        positions[i * 3] = (random() * 2 - 1) * depth * .65 * aspect;
        positions[i * 3 + 1] = (random() * 2 - 1) * depth * .65;
        positions[i * 3 + 2] = -depth;
        sizes[i] = 2 + Math.pow(random(), 2) * 6.2;
        phases[i] = random() * Math.PI * 2;
        speeds[i] = .4 + random() * .65;
    }
    return { positions, sizes, phases, speeds };
}

// Desenhos nas margens; os vertices reutilizam o orcamento de estrelas.
export function constelacoes(aspect, mobile = false) {
    const grupos = [
        { nodes: [[-.87,.8],[-.73,.93],[-.47,.82],[-.42,.62],[-.63,.58],[-.92,.6],[-.62,.75]],
            edges: [[0,1],[1,2],[2,3],[3,4],[4,5],[5,0],[0,6],[1,6],[2,6],[4,6],[5,6]] },
        { nodes: [[.56,.82],[.72,.58],[.8,.69],[.91,.52],[.72,.35]], edges: [[0,1],[1,2],[2,3],[3,4],[4,1]] },
        { nodes: [[-.88,-.5],[-.67,-.43],[-.48,-.61],[-.57,-.79]], edges: [[0,1],[1,2],[2,3],[0,2]] },
        { nodes: [[.48,-.35],[.72,-.2],[.94,-.39],[.92,-.68],[.63,-.85],[.43,-.62]],
            edges: [[0,1],[1,2],[2,3],[3,4],[4,5],[5,0],[0,3],[0,4],[2,5]] }
    ].slice(0, mobile ? 2 : 4);
    const positions = [], segments = [];
    for (const grupo of grupos) {
        const vertices = grupo.nodes.map(([x, y]) => {
            // Comprimir a altura no retrato evita desenhos esticados junto aos textos.
            const margem = mobile ? Math.sign(x) * (.57 + (Math.abs(x) - .4) * .75) : x;
            const altura = mobile ? (x < 0 ? .84 + (y - .65) * .22 : .58 + (y - .6) * .26) : y;
            return [margem * 120 * Math.tan(Math.PI / 6) * aspect, altura * 120 * Math.tan(Math.PI / 6), -120];
        });
        positions.push(...vertices.flat());
        for (const [a, b] of grupo.edges) segments.push(...vertices[a], ...vertices[b]);
    }
    return { positions: new Float32Array(positions), segments: new Float32Array(segments) };
}
