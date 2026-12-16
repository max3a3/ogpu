# src/modules/gamelib — reusable game systems (extracted from a game)

Signatures live in repo-root `api-digest.md`. This file is gotchas only.

## Boundaries

- Two entry points: `index.js` (GPU/DOM/`?raw` allowed) and `sim.js`
  (DOM-free, GPU-free, node-importable). Nothing GPU/DOM may leak into
  the `sim.js` transitive surface — `scripts/golden/boundary.sh` in the
  consuming game repo enforces it.
- `gamelib` never imports from a consuming game. Dependencies point one
  way: `@core`, `@math`, `@utils`, `@modules`, and gamelib itself.
- Randomness is injected (callers pass `rand`). Never `Math.random()`,
  never own a seed — draw order belongs to the game.
- Data in, no reaching back: systems take positions/parameters, never a
  whole game state object.
- Factory functions only, no classes, no module-level mutable state:
  every system is `createX(...) -> handle` so two instances coexist.
- One `destroy()` (frees GPU objects) and one `detach()` (unparents /
  unsubscribes only) per handle. Use `detach()` on device loss, where
  GPU calls on the dead device are invalid.

## Known constraints

- Depth linearisation in the post chain assumes an **orthographic**
  camera. Perspective support is out of scope.
- After a device loss `renderer.gpu` is the same object with a new `.device`.
  Cache GPU resources by `gpu.device`, never by `gpu`.
- Deferred destruction is load-bearing: destroying UniformBuffers
  (flash `dispose`) or shadow targets (`resize`) immediately errors
  while a queued submit references them; both defer by 250 ms.
- The lights struct's slot counts are fixed by `lit.wgsl`'s flat fields
  (key + warm0..5 + cold0..1); `createLighting` slots must match.
- Pixel-camera shake randomness is injected (`rand`); pass
  `Math.random` only for visual shake, never from sim code.
- `anim/pose.js` is procedural animation (pure functions of phase/time).
  It is not `@modules/Animation`, which plays baked keyframe clips. Use
  pose functions for characters built from primitives; use Animation for
  imported clips.
