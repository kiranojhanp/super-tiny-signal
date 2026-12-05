# Test suites

```bash
bun test                      # everything
bun test tests/core           # signals, computed, async computed, effects, regressions
bun test tests/store          # store API, selectors, subscriptions, snapshots
bun test tests/persist        # persistence lifecycle, migration, hydration races
bun test tests/reliability    # property-based, graph, persistence, memory probes
bun test tests/security       # prototype pollution, tampered storage, DoS, DOM injection
bun test tests/performance    # scale + memory (spawns isolated GC probes)
bun test tests/react          # hooks, StrictMode, concurrent rendering, SSR
bun test tests/devtools       # event bus, action naming, time travel, disable mode
bun test tests/package        # published package contract and entry points
```

## Layout

| Directory | Focus |
| --- | --- |
| `tests/core` | signal/computed behavior, async-computed abort/refresh/supersede lifecycle, batching, actions, effect lifecycle, regressions |
| `tests/store` | store creation, cached snapshot identity, direct-write invalidation, updates, subscribers, selector equality, error handling, listener fast path |
| `tests/persist` | migration, merge, validation, hydration lifecycle, scheduled saves, races |
| `tests/utils` | `deepEqual` and `shallow`, including Date/RegExp/Map/Set/iterables |
| `tests/dom` | `bindText`, `bindAttr`, `on`, unsafe URL rejection, node cleanup |
| `tests/hooks` | framework-agnostic `useState`, `useMemo`, `useEffect` |
| `tests/reliability` | fast-check DAG model, glitch freedom, exactly-once effects, diamond/chain/conditional graphs, throwing effects/computeds, disposal, re-entrancy, loop guard, hydration races, shared keys, IndexedDB |
| `tests/security` | prototype pollution, tampered/hostile storage, cyclic/deep DoS inputs, DOM injection |
| `tests/performance` | 10k signals/effects, 1k-deep chains, fan-out, batch vs unbatched, 2k-key store, 100k effect/binding churn |
| `tests/react` | `useSyncExternalStore` hooks under StrictMode, concurrent/transition updates, provider isolation, selectors, fine-grained store-field subscriptions, Suspense hydration, per-request SSR isolation, `useAsyncComputed`, 300–1,000 subscribers, unmount leaks |
| `tests/devtools` | event bus payloads, signal/computed inspectors, action naming, Redux time travel, hydration events, disabled mode |
| `tests/package` | dual ESM/CJS exports, conditional declarations, shipped files, optional React peer, provenance metadata, cross-entry runtime identity |

## Conventions

- There are currently no `test.failing(...)` markers. Known gaps are either
  fixed or deliberately removed from the supported surface.
- `tests/reliability/feature-parity.test.ts` documents the intentional
  boundaries of the core surface.
- `tests/reliability/signal-effects-edge-cases.test.ts`,
  `tests/reliability/graph-integrity.test.ts`, and
  `tests/react/react-hooks-edge-cases.test.tsx` hold edge-case coverage for
  signals, effects, graph structure, and React hooks.
- Memory probes (`tests/performance/fixtures/memory-probe.ts`) run in child
  processes so the test runner's retained frames do not skew heap numbers. They
  use `Bun.gc(true)` and a retention budget of 32 MB.
- Subprocess fixtures are used for tests that would otherwise hang the runner
  (eager-computed chain, moved-DOM-node cleanup) or pollute module state.

## Release checks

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
baseline, with `bun run size` printing the current table.

## Dependencies

`fast-check`, `react`, `react-dom`, `@testing-library/react`, `happy-dom`,
`@types/react`, `@types/react-dom`, `publint`, `tsup`, and `typescript` are dev
dependencies.
