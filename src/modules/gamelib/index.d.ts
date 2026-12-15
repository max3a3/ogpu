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

export declare function drawBar(
    bb: Billboards,
    pos: Vec3Tuple,
    fraction: number,
    style: {
        width: number;
        height: number;
        border?: number;
        fg: { color: RgbTuple; alpha: number };
        bg: { color: RgbTuple; alpha: number };
    },
): void;
