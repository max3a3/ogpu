// Post chain: scene (HDR low-res + depth) -> horizontal tilt-shift blur ->
// bloom bright+gauss (quarter res) -> final (vertical blur mix, bloom add,
// filmic, gamma, grade, dither, vignette, edge flash, iris, grain).
// One encoder per frame. Depth linearisation assumes an ORTHOGRAPHIC
// camera (see CLAUDE.md); render() asserts on perspective cameras.
import { RenderPipeline, RenderTarget, UniformBuffer, blit } from 'ogpu';
import blurSource from './tiltshift.wgsl?raw';
import bloomSource from './bloom.wgsl?raw';
import finalSource from './final.wgsl?raw';

const DEFAULTS = {
    tiltShift: { taps: 13, depthRange: [24, 52], band: [0.115, 0.43] },
    bloom: { enabled: true, threshold: 0.72, intensity: 0.6 },
    grade: {
        shadowTint: [0.86, 0.94, 1.14],
        highlightTint: [1.08, 0.96, 0.84],
        lift: [0.016, 0.025, 0.044],
        edgeColor: [0.50, 0.03, 0.02],
        edgeTint: [0.9, 0.25, 0.2],
    },
    dither: { levels: 28, strength: 0.6, mix: 0.66 },
    vignette: { floor: 0.52 },
    grain: 0.02,
};

export function createPostChain(renderer, gpu, opts = {}) {
    if (typeof opts.resolution !== 'function') {
        throw new Error('createPostChain: opts.resolution () => ({width, height}) is required');
    }
    const cfg = {
        tiltShift: { ...DEFAULTS.tiltShift, ...(opts.tiltShift ?? {}) },
        bloom: { ...DEFAULTS.bloom, ...(opts.bloom ?? {}) },
        grade: { ...DEFAULTS.grade, ...(opts.grade ?? {}) },
        dither: { ...DEFAULTS.dither, ...(opts.dither ?? {}) },
        vignette: { ...DEFAULTS.vignette, ...(opts.vignette ?? {}) },
        grain: opts.grain ?? DEFAULTS.grain,
    };
    const canvas = renderer.canvas;
    const size = () => {
        const r = opts.resolution();
        return { w: Math.max(1, Math.round(r.width)), h: Math.max(1, Math.round(r.height)) };
    };
    const initial = size();
    const makeRT = (label, w, h, depth) => new RenderTarget(gpu, {
        label, width: w, height: h, format: 'rgba16float',
        depthTexture: depth, depthFormat: 'depth32float',
    });
    const sceneRT = makeRT('scene', initial.w, initial.h, true);
    const blurRT = makeRT('blur', initial.w, initial.h, false);
    const bloomW = Math.max(1, Math.round(initial.w / 4));
    const bloomH = Math.max(1, Math.round(initial.h / 4));
    const bloomA = makeRT('bloom-a', bloomW, bloomH, false);
    const bloomB = makeRT('bloom-b', bloomW, bloomH, false);
    // GPU textures are zero-initialised: black bloom source when bloom is off.
    const blackTex = gpu.device.createTexture({
        label: 'bloom-black', size: [1, 1], format: 'rgba16float',
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });

    const nearest = gpu.device.createSampler({
        magFilter: 'nearest', minFilter: 'nearest', mipmapFilter: 'nearest',
        addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge',
    });
    const linear = gpu.device.createSampler({
        magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear',
        addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge',
    });

    const blurPipe = new RenderPipeline(gpu, {
        label: 'post-blur', code: blurSource,
        vertexBuffers: gpu.TRIANGLE.bufferLayouts, cullMode: 'none', depthStencil: false,
        targets: [{ format: 'rgba16float' }],
    });
    const bloomPipe = new RenderPipeline(gpu, {
        label: 'post-bloom', code: bloomSource,
        vertexBuffers: gpu.TRIANGLE.bufferLayouts, cullMode: 'none', depthStencil: false,
        targets: [{ format: 'rgba16float' }],
    });
    const finalPipe = new RenderPipeline(gpu, {
        label: 'post-final', code: finalSource,
        vertexBuffers: gpu.TRIANGLE.bufferLayouts, cullMode: 'none', depthStencil: false,
    });

    const blurU = new UniformBuffer(gpu, blurPipe.defs.uniforms.uniforms, undefined, { label: 'post-blur-uniforms' });
    const brightU = new UniformBuffer(gpu, bloomPipe.defs.uniforms.uniforms, { uMode: 0, uThreshold: cfg.bloom.threshold }, { label: 'post-bloom-bright-uniforms' });
    const gaussU = new UniformBuffer(gpu, bloomPipe.defs.uniforms.uniforms, {
        uMode: 1, uThreshold: cfg.bloom.threshold, uDir: [0, 0.85 / Math.max(1, bloomH)],
    }, { label: 'post-bloom-gauss-uniforms' });
    const finalU = new UniformBuffer(gpu, finalPipe.defs.uniforms.uniforms, undefined, { label: 'post-final-uniforms' });

    const depthView = () => {
        const dt = sceneRT.depthTexture;
        if (!dt) throw new Error('post: sceneRT has no depth texture');
        return dt.createView();
    };
    let blurBind;
    let brightBind;
    let gaussBind;
    let finalBind;
    function rebuildBindGroups() {
        blurBind = blurPipe.bindGroupLayout(0).createBindGroup({
            uniforms: blurU, tScene: sceneRT.createView(), tDepth: depthView(), sceneSampler: nearest,
        }, { label: 'post-blur' });
        brightBind = bloomPipe.bindGroupLayout(0).createBindGroup({
            uniforms: brightU, tScene: blurRT.createView(), bloomSampler: linear,
        }, { label: 'post-bloom-bright' });
        gaussBind = bloomPipe.bindGroupLayout(0).createBindGroup({
            uniforms: gaussU, tScene: bloomA.createView(), bloomSampler: linear,
        }, { label: 'post-bloom-gauss' });
        finalBind = finalPipe.bindGroupLayout(0).createBindGroup({
            uniforms: finalU,
            tScene: sceneRT.createView(), tBlurH: blurRT.createView(),
            tBloom: cfg.bloom.enabled ? bloomB.createView() : blackTex.createView(),
            tDepth: depthView(), nearestSampler: nearest, linearSampler: linear,
        }, { label: 'post-final' });
    }
    rebuildBindGroups();

    let resizeTimer;
    const chain = {
        target: sceneRT,
        get width() { return sceneRT.width; },
        get height() { return sceneRT.height; },
        get passes() { return (cfg.bloom.enabled ? 5 : 3) + (opts.extraPasses ?? 0); }, // scene + blur + (bright + gauss) + final (+ game passes outside the chain, e.g. shadow heightfield)
        configure(partial = {}) {
            if (partial.bloom) Object.assign(cfg.bloom, partial.bloom);
            if (partial.tiltShift) Object.assign(cfg.tiltShift, partial.tiltShift);
            if (partial.grade) Object.assign(cfg.grade, partial.grade);
            if (partial.dither) Object.assign(cfg.dither, partial.dither);
            if (partial.vignette) Object.assign(cfg.vignette, partial.vignette);
            if (partial.grain !== undefined) cfg.grain = partial.grain;
            brightU.set({ uThreshold: cfg.bloom.threshold });
            gaussU.set({ uThreshold: cfg.bloom.threshold });
            rebuildBindGroups();
        },
        render(scene, camera, params) {
            if (camera.type !== 'orthographic') {
                throw new Error('post: depth linearisation assumes an orthographic camera');
            }
            const w = sceneRT.width, h = sceneRT.height;
            const tapsHalf = (cfg.tiltShift.taps - 1) / 2;
            const nearFar = [camera.near, camera.far];
            blurU.set({
                uLowRes: [w, h], uNearFar: nearFar,
                uFocusDepth: params.focusDepth, uFocusY: params.focusY,
                uTapsHalf: tapsHalf, _pad0: 0,
                uDepthRange: cfg.tiltShift.depthRange, uBand: cfg.tiltShift.band,
            });
            brightU.set({ uLowRes: [w, h] });
            finalU.set({
                uLowRes: [w, h], uSub: params.subTexel, uNearFar: nearFar,
                uDepthRange: cfg.tiltShift.depthRange, uBand: cfg.tiltShift.band,
                uShadowTint: cfg.grade.shadowTint, _p0: 0,
                uWarmTint: cfg.grade.highlightTint, _p1: 0,
                uLift: cfg.grade.lift, _p2: 0,
                uEdgeColor: cfg.grade.edgeColor, _p3: 0,
                uEdgeTint: cfg.grade.edgeTint, _p4: 0,
                uDither: [cfg.dither.levels, cfg.dither.strength, cfg.dither.mix],
                uBloomIntensity: cfg.bloom.intensity,
                uTime: params.time, uFocusDepth: params.focusDepth, uFocusY: params.focusY,
                uTapsHalf: tapsHalf, uIris: params.iris, uFlash: params.flash,
                uEdgeAmount: params.edge?.amount ?? 0,
                uVigFloor: cfg.vignette.floor, uGrain: cfg.grain, _pad: 0,
            });
            const encoder = gpu.device.createCommandEncoder({ label: 'frame' });
            renderer.render({ scene, camera, target: sceneRT, encoder });
            blit(encoder, { pipeline: blurPipe, geometry: gpu.TRIANGLE, targetView: blurRT.createView(), bindGroup: blurBind, label: 'post-blur' });
            if (cfg.bloom.enabled) {
                blit(encoder, { pipeline: bloomPipe, geometry: gpu.TRIANGLE, targetView: bloomA.createView(), bindGroup: brightBind, label: 'post-bloom-bright' });
                blit(encoder, { pipeline: bloomPipe, geometry: gpu.TRIANGLE, targetView: bloomB.createView(), bindGroup: gaussBind, label: 'post-bloom-gauss' });
            }
            blit(encoder, {
                pipeline: finalPipe, geometry: gpu.TRIANGLE,
                targetView: gpu.getCurrentTexture().createView(),
                bindGroup: finalBind, label: 'post-final',
            });
            gpu.device.queue.submit([encoder.finish()]);
        },
        resize() {
            // Coalesce + defer: recreating targets destroys textures a queued
            // submit may still reference (validation error).
            if (resizeTimer !== undefined) return;
            resizeTimer = window.setTimeout(() => {
                resizeTimer = undefined;
                const s = size();
                if (s.w === sceneRT.width && s.h === sceneRT.height) return;
                sceneRT.onResize({ width: s.w, height: s.h });
                blurRT.onResize({ width: s.w, height: s.h });
                const bw = Math.max(1, Math.round(s.w / 4));
                const bh = Math.max(1, Math.round(s.h / 4));
                bloomA.onResize({ width: bw, height: bh });
                bloomB.onResize({ width: bw, height: bh });
                gaussU.set({ uDir: [0, 0.85 / bh] });
                rebuildBindGroups();
            }, 120);
        },
        destroy() {
            if (resizeTimer !== undefined) window.clearTimeout(resizeTimer);
            unsubscribe();
            blurPipe.destroy();
            bloomPipe.destroy();
            finalPipe.destroy();
            sceneRT.destroy();
            blurRT.destroy();
            bloomA.destroy();
            bloomB.destroy();
            blackTex.destroy();
        },
    };
    const unsubscribe = renderer.addResizeHandler(() => chain.resize());
    return chain;
}
