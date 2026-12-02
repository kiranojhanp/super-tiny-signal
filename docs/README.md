# Documentation

This folder explains the public API and the internals of Super Tiny Signal.

If you are new to the project, read in this order:

1. [Getting started](getting-started.md)
2. [Advanced examples](advanced-examples.md)
3. [Reactivity internals](reactivity.md)
4. [Store and persistence](store-and-persistence.md)
5. [React integration](react.md)
6. [API and 0.1.2 migration](migration/0.1.2.md)

## Architecture at a glance

```mermaid
flowchart LR
  U[User code] --> S[signal.value read/write]
  S --> C[computed / asyncComputed]
  S --> E[effect registration and reruns]
  S --> D[DOM bindings]
  C --> E
  D --> R[side effects: UI]
  E --> R

  U --> ST[createStore]
  ST --> SIG[state fields wrapped in Signal objects]
  ST --> SUB[store subscribers and selectors]
  ST --> H[hydration signal]

  ST --> P[persist middleware]
  P --> SA[storage adapter]
  SA --> LS[localStorage / sessionStorage]
  SA --> IDB[IndexedDB]
```

The reactive kernel in `src/core/reactive` is a versioned, intrusive linked
graph. Stores, persistence, DOM bindings, and the React adapter are thin layers
over the same signal runtime.

## Modules

| Path | Responsibility |
| --- | --- |
| `docs/advanced-examples.md` | task-oriented examples for async state, persistence, React, DOM, and composition |
| `src/core` | signals, computed/async computed, effects, scheduling |
| `src/core/reactive` | graph edges, version validation, watcher queue, stack safety |
| `src/store` | store creation, actions, snapshots, subscriptions, selectors |
| `src/persist` | persistence lifecycle, JSON storage, IndexedDB storage |
| `src/dom` | `bindText`, `bindAttr`, `on`, and node cleanup |
| `src/hooks` | framework-agnostic `useState`, `useMemo`, `useEffect` |
| `src/react` | optional React adapter and SSR/Suspense helpers |
| `src/utils` | `deepEqual` and `shallow` equality |

## Quick mental model

- A `signal` stores a value and is read with `.value` (or a destructured getter)
  and written with `.value = next`.
- An `effect` runs immediately, tracks dependencies while running, then reruns
  synchronously when those dependencies change.
- A `computed` is a read-only object with `.value`; `derived()` returns a
  callable getter. It updates lazily, or eagerly when configured.
- `asyncComputed` adds `pending`, `settled`, `failed`, and `error` signals for
  async derivations.
- DOM helpers (`bindText`, `bindAttr`, `on`) connect reactive values directly to
  vanilla elements and clean up when nodes are removed.
- A store is plain state plus actions, where non-function state fields are
  internally signal-backed.
- Persistence wraps store updates so state is loaded on startup, validated and
  migrated when configured, and saved after writes.
- React hooks live behind `super-tiny-signal/react` and use
  `useSyncExternalStore` for concurrent-safe subscriptions.

## Package formats

The published package contains:

- `dist/index.js` and `dist/index.cjs`
- `dist/react/index.js` and `dist/react/index.cjs`
- `.d.ts` and `.d.cts` declarations for both entry points
- `docs/`, `LICENSE`, `SECURITY.md`, and `CONTRIBUTING.md`

The React entry point preserves the `"use client"` directive in its built
output. CI runs the test suite, typecheck, build, `publint --strict`, dist import
checks, and package-content checks.
