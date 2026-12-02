# docs

This folder explains how Super Tiny Signal works under the hood.

If you are new to the project, read in this order:

1. `getting-started.md`
2. `reactivity.md`
3. `store-and-persistence.md`
4. `react.md`

## architecture at a glance

```mermaid
flowchart LR
  U[User code] --> S[signal.value read/write]
  S --> C[computed values]
  S --> E[effect registration and reruns]
  S --> D[DOM bindings]
  C --> E
  D --> R[side effects: UI]
  E --> R

  U --> ST[createStore]
  ST --> SIG[state fields wrapped in Signal objects]
  ST --> SUB[subscribe listeners]

  ST --> P[persist middleware]
  P --> SA[storage adapter]
  SA --> LS[localStorage JSON]
  SA --> IDB[IndexedDB]
```

## files

- `getting-started.md`: installation, quick start, core API, hooks, stores, exports, development
- `reactivity.md`: signals, computed values, effect tracking, batching, and the reactive engine
- `store-and-persistence.md`: `createStore`, subscriptions, `persist`, and storage adapters
- `react.md`: hooks, Provider, selectors, Suspense, hydration, and SSR

## quick mental model

- A `signal` stores a value and is read with `.value` (or a destructured getter) and written with `.value = next`.
- An `effect` runs immediately, tracks dependencies while running, then reruns when those dependencies change.
- A `computed` is a read-only object with `.value`; `derived()` returns a callable getter. It updates lazily (or eagerly when configured).
- DOM helpers (`bindText`, `bindAttr`, `on`) connect reactive values directly to vanilla elements.
- A store is plain state plus actions, where non-function state fields are internally signal-backed.
- Persistence wraps store updates so state is loaded on startup and saved after writes.
