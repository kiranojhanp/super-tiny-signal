# Documentation

This is the map for super-tiny-signal. Pick the task you want to do; each guide
is self-contained. When you need the internals, the reference pages explain how
the runtime works.

## Start here

| If you want to… | Read |
| --- | --- |
| Install and write your first signal, computed value, effect, or store | [Getting started](getting-started.md) |
| Use React hooks, Provider, selectors, async values, or SSR | [React integration](react.md) |
| Add selectors, subscriptions, persistence, or hydration | [Store and persistence](store-and-persistence.md) |
| Inspect actions, writes, batches, and computed runs | [Devtools](devtools.md) |
| Understand the graph, scheduler, batching, and snapshots | [Reactivity internals](reactivity.md) |
| See the module map, entry points, and packaging | [Architecture and packaging](architecture.md) |

## Task recipes

| Task | Guide |
| --- | --- |
| Async request state, cancellation, and stale results | [Advanced examples: async state](advanced-examples.md#async-request-state) |
| Persisted settings with validation and hydration | [Advanced examples: persisted settings](advanced-examples.md#persisted-settings-with-upgrades) |
| Batched actions and untracked reads | [Advanced examples: batched actions](advanced-examples.md#batched-actions) |
| Object selectors and shallow equality | [Advanced examples: React selectors](advanced-examples.md#react-object-selectors) |
| Suspense-backed hydration | [Advanced examples: Suspense](advanced-examples.md#suspense-backed-hydration) |
| Per-request SSR stores | [Advanced examples: SSR](advanced-examples.md#ssr-per-request-stores) |
| DOM bindings without a framework | [Advanced examples: vanilla DOM](advanced-examples.md#vanilla-dom-bindings) |
| Cross-store derived state | [Advanced examples: composition](advanced-examples.md#cross-store-derived-state) |

## Reference

- [Architecture and packaging](architecture.md) — one runtime, modules, code
  splitting, declarations, and the size budget.
- [Reactivity internals](reactivity.md) — dependency tracking, version checks,
  batching, computed cutoffs, snapshot invalidation, and listener delivery.
- [TC39 signals proposal position](signals-proposal.md) — why this library
  follows the proposal without renaming its API to match a draft.

## Project

- [Benchmarks](../benchmarks/README.md) — how the numbers were produced, full
  results, and charts.
- [Tests](../tests/README.md) — what each test group protects, and how to run it.
- [Examples](../examples) — `react-vite` and `vanilla` apps.
- [Contributing](../CONTRIBUTING.md) · [Security](../SECURITY.md) ·
  [License](../LICENSE)

## The short version

- `signal.value` holds a value and reads it back.
- `effect` runs now and runs again when a signal it read changes.
- `computed` is lazy and read-only; it recalculates when read after a change.
- `asyncComputed` keeps the last successful value and cancels the old request.
- Stores are state plus functions, backed by signals.
- React hooks live in `super-tiny-signal/react`; devtools are opt-in.
