// Material factory for the lit shader: one UniformBuffer per material, one
// cached bind group per shader variant. The named material table is the
// game's; this owns the mechanics (make/clone/release, bind-group caches).
import { Mesh, UniformBuffer } from 'ogpu';

function srgbToLinear(c) {
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/** Hex sRGB (0xrrggbb) -> linear working-space rgb. */
export function hexRgb(hex) {
    return [
        srgbToLinear(((hex >> 16) & 255) / 255),
        srgbToLinear(((hex >> 8) & 255) / 255),
        srgbToLinear((hex & 255) / 255),
    ];
}

/** Tag a mesh with its material so bind groups can be rebuilt (shadow resize). */
export function registerMeshMaterial(mesh, mat) {
    mesh.material = mat;
}

export function createMaterials(gpu, { shader, lights, white, sampler, shadow }) {
    if (!shader.uniforms) throw new Error('materials: lit shader has no uniforms struct');
    const uniformsStruct = shader.uniforms;
    const bindGroupCaches = new Set();
    const cloneSeeds = new WeakMap();
    const caches = new WeakMap();

    function make(values, opts) {
        const full = {
            color: [1, 1, 1], roughness: 1, metalness: 0, emissive: [0, 0, 0],
            emissiveIntensity: 1, unlit: false, opacity: 1, uvScale: 1,
            ...values,
        };
        const mapView = (opts?.map ?? white).createView();
        const cache = new Map();
        bindGroupCaches.add(cache);
        const mat = {
            uniforms: new UniformBuffer(gpu, uniformsStruct, {
                color: full.color, roughness: full.roughness, metalness: full.metalness,
                opacity: full.opacity, emissive: full.emissive,
                emissiveIntensity: full.emissiveIntensity,
                unlit: full.unlit ? 1 : 0, uvScale: full.uvScale,
            }, { label: 'material' }),
            values: full,
            state: opts?.state ?? {},
            mapView,
            bindGroup(shaderArg) {
                let bg = cache.get(shaderArg);
                if (!bg) {
                    bg = shaderArg.bindGroupLayout(0).createBindGroup({
                        uniforms: mat.uniforms, lights, tMap: mapView, texSampler: sampler,
                        tShadowMap: shadow.view, shadowSampler: shadow.sampler,
                    }, { label: 'material' });
                    cache.set(shaderArg, bg);
                }
                return bg;
            },
        };
        cloneSeeds.set(mat, () => make({ ...full }, { state: mat.state, map: { createView: () => mapView } }));
        caches.set(mat, cache);
        return mat;
    }

    return {
        make,
        /** Fresh UniformBuffer + bind groups with the same values (flash variants). */
        clone(mat) {
            const seed = cloneSeeds.get(mat);
            if (!seed) throw new Error('materials.clone: material was not created by this factory');
            return seed();
        },
        /** Drop a clone's cached bind groups (its UniformBuffer is the owner's to destroy). */
        release(mat) {
            const cache = caches.get(mat);
            if (!cache) return;
            cache.clear();
            bindGroupCaches.delete(cache);
            caches.delete(mat);
        },
        get liveCount() { return bindGroupCaches.size; },
        /** Drop cached bind groups (shadow map view changed). */
        resetBindGroups() { for (const c of bindGroupCaches) c.clear(); },
        /** Rebuild bindGroup[0] on every registered mesh under root. */
        refreshSceneBindGroups(root) {
            root.traverse((o) => {
                if (o instanceof Mesh) {
                    const mat = o.material;
                    if (mat) o.bindGroups[0] = mat.bindGroup(o.shader);
                }
            });
        },
    };
}
