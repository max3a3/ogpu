// Forward point-light pool for the lit shader: buffer layout, nearest-N
// selection with distance fade, and the per-frame upload. Flicker, pulse
// and per-channel colour multipliers are the game's: it passes final
// colour/intensity per source. Struct layout must match lit.wgsl `Lights`
// (flat fields: hemi, fog, hero, warm0..5, cold0..1, shadowParams).
import { Shader, UniformBuffer } from 'ogpu';
import litSource from './lit.wgsl?raw';
import { plainVariant } from './variant.js';

const PLAIN_BODY = [
    'let model = object.modelMatrix;',
    'let tint = vec4f(1.0);',
    'out.normal = object.normalMatrix * in.normal;',
].join('\n    ');

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const zeroLight = (range) => ({ pos: [0, -10, 0, range], color: [0, 0, 0, 0] });

export function createLighting(gpu, {
    slots = { warm: 6, cold: 2 },
    hemisphere = { sky: [0.2, 0.3, 0.45], ground: [0.14, 0.1, 0.07], intensity: 0.7 },
    fog = { color: [0.02, 0.03, 0.05], density: 0.0045 },
    hero = { pos: [0, 1.8, 0, 22], color: [1, 0.5, 0.2, 4.6] },
    shadowParams = [32, 30, 1, 40],
} = {}) {
    const shader = new Shader(gpu, { label: 'lit', code: plainVariant(litSource, PLAIN_BODY, 'lit') });
    const shaderInstanced = new Shader(gpu, { label: 'lit-instanced', code: litSource });
    const lightsDef = shader.defs?.uniforms?.lights;
    if (!lightsDef) throw new Error('createLighting: lit shader has no lights uniform');
    const buffer = new UniformBuffer(gpu, lightsDef, undefined, { label: 'lights' });

    const pools = {
        warm: Array.from({ length: slots.warm }, () => zeroLight(16)),
        cold: Array.from({ length: slots.cold }, () => zeroLight(15)),
    };
    const values = {
        hemiSky: hemisphere.sky, hemiGround: hemisphere.ground, hemiIntensity: hemisphere.intensity,
        fogColor: fog.color, fogDensity: fog.density,
        heroPos: [...hero.pos], heroColor: [...hero.color],
        warm: pools.warm, cold: pools.cold,
        shadowParams: [...shadowParams],
    };

    function upload() {
        const rec = {
            hemiSky: values.hemiSky, hemiIntensity: values.hemiIntensity,
            hemiGround: values.hemiGround, fogDensity: values.fogDensity,
            fogColor: values.fogColor, _pad0: 0,
            heroPos: values.heroPos, heroColor: values.heroColor, shadowParams: values.shadowParams,
        };
        values.warm.forEach((l, i) => { rec[`warm${i}Pos`] = l.pos; rec[`warm${i}Color`] = l.color; });
        values.cold.forEach((l, i) => { rec[`cold${i}Pos`] = l.pos; rec[`cold${i}Color`] = l.color; });
        buffer.set(rec);
    }
    upload();

    return {
        buffer, values, shader, shaderInstanced,
        setHero(pos, color) {
            values.heroPos = pos;
            values.heroColor = color;
        },
        /**
         * Assign the nearest sources to a pool's slots with distance fade.
         * sources: [{ x, y, z, range, color: [r,g,b], intensity }] with final
         * (flickered/multiplied) colour+intensity; fade multiplies intensity.
         */
        select(pool, sources, center, { fadeStart = 11.5, fadeLength = 5.2, maxDistSq = 260, maxSlots = Infinity } = {}) {
            const sorted = sources
                .map((src) => ({ src, dSq: (src.x - center[0]) ** 2 + (src.z - center[1]) ** 2 }))
                .sort((a, b) => a.dSq - b.dSq);
            pools[pool].forEach((slot, i) => {
                const hit = i < maxSlots ? sorted[i] : undefined;
                if (hit && hit.dSq < maxDistSq) {
                    const { src, dSq } = hit;
                    const fade = clamp01(1 - (Math.sqrt(dSq) - fadeStart) / fadeLength);
                    slot.pos = [src.x, src.y, src.z, src.range];
                    slot.color = [src.color[0], src.color[1], src.color[2], src.intensity * fade];
                } else {
                    slot.color = [slot.color[0], slot.color[1], slot.color[2], 0];
                }
            });
        },
        upload,
    };
}
