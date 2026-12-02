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
bun test tests/package        # published package contract and entry points
```

## Layout

| Directory | Focus |
| --- | --- |
| `tests/core` | signal/computed/async-computed behavior, batching, actions, effect lifecycle, regressions |
| `tests/store` | store creation, snapshots, updates, subscribers, selector equality, error handling |
| `tests/persist` | migration, merge, validation, hydration lifecycle, scheduled saves, races |
| `tests/utils` | `deepEqual` and `shallow`, including Date/RegExp/Map/Set/iterables |
| `tests/dom` | `bindText`, `bindAttr`, `on`, unsafe URL rejection, node cleanup |
| `tests/hooks` | framework-agnostic `useState`, `useMemo`, `useEffect` |
| `tests/reliability` | fast-check DAG model, glitch freedom, exactly-once effects, diamond/chain/conditional graphs, throwing effects/computeds, disposal, re-entrancy, loop guard, hydration races, shared keys, IndexedDB |
| `tests/security` | prototype pollution, tampered/hostile storage, cyclic/deep DoS inputs, DOM injection |
| `tests/performance` | 10k signals/effects, 1k-deep chains, fan-out, batch vs unbatched, 2k-key store, 100k effect/binding churn |
| `tests/react` | `useSyncExternalStore` hooks under StrictMode, concurrent/transition updates, provider isolation, selectors, Suspense hydration, SSR, 300–1,000 subscribers, unmount leaks |
| `tests/package` | dual ESM/CJS exports, conditional declarations, shipped files, optional React peer, provenance metadata |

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
bun run test:build
bun run test:dist
```

`test:build` runs `publint --strict`. `test:dist` imports both the ESM and CJS
entry points and verifies the React subpath.

## Dependencies

`fast-check`, `react`, `react-dom`, `@testing-library/react`, `happy-dom`,
`@types/react`, `@types/react-dom`, `publint`, `tsup`, and `typescript` are dev
dependencies.
