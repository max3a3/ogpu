// Debug hook (`window.__game`): owns the freeze flag and registers the
// hook object. The game supplies `step` plus its own entries (state,
// stats, teleport, ...); every key the game passes must survive — test
// harnesses depend on them.
//
// Frozen = the frame loop runs with dt 0 (time formulas stay live, the
// sim does not advance). `step(dt, n)` is game-side: it drives frames
// directly, which headless checks rely on because rAF is throttled.

export function installDebugHook(target, { step, ...extra }) {
    let frozen = false;
    const hook = {
        freeze(on) { frozen = on; },
        get frozen() { return frozen; },
        step,
        ...extra,
    };
    target.__game = hook;
    return hook;
}
