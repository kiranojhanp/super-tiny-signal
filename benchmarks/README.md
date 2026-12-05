# Benchmarks: where super-tiny-signal wins, and where it doesn't

Same machine. Same workloads. Each library using its own public API. No
adapters, no shims, no missing features filled in by hand.

This page gives you the raw numbers, explains what each benchmark means in a
real app, and tells you when another library is the better choice.

[Run the same benchmarks on your machine](#run-it-yourself) ·
[See how we measured](#how-we-measured)

## The short version

- **Raw signal speed:** 1.11 ns per write + read in the 1M-iteration loop. The
  signal layer is far below a frame budget.
- **Wins 8 of 14 native tasks**, including raw writes, 1,000-listener fanout,
  1,000-effect updates, partial store writes, batching, and large computed
  graphs.
- **Zustand** wins 3 of 4 store tasks and the subscription lifecycle. It also
  reads stored state faster.
- **Preact Signals** wins the single-listener race and edges effect setup by
  0.03 ms. super-tiny-signal wins when one write reaches many listeners.
- **React:** broad store selectors are a tie with Zustand. Single-field
  subscriptions are about 45% cheaper than broad selectors.
- **Jotai and Legend-State** are roughly 40–90× slower on the deliberately
  large computed graphs. That is the cost of their different state models on
  this extreme workload.

![Heatmap of relative slowdown by task and library](charts/native-heatmap.png)

*Read the heatmap row by row. The lightest cell is the fastest library for that
task. The text is the time in milliseconds. Color shows how much slower a
library is than the winner, on a log scale capped at 100×.*

## How to read a row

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

The loops are deliberately extreme. They isolate one cost so it is visible;
they are not frame budgets. Use the table below to translate a row into an app
shape you recognize.

## What each benchmark means in a real app

| Benchmark | Real-world example |
| --- | --- |
| write + read ×1,000,000 | A counter, toggle, or form field read and written in a hot loop. One million is a stress test; at 1.11 ns per operation, the signal layer is far below a frame budget. |
| subscribe + dispose ×50,000 | Mounting and unmounting 50,000 subscriptions, as a long virtualized list of rows might. Each subscription costs about 135 ns. |
| one listener ×10,000 writes | A progress bar, scroll indicator, or drag position following a fast-changing value. Ten thousand updates and flushes cost 1.09 ms in total. |
| 1,000 listeners ×100 writes | A theme, auth, or settings signal consumed by 1,000 components. One write reaches every subscriber; 100 writes fan out to 100,000 callbacks in 0.67 ms. |
| create + dispose ×10,000 effects | Mounting and unmounting 10,000 components that each run an effect, such as rows in a virtualized table. Each cycle costs about 83 ns. |
| 1,000 effects ×100 writes | A dashboard where 1,000 widgets watch shared filters. Each of 100 updates wakes every widget once, at about 25 ns per effect run. |
| store.setState partial ×100,000 | Form actions or store actions updating one field at a time, such as typing in a search box. |
| store.getState ×1,000,000 | Selectors and event handlers reading the latest snapshot. Both libraries are in the nanosecond range; the row matters at very high call counts. |
| selector notification ×100,000 | A table where each row subscribes through a selector. This row forces one synchronous delivery per write, unlike normal microtask coalescing, so it is a worst-case shape. |
| store 1,000 listeners ×100 writes | 1,000 components subscribed to a store, receiving 100 updates. |
| chain depth=100 ×2,000 | A formatting pipeline: price → discount → tax → total → label. Real UI chains are usually 2–10 steps; 100 is a stress test. |
| chain depth=1,000 ×200 | A spreadsheet- or compiler-like dependency chain. It checks that deep graphs stay linear rather than quadratic. |
| diamond width=100 ×1,000 | One filter feeds 100 charts or tables that recombine into a summary. A single write updates every branch once, without glitches. |
| batch 1,000,000 writes | A bulk import, animation frame, or transaction that updates many values. Batching collapses the notifications into one effect run. |

## Signal writes and plain listeners

The first table measures one value written and read in a tight loop. The next
table measures the cost of subscribing, disposing, and delivering plain
callbacks. None of these callbacks track what they read.

| Library | API exercised | Time (ms) | Per write + read (ns) |
| --- | --- | ---: | ---: |
| super-tiny-signal | `signal.value` | **1.11** | 1.11 ns |
| Preact Signals | `signal.value` | 5.89 | 5.89 ns |
| Zustand | `setState()` + `getState().value` | 54.21 | 54.21 ns |
| Jotai | `store.set()` / `store.get()` | 612.07 | 612.07 ns |
| Legend-State | `observable.set()` / `.get()` | 356.31 | 356.31 ns |

Because the loop runs 1,000,000 times, 1 ms of total time equals 1 ns per
iteration; the two numeric columns match by construction.

These are the normal ways to write one value in each library, not five
implementations of the same instruction. A signal write is a property
assignment. A Zustand write replaces the state object and wakes its listeners.
A Jotai write goes through a store and an atom graph. A Legend-State write goes
through an observable proxy. Read the row as the cost of each API shape.

For plain listeners — callbacks that do not track what they read — the picture
changes:

| Task | super-tiny | Preact Signals | Zustand | Jotai | Legend-State |
| --- | ---: | ---: | ---: | ---: | ---: |
| subscribe + dispose ×50,000 | 6.74 | 8.01 | **3.43** | 8.76 | 11.20 |
| one listener ×10,000 writes (10k flushes) | 1.09 | **0.53** | 0.66 | 7.52 | 5.74 |
| 1,000 listeners ×100 writes (100 flushes) | **0.67** | 4.22 | 1.07 | 2.66 | 2.84 |

The two listener rows do not perform the same amount of work. The
single-listener row performs 10,000 writes and delivers 10,000 callbacks, with
one flush per write. The 1,000-listener row performs 100 writes and delivers
100,000 callbacks, with one flush fanning out to 1,000 listeners. The
many-listener row amortizes flush overhead across more deliveries, which is why
its per-callback number is lower. Compare libraries within a row, not the two
rows against each other.

Zustand is fastest when you add and remove listeners; a listener is a set
insert and a set delete. Preact Signals is fastest for a single listener, even
though its `subscribe()` is implemented with a signal effect internally.
super-tiny-signal wins when one write has to reach many listeners: one flush
walks the whole list.

The trade-off is visible in the one-listener row. super-tiny-signal runs the
callback immediately when you subscribe and wraps delivery in error handling.
That costs it the single-listener race, but makes one-to-many delivery cheap.
Within the 1,000-listener row, it spends about **6.7 ns per notification**,
versus **10.7 ns** for Zustand and **42.2 ns** for Preact Signals.

## Effects

An effect is heavier than a plain listener. It runs immediately, records the
signals it reads, and runs again when one of them changes. Zustand and Jotai do
not expose this primitive, so their cells are blank rather than filled with a
hand-built substitute.

| Task | super-tiny | Preact Signals | Legend-State |
| --- | ---: | ---: | ---: |
| create + dispose ×10,000 effects | 0.83 | **0.80** | 7.77 |
| 1,000 effects ×100 writes | **2.54** | 2.62 | 49.17 |

super-tiny-signal and Preact Signals are close. Preact’s setup is marginally
faster here (0.80 vs 0.83 ms), while super-tiny-signal’s many-effect delivery
is marginally faster (2.54 vs 2.62 ms). Both differences are inside the noise
band. Legend-State’s observable effects carry more bookkeeping per node.

## Stores

Only super-tiny-signal and Zustand have a comparable store API: a state object,
partial updates, whole-state reads, selectors, and plain listeners. Jotai is
atom-based and Legend-State is observable-based, so there is no like-for-like
row. These numbers tell you what the store adds on top of the signal layer.

| Task | super-tiny | Zustand |
| --- | ---: | ---: |
| setState partial ×100,000 | **5.56** | 7.22 |
| getState ×1,000,000 | 3.84 | **0.32** |
| selector notification ×100,000 | 41.14 | **8.46** |
| store 1,000 listeners ×100 writes | 1.10 | **1.08** |

super-tiny-signal writes partial state faster because it updates signal values
and schedules one notification. Zustand creates a new state object for every
write. The gap is about 23%.

Zustand reads state faster because `getState()` simply returns the current
object. super-tiny-signal checks a version and returns a cached snapshot. That
is **3.84 ns** per read versus **0.32 ns**; the row only looks large because it
runs a million times.

The selector row needs a warning. super-tiny-signal normally delivers store
subscribers from the microtask queue, so back-to-back writes collapse into one
notification. This row forces one delivery per write by draining the queue
after each write, and that drain is included in super-tiny-signal’s time. It is
the least representative row on this page, but it is the only way to compare
one notification per write against Zustand’s synchronous loop.

Plain store delivery to many listeners is a tie: 1.10 ms versus 1.08 ms.
super-tiny-signal still carries `(state, previousState)` snapshots and isolates
subscriber errors.

## Computed values

Computed values are where dependency tracking earns its keep. These rows build
large graphs on purpose: a 100-step chain, a 1,000-step chain, and a 100-way
diamond. Zustand has no built-in computed value or batch primitive, and Jotai
has no batch primitive in the tested version. Those cells stay blank rather
than getting custom code.

| Task | super-tiny | Preact Signals | Jotai | Legend-State |
| --- | ---: | ---: | ---: | ---: |
| chain depth=100 ×2,000 | **4.80** | 7.37 | 239.12 | 441.19 |
| chain depth=1,000 ×200 | **6.11** | 8.87 | 231.81 | 536.24 |
| diamond width=100 ×1,000 | **3.17** | 3.71 | 135.24 | 265.80 |
| batch 1,000,000 writes | **7.35** | 9.01 | — | 243.32 |

A chain is 100 computed values in a line; the last one is watched. A diamond
feeds 100 branches that recombine into one value. Both are deliberately large:
they isolate the cost of invalidating and recomputing one node, not the speed
of a typical app.

super-tiny-signal and Preact Signals finish these graphs in single-digit
milliseconds. super-tiny-signal is about 1.2–1.5× faster on the chains and
diamond. Jotai and Legend-State take hundreds of milliseconds because each node
in the graph adds bookkeeping. super-tiny-signal wins batching by about 18% in
this run.

![Scatter plot of super-tiny-signal versus Preact Signals timings](charts/signal-vs-preact.png)

*Each point is one shared signal task. Points below the dashed line are faster
in super-tiny-signal; points above are faster in Preact Signals.*

## React

This test asks a simpler question: when 1,000 components are already on screen,
what does one update cost? It mounts the tree, excludes mount time, then applies
100 updates. Every variant rendered exactly 100 components during the update
phase, so no one is winning by skipping work.

| Library | Path | Update phase (ms) | Run range (ms) | Renders |
| --- | --- | ---: | ---: | ---: |
| super-tiny-signal | broad store selector | 47.20 | 40.22–64.13 | 100 |
| Zustand | broad store selector | **43.27** | 39.60–57.08 | 100 |
| Jotai | single-field subscription | **23.84** | 21.14–28.11 | 100 |
| super-tiny-signal | single-field subscription | 25.97 | 23.01–53.77 | 100 |
| Legend-State | single-field subscription | 26.84 | 21.39–39.09 | 100 |

| React variant | Real-world example |
| --- | --- |
| broad store selector | A screen where every row runs a selector against a shared store. Each update evaluates the selector in all 1,000 components. |
| single-field subscription | A table where each row or cell watches one field. Writes to other fields leave that row asleep. |
| controls | Swapping the store under the hook and writing a field directly isolates adapter cost from subscription granularity. |

The broad paths re-run a selector inside every mounted component after a store
change, then re-render only the component whose selected value changed. The
single-field paths subscribe each component to one field, so an unrelated write
does not wake the other 999.

The broad result is a tie: super-tiny-signal and Zustand fall inside each
other’s run ranges. The single-field result is a narrow band: Jotai is lowest
in this run, super-tiny-signal and Legend-State are within about 1 ms of each
other, and all three ranges overlap. Do not read a single-digit percentage
difference as a stable ranking.

super-tiny-signal updates a field through the store’s `setState`, so the write
is validated and the store snapshot is invalidated. Jotai and Legend-State
write their atom or observable directly. A direct-write control lands at
27.72 ms versus 25.97 ms for the store path; the difference is inside the run
ranges.

### Controls: swap the store under the hook

| Control | Update phase (ms) | Renders |
| --- | ---: | ---: |
| super-tiny `useSyncExternalStore` on its own store | 43.08 | 100 |
| super-tiny `useStoreSelector` on a Zustand store | 44.47 | 100 |
| Zustand `useStore` on a super-tiny store | 43.40 | 100 |
| super-tiny field signal, direct write | 27.72 | 100 |

The first three controls land in a 41–45 ms band. Neither library’s hook is
dominating the result, and swapping the store does not collapse the
broad/single-field gap. The gap comes from whether a component subscribes to the
whole store or to one field, not from adapter overhead.

![Dot plot of React update costs by subscription granularity](charts/react-update-phase.png)

*Dots are medians; lines are the min–max range across 15 runs. Teal marks
single-field subscriptions, amber marks broad store selectors, and gray marks
controls. All measured variants rendered 100 components, and mount time is
excluded.*

React runs in development mode under Bun with happy-dom, not in a real browser.
Treat these numbers as relative costs, not frame budgets.

## Where another library is the better choice

- **Choose Zustand** if raw `getState()` reads and synchronous selector
  delivery are your hottest path, or you want the largest ecosystem. It is also
  faster at adding and removing listeners.
- **Choose Preact Signals** if your hottest path is one listener or effect
  setup, or your app already uses Preact. The gap is small; API fit matters
  more than the benchmark difference.
- **Choose Jotai** if atoms are the state model you want. The large computed
  graphs are not its target workload.
- **Choose Legend-State** if you want an observable-style deep state model and
  sync tooling. The large computed graphs are not its target workload.
- **Choose super-tiny-signal** if you want signals, a store, and React bindings
  in one small package, and you care about many-listener fanout and large
  computed graphs more than the last 0.03 ms of effect setup.

## Why the comparison is fair

Benchmarks are easy to rig. These rules keep the comparison honest.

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

## How we measured

| Item | Value |
| --- | --- |
| Captured | 2026-12-06 |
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
bun run bench:charts   # regenerate charts from benchmarks/charts/data.json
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
in `benchmarks/react.bench.tsx`. Charts live in `benchmarks/charts/` and are
generated from `benchmarks/charts/data.json`:

```bash
bun run bench:charts
```

Refresh `benchmarks/charts/data.json` from a new benchmark run before
regenerating the images. The script requires `rsvg-convert` (`brew install
librsvg` on macOS).

## Try it in your app

The fastest way to evaluate a state library is still your own screen.

```bash
npm install super-tiny-signal
```

Build one screen with a signal, a computed value, and a store field. If the
trade-offs fit, the [quick start](../README.md#quick-start) takes you from
there.

## What these numbers don’t measure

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
pressure. Native cells can move between runs, and the subscription rows are
especially sensitive to process and allocator state. React cells can move by
roughly 20% between full-suite runs. Treat small differences as ties unless
they reproduce across runs, and benchmark on your target environment before
drawing conclusions.
