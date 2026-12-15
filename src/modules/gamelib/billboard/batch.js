// Billboard batch (Stage 4 extraction): two dynamic instanced quad sets —
// additive glow and alpha — fed per frame through begin/add/end.
// Instance layout (12 floats): pos xyz + sizeX | sizeY + rgb | alpha, fraction, anchorLeft, useTex.
import { Geometry, Mesh, Quad, Shader } from 'ogpu';
import billboardSource from './billboard.wgsl?raw';

const MAX_GLOW_DEFAULT = 160;
const MAX_ALPHA_DEFAULT = 128;

function dynamicBillboards(gpu, max) {
    const quad = new Quad(gpu);
    const data = quad.attributes;
    quad.destroy();
    const zero = () => new Float32Array(max * 4);
    const geometry = new Geometry(gpu, {
        data,
        instancedData: {
            iPos: { data: zero(), numComponents: 4 },
            iData: { data: zero(), numComponents: 4 },
            iMisc: { data: zero(), numComponents: 4 },
        },
        interleave: true,
        usage: GPUBufferUsage.COPY_DST,
    });
    return {
        geometry,
        buffer: geometry.instancedVerts.buffers[0],
        data: new Float32Array(max * 12),
        count: 0,
        write() {
            gpu.device.queue.writeBuffer(this.buffer, 0, this.data.buffer, 0, this.count * 48);
            geometry.instancedVerts.numElements = this.count;
        },
    };
}

export function createBillboards(gpu, parent, { texture, sampler, maxAdditive = MAX_GLOW_DEFAULT, maxAlpha = MAX_ALPHA_DEFAULT } = {}) {
    if (!texture || !sampler) throw new Error('createBillboards: { texture, sampler } are required');
    const shader = new Shader(gpu, { label: 'billboard', code: billboardSource });
    const glowSet = dynamicBillboards(gpu, maxAdditive);
    const alphaSet = dynamicBillboards(gpu, maxAlpha);
    const bindGroup = shader.bindGroupLayout(0).createBindGroup({ tMap: texture, texSampler: sampler }, { label: 'billboard' });
    const bind = (set, label, additive) => {
        const mesh = new Mesh({
            label,
            geometry: set.geometry,
            shader,
            state: additive
                ? {
                    transparent: true, depthWrite: false, cullMode: 'none',
                    blending: {
                        color: { srcFactor: 'src-alpha', dstFactor: 'one', operation: 'add' },
                        alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
                    },
                }
                : { transparent: true, depthWrite: false, cullMode: 'none' },
            bindGroups: [bindGroup],
        });
        mesh.frustumCulled = false;
        mesh.setParent(parent);
        return mesh;
    };
    const glowMesh = bind(glowSet, 'fx-glow', true);
    const alphaMesh = bind(alphaSet, 'fx-alpha', false);

    const push = (set, pos, size, color, alpha, fraction, anchor, useTex) => {
        if (set.count * 12 >= set.data.length) return;
        set.data.set([pos[0], pos[1], pos[2], size[0], size[1], color[0], color[1], color[2], alpha, fraction, anchor, useTex], set.count * 12);
        set.count++;
    };

    return {
        get glowCount() { return glowSet.count; },
        get alphaCount() { return alphaSet.count; },
        begin() { glowSet.count = 0; alphaSet.count = 0; },
        glow(pos, size, color, alpha) { push(glowSet, pos, size, color, alpha, 1, 0, 1); },
        solid(pos, size, color, alpha, fraction = 1) { push(alphaSet, pos, size, color, alpha, fraction, fraction < 1 ? 1 : 0, 0); },
        soft(pos, size, color, alpha) { push(alphaSet, pos, size, color, alpha, 1, 0, 1); },
        end() { glowSet.write(); alphaSet.write(); },
        dispose() { glowMesh.setParent(null); alphaMesh.setParent(null); },
    };
}
