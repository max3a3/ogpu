// Orthographic follow camera with texel snap (no shimmer at low
// resolution), yaw orbit about Y, and tilt-shift focus output.
//
// Math-identical to the original camera this was extracted from: `forward` is the
// unnormalised view direction (target - camera); the right vector starts
// as normalize(cross(forward, up)) and rotates with yaw. Shake randomness
// is injected (`rand`); gamelib never calls Math.random itself.
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const lerp = (a, b, u) => a + (b - a) * u;
const rotY = (v, a) => {
    const c = Math.cos(a), sn = Math.sin(a);
    return [v[0] * c + v[2] * sn, v[1], -v[0] * sn + v[2] * c];
};
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

export function createPixelCamera(camera, {
    forward = [-1, -1, -1],
    distance = 36,
    zoom = 8.4,
    follow = 4.8,
    height = 0.55,
    rand = () => 0.5,
} = {}) {
    const fl = Math.hypot(forward[0], forward[1], forward[2]);
    const baseF = [forward[0] / fl, forward[1] / fl, forward[2] / fl];
    const rl = Math.hypot(baseF[0], baseF[2]);
    const baseR = rl > 0 ? [-baseF[2] / rl, 0, baseF[0] / rl] : [1, 0, 0];
    let yaw = 0, yawTarget = 0;
    let F = [...baseF], R = [...baseR], U = cross(R, F);
    let dir = [-F[0], -F[1], -F[2]]; // camera offset direction from its target
    const applyYaw = () => {
        F = rotY(baseF, yaw);
        R = rotY(baseR, yaw);
        U = cross(R, F);
        dir = [-F[0], -F[1], -F[2]];
    };

    let tx = 0, tz = 0; // smoothed target (x/z)
    let lastDt = 0;
    let origin = [0, height, 0]; // smoothed target + shake, for focus()
    const focusState = { depth: 0.45, y: 0.5 };

    const view = {
        renderTarget: [0, height, 0],
        subTexel: [0, 0],
        get direction() { return dir; },
        get yaw() { return yaw; },
        /** Quarter-turn index of the current yaw (nearest multiple of 90 degrees). */
        get quadrant() { return ((Math.round(yaw / (Math.PI / 2)) % 4) + 4) % 4; },
        /** Screen-facing side (sx, sz) of the camera for the current quadrant. */
        sign() {
            const d = rotY([1, 0, 1], Math.round(yaw / (Math.PI / 2)) * (Math.PI / 2));
            return [d[0] > 0 ? 1 : -1, d[2] > 0 ? 1 : -1];
        },
        orbitBy(delta) { yawTarget += delta; },
        orbitReset() { yawTarget = 0; },
        setYaw(v) { yaw = yawTarget = v; applyYaw(); },
        getYaw() { return yaw; },
        /** Place the camera framing `point` at the configured distance. */
        place(point) {
            camera.position.set(point[0] + dir[0] * distance, point[1] + dir[1] * distance, point[2] + dir[2] * distance);
            camera.lookAt(point);
        },
        /** Jump the smoothed target (level load, teleport). */
        snap(x, z) {
            tx = x; tz = z;
            view.renderTarget = [x, height, z];
        },
        /**
         * Advance follow/yaw smoothing, texel-snap, and aim the camera.
         * `target` is the desired [x, z] (look-ahead is the game's job);
         * `shake` is an amplitude in world units.
         */
        update(dt, { target, shake = 0, lowRes, aspect }) {
            lastDt = dt;
            if (yaw !== yawTarget) {
                yaw += (yawTarget - yaw) * Math.min(1, dt * 10);
                if (Math.abs(yawTarget - yaw) < 1e-4) yaw = yawTarget;
                applyYaw();
            }
            const k = Math.min(1, dt * follow);
            tx = lerp(tx, target[0], k);
            tz = lerp(tz, target[1], k);
            const cx = tx + (rand() - 0.5) * shake;
            const cy = height;
            const cz = tz + (rand() - 0.5) * shake;
            origin = [cx, cy, cz];
            const [lowW, lowH] = lowRes;
            const texW = (2 * zoom * aspect) / Math.max(1, lowW);
            const texH = (2 * zoom) / Math.max(1, lowH);
            const a = cx * R[0] + cy * R[1] + cz * R[2];
            const b = cx * U[0] + cy * U[1] + cz * U[2];
            const ra = a - Math.round(a / texW) * texW;
            const rb = b - Math.round(b / texH) * texH;
            view.renderTarget = [
                cx - R[0] * ra - U[0] * rb,
                cy - R[1] * ra - U[1] * rb,
                cz - R[2] * ra - U[2] * rb,
            ];
            view.subTexel = [ra / (texW * Math.max(1, lowW)), rb / (texH * Math.max(1, lowH))];
            view.place(view.renderTarget);
            return { subTexel: view.subTexel, renderTarget: view.renderTarget };
        },
        /**
         * Tilt-shift focus for a world point: depth along the view axis
         * (normalised over [24, 52] from the camera) and screen Y, both
         * smoothed at 10/s using the last update's dt.
         */
        focus(point) {
            const ox = origin[0] - F[0] * distance, oy = origin[1] - F[1] * distance, oz = origin[2] - F[2] * distance;
            const rx = point[0] - ox, ry = point[1] - oy, rz = point[2] - oz;
            const hDepth = rx * F[0] + ry * F[1] + rz * F[2];
            const hUp = rx * U[0] + ry * U[1] + rz * U[2];
            const k = Math.min(1, lastDt * 10);
            focusState.depth = lerp(focusState.depth, clamp01((hDepth - 24.0) / 28.0), k);
            focusState.y = lerp(focusState.y, Math.min(0.8, Math.max(0.2, (hUp / zoom) * 0.5 + 0.5)), k);
            return { depth: focusState.depth, y: focusState.y };
        },
    };
    return view;
}
