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
        sizes[i] = 1.1 + Math.pow(random(), 3) * 4.6;
        phases[i] = random() * Math.PI * 2;
        speeds[i] = .28 + random() * .55;
    }
    return { positions, sizes, phases, speeds };
}
