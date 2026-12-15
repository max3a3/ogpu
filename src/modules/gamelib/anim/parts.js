// Primitive-part kit: builds Mesh parts from shared unit geometries under
// Transform parents, plus named-joint rigs for characters.
import { Mesh, Transform } from 'ogpu';

export function createPartKit({ geometries, shader, resolveMaterial, onPart } = {}) {
    if (!geometries || !shader) throw new Error('createPartKit: { geometries, shader } are required');
    const resolve = (m) => {
        if (typeof m === 'string') {
            if (!resolveMaterial) throw new Error('createPartKit: string material without resolveMaterial');
            return resolveMaterial(m);
        }
        return m;
    };
    const part = (parent, geo, mat, scale, pos, euler = [0, 0, 0]) => {
        const material = resolve(mat);
        const mesh = new Mesh({ label: 'part', geometry: geo, shader, state: material.state, bindGroups: [material.bindGroup(shader)] });
        mesh.scale.set(scale[0], scale[1], scale[2]);
        mesh.position.set(pos[0], pos[1], pos[2]);
        mesh.rotation.x = euler[0]; mesh.rotation.y = euler[1]; mesh.rotation.z = euler[2];
        mesh.setParent(parent);
        if (onPart) onPart(mesh, material);
        return mesh;
    };
    const box = (p, m, s, x, y, z, rx = 0, ry = 0, rz = 0) => part(p, geometries.box, m, s, [x, y, z], [rx, ry, rz]);
    const cyl = (p, m, s, x, y, z, rx = 0, ry = 0, rz = 0) => part(p, geometries.cyl, m, s, [x, y, z], [rx, ry, rz]);
    const sph = (p, m, s, x, y, z, rx = 0, ry = 0, rz = 0) => part(p, geometries.sph, m, s, [x, y, z], [rx, ry, rz]);
    const cone = (p, m, s, x, y, z, rx = 0, ry = 0, rz = 0) => part(p, geometries.cone, m, s, [x, y, z], [rx, ry, rz]);
    const limb = (parent, mat, a, b, r) => {
        const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
        const len = Math.hypot(dx, dy, dz);
        const mesh = part(parent, geometries.cyl, mat, [r, len, r], [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2]);
        if (len > 0) mesh.quaternion.setFromUnitVectors([0, 1, 0], [dx / len, dy / len, dz / len]);
        return mesh;
    };
    const rig = (parent) => {
        const root = new Transform();
        root.setParent(parent);
        const joints = new Map();
        return {
            root,
            joints,
            joint(name, pos, jointParent = root) {
                const t = new Transform();
                t.position.set(pos[0], pos[1], pos[2]);
                t.setParent(jointParent);
                joints.set(name, t);
                return t;
            },
            detach() { root.setParent(null); },
            destroy() {
                const meshes = [];
                root.traverse((o) => { if (o instanceof Mesh) meshes.push(o); });
                for (const m of meshes) m.destroy();
                root.setParent(null);
            },
        };
    };
    return { part, box, cyl, sph, cone, limb, rig };
}
