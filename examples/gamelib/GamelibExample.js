import { Box, Camera, Mesh, Renderer, RenderPipeline, Shader, Texture, Transform, blit } from 'ogpu';
import { createBillboards } from '../../src/modules/gamelib/billboard/batch.js';
import fullscreenShader from './fullscreen.wgsl?raw';
import boxShader from './box.wgsl?raw';

// Second-consumer proof for src/modules/gamelib (Stage 1 skeleton):
// gradient background via a ?raw fullscreen pipeline + a rotating box.
export class GamelibExample {
    constructor() {
        this.init();
    }

    async init() {
        const canvas = document.getElementById('web-gpu-canvas');
        this.renderer = new Renderer({ canvas });
        await this.renderer.ready;
        this.gpu = this.renderer.gpu;

        this.bgPipeline = new RenderPipeline(this.gpu, {
            label: 'gamelib-example-bg',
            code: fullscreenShader,
            vertexBuffers: this.gpu.TRIANGLE.bufferLayouts,
            cullMode: 'none',
            depthStencil: false,
        });

        this.camera = new Camera({ aspect: this.gpu.canvas.width / this.gpu.canvas.height, fov: 45 });
        this.camera.position.set(2.2, 1.6, 3.0);
        this.camera.lookAt([0, 0, 0]);

        this.scene = new Transform();
        this.box = new Mesh({
            label: 'gamelib-example-box',
            geometry: new Box(this.gpu),
            shader: new Shader(this.gpu, { label: 'gamelib-example-box', code: boxShader }),
        });
        this.box.setParent(this.scene);

        // Two independent billboard instances (no shared state) + overflow test.
        const cnv = document.createElement('canvas');
        cnv.width = cnv.height = 64;
        const g2d = cnv.getContext('2d');
        const grad = g2d.createRadialGradient(32, 32, 0, 32, 32, 32);
        grad.addColorStop(0, 'rgba(255,255,255,1)');
        grad.addColorStop(1, 'rgba(255,255,255,0)');
        g2d.fillStyle = grad;
        g2d.fillRect(0, 0, 64, 64);
        const glowTex = new Texture(this.gpu, { label: 'gamelib-example-glow', src: cnv, format: 'rgba8unorm-srgb', generateMipmaps: true });
        await glowTex.ready;
        const sampler = this.gpu.device.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
        this.bbGlow = createBillboards(this.gpu, this.scene, { texture: glowTex.createView(), sampler });
        this.bbSolid = createBillboards(this.gpu, this.scene, { texture: glowTex.createView(), sampler, maxAdditive: 8, maxAlpha: 8 });
        this.bbGlow.begin();
        for (let i = 0; i < 170; i++) this.bbGlow.glow([0, 0, 0], [0.1, 0.1], [1, 0.6, 0.2], 0.5);
        this.bbGlow.end();
        window.__gamelibTest = { glowAfterOverflow: this.bbGlow.glowCount };

        this.gpu.renderer.add(this.update);
    }

    update = ({ deltaTime, time }) => {
        this.box.rotation.y += deltaTime * 0.7;
        this.box.rotation.x += deltaTime * 0.3;
        this.bbGlow.begin();
        this.bbGlow.glow([Math.cos(time * 1.3) * 1.4, 0.6, Math.sin(time * 1.3) * 1.4], [0.7, 0.7], [1, 0.6, 0.25], 0.5);
        this.bbGlow.end();
        this.bbSolid.begin();
        this.bbSolid.solid([0, 1.15, 0], [0.9, 0.12], [0.8, 0.2, 0.15], 0.9);
        this.bbSolid.solid([0, 1.15, 0], [0.9, 0.12], [0.25, 0.8, 0.3], 1, 0.5);
        this.bbSolid.end();
        const encoder = this.gpu.device.createCommandEncoder({ label: 'gamelib-example-bg' });
        blit(encoder, {
            pipeline: this.bgPipeline,
            geometry: this.gpu.TRIANGLE,
            targetView: this.gpu.getCurrentTexture().createView(),
            label: 'gamelib-example-bg-pass',
        });
        this.gpu.device.queue.submit([encoder.finish()]);
        this.renderer.render({ scene: this.scene, camera: this.camera, loadOp: 'load' });
    };
}
