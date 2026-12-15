# src/modules/gamelib — reusable game systems (extracted from ogpu-dungeon)

Signatures live in repo-root `api-digest.md`. This file is gotchas only.

## Boundaries

- Two entry points: `index.js` (GPU/DOM/`?raw` allowed) and `sim.js`
  (DOM-free, GPU-free, node-importable). Nothing GPU/DOM may leak into
  the `sim.js` transitive surface — `scripts/golden/boundary.sh` in the
  dungeon repo enforces it.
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
- `anim/pose.js` is procedural animation (pure functions of phase/time).
  It is not `@modules/Animation`, which plays baked keyframe clips. Use
  pose functions for characters built from primitives; use Animation for
  imported clips.
