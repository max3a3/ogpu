// Procedural pose maths: pure functions of phase/time. No imports, no state.

export function walkSwing(phase, speed01, amplitude) {
    return Math.sin(phase) * speed01 * amplitude;
}

export function bob(phase, speed01, height) {
    return Math.abs(Math.cos(phase)) * height * speed01;
}

export function squashStretch(phase, amount) {
    return 1 + Math.cos(phase) * amount;
}

export function easeOutCubic(u) {
    return 1 - Math.pow(1 - u, 3);
}

const EASES = {
    linear: (u) => u,
    easeOutCubic,
};

// keys: [[t, v], [t, v, easeNameForSegmentToNext], ...]
// The ease on key i drives the segment from key i to key i+1.
export function keyed(t01, keys) {
    if (!keys.length) return 0;
    const t = Math.min(keys[keys.length - 1][0], Math.max(keys[0][0], t01));
    for (let i = 0; i < keys.length - 1; i++) {
        const [t0, v0, easeName] = keys[i];
        const [t1, v1] = keys[i + 1];
        if (t <= t1 || i === keys.length - 2) {
            const u = t1 === t0 ? 0 : (t - t0) / (t1 - t0);
            const ease = EASES[easeName] ?? EASES.linear;
            return v0 + (v1 - v0) * ease(Math.min(1, Math.max(0, u)));
        }
    }
    return keys[keys.length - 1][1];
}

export function pulseWindow(t01, start, end) {
    if (t01 < start || t01 > end || end <= start) return 0;
    return Math.sin(((t01 - start) / (end - start)) * Math.PI);
}
