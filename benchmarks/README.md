# State-library benchmarks

```bash
bun run bench
```

Compares `super-tiny-signal` with Jotai 3.1.0, Zustand 5.1.0, Legend-State
3.0.0-next.1, and Preact Signals 1.14.5 on Bun 1.2.19 (macOS arm64).

Each library is called directly in the hot loop, without adapter dispatch, and
measured with [Tinybench](https://github.com/tinylibs/tinybench). Results are the
p50 latency after a 100 ms warmup; each task receives at least a 1 second
measurement budget. Lower is better.

## Full results

| benchmark | super-tiny | Jotai | Zustand | Legend-State | Preact |
| --- | ---: | ---: | ---: | ---: | ---: |
| write+read x1,000,000 | **1.10** | 654.90 | 55.01 | 367.63 | 5.83 |
| create+dispose 50,000 subscriptions | 4.76 | 8.82 | **3.67** | 42.58 | 5.75 |
| update+notify 1 subscriber x10,000 | **0.34** | 7.25 | 0.70 | 12.45 | 0.41 |
| 1,000 subscribers x100 updates | 2.13 | 2.88 | **1.29** | 56.96 | 3.45 |
| 1,000 signal.subscribe x100 updates | **0.69** | — | 1.27 | — | — |
| store.setState partial x100,000 | **5.51** | — | 7.44 | — | — |
| store.getState x1,000,000 | 4.70 | — | **0.97** | — | — |
| selector notification x100,000 | 63.07 | — | **8.46** | — | — |
| store 1,000 subscribers x100 updates | 1.53 | — | **1.44** | — | — |
| computed chain depth=100 x2,000 | **4.61** | 214.39 | — | 450.49 | 6.95 |
| computed chain depth=1,000 x200 | **5.49** | 220.73 | — | 530.16 | 8.29 |
| diamond width=100 x1,000 | **3.34** | 153.77 | — | 264.58 | 3.84 |
| batch 1,000,000 writes | **6.71** | — | — | 251.49 | 11.18 |

## Store hot path: before / after

Measured on the same machine and run configuration. “Before” is the 0.1.2
implementation; “after” is the listener/snapshot version in this workstream.
Lower is better.

| benchmark | before | after | change | Zustand (after) |
| --- | ---: | ---: | ---: | ---: |
| 1,000 signal.subscribe x100 updates | 3.07 | **0.69** | 4.4× faster | 1.27 |
| store.setState partial x100,000 | 46.11 | **5.51** | 8.4× faster | 7.44 |
| store.getState x1,000,000 | 397.89 | **4.70** | 85× faster | 0.97 |
| selector notification x100,000 | 113.33 | **63.07** | 1.8× faster | 8.46 |
| store 1,000 subscribers x100 updates | 1.61 | **1.53** | 5% faster | 1.44 |
| 1,000 effect subscribers x100 updates | 2.11 | 2.13 | flat | 1.29 |
| write+read x1,000,000 | 1.10 | 1.10 | flat | 55.01 |
| batch 1,000,000 writes | 6.70 | 6.71 | flat | — |

### React selector fanout

`benchmarks/react.bench.tsx`, 1,000 components × 100 round-robin updates,
median of 5 runs:

| implementation | before | after |
| --- | ---: | ---: |
| `useStoreSelector` (super-tiny) | 294.12 | **72.80** |
| Zustand `useStore` | 48.53 | 46.72 |

The React benchmark is a separate harness because it needs a DOM and React
reconciler, while the native table calls library APIs directly.

### Where the remaining gaps are

- `signal.subscribe` improved from 3.07 to 0.69 ms and now beats Zustand’s
  simple listener set (1.27 ms) despite untracked isolation and per-listener
  error containment.
- `store.setState` improved from 46.11 to 5.51 ms and now beats Zustand’s
  7.44 ms while still doing atomic key validation, signal equality checks,
  snapshot invalidation, and middleware-aware setters.
- `getState()` improved 85× because it now returns a cached snapshot. The
  remaining difference is a function call plus version check versus Zustand
  returning its stored object directly.
- Selector notifications improved 1.8×. Each sample forces a synchronous
  listener flush to measure 100,000 distinct notifications; normal use coalesces
  writes through the microtask queue, and Zustand still has the cheaper
  synchronous subscriber loop.
- Store fanout is 1.53 vs Zustand’s 1.44 ms. The store carries
  `(state, previousState)` snapshots, selector equality support, and error
  isolation, so it is within ~6% rather than ahead on that row.

All times are milliseconds. `—` means the library does not provide that
capability natively:

- Zustand has no built-in computed graph or batch primitive.
- Jotai has no vanilla `batch` primitive in this version.

The benchmark does not replace Zustand's computed behavior with a custom
selector, or Jotai's batch behavior with multiple sets, because that would
measure this project's adapter code rather than the library.

## What the workloads do

| Workload | Measurement |
| --- | --- |
| write+read | One value write followed by one read per iteration. |
| subscriptions | Create the requested subscriptions, then dispose all of them. |
| update+notify | One subscriber, then repeated writes. |
| fanout | 1,000 independent subscribers receive 100 writes each. |
| signal.subscribe fanout | 1,000 plain `Signal.subscribe` listeners receive 100 writes each. |
| store.setState | Partial store updates with no subscribers in the loop. |
| store.getState | Cached whole-store snapshot reads. |
| selector notification | A selector subscription flushes on each of 100,000 writes. |
| store fanout | 1,000 plain store subscribers receive 100 writes each, flushing between writes. |
| computed chain | A source feeds 100 or 1,000 computed nodes; the final value is observed. |
| diamond | One source feeds 100 branches recombined into one computed value. |
| batch | 1,000,000 writes inside the library's native batch primitive. |
| React selector fanout | 1,000 `useStoreSelector` components with 100 round-robin updates. |

## Interpretation

- `super-tiny-signal` is fastest in signal I/O, single-subscriber notification,
  computed graphs, and 1M-write batching.
- Zustand wins subscription creation/disposal, `getState`, selector dispatch,
  and store fanout because its store is a plain listener set plus object
  replacement, with no per-key signal validation or middleware handshake.
- The new `Signal.subscribe` listener path beats Zustand’s fanout (0.69 vs
  1.27 ms) and is 4.4× faster than the previous watcher-node implementation.
  `store.setState` also now beats Zustand while keeping validation and
  middleware guarantees.
- Against Preact Signals specifically, super-tiny-signal is faster on the shared
  signal workloads on this run.
- Jotai and Zustand are store-level libraries. Their write/read rows include
  atom/store lookup and, for Zustand, object replacement; this is the idiomatic
  cost of their APIs, not a like-for-like signal primitive comparison.
- Legend-State's observable proxies carry more per-operation overhead in these
  microbenchmarks, but its API covers a much larger state/sync surface.
- Preact Signals is the closest signal-core comparison and remains competitive.

Timings vary by machine, Bun version, JIT warmup, and memory pressure. Tinybench
also reports mean, variance, and percentile details when you extend the output.
Run `bun run bench` on the target environment before drawing deployment-specific
conclusions.

## Reproducing

```bash
bun install
bun run bench          # native + React harnesses
bun run bench:react    # React selector fanout only
```

Native workloads live in `benchmarks/native.bench.ts`; the React selector
workload lives in `benchmarks/react.bench.tsx`.
