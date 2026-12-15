# TypeGPU Port Plan

## Scope

This plan targets TypeGPU 0.12 and the current OGPU `src/` implementation. It proposes replacing low-level WebGPU ownership and bookkeeping with TypeGPU while deliberately keeping:

- shader source in `.wgsl` files and `?raw` imports;
- `vs` / `fs` / compute entry points as WGSL text;
- WGSL override baking and shader hot reload;
- OGPU's reflected WGSL-to-bind-group name mapping;
- OGPU's mesh state, scene traversal, sorting, culling, scissoring, and render-bundle cache.

This is therefore a hybrid port, not a shader language rewrite. Do not run `tgpu-gen`, add `'use gpu'` shader functions, or enable the TypeGPU Vite transform merely to perform this port. `unplugin-typegpu`, `tsover`, and the TypeGPU ESLint plugin become necessary only if TypeScript shader functions are introduced later.

## Current WebGPU usage

### 1. Device, adapter, and canvas initialization

Used in [`Renderer.js`](./src/core/Renderer.js):

- `navigator.gpu`
- `requestAdapter`
- `adapter.features`
- `adapter.limits`
- `requestDevice`
- `device.features`
- `device.limits`
- `device.addEventListener('uncapturederror')`
- `device.lost`
- `device.destroy`
- `canvas.getContext('webgpu')`
- `context.configure`
- `navigator.gpu.getPreferredCanvasFormat`
- `getCurrentTexture`

TypeGPU replacement:

```js
import { tgpu } from 'typegpu';

const root = await tgpu.init({
    adapter: { powerPreference: 'high-performance' },
    device: {
        optionalFeatures: OGPU_WANTED_FEATURES,
        requiredLimits: OGPU_REQUIRED_LIMITS,
    },
});

const device = root.device;
```

Feature names in `requiredFeatures` should be reserved for features without which the engine cannot operate; the current engine's wishlist belongs in `optionalFeatures`. Test `root.enabledFeatures.has(...)` in optional paths. `requiredLimits` are still required values, not hints: request the minimum the engine needs. If OGPU must retain its current "cap to this adapter's maximum" policy, keep the adapter/device request temporarily and create the root with `tgpu.initFromDevice({ device })`; migrate that path to `tgpu.init` only after the required limits can be reduced to stable lower bounds.

For the first migration, retain the current native `GPUCanvasContext` configuration and attach the root separately:

```js
this.root = root;
this.gpu = canvas.getContext('webgpu');
this.gpu.root = root;
this.gpu.device = root.device;
```

`root.configureContext({ canvas, ... })` is the eventual TypeGPU replacement. Its context is primarily designed as a TypeGPU attachment view, so do not switch OGPU's raw `getCurrentTexture().createView()` path until a render spike proves the chosen wrapper supports the current raw mesh renderer. Keep the TypeGPU root and context behavior isolated behind `Renderer`; application code should not need to unwrap them.

### 2. Buffers

Direct buffer creation is used in:

- [`BufferUtils.js`](./src/utils/BufferUtils.js)
- [`UniformBuffer.js`](./src/core/UniformBuffer.js)
- [`PerDrawBuffer.js`](./src/core/PerDrawBuffer.js)
- [`ComputeShader.js`](./src/core/ComputeShader.js)
- [`TimingHelper.js`](./src/utils/TimingHelper.js)
- [`GaussianSplat.js`](./src/modules/gsplat/GaussianSplat.js)

Raw calls:

- `device.createBuffer`
- `buffer.getMappedRange`
- `buffer.unmap`
- `buffer.mapAsync`
- `buffer.destroy`
- `queue.writeBuffer`
- `encoder.copyBufferToBuffer`
- `GPUBufferUsage.*`
- `GPUMapMode.READ`

TypeGPU replacement:

| Raw use                                        | TypeGPU replacement                                                       | Migration note                                                                                                  |
| ---------------------------------------------- | ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Structured uniform/storage allocation          | `root.createBuffer(schema).$usage('uniform'/'storage')`                   | Needs a `d.*` schema. Best fit for new code, not the existing reflected `StructView` until schemas are bridged. |
| Uniform buffer initialized from a known struct | `root.createUniform(schema, value)`                                       | Preferred for new typed uniforms; OGPU shader text remains unchanged.                                           |
| Write a uniform                                | `buffer.write(value)` or `buffer.patch(fields)`                           | Replaces `queue.writeBuffer` and WGSL padding calculations.                                                     |
| Write hot raw bytes                            | `buffer.write(ArrayBuffer/typed array)`                                   | Fast path copies bytes verbatim, including padding.                                                             |
| Initial mapped upload                          | `root.createBuffer(schema, initializer).$usage(...)`                      | Replaces `mappedAtCreation` and manual `getMappedRange().set(...)`.                                             |
| Raw-byte helper                                | `root.createBuffer(RawSchema, existingGPUBuffer)` or retain `BufferUtils` | Wrapping supports incremental migration; TypeGPU does not take ownership of the wrapped allocation.             |
| Typed readback                                 | `await buffer.read()`                                                     | Creates and manages staging internally.                                                                         |
| Frequent readback                              | TypeGPU MAP_READ buffer plus `copyFrom(source, encoder)` and `read()`     | Preserve OGPU's bounded in-flight read policy.                                                                  |
| Zero/copy                                      | `buffer.clear(encoder?)`, `dest.copyFrom(source, encoder?)`               | Good replacement for copy commands.                                                                             |
| Additional flags                               | `.$addFlags(...)`                                                         | Use for query resolve or uncommon flags after checking the TypeGPU usage model.                                 |
| Existing raw handle                            | `root.unwrap(tgpuBuffer)`                                                 | Stable boundary for code that still expects a `GPUBuffer`.                                                      |

The existing `PerDrawBuffer` is performance-sensitive and writes dirty byte spans selected by its own policy. Do not replace its layout with a TypeGPU struct immediately. First wrap the created native buffer or leave allocation raw; porting it later must preserve dynamic offsets, byte-span writes, slot growth, and deferred destruction.

### 3. Textures, views, samplers, and uploads

Direct texture/sampler usage is spread across:

- [`Texture.js`](./src/core/Texture.js)
- [`RenderTarget.js`](./src/core/RenderTarget.js)
- [`Renderer.js`](./src/core/Renderer.js)
- [`VideoTexture.js`](./src/modules/VideoTexture.js)
- [`GLTFLoader.js`](./src/modules/GLTFLoader.js)
- [`KTXTexture.js`](./src/modules/KTXTexture.js)
- [`MSDFFont.js`](./src/modules/text/MSDFFont.js)
- [`IBLUtils.js`](./src/utils/IBLUtils/IBLUtils.js)

Raw calls and flags:

- `device.createTexture`
- `texture.createView`
- `texture.destroy`
- `device.createSampler`
- `queue.writeTexture`
- `queue.copyExternalImageToTexture`
- `GPUTextureUsage.*`

TypeGPU replacement:

| Raw use                                | TypeGPU replacement                                                                                                         |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| 2D/3D texture-array creation           | `root.createTexture({ size, format, dimension, sampleCount, mipLevelCount }).$usage(...)`                                   |
| Sampled/storage/render/transient usage | `.$usage('sampled'/'storage'/'render'/'transient')`                                                                         |
| Uncommon format/usage combinations     | `.$overrideFlags(GPUTextureUsage...)` or `root.createTexture(..., existingTexture)`                                         |
| Raw bytes                              | `texture.write(bytes, mipOrRegion)`                                                                                         |
| Image sources                          | `texture.write(source)` or `texture.writeAsync(blob)`                                                                       |
| Video/external source                  | Evaluate `texture.write(video)` for the copy path; retain direct external textures when zero-copy video binding is required |
| Views, including cubes                 | `texture.createView(schemaOrKind, descriptor?)`; a cube uses a 2D six-layer texture with a `d.textureCube(...)` view        |
| Mip generation                         | `texture.generateMipmaps()` for supported 2D renderable textures                                                            |
| Samplers                               | `root.createSampler(...)` and `root.createComparisonSampler(...)`                                                           |
| Clear/copy                             | `texture.clear(...)`, `target.copyFrom(source, ...)`                                                                        |
| Existing consumer                      | `root.unwrap(texture/view/sampler)`                                                                                         |

TypeGPU texture objects and OGPU's current [`Texture.js`](./src/core/Texture.js) overlap in responsibility. Pick one owner per texture:

- if TypeGPU allocates it, retain the TypeGPU object and unwrap only at the raw-bind boundary;
- if webgpu-utils/KTX/external code allocates it, wrap only when a TypeGPU operation needs it;
- do not make an OGPU wrapper and a TypeGPU wrapper independently manage destruction for the same allocation.

`textureFromSource` and KTX are loader concerns. Their browser/image/KTX decoding may remain unchanged even after allocation moves to TypeGPU. The existing mipmap utility can remain for cube/compressed/source-specific cases not covered by TypeGPU's generator.

### 4. Bind group layouts and bind groups

This is one of OGPU's main abstractions:

- [`BindGroupLayout.js`](./src/core/BindGroupLayout.js)
- [`Shader.js`](./src/core/Shader.js)
- [`RenderPipeline.js`](./src/core/RenderPipeline.js)
- [`ComputeShader.js`](./src/core/ComputeShader.js)
- engine groups created by [`Renderer.js`](./src/core/Renderer.js)
- consumers in GLTF, skinning, gaussian splatting, text, and examples

Raw calls:

- `device.createBindGroupLayout`
- `device.createBindGroup`
- `device.createPipelineLayout`
- pipeline `getBindGroupLayout`

TypeGPU equivalents:

```js
const layout = tgpu
    .bindGroupLayout({
        uniforms: { uniform: UniformSchema },
        tMap: { texture: d.texture2d(d.f32) },
        sampler: { sampler: 'filtering' },
    })
    .$idx(0);

const bindGroup = root.createBindGroup(layout, {
    uniforms,
    tMap,
    sampler,
});
```

However, porting this layer first would force one of two broad changes:

1. duplicate every reflected WGSL binding as a TypeGPU `d.*` schema, or
2. replace WGSL reflection with TypeGPU shader composition.

Neither is in scope. Keep OGPU's reflected bind-group API, interning, WGSL-name validation, engine group 1, and engine group 3 while shaders remain text. `root.unwrap` can provide raw TypeGPU buffers/textures/samplers to OGPU's current `createBindGroup({ name: resource })` method.

Later, a new low-level module may use TypeGPU layouts end-to-end only when it also owns its shaders and pipeline. Do not mix one pipeline's TypeGPU layout with a second independently-created equivalent layout; TypeGPU bind groups match layout object identity.

### 5. Shader modules and pipelines

Raw module creation and pipeline derivation occur in:

- [`Shader.js`](./src/core/Shader.js)
- [`PipelineRegistry.js`](./src/core/PipelineRegistry.js)
- [`RenderPipeline.js`](./src/core/RenderPipeline.js)
- [`ComputeShader.js`](./src/core/ComputeShader.js)
- direct IBL compute setup in [`IBLUtils.js`](./src/utils/IBLUtils/IBLUtils.js)

Raw calls:

- `device.createShaderModule`
- `device.createRenderPipeline`
- `device.createRenderPipelineAsync`
- `device.createComputePipeline`
- `device.createPipelineLayout`
- `device.pushErrorScope` / `popErrorScope`
- `pipeline.getBindGroupLayout`

Recommendation: **retain these raw calls for this port**.

TypeGPU's `root.createRenderPipeline` / `root.createComputePipeline` consume TypeGPU shader entry functions. OGPU currently compiles complete WGSL text, reflects its resource declarations, assembles layouts, and derives mesh pipelines from shader + state + geometry + pass formats. Replacing only `createShaderModule` or `createRenderPipeline` would duplicate or bypass OGPU's established shader/hot-reload contracts.

Useful TypeGPU WGSL interop remains available without converting entry points:

- `tgpu.resolve({ template, externals })` can inject TypeGPU resources/functions into a hand-written WGSL template;
- `tgpu['~unstable'].declare` can emit an existing declaration;
- `tgpu['~unstable'].rawCodeSnippet` can reference a raw expression.

Treat these as later bridge options, not the initial implementation. They are unstable APIs and add little value when the complete pipeline is already compiled from raw WGSL. Ordinary complete WGSL files should continue through `Shader`, `RenderPipeline`, and `ComputeShader`.

### 6. Commands, passes, and draws

Used by:

- [`Renderer.js`](./src/core/Renderer.js)
- [`Mesh.js`](./src/core/Mesh.js)
- [`RenderBundleGroup.js`](./src/core/RenderBundleGroup.js)
- [`ComputeShader.js`](./src/core/ComputeShader.js)
- [`RenderUtils.js`](./src/utils/RenderUtils.js)
- [`Skin.js`](./src/core/skin/Skin.js)
- [`GaussianSplat.js`](./src/modules/gsplat/GaussianSplat.js)
- [`IBLUtils.js`](./src/utils/IBLUtils/IBLUtils.js)

Raw calls:

- `createCommandEncoder`
- `beginRenderPass` / `beginComputePass`
- `pass.end`
- `setPipeline`
- `setBindGroup`
- `setVertexBuffer` / `setIndexBuffer`
- `setViewport` / `setScissorRect`
- `draw`, `drawIndexed`
- `drawIndirect`, `drawIndexedIndirect`
- `dispatchWorkgroups`, `dispatchWorkgroupsIndirect`
- `executeBundles`
- `encoder.finish`
- `device.queue.submit`
- render-bundle encoder `finish`
- `copyBufferToBuffer` / query resolve commands

TypeGPU provides `root.createCommandEncoder()`, typed render/compute passes, indirect draw helpers, bundle encoders, and `encoder.submit()`.

Do not replace only `GPUQueue.submit` with TypeGPU pipeline-owned drawing. OGPU's draw loop depends on:

- raw pipeline identity caching through [`PipelineRegistry.js`](./src/core/PipelineRegistry.js);
- `BoundState` state suppression;
- externally supplied encoders;
- multiple passes in one submit;
- render bundle replay resetting pass state;
- dynamic engine bind-group offsets.

Safe migration order:

1. Wrap or create a TypeGPU encoder at the frame boundary.
2. Prove `root.unwrap(encoder)` preserves the exact raw commands used by OGPU.
3. Keep raw passes/draw recording initially.
4. Move standalone compute/post-process operations to TypeGPU passes when they own their pipelines too.
5. Use `encoder.submit()` only on a TypeGPU-owned encoder. Keep `finish()` plus raw queue submission for borrowed or raw interop encoders unless their ownership can be changed atomically.

TypeGPU supports pipelines recording into raw encoders/passes and `root.createCommandEncoder(rawEncoder)` in the reverse direction. Those are the intended bridge points. Commands issued through an unwrapped raw pass are invisible to TypeGPU's automatic state tracking, so after unwrapping a pass a later typed draw reapplies its state.

### 7. Vertex and index buffers

[`Geometry.js`](./src/core/Geometry.js) delegates allocation to `webgpu-utils`:

- `createBuffersAndAttributesFromArrays`
- vertex/index buffer layout generation
- vertex and instance buffers
- indirect draw buffers passed separately

TypeGPU has `tgpu.vertexLayout` plus `root.createBuffer(...).$usage('vertex'/'index')`. It is not a drop-in replacement for the current flexible geometry API, key-order locations, interleave behavior, and compact webgpu-utils attribute inference.

Keep Geometry's allocation and layout generation for this port. A future Geometry rewrite can use:

- `d.disarrayOf` / `d.unstruct` for compact vertex formats;
- `d.arrayOf(...)` for fixed-stride structured data;
- `tgpu.vertexLayout`;
- `.with(layout, buffer)` and `withIndexBuffer`;
- `d.u16` / `d.u32` indexed buffers.

This migration also needs a layout-key equivalent for pipeline cache compatibility.

### 8. Timestamp queries and readback

Timing is implemented twice:

- [`TimingHelper.js`](./src/utils/TimingHelper.js) for renderer passes;
- [`ComputeShader.js`](./src/core/ComputeShader.js) and [`GaussianSplat.js`](./src/modules/gsplat/GaussianSplat.js) for compute passes.

Raw calls:

- `createQuerySet`
- `resolveQuerySet`
- timestamp write descriptors
- resolve/copy buffers
- `mapAsync` and `BigInt64Array`
- monkey-patching `GPUQueue.prototype.submit`

TypeGPU replacement:

```js
if (root.enabledFeatures.has('timestamp-query')) {
    const querySet = root.createQuerySet('timestamp', 2 * passCount);
    const pass = encoder.beginRenderPass({
        ...descriptor,
        timestampWrites: {
            querySet,
            beginningOfPassWriteIndex: 0,
            endOfPassWriteIndex: 1,
        },
    });

    // after the timed submission:
    if (querySet.available) {
        querySet.resolve();
        const timestamps = await querySet.read();
    }
}
```

This is a high-value replacement because TypeGPU removes the monkey patch, command-buffer tracking, and manual resolve-buffer pool. Preserve "one read in flight" and the distinction between `resolve()` and the frame submission. `withPerformanceCallback` is convenient for isolated profiling, but the renderer's durable multi-pass timing should use one shared query set.

### 9. Image and compressed-texture helpers

The helpers in [`textureFromSource.js`](./src/utils/textureFromSource.js), [`mipmap.js`](./src/utils/mipmap.js), and the KTX utilities ultimately use WebGPU uploads or webgpu-utils. TypeGPU can replace allocation, writes, and ordinary 2D mip generation, but not decoding policy.

Retain:

- image and KTX decoding;
- bytes-per-row/block layout calculations for compressed data;
- cube-face and source-specific upload semantics;
- webgpu-utils integration needed by formats or dimensions TypeGPU does not cover.

Potentially replace:

- raw queue uploads with TypeGPU `texture.write`;
- ordinary render-to-mipmap operations with `generateMipmaps`;
- manually managed upload buffers where TypeGPU's write path is equivalent.

## APIs to leave raw

For the requested scope, leave these paths raw unless they are migrated together with their owning subsystem:

- `createShaderModule` for existing complete WGSL text;
- OGPU's render and compute pipeline descriptors;
- `PipelineRegistry`'s raw render pipeline cache and async precompile;
- reflected `GPUBindGroupLayout` interning and WGSL name matching;
- Mesh pass state suppression and geometry draw state;
- render-bundle recording;
- `PerDrawBuffer`'s dynamic-offset and dirty-span upload strategy;
- webgpu-utils vertex buffer generation;
- compressed/cube KTX upload specifics;
- device-loss checks that depend on raw pipeline/device identity.

Use TypeGPU `root.unwrap(...)` at these boundaries rather than forcing raw objects through typed ownership.

## Root initialization strategy

### Add one root per live device

`Renderer.initDevice()` should become the only place that calls `tgpu.init`. Store the root beside the augmented GPU context:

```js
this.root = await tgpu.init(options);
const device = this.root.device;

this.gpu.root = this.root;
this.gpu.device = device;
```

All root-created resources must use this same root. TypeGPU resources from different roots cannot interact.

### Preserve engine recovery semantics

Current OGPU recreates application resources after device loss. Keep that contract:

1. attach handlers to `root.device`;
2. on loss, stop the draw loop and notify existing OGPU handlers;
3. destroy/abandon the old root if appropriate;
4. call `tgpu.init` again to obtain a new root/device;
5. reconfigure canvases;
6. rebuild engine and application resources against the new root/device;
7. clear pipeline, layout, and render-bundle caches.

If `root.destroy()` is called, remember that it does not destroy resources created through the root automatically; the existing explicit engine/resource teardown should remain.

### Keep one compatibility adapter object

During migration, application-facing constructors can continue receiving `gpu`:

```js
gpu.root; // TypeGPU root
gpu.device; // root.device
gpu.presentationFormat;
gpu.renderer;
```

The engine can introduce `gpu.root` without changing the public resource constructors. New resource owners can call `gpu.root` directly; old ones keep `gpu.device`.

### Move one ownership boundary at a time

Each migrated class should expose either raw resources or TypeGPU resources consistently. For a raw WGSL consumer, a practical bridge is:

```js
const sampler = gpu.root.createSampler(options);
const rawSampler = gpu.root.unwrap(sampler);

const group = existingLayout.createBindGroup({
    sampler: rawSampler,
});
```

Avoid a public API that sometimes returns `GPUBindGroup` and sometimes `TgpuBindGroup`, or a texture class whose `.destroy()` method sometimes owns and sometimes borrows the underlying texture.

## Recommended phases

### Phase 0: dependency and parity harness

- Add `typegpu` pinned to a tested 0.12 release.
- Add no shader compiler plugin for the raw-WGSL-only port.
- Keep existing Vite JavaScript tooling.
- Capture representative canvas outputs for textures, PBR/IBL, instancing, compute, MSAA, render targets, and multi-canvas.
- Add a small initialization spike using `tgpu.init` plus the existing raw canvas and mesh draw path.

Acceptance: OGPU still passes the same raw WGSL through the existing shader validators and the rendered examples remain visually equivalent.

### Phase 1: root/device initialization

- Replace adapter/device acquisition in `Renderer` with `tgpu.init`.
- Request current optional features through `optionalFeatures`.
- Use stable lower-bound limits with `tgpu.init`; where exact adapter capping is still necessary, bridge a manually acquired device with `tgpu.initFromDevice({ device })`.
- Preserve error, loss, restore, teardown, and handler behavior.
- Add `gpu.root`; leave `gpu.device` and all public constructors compatible.

Acceptance: every existing raw subsystem runs against `root.device`; no shader files change.

### Phase 2: independent low-level resources

Port in this order:

1. samplers;
2. simple non-aliased textures and views;
3. structured buffers in new or isolated modules;
4. command encoders for standalone compute/IBL operations;
5. timestamp queries and readback.

Use `root.unwrap` where an existing reflected bind group or raw pipeline still consumes the result.

Acceptance: resource ownership, destruction, device recovery, labels, and bind compatibility remain unchanged.

### Phase 3: encoder boundaries

- Introduce a TypeGPU-owned encoder for standalone operations such as IBL generation and selected compute work.
- Test sharing a TypeGPU encoder with raw render passes.
- Move `finish`/`submit` to `encoder.submit()` only after every command recorder in that chain uses compatible ownership.
- Keep the main Renderer pass raw until the raw pipeline/pipeline-registry boundary has a proven adapter.

Acceptance: one encoder/submission per existing frame or operation, no duplicate finish calls, and no lost TypeGPU callback or timing bookkeeping.

### Phase 4: timing

- Replace `TimingHelper` with a TypeGPU query-set owner.
- Remove the global `GPUQueue.prototype.submit` monkey patch.
- Preserve sampled readbacks and result availability checks.
- Keep timing off by default on devices lacking `timestamp-query`.

Acceptance: renderer timing and compute timing still produce nanosecond deltas without changing command submission semantics.

### Phase 5: optional later work

Only attempt these if TypeGPU resource conversion delivers a measurable benefit:

- replace selected `BufferUtils` users with schemas and typed `.write`;
- replace selected raw texture upload paths;
- use TypeGPU vertex layouts for one isolated geometry type;
- use `tgpu.resolve({ template, externals })` to inject TypeGPU-owned resources into a hand-written WGSL template;
- move a complete compute operation, including its WGSL, to a TypeGPU pipeline behind an OGPU-compatible API.

These are optional subsystem migrations, not prerequisites for the root-based port.

## Validation checklist

Before switching any boundary:

- visual output unchanged for the affected examples;
- existing `npm run validate:shaders` still validates all `.wgsl`;
- no shader text is generated from TypeScript;
- labels remain lowercase-hyphenated;
- hot reload still preserves same-shape bind groups;
- resize recreates textures/views/bind groups that depend on them;
- device loss recreates all root-owned resources;
- raw and TypeGPU resources never share a destroyed/wrapped ownership domain;
- no queue uploads are delayed across an external encoder in a way that changes last-write-wins behavior;
- external encoders remain unsubmitted when borrowed;
- render bundles still use formats/sample counts matching their passes;
- at most one timestamp/query readback is in flight;
- TypeGPU encoders owned by the operation use `submit()`, while borrowed/raw submissions keep existing finish/submit ownership.

## Recommended conclusion

Use a TypeGPU root for initialization, feature detection, and resource creation, but do not replace OGPU's WGSL compiler/reflection/pipeline core in the first port. The best boundary is:

> TypeGPU owns the device and selected resources; OGPU owns text shaders, reflected layouts, pipeline derivation, and raw pass recording.

That replaces low-level WebGPU calls where TypeGPU adds ownership, upload, schema, timing, or command-encoding value, while avoiding a parallel shader system and preserving the library's existing public behavior.
