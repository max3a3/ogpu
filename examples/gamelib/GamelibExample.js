import { Box, Camera, Cone, Cylinder, Renderer, Sphere, Texture, Transform } from 'ogpu';
import {
    bindOrbitInput, canvasTexture, createBatcher, createBillboards, createFlash,
    createHeightfieldShadows, createLighting, createMaterials, createPartKit,
    createPixelCamera, createPostChain, drawAsBillboards, drawBar,
} from '../../src/modules/gamelib/index.js';
import { createPool, dragIntegrator, mulberry32, walkSwing } from '../../src/modules/gamelib/sim.js';

// Second consumer for src/modules/gamelib: a flat arena, instanced crates,
// a primitive-part character walking a circle, a point light with
// heightfield shadows, a spark emitter, a health bar, the pixel camera
// with orbit input, and the post chain. No game code in here.
export class GamelibExample {
    constructor() {
        this.init();
    }

    async init() {
        const canvas = document.getElementById('web-gpu-canvas');
        this.renderer = new Renderer({ canvas });
        await this.renderer.ready;
        const gpu = this.renderer.gpu;
        this.gpu = gpu;
        this.canvas = canvas;
        const rand01 = mulberry32(1234);
        const rand = (a, b) => a + rand01() * (b - a);

        const aspect = () => Math.max(1, canvas.width) / Math.max(1, canvas.height);
        this.camera = new Camera({
            near: 1, far: 120,
            left: -8.4 * aspect(), right: 8.4 * aspect(), top: 8.4, bottom: -8.4,
        });
        this.renderer.addResizeHandler(() => {
            this.camera.left = -8.4 * aspect();
            this.camera.right = 8.4 * aspect();
            this.camera.orthographic();
        });
        this.scene = new Transform();

        // Lighting + shadows + materials (shadow params owned by the shadow handle).
        this.shadows = createHeightfieldShadows(gpu, this.renderer, { size: 512 });
        this.lighting = createLighting(gpu, { shadowParams: this.shadows.params });
        const white = new Texture(gpu, {
            label: 'gamelib-example-white', width: 1, height: 1,
            format: 'rgba8unorm-srgb', data: new Uint8Array([255, 255, 255, 255]),
        });
        await white.ready;
        const sampler = gpu.device.createSampler({
            magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear',
            addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge',
        });
        this.mats = createMaterials(gpu, {
            shader: this.lighting.shader, lights: this.lighting.buffer,
            white, sampler, shadow: this.shadows,
        });
        const mat = (color, opts = {}) => this.mats.make({ color, roughness: 0.85, metalness: 0.05, ...opts });
        this.floorMat = mat([0.16, 0.18, 0.22]);
        this.crateMat = mat([0.45, 0.32, 0.18]);
        this.bodyMat = mat([0.55, 0.3, 0.15]);
        this.limbMat = mat([0.3, 0.25, 0.2]);
        this.flashMat = this.mats.clone(this.bodyMat);
        this.flash = createFlash([this.flashMat]);

        // Arena floor + instanced crates.
        const kit = createPartKit({
            geometries: {
                box: new Box(gpu),
                cyl: new Cylinder(gpu, { radius: 1, height: 1, radialSubdivisions: 10 }),
                sph: new Sphere(gpu, { subdivisionsAxis: 12, subdivisionsHeight: 9 }),
                cone: new Cone(gpu, { bottomRadius: 1, height: 1, radialSubdivisions: 9 }),
            },
            shader: this.lighting.shader,
            resolveMaterial: (k) => ({ floor: this.floorMat, body: this.flashMat, limb: this.limbMat }[k]),
        });
        const floor = kit.box(this.scene, 'floor', [18, 0.5, 18], 0, -0.25, 0);
        this.casters = [floor];
        const batcher = createBatcher(gpu, { primitives: { box: [Box] } });
        const crateSpots = [[-4, -3], [4.5, -2], [-3, 3.5], [3, 4], [5.5, 2.5], [-5.5, 0.5], [0.5, -5], [-1.5, 5.5]];
        crateSpots.forEach(([x, z], i) => {
            batcher.addInst('box', 'crate', 'arena', [x, 0.45, z], [0.9, 0.9, 0.9], [0, i * 0.7, 0]);
        });
        this.casters.push(...batcher.realize(this.scene, {
            shader: this.lighting.shaderInstanced,
            resolve: () => ({ state: this.crateMat.state, bindGroup: this.crateMat.bindGroup(this.lighting.shaderInstanced) }),
        }));

        // Primitive-part character on a rig, walking a circle.
        const rig = kit.rig(this.scene);
        this.charRoot = rig.root;
        this.legL = rig.joint('legL', [-0.13, 0.45, 0]);
        this.legR = rig.joint('legR', [0.13, 0.45, 0]);
        this.torso = rig.joint('torso', [0, 0.8, 0]);
        for (const leg of [this.legL, this.legR]) kit.cyl(leg, 'limb', [0.09, 0.4, 0.09], 0, -0.2, 0);
        kit.box(this.torso, 'body', [0.46, 0.55, 0.3], 0, 0, 0);
        kit.sph(this.torso, 'body', [0.2, 0.2, 0.2], 0, 0.45, 0);
        kit.limb(this.torso, 'limb', [-0.25, 0.15, 0], [-0.4, -0.25, 0.15], 0.07);
        kit.limb(this.torso, 'limb', [0.25, 0.15, 0], [0.4, -0.25, 0.15], 0.07);
        rig.root.traverse((o) => { if (o.geometry) this.casters.push(o); });

        // Spark emitter: sim pool (injected rand) drawn as billboards.
        this.sparks = createPool({
            capacity: 48, onFull: 'drop-oldest',
            make: () => ({ x: 0, y: -99, z: 0, vx: 0, vy: 0, vz: 0, life: 0 }),
        });
        this.spawnSpark = (x, y, z) => {
            const p = this.sparks.acquire();
            Object.assign(p, {
                x, y, z,
                vx: rand(-1.2, 1.2), vy: rand(1.2, 3.2), vz: rand(-1.2, 1.2),
                life: rand(0.5, 1.4),
            });
        };
        this.integrator = dragIntegrator(0.8);

        // Billboards + overflow proof (170 pushes, default cap 160).
        const glowTex = await canvasTexture(gpu, 'gamelib-example-glow', 64, (g, S) => {
            const grad = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
            grad.addColorStop(0, 'rgba(255,255,255,1)');
            grad.addColorStop(1, 'rgba(255,255,255,0)');
            g.fillStyle = grad;
            g.fillRect(0, 0, S, S);
        });
        this.bb = createBillboards(gpu, this.scene, { texture: glowTex.createView(), sampler });
        this.bb.begin();
        for (let i = 0; i < 170; i++) this.bb.glow([0, 0, 0], [0.1, 0.1], [1, 0.6, 0.2], 0.5);
        this.bb.end();
        window.__gamelibTest = { glowAfterOverflow: this.bb.glowCount };

        // Pixel camera + orbit, post chain.
        this.pixelCam = createPixelCamera(this.camera, {
            forward: [-22, -23.5, -22], distance: 36, zoom: 8.4, rand: () => Math.random(),
        });
        bindOrbitInput(this.pixelCam, canvas, window);
        this.post = createPostChain(this.renderer, gpu, {
            resolution: () => ({ width: Math.max(320, Math.round(canvas.width * 0.5)), height: Math.max(240, Math.round(canvas.height * 0.5)) }),
            extraPasses: 1,
        });

        this.walkPhase = 0;
        this.t = 0;
        gpu.renderer.add(this.update);
    }

    update = ({ deltaTime }) => {
        this.t += deltaTime;
        const t = this.t;
        const a = t * 0.45;
        const cx = Math.cos(a) * 2.6, cz = Math.sin(a) * 2.6;
        this.walkPhase += deltaTime * 7;
        this.charRoot.position.set(cx, 0, cz);
        this.charRoot.rotation.y = -a;
        const swing = walkSwing(this.walkPhase, 1, 0.5);
        this.legL.rotation.x = -swing;
        this.legR.rotation.x = swing;
        this.torso.position.y = 0.8 + Math.abs(Math.cos(this.walkPhase)) * 0.05;
        this.flash.set([1.2, 0.5, 0.25], Math.max(0, Math.sin(t * 1.7)) * 0.7);

        if (Math.random() < 0.35) this.spawnSpark(cx, 1.6, cz);
        this.sparks.step(deltaTime, this.integrator);

        this.lighting.setKey([cx, 2.4, cz, 18], [1.1, 0.7, 0.35, 3.2]);
        this.lighting.select('warm', [
            { x: 4.5, y: 1.4, z: -2, range: 13, color: [1, 0.55, 0.25], intensity: 2.2 },
        ], [cx, cz], { fadeStart: 6, fadeLength: 8, maxDistSq: 400 });
        this.lighting.upload();

        this.bb.begin();
        drawAsBillboards(this.bb, this.sparks.particles, (p) => (p.life > 0
            ? { pos: [p.x, p.y, p.z], size: [0.2, 0.2], color: [1, 0.75, 0.3], alpha: Math.min(1, p.life) }
            : null));
        drawBar(this.bb, [cx, 2.1, cz], 0.5 + 0.5 * Math.sin(t * 0.7), {
            width: 0.9, height: 0.1, border: 0.03,
            fg: { color: [0.85, 0.25, 0.2], alpha: 1 }, bg: { color: [0.04, 0.05, 0.08], alpha: 0.85 },
        });
        this.bb.end();

        this.pixelCam.update(deltaTime, {
            target: [cx, cz], shake: 0, lowRes: [this.post.width, this.post.height],
            aspect: Math.max(1, this.canvas.width) / Math.max(1, this.canvas.height),
        });
        const focus = this.pixelCam.focus([cx, 1.1, cz]);
        this.shadows.render(this.scene, this.casters, [cx, 2.4, cz]);
        this.post.render(this.scene, this.camera, {
            focusDepth: focus.depth, focusY: focus.y, subTexel: this.pixelCam.subTexel,
            time: t, iris: 1, flash: 0, edge: { amount: 0 },
        });
    };
}
