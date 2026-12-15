// DOM-free, GPU-free gamelib surface (sim.js). No WebGPU types in here.
export declare function mulberryStep(a: number): [number, number];
export declare function mulberry32(seed: number): () => number;

export interface Pool<T> {
    particles: T[];
    readonly capacity: number;
    acquire(): T;
    reset(): void;
    step(dt: number, fn: (p: T, dt: number) => boolean | void): void;
}

export declare function createPool<T>(opts: {
    capacity: number;
    onFull?: 'drop-oldest' | 'replace-random';
    rand?: (min?: number, max?: number) => number;
    make?: () => T;
}): Pool<T>;

export declare function dragIntegrator(dragRate: number): (p: any, dt: number) => boolean;

export declare function ballistic(opts?: {
    gravity?: number;
    floorY?: number;
    bounce?: number | ((p: any) => number);
    drag?: number;
    shrinkWindow?: number;
    shrinkRate?: number;
}): (p: any, dt: number) => boolean;
