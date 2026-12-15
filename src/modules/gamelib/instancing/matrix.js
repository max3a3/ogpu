// Instance matrix composition: column-major mat4 (16 floats) from TRS
// with XYZ euler (radians). One instance = mat4 (16) + tint vec4 (4) = 20 floats
// when paired with a tint (see batcher.js / dynamic.js).

export function instanceMatrix(out, offset, position, scale, euler = [0, 0, 0]) {
    const [rx, ry, rz] = euler;
    const cx = Math.cos(rx), sx = Math.sin(rx);
    const cy = Math.cos(ry), sy = Math.sin(ry);
    const cz = Math.cos(rz), sz = Math.sin(rz);
    // Columns are the images of the basis vectors under Rz*Ry*Rx, scaled.
    const col = (x, y, z) => {
        const y1 = y * cx - z * sx, z1 = y * sx + z * cx; // Rx
        const x2 = x * cy + z1 * sy, z2 = -x * sy + z1 * cy; // Ry
        return [x2 * cz - y1 * sz, x2 * sz + y1 * cz, z2]; // Rz
    };
    const c0 = col(1, 0, 0), c1 = col(0, 1, 0), c2 = col(0, 0, 1);
    out.set([
        c0[0] * scale[0], c0[1] * scale[0], c0[2] * scale[0], 0,
        c1[0] * scale[1], c1[1] * scale[1], c1[2] * scale[1], 0,
        c2[0] * scale[2], c2[1] * scale[2], c2[2] * scale[2], 0,
        position[0], position[1], position[2], 1,
    ], offset);
}

export function makeInstanceMatrix(position, scale, euler = [0, 0, 0]) {
    const m = new Float32Array(16);
    instanceMatrix(m, 0, position, scale, euler);
    return m;
}
