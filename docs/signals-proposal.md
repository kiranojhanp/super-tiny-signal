# TC39 signals proposal position

This page states where `super-tiny-signal` stands on the
[TC39 signals proposal](https://github.com/tc39/proposal-signals), which is at
**Stage 1** (checked 2026). The proposal is a design exploration, not a stable
language feature: it may still change its primitive shape, watcher API, and
semantics.

## Library position

- **No rename.** `super-tiny-signal` keeps `signal`, `computed`, `.value`,
  `effect`, and the existing store API. Draft names are not a reason to rename
  the public API.
- **One reactive core.** The engine is framework-agnostic today, so a future
  adapter can sit at the boundary instead of forking the graph.
- **No adapter yet.** There is no stable built-in `Signal`/`Watcher` surface to
  target. Shipping an adapter now would encode a draft shape and add maintenance
  risk without a clear benefit.
- **Watch, don't chase.** The project will track stage changes and add a thin
  adapter when the proposal has a shape stable enough to implement. The adapter
  would bridge the existing `.value`/effect API to the native primitives; it
  would not rename or remove the current API.

## What an adapter would look like

When the proposal stabilizes, the likely shape is a small package-level adapter:

```ts
// Illustrative only; not shipped while the proposal is Stage 1.
// map a native signal to a super-tiny-signal compatible handle
// expose a native watcher from an effect
// map computed nodes to the proposal's computed primitive
```

The implementation would live in an optional entry (for example
`super-tiny-signal/tc39`) so users who do not need it pay no bytes. Native
signals would interoperate through conversion helpers rather than replacing the
library's public objects.

## Why not adopt the draft names now

The proposal is at an early stage. A draft can change from `.get()` /
`.set()` accessors to a different surface, change watcher notification timing,
or leave computed semantics to hosts. Committing to those names now would
create a rename burden for no runtime gain. `.value` remains the standard
super-tiny-signal API; tuple and callable forms are documented alternate
helpers.

If you are experimenting with native signals, keep the boundary at your
application edge and convert explicitly. The internal graph does not depend on
the proposal.
