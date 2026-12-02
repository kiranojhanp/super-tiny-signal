# Test suites

```bash
bun test                      # everything
bun test tests/reliability    # property-based, graph, persistence, memory probes
bun test tests/security       # prototype pollution, tampered storage, DoS, DOM injection
bun test tests/performance    # scale + memory (spawns isolated GC probes)
bun test tests/react          # useSyncExternalStore, StrictMode, concurrent rendering
```

## Layout

| Directory | Focus |
| --- | --- |
| `tests/reliability` | fast-check DAG model, glitch freedom, exactly-once effects, diamond/chain/conditional graphs, throwing effects/computeds, disposal, re-entrancy, loop guard, hydration races, shared keys, IndexedDB |
| `tests/security` | prototype pollution, tampered/hostile storage, cyclic/deep DoS inputs, DOM injection |
| `tests/performance` | 10k signals/effects, 1k-deep chains, fan-out, batch vs unbatched, 2k-key store, 100k effect/binding churn |
| `tests/react` | a minimal `useSyncExternalStore` binding under StrictMode, concurrent/transition updates, 300–1,000 subscribers, unmount leaks |

## Conventions

- Tests marked `test.failing(...)` document a **known defect**: they fail against
  the current implementation and are counted as passing by Bun. If the behavior
  is fixed, Bun reports the `.failing` test as a failure, prompting removal of
  the marker.
- `tests/reliability/signal-effects-edge-cases.test.ts`,
  `tests/reliability/graph-integrity.test.ts`, and
  `tests/react/react-hooks-edge-cases.test.tsx` hold edge-case coverage for
  signals, effects, graph structure, and React hooks.
- Memory probes (`tests/performance/fixtures/memory-probe.ts`) run in child
  processes so the test runner's retained frames do not skew heap numbers. They
  use `Bun.gc(true)` and a retention budget of 32 MB.
- Subprocess fixtures are used for tests that would otherwise hang the runner
  (eager-computed chain, moved-DOM-node cleanup) or pollute module state.

## Dependencies

`fast-check`, `react`, `react-dom`, `@testing-library/react`, `happy-dom`,
`@types/react`, `@types/react-dom` are dev dependencies.
