# Benchmarking super-tiny-signal

How fast is it, really?

This page compares super-tiny-signal with Preact Signals, Zustand, Jotai, and
Legend-State on the same machine. You will see where this library wins, where
it loses, and how each number was produced.

Every library uses its own public API. There are no adapters, no shims, and no
homemade replacement when a feature is missing. A dash means the library does
not provide that primitive or is not part of that comparison.

## The short version

- super-tiny-signal wins 8 of the 14 native tasks: raw signal reads and writes,
  one write reaching many listeners, effects, partial store writes, and the
  large computed graphs.
- Zustand wins 3 of the 4 store tasks and the subscription lifecycle. It also
  reads stored state faster.
- Preact Signals wins a single listener and batching, and stays within 2× on 8
  of the 10 shared signal tasks.
- Jotai and Legend-State are roughly 40–90× slower on the large computed
  graphs. That is the cost of tracking each atom or observable separately,
  amplified by a deliberately extreme workload.
- In React, broad store selectors are a tie with Zustand. Single-field
  subscriptions are about 40% cheaper.

![Heatmap of relative slowdown by task and library](charts/native-heatmap.png)

*Read the heatmap row by row. The lightest cell is the fastest library for that
task. The text is the time in milliseconds. Color shows how much slower a
library is than the winner, on a log scale capped at 100×.*

## What a row means

Here is the loop behind the “write + read ×1,000,000” row:

```ts
import { signal } from "super-tiny-signal";

const value = signal(0);
let sum = 0;

for (let i = 0; i < 1_000_000; i++) {
  value.value = i;
  sum += value.value;
}
```

Each library does the same logical work with its own API. Creating the signal,
building a graph, and registering listeners happen before the timer starts.
The loop is what gets measured.

## Signals and listeners

The first row writes and reads one value. The next rows subscribe to changes.

| Library | API exercised | Time (ms) | Per write + read (ns) |
| --- | --- | ---: | ---: |
| super-tiny-signal | `signal.value` | **1.13** | 1.13 ns |
| Preact Signals | `signal.value` | 6.17 | 6.17 ns |
| Zustand | `setState()` + `getState().value` | 55.74 | 55.74 ns |
| Legend-State | `observable.set()` / `.get()` | 350.27 | 350.27 ns |
| Jotai | `store.set()` / `store.get()` | 619.83 | 619.83 ns |

These are the normal ways to write one value in each library, not five
implementations of the same instruction. A signal write is a property
assignment. A Zustand write replaces the state object and wakes its listeners.
A Jotai write goes through a store and an atom graph. A Legend-State write goes
through an observable proxy. Read the row as the cost of each API shape.

For plain listeners — callbacks that do not track what they read — the picture
changes:

| Task | super-tiny | Jotai | Zustand | Legend-State | Preact Signals |
| --- | ---: | ---: | ---: | ---: | ---: |
| subscribe + dispose ×50,000 | 6.43 | 8.57 | **3.40** | 12.42 | 8.11 |
| one listener ×10,000 writes | 1.03 | 7.44 | 0.63 | 5.61 | **0.54** |
| 1,000 listeners ×100 writes | **0.67** | 2.67 | 1.07 | 2.90 | 4.29 |

Zustand is fastest when you add and remove listeners; a listener is a set
insert and a set delete. Preact Signals is fastest for a single listener, even
though its `subscribe()` is implemented with a signal effect internally.
super-tiny-signal wins when one write has to reach many listeners: one flush
walks the whole list.

The trade-off is visible in the middle row. super-tiny-signal runs the callback
immediately when you subscribe and wraps delivery in error handling. That costs
it the single-listener race, but makes one-to-many delivery cheap. At 1,000
listeners, it spends about **6.7 ns per notification**, versus **10.7 ns** for
Zustand and **42.9 ns** for Preact Signals.

## Effects

An effect is different from a listener. It runs immediately, records the
signals it reads, and runs again when one of them changes. Zustand and Jotai do
not have this primitive, so they are absent rather than given a hand-built
substitute.

| Task | super-tiny | Legend-State | Preact Signals |
| --- | ---: | ---: | ---: |
| create + dispose ×10,000 effects | **0.65** | 8.21 | 0.81 |
| 1,000 effects ×100 writes | **2.02** | 48.89 | 2.71 |

super-tiny-signal and Preact Signals are close. Preact’s setup is 25% slower
here and its many-listener delivery is 34% slower. Legend-State’s observable
effects carry more bookkeeping per node.

## Stores

Only super-tiny-signal and Zustand have a comparable store API: a state object,
partial updates, whole-state reads, selectors, and plain listeners. Jotai is
atom-based and Legend-State is observable-based, so there is no like-for-like
row.

| Task | super-tiny | Zustand |
| --- | ---: | ---: |
| setState partial ×100,000 | **5.76** | 7.35 |
| getState ×1,000,000 | 4.10 | **0.32** |
| selector notification ×100,000 | 38.17 | **8.42** |
| store 1,000 listeners ×100 writes | 1.09 | **1.07** |

super-tiny-signal writes partial state faster because it updates signal values
and schedules one notification. Zustand creates a new state object for every
write. The gap is about 22%.

Zustand reads state faster because `getState()` simply returns the current
object. super-tiny-signal checks a version and returns a cached snapshot. That
is **4.10 ns** per read versus **0.32 ns**; the row only looks large because it
runs a million times.

The selector row needs a warning. super-tiny-signal normally delivers store
subscribers from the microtask queue, so back-to-back writes collapse into one
notification. This row forces one delivery per write by draining the queue
after each write, and that drain is included in super-tiny-signal’s time. It is
the least representative row on this page, but it is the only way to compare
one notification per write against Zustand’s synchronous loop.

Plain store delivery to many listeners is a tie: 1.09 ms versus 1.07 ms.
super-tiny-signal still carries `(state, previousState)` snapshots and isolates
subscriber errors.

## Computed values

Zustand has no built-in computed value or batch primitive, and Jotai has no
batch primitive in the tested version. Those cells stay blank rather than
getting custom code.

| Task | super-tiny | Preact Signals | Jotai | Legend-State |
| --- | ---: | ---: | ---: | ---: |
| chain depth=100 ×2,000 | **4.65** | 7.36 | 236.55 | 423.38 |
| chain depth=1,000 ×200 | **6.10** | 9.16 | 232.40 | 516.38 |
| diamond width=100 ×1,000 | **3.03** | 3.80 | 138.71 | 263.00 |
| batch 1,000,000 writes | 9.88 | **9.26** | — | 235.99 |

A chain is 100 computed values in a line; the last one is watched. A diamond
feeds 100 branches that recombine into one value. Both are deliberately large:
they isolate the cost of invalidating and recomputing one node, not the speed
of a typical app.

super-tiny-signal and Preact Signals finish these graphs in single-digit
milliseconds. super-tiny-signal is about 1.25–1.6× faster. Jotai and
Legend-State take hundreds of milliseconds because each node in the graph adds
bookkeeping. Preact wins batching by about 6%, which is close to noise.

![Scatter plot of super-tiny-signal versus Preact Signals timings](charts/signal-vs-preact.png)

*Each point is one shared signal task. Points below the dashed line are faster
in super-tiny-signal; points above are faster in Preact Signals.*

## React

This test mounts 1,000 components, then applies 100 updates. Mount time is
excluded. Every variant rendered exactly 100 components during the update
phase, so no one is winning by skipping work.

| Library | Path | Update phase (ms) | Run range (ms) | Renders |
| --- | --- | ---: | ---: | ---: |
| super-tiny-signal | broad store selector | 47.44 | 42.07–50.78 | 100 |
| Zustand | broad store selector | **45.88** | 38.41–48.93 | 100 |
| Jotai | single-field subscription | **24.39** | 22.50–29.20 | 100 |
| super-tiny-signal | single-field subscription | 26.77 | 25.09–36.18 | 100 |
| Legend-State | single-field subscription | 28.28 | 23.26–30.55 | 100 |

The broad paths re-run a selector inside every mounted component after a store
change, then re-render only the component whose selected value changed. The
single-field paths subscribe each component to one field, so an unrelated write
does not wake the other 999.

The broad result is a tie: super-tiny-signal and Zustand fall inside each
other’s run ranges. The single-field result is a narrow band: Jotai is lowest
in this run, super-tiny-signal and Legend-State are within about 1.5 ms of each
other, and all three ranges overlap. Do not read a single-digit percentage
difference as a stable ranking.

super-tiny-signal updates a field through the store’s `setState`, so the write
is validated and the store snapshot is invalidated. Jotai and Legend-State
write their atom or observable directly. A direct-write control shows that this
difference does not matter here: 26.22 ms versus 26.77 ms.

### Controls: swap the store under the hook

| Control | Update phase (ms) | Renders |
| --- | ---: | ---: |
| super-tiny `useSyncExternalStore` on its own store | 45.64 | 100 |
| super-tiny `useStoreSelector` on a Zustand store | 43.56 | 100 |
| Zustand `useStore` on a super-tiny store | 45.30 | 100 |
| super-tiny field signal, direct write | 26.22 | 100 |

The first three controls land in a 43–46 ms band. Neither library’s hook is
dominating the result, and swapping the store does not collapse the
broad/single-field gap. The gap comes from whether a component subscribes to the
whole store or to one field, not from adapter overhead.

![Dot plot of React update costs by subscription granularity](charts/react-update-phase.png)

*Dots are medians; lines are the min–max range across 15 runs. Teal marks
single-field subscriptions; amber marks broad store selectors. All measured
variants rendered 100 components, and mount time is excluded.*

React runs in development mode under Bun with happy-dom, not in a real browser.
Treat these numbers as relative costs, not frame budgets.

## Where other libraries win

- **Zustand for raw store reads.** `getState()` is 0.32 ms for a million reads
  versus 4.10 ms here. Zustand is also faster at synchronous selector delivery.
- **Preact Signals for one listener and batching.** A single listener costs
  0.54 ms versus 1.03 ms here, and 1M batched writes cost 9.26 ms versus
  9.88 ms.
- **Zustand for broad React selectors.** 45.88 ms versus 47.44 ms. The
  difference is inside the run-to-run noise, so call it a tie.

## How the comparison stays fair

1. **Same job for every library.** Each one performs the listed number of
   writes, reads, subscriptions, or updates. No library gets a smaller loop.
2. **Like with like.** Plain listeners are compared with plain listeners.
   Dependency-tracking effects are compared only with other effects. Store
   tasks only include libraries with a store API.
3. **No adapters or stand-ins.** Each library is called directly. When a
   feature is missing, the cell is a dash. Zustand does not get a custom
   computed graph; Jotai does not get a hand-rolled batch.
4. **Use the normal API.** Zustand selectors use `subscribeWithSelector`.
   Legend-State’s plain path uses `onChange`; its tracked path uses `observe`.
   Preact’s `signal.subscribe` is effect-based internally; that is the
   library’s own implementation, not an adapter.
5. **Set up outside the timer.** Graphs are built and subscribers are created
   before measurement. Lifecycle rows are the exception: there, creating and
   disposing is the task.
6. **Check the work.** Write loops check their sums. Chains and diamonds check
   the final value and assert that the observer ran once per write. React
   variants assert 100 update renders. Dead-code elimination cannot hide.
7. **Rotate the order.** Five rounds run in rotated library order, so no
   library always runs first. Each cell is the median of the five middle
   samples.
8. **Pay for batching.** super-tiny-signal’s store delivers subscribers on the
   microtask queue. Rows that need one notification per write drain that queue
   explicitly, and the drain is included in its time.
9. **Use production builds for native tests.** `NODE_ENV=production` disables
   development-only checks in third-party packages, including Jotai’s hot-path
   checks. React stays in development mode because the harness uses `act()`.
10. **Say where the code comes from.** super-tiny-signal is imported from
    `src/` so the benchmark measures this repository. Competitors come from
    their published packages. The hot paths here have no development-only
    branches.

## How the numbers were produced

| Item | Value |
| --- | --- |
| Machine | Apple M1, 8 GB unified memory |
| OS | macOS 27.0.1, arm64 |
| Runtime | Bun 1.2.19 (JavaScriptCore) |
| Harness | Tinybench 6.2.5, `bunNanoseconds` timestamps |
| Native environment | `NODE_ENV=production` |
| React environment | `NODE_ENV=development` (required by `act()`) |
| Native warmup | At least 200 ms per task, per round |
| Native measurement | At least 1,000 ms per task, per round |
| Native rounds | 5, rotated order |
| React runs | 1 discarded warmup pass, then 15 interleaved passes |
| React timer | Update phase only; mount excluded |

Library versions:

| Package | Version |
| --- | --- |
| super-tiny-signal | repository source |
| @preact/signals-core | 1.14.5 |
| jotai | 3.1.0 |
| zustand | 5.1.0 |
| @legendapp/state | 3.0.0-next.1 |
| react / react-dom | 19.3.1 |
| happy-dom | 21.0.4 |

For native tasks, Tinybench reports latency percentiles. With `iterations: 1`,
one sample is one full pass through the loop. The tables report the middle
sample (p50) from each round, then the median of the five rounds. The React
harness times each 100-update phase with `performance.now()` and reports the
median of 15 runs.

The native harness keeps Tinybench’s raw samples for deeper distribution
analysis. The heatmap and scatter use the table medians; the React chart shows
each median and its 15-run min–max range.

Slow tasks can produce only a few samples inside a 1,000 ms window. The
five-round median reduces that noise, but treat the slowest rows as
lower-precision than the sub-millisecond ones.

## Run it yourself

```bash
bun install
bun run bench          # native + React harnesses
bun run bench:native   # native harness only
bun run bench:react    # React harness only
```

The native command runs through `scripts/bench-native.mjs`, which sets
`NODE_ENV=production` before loading the libraries. The React command runs
through `scripts/bench-react.mjs`, which sets `NODE_ENV=development` so `act()`
is available.

Override the native budget when you want a longer or shorter run:

```bash
BENCH_ROUNDS=7 BENCH_TIME=2000 BENCH_WARMUP=500 \
  bun run bench:native
```

Set `BENCH_JSON` to write the raw samples alongside the summary:

```bash
BENCH_JSON=/tmp/native.json bun run bench:native
BENCH_JSON=/tmp/react.json bun run bench:react
```

Native workloads live in `benchmarks/native.bench.ts`. The React workload lives
in `benchmarks/react.bench.tsx`. Charts live in `benchmarks/charts/` and use the
same measurements as the tables.

## What this doesn’t measure

- Browser layout, paint, or compositor time. The React harness uses happy-dom,
  not Chromium.
- Memory use, allocation rate, or garbage collection.
- Bundle size. Run `bun run size` for the current table.
- Production React. The React rows use the development build because the
  harness needs `act()`.
- Server rendering, hydration, persistence, devtools, or TypeScript build time.
- Cross-task isolation. All native tasks share one process and one garbage
  collector; rotated order and medians reduce order bias but do not remove
  cross-task pressure.
- Human factors such as API preference, debuggability, docs, and migration
  cost.

Absolute numbers move with hardware, runtime version, JIT warm-up, and memory
pressure. Native cells can move by 10–20% between runs, especially the
subscription rows. React cells can move by roughly 20% between full-suite runs.
Treat differences under about 15% as ties unless they reproduce across runs,
and run the benchmark on your target environment before drawing conclusions.
