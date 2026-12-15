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

// Pose maths (pure functions of phase/time).
export declare function walkSwing(phase: number, speed01: number, amplitude: number): number;
export declare function bob(phase: number, speed01: number, height: number): number;
export declare function squashStretch(phase: number, amount: number): number;
export declare function easeOutCubic(u: number): number;
export declare function keyed(t01: number, keys: [number, number, string?][]): number;
export declare function pulseWindow(t01: number, start: number, end: number): number;

export interface EventQueue<T> {
    emit(e: T): void;
    drain(): T[];
    clear(): void;
}

export declare function createEventQueue<T>(): EventQueue<T>;
