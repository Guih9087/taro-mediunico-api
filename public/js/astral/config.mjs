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

// Aglomerados curtos nas margens; os vertices reutilizam o orcamento de estrelas.
export function constelacoes(aspect, mobile = false) {
    const grupos = [
        [[-.94, .65], [-.82, .77], [-.73, .59], [-.84, .42], [-.69, .34]],
        [[.72, .82], [.86, .68], [.76, .51], [.94, .38]],
        [[-.95, -.43], [-.8, -.57], [-.91, -.79], [-.7, -.85]],
        [[.94, -.36], [.8, -.48], [.89, -.67], [.74, -.82]]
    ].slice(0, mobile ? 2 : 4);
    const positions = [], segments = [];
    for (const grupo of grupos) {
        const vertices = grupo.map(([x, y]) => {
            const margem = Math.sign(x) * (mobile ? .93 + (Math.abs(x) - .69) * .2 : .83 + (Math.abs(x) - .69) * .5);
            return [margem * 120 * Math.tan(Math.PI / 6) * aspect, y * 120 * Math.tan(Math.PI / 6), -120];
        });
        positions.push(...vertices.flat());
        for (let i = 1; i < vertices.length; i++) segments.push(...vertices[i - 1], ...vertices[i]);
    }
    return { positions: new Float32Array(positions), segments: new Float32Array(segments) };
}
