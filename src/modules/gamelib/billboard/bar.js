// World-space health bar widget: centred background quad + left-anchored
// foreground fill, via the billboard batch's solid path.

export function drawBar(bb, pos, fraction, { width, height, border = 0.03, fg, bg }) {
    const [bx, by] = Array.isArray(border) ? border : [border, border];
    bb.solid(pos, [width + bx * 2, height + by * 2], bg.color, bg.alpha);
    bb.solid(pos, [width, height], fg.color, fg.alpha, fraction);
}
