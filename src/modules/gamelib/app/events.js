// Typed event queue as an instance (sim surface: no GPU, no DOM).
// The event type union stays in the game; this owns the queue mechanics.

export function createEventQueue() {
    let queue = [];
    return {
        emit(e) { queue.push(e); },
        drain() {
            const out = queue;
            queue = [];
            return out;
        },
        clear() { queue = []; },
    };
}
