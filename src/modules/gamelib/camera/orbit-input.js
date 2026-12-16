// Yaw-orbit input for a pixel camera: horizontal drag on the canvas,
// Q/E quarter turns, double-click reset. Returns a detach function that
// removes every listener (device loss / teardown safe).

export function bindOrbitInput(view, canvas, win) {
    let dragging = false, lastX = 0;
    const onDown = (e) => {
        if (e.button !== 0 && e.button !== 2) return;
        dragging = true; lastX = e.clientX;
        canvas.setPointerCapture(e.pointerId);
    };
    const onMove = (e) => {
        if (!dragging) return;
        view.orbitBy(-(e.clientX - lastX) * 0.008);
        lastX = e.clientX;
    };
    const onUp = (e) => {
        dragging = false;
        if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    };
    const onDbl = () => view.orbitReset();
    const onMenu = (e) => e.preventDefault();
    const onKey = (e) => {
        if (e.repeat) return; // one quarter turn per press
        if (e.code === 'KeyQ') view.orbitBy(Math.PI / 2);
        else if (e.code === 'KeyE') view.orbitBy(-Math.PI / 2);
    };
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp);
    canvas.addEventListener('contextmenu', onMenu);
    canvas.addEventListener('dblclick', onDbl);
    win.addEventListener('keydown', onKey);
    return function detach() {
        canvas.removeEventListener('pointerdown', onDown);
        canvas.removeEventListener('pointermove', onMove);
        canvas.removeEventListener('pointerup', onUp);
        canvas.removeEventListener('pointercancel', onUp);
        canvas.removeEventListener('contextmenu', onMenu);
        canvas.removeEventListener('dblclick', onDbl);
        win.removeEventListener('keydown', onKey);
    };
}
