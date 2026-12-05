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
| write+read x1,000,000 | **1.10** | 653.59 | 56.77 | 371.76 | 5.96 |
| create+dispose 50,000 subscriptions | 4.50 | 9.30 | **3.48** | 45.99 | 6.45 |
| update+notify 1 subscriber x10,000 | **0.34** | 6.86 | 0.64 | 12.10 | 0.41 |
| 1,000 subscribers x100 updates | 2.13 | 2.82 | **1.23** | 53.79 | 3.36 |
| 1,000 signal.subscribe x100 updates | **0.68** | — | 1.23 | — | — |
| store.setState partial x100,000 | **6.48** | — | 7.37 | — | — |
| store.getState x1,000,000 | 5.19 | — | **0.96** | — | — |
| selector notification x100,000 | 34.70 | — | **8.32** | — | — |
| store 1,000 subscribers x100 updates | **1.44** | — | **1.44** | — | — |
| computed chain depth=100 x2,000 | **4.65** | 223.36 | — | 443.37 | 6.96 |
| computed chain depth=1,000 x200 | **5.79** | 221.74 | — | 520.38 | 8.47 |
| diamond width=100 x1,000 | **3.34** | 149.63 | — | 246.27 | 3.71 |
| batch 1,000,000 writes | **6.78** | — | — | 259.63 | 10.73 |

`store.getState` x1,000,000 is **5.19 ns/call** versus Zustand’s **0.96 ns/call**.
The absolute difference is about **4 ns per call**; the row looks large because
the loop runs one million times.

## Store hot path: before / after

Measured on the same machine and run configuration. “Before” is the 0.1.2
implementation; “after” is the listener/snapshot version in this workstream.
Lower is better.

| benchmark | before | after | change | Zustand (after) |
| --- | ---: | ---: | ---: | ---: |
| 1,000 signal.subscribe x100 updates | 3.07 | **0.68** | 4.5× faster | 1.23 |
| store.setState partial x100,000 | 46.11 | **6.48** | 7.1× faster | 7.37 |
| store.getState x1,000,000 | 397.89 | **5.19** | 77× faster | 0.96 |
| selector notification x100,000 | 113.33 | **34.70** | 3.3× faster | 8.32 |
| store 1,000 subscribers x100 updates | 1.61 | **1.44** | 11% faster | 1.44 |
| 1,000 effect subscribers x100 updates | 2.11 | 2.13 | flat | 1.23 |
| write+read x1,000,000 | 1.10 | 1.10 | flat | 56.77 |
| batch 1,000,000 writes | 6.70 | 6.78 | flat | — |

The selector-notification improvement also includes incremental snapshot
updates: a write records changed keys and the next `getState()` copies the
previous snapshot and applies those keys instead of unwrapping every signal.

### React selector fanout

`benchmarks/react.bench.tsx`, 1,000 components × 100 round-robin updates. The
harness interleaves variants and reports the median of 5 runs, so JIT warmup
does not favor whichever runs first.

| implementation | time |
| --- | ---: |
| super-tiny `useStoreSelector` | **49.21** |
| super-tiny `useSignalValue(store.field)` | **35.87** |
| Zustand `useStore` | 47.35 |
| Legend-State `useSelector` | **34.61** |
| super-tiny simple `useSyncExternalStore` (diagnostic) | 47.44 |
| super-tiny hook on Zustand store (diagnostic) | 53.36 |
| Zustand hook on super-tiny store (diagnostic) | 45.94 |

The diagnostics separate hook cost from store cost: our hook on a Zustand store
and a Zustand hook on our store are both close to the native results. The
fine-grained `useSignalValue(store.field)` path matches Legend-State because it
subscribes only to that field’s signal; `useStoreSelector` still fans out through
the store because a plain state selector cannot know which keys it read.

Before the selector and snapshot changes, the non-interleaved table measured
`useStoreSelector` at 72.80 ms versus Zustand at 46.72 ms. With the current
interleaved harness, the pre-change selector path measured 58.25 ms. The current
49.21 ms is roughly 1.04–1.15× Zustand across runs, down from ~1.5×.

The React benchmark is a separate harness because it needs a DOM and React
reconciler, while the native table calls library APIs directly.

### Where the remaining gaps are

- `signal.subscribe` improved from 3.07 to 0.68 ms and beats Zustand’s simple
  listener set (1.23 ms) despite untracked isolation and per-listener error
  containment.
- `store.setState` improved from 46.11 to 6.48 ms and beats Zustand’s 7.37 ms
  while still doing atomic key validation, signal equality checks, snapshot
  invalidation, and middleware-aware setters.
- `getState()` improved 77× because it now returns an incrementally updated
  cached snapshot. The remaining difference is a function call plus version
  check, about 4 ns per call in absolute terms.
- Selector notifications improved 3.3×. Each sample forces a synchronous
  listener flush to measure 100,000 distinct notifications; normal use coalesces
  writes through the microtask queue, and Zustand still has the cheaper
  synchronous subscriber loop.
- Store fanout is now at parity with Zustand (1.44 ms), despite carrying
  `(state, previousState)` snapshots, selector equality support, and error
  isolation.
- Plain `useStoreSelector` is now near Zustand. Legend-State is faster for plain
  selectors because it tracks per-observable dependencies; the equivalent
  fine-grained super-tiny path is `useSignalValue(store.field)`, which matches
  Legend-State in this workload.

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
| React selector fanout | 1,000 `useStoreSelector` components with 100 round-robin updates; also compares a fine-grained `useSignalValue(store.field)` path. |

## Interpretation

- `super-tiny-signal` is fastest in signal I/O, single-subscriber notification,
  computed graphs, and 1M-write batching.
- Zustand wins subscription creation/disposal, `getState`, and synchronous
  selector dispatch because its store is a plain listener set plus object
  replacement, with no per-key signal validation or middleware handshake.
- The new `Signal.subscribe` listener path beats Zustand’s fanout (0.68 vs
  1.23 ms) and is 4.5× faster than the previous watcher-node implementation.
  `store.setState` also now beats Zustand while keeping validation and
  middleware guarantees.
- Store fanout is at parity with Zustand, and the React fine-grained
  `useSignalValue(store.field)` path matches Legend-State’s `useSelector` on the
  1,000-component workload.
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
