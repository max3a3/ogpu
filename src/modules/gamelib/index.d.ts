import type { Geometry, GPU, Mesh, MeshState, RenderTarget, Renderer, Shader, Transform } from 'ogpu';

export declare const GAMELIB_VERSION: number;

export type Vec3Tuple = [number, number, number];
export type RgbaTuple = [number, number, number, number];

export declare function instanceMatrix(
    out: Float32Array, offset: number,
    position: Vec3Tuple, scale: Vec3Tuple, euler?: Vec3Tuple,
): void;
export declare function makeInstanceMatrix(
    position: Vec3Tuple, scale: Vec3Tuple, euler?: Vec3Tuple,
): Float32Array;

export type PrimitiveCtor = new (gpu: GPU, opts?: Record<string, unknown>) => Geometry;
export type PrimitiveEntry = PrimitiveCtor | [PrimitiveCtor, Record<string, unknown>?];
export type PrimitiveTable = Record<string, PrimitiveEntry>;

export interface ResolvedMaterial {
    state: MeshState;
    bindGroup: GPUBindGroup;
    material?: unknown;
}

export interface Batcher {
    addInst(geoKey: string, matKey: string, chunk: string, position: Vec3Tuple, scale: Vec3Tuple, euler: Vec3Tuple, tint?: RgbaTuple): void;
    realize(
        parent: Transform,
        opts: {
            shader: Shader;
            resolve: (matKey: string) => ResolvedMaterial;
            onMesh?: (mesh: Mesh, resolved: ResolvedMaterial) => void;
        },
    ): Mesh[];
    readonly count: number;
}

export declare function createBatcher(gpu: GPU, opts: { primitives: PrimitiveTable }): Batcher;

export interface DynamicInstances {
    geometry: Geometry;
    /** CPU staging buffer, maxCount * 20 floats. */
    readonly data: Float32Array;
    write(packed: Float32Array, count: number): void;
    setCount(count: number): void;
    readonly maxCount: number;
}

export declare function createDynamicInstances(
    gpu: GPU, geoKey: string, maxCount: number, opts: { primitives: PrimitiveTable },
): DynamicInstances;

export interface PostRenderParams {
    focusDepth: number;
    focusY: number;
    subTexel: [number, number];
    time: number;
    iris: number;
    flash: number;
    edge?: { amount: number };
}

export interface PostChainOpts {
    resolution: () => { width: number; height: number };
    tiltShift?: { taps?: number; depthRange?: [number, number]; band?: [number, number] };
    bloom?: { enabled?: boolean; threshold?: number; intensity?: number };
    grade?: {
        shadowTint?: [number, number, number];
        highlightTint?: [number, number, number];
        lift?: [number, number, number];
        edgeColor?: [number, number, number];
        edgeTint?: [number, number, number];
    };
    dither?: { levels?: number; strength?: number; mix?: number };
    vignette?: { floor?: number };
    grain?: number;
    /** Passes the game renders outside the chain (e.g. shadow heightfield); included in `passes`. */
    extraPasses?: number;
}

export interface PostChain {
    target: RenderTarget;
    readonly width: number;
    readonly height: number;
    readonly passes: number;
    render(scene: Transform, camera: import('ogpu').Camera, params: PostRenderParams): void;
    resize(): void;
    configure(partial: Partial<Omit<PostChainOpts, 'resolution'>>): void;
    destroy(): void;
}

export declare function createPostChain(renderer: Renderer, gpu: GPU, opts: PostChainOpts): PostChain;

export type RgbTuple = [number, number, number];

export interface Billboards {
    begin(): void;
    glow(pos: Vec3Tuple, size: [number, number], color: RgbTuple, alpha: number): void;
    soft(pos: Vec3Tuple, size: [number, number], color: RgbTuple, alpha: number): void;
    solid(pos: Vec3Tuple, size: [number, number], color: RgbTuple, alpha: number, fraction?: number): void;
    end(): void;
    dispose(): void;
    readonly glowCount: number;
    readonly alphaCount: number;
}

export declare function createBillboards(
    gpu: GPU,
    parent: Transform,
    opts: { texture: GPUTextureView; sampler: GPUSampler; maxAdditive?: number; maxAlpha?: number },
): Billboards;

export interface DriftDot { seed: number; rad: number; size: number }

export declare function createDriftField(opts: {
    count: number;
    rand: () => number;
    sizeRange?: [number, number] | null;
    radiusRange?: [number, number];
}): { dots: DriftDot[] };

export declare function dustPosition(dot: DriftDot, tx: number, tz: number, t: number): Vec3Tuple;
export declare function mistPosition(dot: DriftDot, tx: number, tz: number, t: number): Vec3Tuple;

export declare function drawAsBillboards(
    bb: Billboards,
    particles: unknown[],
    map: (p: any) => { pos: Vec3Tuple; size: [number, number]; color: RgbTuple; alpha: number; solid?: boolean; fraction?: number } | null,
): number;

export declare function drawAsInstances(
    dyn: DynamicInstances,
    particles: unknown[],
    writeMatrix: (p: any, buf: Float32Array, i: number) => boolean,
): number;

export interface Rig {
    root: Transform;
    joints: Map<string, Transform>;
    joint(name: string, pos: Vec3Tuple, parent?: Transform): Transform;
    detach(): void;
    destroy(): void;
}

export interface PartKit {
    part(parent: Transform, geo: Geometry, mat: unknown, scale: Vec3Tuple, pos: Vec3Tuple, euler?: Vec3Tuple): Mesh;
    box(p: Transform, m: unknown, s: Vec3Tuple, x: number, y: number, z: number, rx?: number, ry?: number, rz?: number): Mesh;
    cyl(p: Transform, m: unknown, s: Vec3Tuple, x: number, y: number, z: number, rx?: number, ry?: number, rz?: number): Mesh;
    sph(p: Transform, m: unknown, s: Vec3Tuple, x: number, y: number, z: number, rx?: number, ry?: number, rz?: number): Mesh;
    cone(p: Transform, m: unknown, s: Vec3Tuple, x: number, y: number, z: number, rx?: number, ry?: number, rz?: number): Mesh;
    limb(parent: Transform, mat: unknown, a: Vec3Tuple, b: Vec3Tuple, r: number): Mesh;
    rig(parent: Transform): Rig;
}

export declare function createPartKit(opts: {
    geometries: Record<string, Geometry>;
    shader: Shader;
    resolveMaterial?: (key: string) => unknown;
    onPart?: (mesh: Mesh, mat: unknown) => void;
}): PartKit;

export interface FlashController {
    /** Flash by colour × amount01; uploads only when the resulting rgb changes. */
    set(color: RgbTuple, amount: number): void;
    dispose(): void;
}

export declare function createFlash(
    materials: { uniforms: import('ogpu').UniformBuffer }[],
): FlashController;

export interface PixelCamera {
    renderTarget: [number, number, number];
    subTexel: [number, number];
    readonly direction: readonly number[];
    readonly yaw: number;
    readonly quadrant: number;
    sign(): [number, number];
    orbitBy(delta: number): void;
    orbitReset(): void;
    setYaw(v: number): void;
    getYaw(): number;
    place(point: [number, number, number]): void;
    snap(x: number, z: number): void;
    update(dt: number, opts: { target: readonly [number, number]; shake?: number; lowRes: readonly [number, number]; aspect: number }): { subTexel: [number, number]; renderTarget: [number, number, number] };
    focus(point: readonly [number, number, number]): { depth: number; y: number };
}

export declare function createPixelCamera(
    camera: import('ogpu').Camera,
    opts?: {
        forward?: readonly [number, number, number];
        distance?: number;
        zoom?: number;
        follow?: number;
        height?: number;
        rand?: () => number;
    },
): PixelCamera;

export declare function bindOrbitInput(view: PixelCamera, canvas: HTMLCanvasElement, win: Window): () => void;

export declare function plainVariant(source: string, plainBody: string, label?: string): string;

export interface HeightfieldShadows {
    readonly view: GPUTextureView;
    sampler: GPUSampler;
    /** [span, top, near, far] for the receiver's shadowParams uniform. */
    params: [number, number, number, number];
    resize(size: number): void;
    render(scene: import('ogpu').Transform, casters: import('ogpu').Mesh[], lightPos: [number, number, number]): number;
}

export declare function hexRgb(hex: number): RgbTuple;

export interface MaterialValues {
    color: RgbTuple;
    roughness: number;
    metalness: number;
    emissive: RgbTuple;
    emissiveIntensity: number;
    unlit: boolean;
    opacity: number;
    uvScale: number;
}

export interface Material {
    uniforms: import('ogpu').UniformBuffer;
    values: MaterialValues;
    state: import('ogpu').MeshState;
    mapView: GPUTextureView;
    bindGroup(shader: import('ogpu').Shader): GPUBindGroup;
}

export interface MaterialFactoryCore {
    make(values: Partial<MaterialValues>, opts?: { state?: import('ogpu').MeshState; map?: { createView(): GPUTextureView } }): Material;
    clone(mat: Material): Material;
    release(mat: Material): void;
    readonly liveCount: number;
    resetBindGroups(): void;
    refreshSceneBindGroups(root: import('ogpu').Transform): void;
}

export declare function registerMeshMaterial(mesh: import('ogpu').Mesh, mat: Material): void;

export declare function createMaterials(
    gpu: import('ogpu').GPU,
    opts: {
        shader: import('ogpu').Shader;
        lights: import('ogpu').UniformBuffer;
        white: { createView(): GPUTextureView };
        sampler: GPUSampler;
        shadow: { view: GPUTextureView; sampler: GPUSampler };
    },
): MaterialFactoryCore;

export interface LightSlot {
    pos: [number, number, number, number];
    color: [number, number, number, number];
}

export interface LightingValues {
    hemiSky: RgbTuple;
    hemiGround: RgbTuple;
    hemiIntensity: number;
    fogColor: RgbTuple;
    fogDensity: number;
    heroPos: [number, number, number, number];
    heroColor: [number, number, number, number];
    warm: LightSlot[];
    cold: LightSlot[];
    shadowParams: [number, number, number, number];
}

export interface LightingSource {
    x: number;
    y: number;
    z: number;
    range: number;
    color: RgbTuple;
    intensity: number;
}

export interface Lighting {
    buffer: import('ogpu').UniformBuffer;
    values: LightingValues;
    /** Plain lit shader variant. */
    shader: import('ogpu').Shader;
    /** Instanced lit shader variant. */
    shaderInstanced: import('ogpu').Shader;
    setHero(pos: [number, number, number, number], color: [number, number, number, number]): void;
    select(
        pool: 'warm' | 'cold',
        sources: LightingSource[],
        center: readonly [number, number],
        opts?: { fadeStart?: number; fadeLength?: number; maxDistSq?: number; maxSlots?: number },
    ): void;
    upload(): void;
}

export declare function createLighting(
    gpu: import('ogpu').GPU,
    opts?: {
        slots?: { warm?: number; cold?: number };
        hemisphere?: { sky: RgbTuple; ground: RgbTuple; intensity: number };
        fog?: { color: RgbTuple; density: number };
        hero?: { pos: [number, number, number, number]; color: [number, number, number, number] };
        shadowParams?: [number, number, number, number];
    },
): Lighting;

export interface QualityStore<T> {
    readonly tier: string;
    readonly current: T;
    isTier(v: string | null | undefined): boolean;
    set(tier: string): boolean;
}

export declare function createQualityStore<T>(opts: {
    tiers: Record<string, T>;
    storageKey: string;
    search?: string;
    storage?: { getItem(k: string): string | null; setItem(k: string, v: string): void } | null;
    defaultTier?: string;
}): QualityStore<T>;

export interface AppLifecycle<A> {
    readonly current: A | null;
    start(gpu: import('ogpu').GPU): Promise<A>;
}

export declare function createAppLifecycle<A>(
    renderer: import('ogpu').Renderer,
    opts: {
        build(gpu: import('ogpu').GPU, restored: boolean): Promise<A>;
        detach(app: A): void;
        onError?(err: unknown): void;
    },
): AppLifecycle<A>;

export declare function installDebugHook<T extends object>(
    target: object,
    opts: { step: (dt?: number, n?: number) => void } & T,
): { freeze(on: boolean): void; readonly frozen: boolean; step: (dt?: number, n?: number) => void } & T;

export declare function canvasTexture(
    gpu: import('ogpu').GPU,
    label: string,
    size: number,
    draw: (g: CanvasRenderingContext2D, S: number) => void,
    opts?: { format?: string; generateMipmaps?: boolean; flipY?: boolean },
): Promise<import('ogpu').Texture>;

export declare function makeCanvas(
    size: number,
    draw: (g: CanvasRenderingContext2D, S: number) => void,
): HTMLCanvasElement;

export declare function createHeightfieldShadows(
    gpu: import('ogpu').GPU,
    renderer: import('ogpu').Renderer,
    opts?: { size?: number; span?: number; top?: number; near?: number; far?: number },
): HeightfieldShadows;

export declare function drawBar(
    bb: Billboards,
    pos: Vec3Tuple,
    fraction: number,
    style: {
        width: number;
        height: number;
        /** Background margin per side; [x, y] when the axes differ. */
        border?: number | [number, number];
        fg: { color: RgbTuple; alpha: number };
        bg: { color: RgbTuple; alpha: number };
    },
): void;
