// Rebuildable-app lifecycle for device loss: owns the device-restored
// handler. On restore the old app is detached (detach-only: the old
// device is dead, so no GPU calls on its objects), then rebuilt from
// `build(gpu, restored)`. While no app exists, `current` is null and the
// caller skips frames. Rebuild failures go to `onError`.

export function createAppLifecycle(renderer, { build, detach, onError }) {
    let current = null;
    renderer.addDeviceRestoredHandler((gpu) => {
        const old = current;
        current = null;
        if (old) detach(old);
        void (async () => {
            try {
                current = await build(gpu, true);
            } catch (err) {
                onError?.(err);
            }
        })();
    });
    return {
        get current() { return current; },
        /** First build (restored=false). Failures propagate to the caller. */
        async start(gpu) {
            current = await build(gpu, false);
            return current;
        },
    };
}
