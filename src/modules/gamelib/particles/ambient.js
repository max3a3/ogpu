// Ambient drift field (GPU side draws it; positions are pure maths).
// Creation draw order per dot is size, seed, radius — preserved from the
// dungeon's seededRand(99) sequence so motes land where they always did.

export function createDriftField({ count, rand, sizeRange = null, radiusRange = [3, 9] }) {
    if (typeof rand !== 'function') throw new Error('createDriftField: rand function is required');
    const dots = [];
    for (let i = 0; i < count; i++) {
        const size = sizeRange ? sizeRange[0] + rand() * (sizeRange[1] - sizeRange[0]) : 0;
        const seed = rand() * 10;
        const rad = radiusRange[0] + rand() * (radiusRange[1] - radiusRange[0]);
        dots.push({ seed, rad, size });
    }
    return { dots };
}

export function dustPosition(dot, tx, tz, t) {
    return [
        tx + Math.sin(dot.seed * 7 + t * 0.13) * dot.rad,
        0.5 + ((dot.seed * 13 + t * 0.05) % 1) * 1.9,
        tz + Math.cos(dot.seed * 5 + t * 0.11) * dot.rad,
    ];
}

export function mistPosition(dot, tx, tz, t) {
    return [
        tx + Math.sin(dot.seed * 3 + t * 0.05) * dot.rad,
        0.35,
        tz + Math.cos(dot.seed * 4 + t * 0.04) * dot.rad,
    ];
}
