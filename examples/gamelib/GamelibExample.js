import { Box, Camera, Mesh, Renderer, RenderPipeline, Shader, Transform, blit } from 'ogpu';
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

        this.gpu.renderer.add(this.update);
    }

    update = ({ deltaTime }) => {
        this.box.rotation.y += deltaTime * 0.7;
        this.box.rotation.x += deltaTime * 0.3;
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
