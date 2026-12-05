# Tests

Tests are grouped by what they protect. Run everything with `bun test`, or run
only the area you are changing:

```bash
bun test                      # everything
bun test tests/core           # signals, computed, async computed, effects, regressions
bun test tests/store          # store API, selectors, subscriptions, snapshots
bun test tests/persist        # persistence, hydration, persisted-data upgrades, races
bun test tests/reliability    # property-based, graph, persistence, memory probes
bun test tests/security       # prototype pollution, tampered storage, DoS, DOM injection
bun test tests/performance    # scale and memory (spawns isolated GC probes)
bun test tests/react          # hooks, StrictMode, concurrent rendering, SSR
bun test tests/devtools       # event bus, action naming, time travel, disable mode
bun test tests/package        # published package contract and entry points
```

## What each group covers

| Directory | What it protects |
| --- | --- |
| `tests/core` | Signals and computed values, invalidation, async start/stop/supersede behavior, `until`, batching, actions, effect lifecycle, ownership and cleanup, errors, and regressions |
| `tests/store` | Store creation, snapshot identity, direct writes, updates, subscribers, selector equality, errors, and the listener fast path |
| `tests/persist` | Persisted-data upgrades, merge, validation, hydration, scheduled saves, and races |
| `tests/utils` | `deepEqual` and `shallow`, including Date/RegExp/Map/Set and iterables |
| `tests/dom` | `bindText`, `bindAttr`, `on`, unsafe URL rejection, and node cleanup |
| `tests/hooks` | Framework-agnostic `useState`, `useMemo`, and `useEffect` |
| `tests/reliability` | Property-based dependency-graph model, no inconsistent intermediate values, exactly-once effects, graph shapes, error isolation, disposal, re-entrant updates, loop guards, hydration races, shared keys, and IndexedDB |
| `tests/security` | Prototype pollution, tampered and hostile storage, cyclic or deep DoS inputs, and DOM injection |
| `tests/performance` | 10k signals and effects, 1k-deep chains, one write reaching many listeners, batch versus unbatched, 2k-key stores, and 100k effect/binding churn |
| `tests/react` | `useSyncExternalStore` hooks under StrictMode, concurrent and transition updates, provider isolation, selectors, field subscriptions, Suspense hydration, per-request SSR isolation, `useAsyncComputed`, 300–1,000 subscribers, and unmount leaks |
| `tests/devtools` | Event-bus payloads, signal and computed inspectors, action naming, Redux time travel, hydration events, and disabled mode |
| `tests/package` | ESM/CJS exports, declarations, shipped files, the optional React peer, provenance metadata, and cross-entry identity |

## What to expect

- There are no `test.failing(...)` markers. The suite excludes unsupported
  behavior rather than marking it as an expected failure.
- `tests/reliability/feature-parity.test.ts` documents the intentional
  boundaries of the core surface.
- Edge-case coverage for signals, effects, the graph, and React hooks lives in
  `tests/reliability/signal-effects-edge-cases.test.ts`,
  `tests/reliability/graph-integrity.test.ts`, and
  `tests/react/react-hooks-edge-cases.test.tsx`.
- Memory probes (`tests/performance/fixtures/memory-probe.ts`) run in child
  processes so the runner’s retained frames don’t skew heap numbers. They use
  `Bun.gc(true)` with a 32 MB budget.
- Subprocess fixtures keep tests from hanging the runner (eager-computed
  chains, moved DOM nodes) or polluting module state.

## Before you publish

```bash
bun test
bun run test:types
bun run build
bun run test:cross-entry
bun run test:types:package
bun run test:size
bun run test:build
bun run test:dist
bun run examples:typecheck
bun run examples:build
```

`test:build` runs `publint --strict`. `test:dist` imports every ESM and CJS
entry and checks that the export names match. `test:types:package` typechecks a
consumer against the built declarations. `test:size` enforces the committed
size baseline, and `bun run size` prints the current table.

## Dev dependencies

`fast-check`, `react`, `react-dom`, `@testing-library/react`, `happy-dom`,
`@types/react`, `@types/react-dom`, `publint`, `tsdown`, and `typescript`.
