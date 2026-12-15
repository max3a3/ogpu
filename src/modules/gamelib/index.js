// GPU-side gamelib surface. Systems land here stage by stage
// (plan/ogpu-game-module-plan.md): instancing, post, billboards,
// particles, anim, camera, lighting, app shell.
export const GAMELIB_VERSION = 1;

export { instanceMatrix, makeInstanceMatrix } from './instancing/matrix.js';
export { createBatcher } from './instancing/batcher.js';
export { createDynamicInstances } from './instancing/dynamic.js';
export { createPostChain } from './post/chain.js';
export { createBillboards } from './billboard/batch.js';
export { drawBar } from './billboard/bar.js';
export { drawAsBillboards, drawAsInstances } from './particles/render.js';
export { createDriftField, dustPosition, mistPosition } from './particles/ambient.js';
export { createPartKit } from './anim/parts.js';
export { createFlash } from './anim/flash.js';
export { createPixelCamera } from './camera/pixel-camera.js';
export { bindOrbitInput } from './camera/orbit-input.js';
export { createHeightfieldShadows } from './lighting/shadow.js';
export { plainVariant } from './lighting/variant.js';
export { createMaterials, hexRgb, registerMeshMaterial } from './lighting/materials.js';
export { createLighting } from './lighting/lights.js';
export { createQualityStore } from './app/quality.js';
export { createAppLifecycle } from './app/lifecycle.js';
export { installDebugHook } from './app/debug-hook.js';
export { canvasTexture, makeCanvas } from './app/canvas-texture.js';
