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
| write+read x1,000,000 | **1.10** | 638.31 | 54.87 | 379.48 | 5.76 |
| create+dispose 50,000 subscriptions | 5.51 | 8.95 | **3.27** | 45.44 | 5.71 |
| update+notify 1 subscriber x10,000 | **0.30** | 7.08 | 0.68 | 12.04 | 0.42 |
| 1,000 subscribers x100 updates | 2.35 | 2.82 | **1.23** | 54.15 | 3.55 |
| computed chain depth=100 x2,000 | **4.31** | 224.32 | — | 453.26 | 6.85 |
| computed chain depth=1,000 x200 | **6.02** | 239.22 | — | 625.61 | 8.66 |
| diamond width=100 x1,000 | **3.32** | 144.48 | — | 259.88 | 3.69 |
| batch 1,000,000 writes | **6.57** | — | — | 251.44 | 11.09 |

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
| computed chain | A source feeds 100 or 1,000 computed nodes; the final value is observed. |
| diamond | One source feeds 100 branches recombined into one computed value. |
| batch | 1,000,000 writes inside the library's native batch primitive. |

## Interpretation

- `super-tiny-signal` is fastest in six of the eight workloads, including signal
  I/O, single-subscriber notification, computed graphs, and 1M-write batching.
- Zustand wins subscription creation/disposal and the 1,000-subscriber fanout
  because its subscriber set is a simple listener collection with no per-node
  reactive graph.
- Against Preact Signals specifically, super-tiny-signal is faster in all eight
  workloads on this run.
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
bun run bench
```

The benchmark file is `benchmarks/native.bench.ts`.
