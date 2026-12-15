// Emissive flash controller: uploads only when the resulting rgb changes.
// dispose() defers buffer destruction (destroying buffers a queued submit
// still references is a validation error).

export function createFlash(materials) {
    let last = null;
    return {
        /** Flash by colour × amount01. Change detection compares the resulting rgb. */
        set(color, amount) {
            const e = [color[0] * amount, color[1] * amount, color[2] * amount];
            if (last && Math.abs(e[0] - last[0]) <= 0.001 && Math.abs(e[1] - last[1]) <= 0.001 && Math.abs(e[2] - last[2]) <= 0.001) return;
            last = e;
            for (const m of materials) m.uniforms.set({ emissive: e });
        },
        dispose() {
            const mats = [...materials];
            setTimeout(() => { for (const m of mats) m.uniforms.destroy(); }, 250);
        },
    };
}
