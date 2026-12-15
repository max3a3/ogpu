// Top-down heightfield shadows: one orthographic depth pass per frame
// around a point light; receivers ray-march fragment -> light through the
// heightfield (see the lit shader). `params` ([span, top, near, far]) is
// the single source for the height encoding the receiver decodes.
import { Camera, Mesh, RenderTarget, Shader } from 'ogpu';
import shadowSource from './shadow.wgsl?raw';
import { plainVariant } from './variant.js';

export function createHeightfieldShadows(gpu, renderer, { size = 512, span = 32, top = 30, near = 1, far = 40 } = {}) {
    let target = new RenderTarget(gpu, {
        label: 'shadow-map',
        width: size, height: size,
        format: 'rgba16float', depthTexture: true, depthFormat: 'depth32float',
    });
    if (!target.texture) throw new Error('shadows: RenderTarget has no color texture');
    let view = target.texture.createView();
    const sampler = gpu.device.createSampler({
        magFilter: 'nearest', minFilter: 'nearest',
        addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge',
    });
    const constants = { shadowTopY: top, shadowFar: far };
    const plain = new Shader(gpu, { label: 'shadow', code: plainVariant(shadowSource, 'let model = object.modelMatrix;', 'shadow'), constants });
    const instanced = new Shader(gpu, { label: 'shadow-instanced', code: shadowSource, constants });
    const cam = new Camera({
        near, far,
        left: -span / 2, right: span / 2, top: span / 2, bottom: -span / 2,
    });

    return {
        get view() { return view; },
        sampler,
        /** [span, top, near, far] for the receiver's shadowParams uniform. */
        params: [span, top, near, far],
        /** Recreate the heightfield at a new size (quality tier change). */
        resize(newSize) {
            if (newSize === target.width) return;
            // Deferred: destroying now errors if a queued submit still references it.
            const old = target;
            setTimeout(() => old.destroy(), 250);
            target = new RenderTarget(gpu, {
                label: 'shadow-map',
                width: newSize, height: newSize,
                format: 'rgba16float', depthTexture: true, depthFormat: 'depth32float',
            });
            if (!target.texture) throw new Error('shadows: RenderTarget has no color texture');
            view = target.texture.createView();
        },
        /** Renders casters into the heightfield; returns casters drawn (in-frustum). */
        render(scene, casters, lightPos) {
            const casterSet = new Set(casters);
            const all = [];
            scene.traverse((o) => { if (o instanceof Mesh) all.push(o); });
            const hidden = [];
            const saved = [];
            let draws = 0;
            try {
                for (const m of all) {
                    if (!casterSet.has(m)) {
                        hidden.push({ m, was: m.visible });
                        m.visible = false;
                    }
                }
                for (const c of casters) {
                    saved.push({ m: c, shader: c.shader, bindGroups: c.bindGroups });
                    c.shader = c.geometry.instanced ? instanced : plain;
                    c.bindGroups = [];
                }
                cam.position.set(lightPos[0], top, lightPos[2]);
                cam.up.set(0, 0, -1);
                cam.lookAt([lightPos[0], 0, lightPos[2]]);
                // Empty texels must decode to "no occluder" (enc=1 -> height below floor):
                // clear white for this pass, restore the scene clear colour after.
                const prevClear = { ...renderer.clearColor };
                renderer.setClearColor({ r: 1, g: 1, b: 1, a: 1 });
                try {
                    renderer.render({ scene, camera: cam, target });
                } finally {
                    renderer.setClearColor(prevClear);
                }
                cam.updateFrustum();
                for (const c of casters) if (c.visible && cam.frustumIntersectsMesh(c)) draws++;
            } finally {
                for (const { m, was } of hidden) m.visible = was;
                for (const { m, shader, bindGroups } of saved) {
                    m.shader = shader;
                    m.bindGroups = bindGroups;
                }
            }
            return draws;
        },
    };
}
