// Static instanced batch builder: accumulates instances per
// (geometry, material key, chunk), then packs one interleaved instanced
// Geometry + Mesh per group with explicit bounds from the transformed
// instance AABBs (the engine never culls instanced geometry without bounds).
//
// The primitive table and material resolution are caller-supplied:
//   createBatcher(gpu, { primitives: { box: [Box], cylinder: [Cylinder, opts] } })
//   batcher.realize(parent, { shader, resolve(key) -> { state, bindGroup }, onMesh? })
import { Geometry, Mesh } from 'ogpu';
import { makeInstanceMatrix } from './matrix.js';

export function baseData(gpu, primitives, geoKey) {
    const entry = primitives?.[geoKey];
    if (!entry) throw new Error(`instances: unknown geoKey ${geoKey}`);
    const Ctor = Array.isArray(entry) ? entry[0] : entry;
    const opts = Array.isArray(entry) ? entry[1] : undefined;
    const prim = new Ctor(gpu, opts);
    const data = prim.attributes;
    prim.destroy(); // CPU attribute arrays stay valid; GPU buffers are not needed
    return data;
}

function baseAabb(data) {
    const posAttr = data.position;
    const arr = posAttr?.data ?? posAttr;
    const stride = posAttr?.numComponents ?? 3;
    if (!arr || typeof arr.length !== 'number' || arr.length === 0) {
        return { min: [-0.5, -0.5, -0.5], max: [0.5, 0.5, 0.5] };
    }
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < arr.length; i += stride) {
        for (let a = 0; a < 3; a++) {
            const v = arr[i + a];
            if (v < min[a]) min[a] = v;
            if (v > max[a]) max[a] = v;
        }
    }
    return { min, max };
}

export function createBatcher(gpu, { primitives } = {}) {
    if (!primitives) throw new Error('createBatcher: primitives table is required');
    const pending = [];
    const bases = new Map();
    function base(geoKey) {
        let b = bases.get(geoKey);
        if (!b) {
            const data = baseData(gpu, primitives, geoKey);
            b = { data, aabb: baseAabb(data) };
            bases.set(geoKey, b);
        }
        return b;
    }

    return {
        get count() { return pending.length; },
        addInst(geoKey, matKey, chunk, position, scale, euler, tint = [1, 1, 1, 1]) {
            pending.push({ geoKey, matKey, chunk, matrix: makeInstanceMatrix(position, scale, euler), tint });
        },
        realize(parent, { shader, resolve, onMesh } = {}) {
            if (!shader || typeof resolve !== 'function') {
                throw new Error('batcher.realize: { shader, resolve } are required');
            }
            const groups = new Map();
            for (const p of pending) {
                const key = `${p.geoKey}|${p.matKey}|${p.chunk}`;
                let g = groups.get(key);
                if (!g) { g = []; groups.set(key, g); }
                g.push(p);
            }
            pending.length = 0;
            // Resolve every material before creating any geometry (no half-built batches on throw).
            const resolvedByKey = new Map();
            for (const items of groups.values()) {
                const mk = items[0].matKey;
                if (!resolvedByKey.has(mk)) {
                    const resolved = resolve(mk);
                    if (!resolved) throw new Error(`instances: resolve returned nothing for matKey ${mk}`);
                    resolvedByKey.set(mk, resolved);
                }
            }
            const meshes = [];
            for (const items of groups.values()) {
                const first = items[0];
                const n = items.length;
                const cols = [0, 1, 2, 3].map(() => new Float32Array(n * 4));
                const tintArr = new Float32Array(n * 4);
                const { data, aabb } = base(first.geoKey);
                const lo = [Infinity, Infinity, Infinity];
                const hi = [-Infinity, -Infinity, -Infinity];
                items.forEach((p, i) => {
                    for (let c = 0; c < 4; c++) cols[c].set(p.matrix.subarray(c * 4, c * 4 + 4), i * 4);
                    tintArr.set(p.tint, i * 4);
                    for (let corner = 0; corner < 8; corner++) {
                        const lx = corner & 1 ? aabb.max[0] : aabb.min[0];
                        const ly = corner & 2 ? aabb.max[1] : aabb.min[1];
                        const lz = corner & 4 ? aabb.max[2] : aabb.min[2];
                        const m = p.matrix;
                        const wx = m[0] * lx + m[4] * ly + m[8] * lz + m[12];
                        const wy = m[1] * lx + m[5] * ly + m[9] * lz + m[13];
                        const wz = m[2] * lx + m[6] * ly + m[10] * lz + m[14];
                        if (wx < lo[0]) lo[0] = wx;
                        if (wy < lo[1]) lo[1] = wy;
                        if (wz < lo[2]) lo[2] = wz;
                        if (wx > hi[0]) hi[0] = wx;
                        if (wy > hi[1]) hi[1] = wy;
                        if (wz > hi[2]) hi[2] = wz;
                    }
                });
                const geometry = new Geometry(gpu, {
                    data,
                    instancedData: {
                        iCol0: { data: cols[0], numComponents: 4 },
                        iCol1: { data: cols[1], numComponents: 4 },
                        iCol2: { data: cols[2], numComponents: 4 },
                        iCol3: { data: cols[3], numComponents: 4 },
                        iTint: { data: tintArr, numComponents: 4 },
                    },
                    interleave: true,
                });
                geometry.computeBoundingBox();
                const b = geometry.bounds;
                if (b) {
                    b.min.set(lo[0], lo[1], lo[2]);
                    b.max.set(hi[0], hi[1], hi[2]);
                    b.center.set((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2);
                    b.scale.set(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
                    b.radius = Math.hypot(b.scale.x / 2, b.scale.y / 2, b.scale.z / 2);
                }
                const resolved = resolvedByKey.get(first.matKey);
                const mesh = new Mesh({
                    label: `${first.geoKey}-${first.matKey}`,
                    geometry,
                    shader,
                    state: resolved.state,
                    bindGroups: [resolved.bindGroup],
                });
                mesh.setParent(parent);
                if (onMesh) onMesh(mesh, resolved);
                meshes.push(mesh);
            }
            return meshes;
        },
    };
}
