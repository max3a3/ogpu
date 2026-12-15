// Draw-to-canvas-then-upload texture helper. Painters stay in the game.
import { Texture } from 'ogpu';

export function makeCanvas(size, draw) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    draw(c.getContext('2d'), size);
    return c;
}

/** Paint a canvas and upload it as a Texture; resolves when ready. */
export async function canvasTexture(gpu, label, size, draw, { format = 'rgba8unorm-srgb', generateMipmaps = true, flipY = true } = {}) {
    const tex = new Texture(gpu, {
        label, src: makeCanvas(size, draw), format, generateMipmaps, flipY,
    });
    await tex.ready;
    return tex;
}
