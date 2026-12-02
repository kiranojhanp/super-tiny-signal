# State-library benchmarks

```bash
bun run bench
```

Compares `super-tiny-signal` with Jotai 3.1.0, Zustand 5.1.0, Legend-State
3.0.0-next.1, and Preact Signals 1.14.5 on Bun 1.2.19 (macOS arm64).

Each library is called directly in the hot loop, without adapter dispatch.
Results are the median of seven warm samples after five warmup runs. Lower is
better.

## Full results

| benchmark | super-tiny | Jotai | Zustand | Legend-State | Preact |
| --- | ---: | ---: | ---: | ---: | ---: |
| write+read x1,000,000 | **1.10** | 660.36 | 51.33 | 366.99 | 5.93 |
| create+dispose 50,000 subscriptions | 4.82 | 9.25 | **3.90** | 44.88 | 5.45 |
| update+notify 1 subscriber x10,000 | **0.41** | 8.07 | 0.71 | 11.95 | 0.45 |
| 1,000 subscribers x100 updates | 2.58 | 4.45 | **1.34** | 50.63 | 2.80 |
| computed chain depth=100 x2,000 | **4.85** | 230.65 | — | 456.52 | 7.09 |
| computed chain depth=1,000 x200 | **6.03** | 227.55 | — | 531.44 | 8.70 |
| diamond width=100 x1,000 | **2.85** | 127.87 | — | 269.67 | 3.90 |
| batch 10,000 writes | **0.11** | — | — | 2.71 | 0.19 |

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
| batch | 10,000 writes inside the library's native batch primitive. |

## Interpretation

- `super-tiny-signal` is fastest in six of the eight workloads, including signal
  I/O, single-subscriber notification, computed graphs, and batching.
- Zustand wins subscription creation/disposal and the 1,000-subscriber fanout
  because its subscriber set is a simple listener collection with no per-node
  reactive graph.
- Jotai and Zustand are store-level libraries. Their write/read rows include
  atom/store lookup and, for Zustand, object replacement; this is the idiomatic
  cost of their APIs, not a like-for-like signal primitive comparison.
- Legend-State's observable proxies carry more per-operation overhead in these
  microbenchmarks, but its API covers a much larger state/sync surface.
- Preact Signals is the closest signal-core comparison and remains competitive.

Timings vary by machine, Bun version, JIT warmup, and memory pressure. Run
`bun run bench` on the target environment before drawing deployment-specific
conclusions.

## Reproducing

```bash
bun install
bun run bench
```

The benchmark file is `benchmarks/native.bench.ts`.
