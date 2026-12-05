# Test suites

The suite is organized by contract: core reactivity, store behavior,
persistence, reliability, security, performance, React integration, devtools,
and the published package. Run everything with `bun test`, or target one area:

```bash
bun test                      # everything
bun test tests/core           # signals, computed, async computed, effects, regressions
bun test tests/store          # store API, selectors, subscriptions, snapshots
bun test tests/persist        # persistence, hydration, persisted-data migration, races
bun test tests/reliability    # property-based, graph, persistence, memory probes
bun test tests/security       # prototype pollution, tampered storage, DoS, DOM injection
bun test tests/performance    # scale and memory (spawns isolated GC probes)
bun test tests/react          # hooks, StrictMode, concurrent rendering, SSR
bun test tests/devtools       # event bus, action naming, time travel, disable mode
bun test tests/package        # published package contract and entry points
```

## Layout

| Directory | What it covers |
| --- | --- |
| `tests/core` | Signal and computed behavior, async abort/refresh/supersede lifecycle, batching, actions, effect lifecycle, and regressions |
| `tests/store` | Store creation, cached snapshot identity, direct-write invalidation, updates, subscribers, selector equality, error handling, and the listener fast path |
| `tests/persist` | Persisted-data migration, merge, validation, hydration lifecycle, scheduled saves, and races |
| `tests/utils` | `deepEqual` and `shallow`, including Date/RegExp/Map/Set and iterables |
| `tests/dom` | `bindText`, `bindAttr`, `on`, unsafe URL rejection, and node cleanup |
| `tests/hooks` | Framework-agnostic `useState`, `useMemo`, and `useEffect` |
| `tests/reliability` | fast-check DAG model, glitch freedom, exactly-once effects, graph shapes, error isolation, disposal, re-entrancy, loop guards, hydration races, shared keys, and IndexedDB |
| `tests/security` | Prototype pollution, tampered and hostile storage, cyclic/deep DoS inputs, and DOM injection |
| `tests/performance` | 10k signals/effects, 1k-deep chains, fan-out, batch versus unbatched, 2k-key stores, and 100k effect/binding churn |
| `tests/react` | `useSyncExternalStore` hooks under StrictMode, concurrent and transition updates, provider isolation, selectors, fine-grained field subscriptions, Suspense hydration, per-request SSR isolation, `useAsyncComputed`, 300–1,000 subscribers, and unmount leaks |
| `tests/devtools` | Event-bus payloads, signal and computed inspectors, action naming, Redux time travel, hydration events, and disabled mode |
| `tests/package` | Dual ESM/CJS exports, conditional declarations, shipped files, optional React peer, provenance metadata, and cross-entry runtime identity |

## Conventions

- The suite has no `test.failing(...)` markers. Behavior outside the supported
  surface is excluded rather than marked as an expected failure.
- `tests/reliability/feature-parity.test.ts` documents the intentional
  boundaries of the core surface.
- `tests/reliability/signal-effects-edge-cases.test.ts`,
  `tests/reliability/graph-integrity.test.ts`, and
  `tests/react/react-hooks-edge-cases.test.tsx` hold edge-case coverage for
  signals, effects, graph structure, and React hooks.
- Memory probes (`tests/performance/fixtures/memory-probe.ts`) run in child
  processes so the test runner's retained frames do not skew heap numbers. They
  use `Bun.gc(true)` with a 32 MB retention budget.
- Subprocess fixtures keep tests from hanging the runner (eager-computed chains,
  moved DOM nodes) or polluting module state.

## Before publishing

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
entry and checks export-name parity. `test:types:package` typechecks a consumer
against the built declarations. `test:size` enforces the committed size
baseline, and `bun run size` prints the current table.

## Dependencies

`fast-check`, `react`, `react-dom`, `@testing-library/react`, `happy-dom`,
`@types/react`, `@types/react-dom`, `publint`, `tsdown`, and `typescript` are
dev dependencies.
