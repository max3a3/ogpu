// Seeded RNG primitives (pure, DOM-free — part of the sim.js surface).
// mulberry32: small fast seedable PRNG. mulberryStep exposes one transition
// so callers can peek at the next value without advancing their stream.

export function mulberryStep(a) {
    const na = (a + 0x6d2b79f5) >>> 0;
    let t = na;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return [((t ^ (t >>> 14)) >>> 0) / 4294967296, na];
}

export function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
        const [v, na] = mulberryStep(a);
        a = na;
        return v;
    };
}
