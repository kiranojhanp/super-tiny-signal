# Documentation

One reactive graph for signals, computed values, and stores, with optional
React, persistence, and devtools.

Pick the task you want to complete. The guides are self-contained, and the
reference pages go deeper into the runtime when you need them.

## Start here

| If you want to… | Read |
| --- | --- |
| Install and write your first signal, computed, effect, or store | [Getting started](getting-started.md) |
| Use React hooks, Provider, selectors, async values, or SSR | [React integration](react.md) |
| Add selectors, subscriptions, persistence, or hydration | [Store and persistence](store-and-persistence.md) |
| Inspect actions, writes, batches, and computed runs | [Devtools](devtools.md) |
| Understand the graph, scheduler, batching, and snapshots | [Reactivity internals](reactivity.md) |
| See the module map, entry points, and packaging | [Architecture and packaging](architecture.md) |

## Task guides

| Task | Guide |
| --- | --- |
| Async request state, cancellation, and stale results | [Advanced examples: async state](advanced-examples.md#async-request-state) |
| Persisted settings with validation and hydration | [Advanced examples: persisted settings](advanced-examples.md#persisted-settings-with-migration) |
| Batched actions and untracked reads | [Advanced examples: batched actions](advanced-examples.md#batched-actions) |
| Object selectors and shallow equality | [Advanced examples: React selectors](advanced-examples.md#react-object-selectors) |
| Suspense-backed hydration | [Advanced examples: Suspense](advanced-examples.md#suspense-backed-hydration) |
| Per-request SSR stores | [Advanced examples: SSR](advanced-examples.md#ssr-per-request-stores) |
| DOM bindings without a framework | [Advanced examples: vanilla DOM](advanced-examples.md#vanilla-dom-bindings) |
| Cross-store derived state | [Advanced examples: composition](advanced-examples.md#cross-store-derived-state) |

## Reference

- [Architecture and packaging](architecture.md) — one runtime, modules, code
  splitting, declarations, and the size budget.
- [Reactivity internals](reactivity.md) — dependency tracking, version
  validation, batching, computed cutoffs, snapshot invalidation, and listener
  delivery.
- [TC39 signals proposal position](signals-proposal.md) — why the API watches
  the Stage 1 draft instead of adopting it.

## Project

- [Benchmarks](../benchmarks/README.md) — native and React methodology, full
  results, and charts.
- [Tests](../tests/README.md) — reliability, security, performance, React, and
  package checks.
- [Examples](../examples) — `react-vite` and `vanilla` apps.
- [Contributing](../CONTRIBUTING.md) · [Security](../SECURITY.md) ·
  [License](../LICENSE)

## Quick mental model

- `signal.value` is the canonical read/write API.
- `effect` tracks reads and reruns synchronously.
- `computed` is lazy, read-only, and equality-aware.
- `asyncComputed` keeps the last success and cancels superseded runs.
- Stores combine plain state and actions with signal-backed fields.
- React hooks live in `super-tiny-signal/react`; devtools are opt-in.
