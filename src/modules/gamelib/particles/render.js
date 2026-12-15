// Pool renderers: map pool particles onto the billboard batch or a dynamic
// instance buffer. Mappers are supplied by the game (recipes stay there).

/** map(p) -> {pos, size, color, alpha, solid?} | null. Returns included count. */
export function drawAsBillboards(bb, particles, map) {
    let count = 0;
    for (const p of particles) {
        const o = map(p);
        if (!o) continue;
        if (o.solid) bb.solid(o.pos, o.size, o.color, o.alpha, o.fraction ?? 1);
        else bb.glow(o.pos, o.size, o.color, o.alpha);
        count++;
    }
    return count;
}

/** writeMatrix(p, buf, i) writes 20 floats at i*20 and returns true to include. */
export function drawAsInstances(dyn, particles, writeMatrix) {
    const buf = new Float32Array(dyn.maxCount * 20);
    let count = 0;
    for (const p of particles) {
        if (count >= dyn.maxCount) break;
        if (writeMatrix(p, buf, count)) count++;
    }
    dyn.write(buf, count);
    return count;
}
