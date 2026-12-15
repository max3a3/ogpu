// Dynamic instanced buffers: COPY_DST interleaved instance data rewritten
// per frame (gibs, and other CPU-simulated instance sets).
import { Geometry } from 'ogpu';
import { baseData } from './batcher.js';

export function createDynamicInstances(gpu, geoKey, maxCount, { primitives } = {}) {
    if (!primitives) throw new Error('createDynamicInstances: primitives table is required');
    const data = baseData(gpu, primitives, geoKey);
    const zero = () => new Float32Array(maxCount * 4);
    const geometry = new Geometry(gpu, {
        data,
        instancedData: {
            iCol0: { data: zero(), numComponents: 4 },
            iCol1: { data: zero(), numComponents: 4 },
            iCol2: { data: zero(), numComponents: 4 },
            iCol3: { data: zero(), numComponents: 4 },
            iTint: { data: zero(), numComponents: 4 },
        },
        interleave: true,
        usage: GPUBufferUsage.COPY_DST,
    });
    const buffer = geometry.instancedVerts.buffers[0];
    return {
        geometry,
        maxCount,
        /** CPU staging for callers that fill and write() every frame. */
        data: new Float32Array(maxCount * 20),
        write(packed, count) {
            const n = Math.min(count, maxCount);
            gpu.device.queue.writeBuffer(buffer, 0, packed.buffer, packed.byteOffset, n * 80);
            geometry.instancedVerts.numElements = n;
        },
        setCount(count) {
            geometry.instancedVerts.numElements = Math.min(count, maxCount);
        },
    };
}
