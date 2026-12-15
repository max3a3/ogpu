// Particle pool + integrators (sim surface: no GPU, no DOM, no Math.random).
// Randomness is injected (`rand(min, max)`), so draw order stays the caller's.
// Shapes are preserved exactly as spawned: fixed pools preallocate `make()`
// objects and mutate them in place; growing pools append `make()` objects.

export function createPool({ capacity, onFull = 'drop-oldest', rand, make }) {
    if (!Number.isInteger(capacity) || capacity <= 0) throw new Error('createPool: capacity must be a positive integer');
    if (onFull !== 'drop-oldest' && onFull !== 'replace-random') throw new Error(`createPool: unknown onFull policy ${onFull}`);
    const fixed = onFull === 'replace-random';
    if (fixed && typeof rand !== 'function') throw new Error('createPool: replace-random needs a rand function');
    const particles = fixed ? Array.from({ length: capacity }, () => (make ? make() : {})) : [];
    return {
        particles,
        capacity,
        /** Returns the particle slot to fill next (applying the full policy). */
        acquire() {
            if (fixed) {
                let idx = particles.findIndex((p) => p.life <= 0);
                if (idx < 0) idx = Math.floor(rand(0, capacity));
                return particles[idx];
            }
            if (particles.length >= capacity) particles.shift();
            const p = make ? make() : {};
            particles.push(p);
            return p;
        },
        /** Clears a growing pool in place (identity preserved for holders). */
        reset() {
            if (!fixed) particles.length = 0;
        },
        /** Runs fn(p, dt) over live entries; fn returning true removes (growing pools only). */
        step(dt, fn) {
            if (fixed) {
                for (const p of particles) fn(p, dt);
                return;
            }
            for (let i = particles.length - 1; i >= 0; i--) {
                if (fn(particles[i], dt)) particles.splice(i, 1);
            }
        },
    };
}

/** Ember-style integrator: move, then exponential velocity drag; dead at life<=0 (y=-99). */
export function dragIntegrator(dragRate) {
    return (p, dt) => {
        if (p.life <= 0) return false;
        p.life -= dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        p.vy *= Math.exp(-dt * dragRate);
        if (p.life <= 0) p.y = -99;
        return false;
    };
}

/** Ballistic integrator: gravity, floor bounce with velocity damping, late shrink. Returns true when dead. */
export function ballistic({ gravity = 14.5, floorY = 0.08, bounce = -0.36, drag = 0.65, shrinkWindow = 1.2, shrinkRate = 0.7 } = {}) {
    return (p, dt) => {
        p.life -= dt;
        p.vy -= gravity * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        if (p.y < floorY) {
            p.y = floorY;
            p.vy *= typeof bounce === 'function' ? bounce(p) : bounce;
            p.vx *= drag;
            p.vz *= drag;
        }
        if (p.life < shrinkWindow) p.scale = Math.max(0.05, p.scale - dt * shrinkRate);
        return p.life <= 0;
    };
}
