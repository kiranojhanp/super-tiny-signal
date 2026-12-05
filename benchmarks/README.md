# Benchmarking super-tiny-signal against Preact Signals, Zustand, Jotai, and Legend-State

How much does a reactive update cost?

This benchmark answers that question for five state libraries on the same
machine, in the same process, with the same logical work in every row:

- **super-tiny-signal** — signals, computed values, effects, and a store on one
  reactive graph.
- **Preact Signals** (`@preact/signals-core`) — the closest signal-core
  comparison.
- **Zustand** — a minimal external store.
- **Jotai** — atom-based state with a vanilla store.
- **Legend-State** — observable proxies with fine-grained React bindings.

The point is to show where each design spends time, not to crown a universal
winner. The harness calls every library through its own public API. There are no
adapters, no monkey-patching, and no homemade replacement when a library lacks a
feature. A `—` means the library does not expose that primitive; it is not a
zero.

The results below come from a run on **2026-12-05** on an Apple M1 with 8 GB of
memory, running macOS 27.0.1 and Bun 1.2.19. All times are milliseconds for the
whole row unless stated otherwise. Lower is better. Bold marks the lowest median
in a row; it does not by itself imply that the difference is outside run noise.

## Results at a glance

- **Raw signal I/O:** super-tiny writes and reads 1,000,000 values in
  **1.13 ms**, versus **6.17 ms** for Preact Signals.
- **Listener fanout:** 1,000 listeners receiving 100 writes each take
  **0.67 ms** in super-tiny, **1.07 ms** in Zustand, and **4.29 ms** in Preact
  Signals.
- **Single listener:** Preact Signals (**0.54 ms**) and Zustand (**0.63 ms**)
  deliver 10,000 notifications faster than super-tiny (**1.03 ms**).
- **Computed graphs:** a 100-node chain updated 2,000 times takes **4.65 ms** in
  super-tiny, **7.36 ms** in Preact Signals, **236.55 ms** in Jotai, and
  **423.38 ms** in Legend-State.
- **Store writes:** 100,000 partial updates take **5.76 ms** in super-tiny and
  **7.35 ms** in Zustand.
- **Store reads and selectors:** Zustand wins `getState` (**0.32 ms** vs
  **4.10 ms** for 1,000,000 reads) and synchronous selector delivery
  (**8.42 ms** vs **38.17 ms** for 100,000 notifications).
- **React coarse selectors:** super-tiny **47.44 ms** and Zustand **45.88 ms**
  for 1,000 components ×100 updates are a tie within run variance.
- **React fine-grained fields:** Jotai **24.39 ms**, super-tiny **26.77 ms**,
  and Legend-State **28.28 ms** land in the same 3.9 ms band for the same
  workload.

## What each row measures

| Row | Work performed |
| --- | --- |
| write + read ×1,000,000 | One value write followed by one read, 1,000,000 times. |
| subscribe + dispose ×50,000 | Create 50,000 plain change listeners on one value, then dispose all of them. |
| one listener ×10,000 writes | One plain listener receives 10,000 writes. |
| 1,000 listeners ×100 writes | 1,000 plain listeners each receive 100 notifications. |
| create + dispose ×10,000 effects | Create and dispose 10,000 dependency-tracking effects. |
| 1,000 effects ×100 writes | 1,000 dependency-tracking effects each rerun for 100 writes. |
| store.setState partial ×100,000 | Partial updates to one key of a three-key store, with no store listeners. |
| store.getState ×1,000,000 | Read the whole state object 1,000,000 times. |
| selector notification ×100,000 | A selector subscription is notified by 100,000 distinct writes. |
| store 1,000 listeners ×100 writes | 1,000 plain store listeners each receive 100 notifications. |
| computed chain depth=100 ×2,000 | A source drives a 100-node computed chain; the leaf is observed across 2,000 writes. |
| computed chain depth=1,000 ×200 | The same chain at 1,000 nodes, across 200 writes. |
| diamond width=100 ×1,000 | One source feeds 100 computed branches that recombine into one value. |
| batch 1,000,000 writes | 1,000,000 writes inside the library's native batch primitive, then one effect run. |
| React update phase | 1,000 components, mounted once, then 100 round-robin updates. Mount is not timed. |

For steady-state rows, graph construction and subscription creation happen
outside the timer. Rows whose subject is the lifecycle (`subscribe + dispose`,
`create + dispose effects`) include the whole lifecycle.

## Native performance matrix

![Heatmap of relative slowdown by workload and library](charts/native-heatmap.png)

*Each row is one workload. The lightest cell is the fastest library for that
row; the text is the raw time in milliseconds. Colour is the slowdown versus
the row winner on a log scale, capped at 100×. `—` means the library does not
provide that primitive.*

The matrix makes the shape of the results visible before the per-section
tables:

- super-tiny wins 8 of the 14 native rows, including every raw signal,
  listener-fanout, chain, and diamond row.
- Zustand wins three of the four store rows (`getState`, selector notification,
  and listener fanout); super-tiny wins partial `setState` and is within 2% on
  store fanout.
- Preact Signals wins the single-listener and batch rows and stays within 2× on
  eight of the ten shared signal-core workloads.
- Jotai and Legend-State are roughly 40–90× slower on the 100+ node chain and
  diamond rows, where per-atom and per-observable bookkeeping dominates.

## Signal and state-container primitives

### One value, written and read

| Library | API exercised | Time (ms) | Per write + read |
| --- | --- | ---: | ---: |
| super-tiny-signal | `signal.value` | **1.13** | 1.13 ns |
| Preact Signals | `signal.value` | 6.17 | 6.17 ns |
| Zustand | `setState()` + `getState().value` | 55.74 | 55.74 ns |
| Legend-State | `observable.set()` / `.get()` | 350.27 | 350.27 ns |
| Jotai | `store.set()` / `store.get()` | 619.83 | 619.83 ns |

This row compares the canonical way to write one value in each library, not
five implementations of the same instruction. A super-tiny or Preact signal
write is a property assignment. A Zustand write replaces the state object and
wakes its listener set. A Jotai write goes through a store and an atom
dependency graph. A Legend-State write goes through an observable proxy.

That difference is the result. Jotai and Zustand are store-first libraries;
their single-value path includes dispatch and bookkeeping that a bare signal
does not have. Jotai also carries an atom dependency graph; Zustand replaces the
state object on every write. Read the row as the cost of each API shape, not as
a statement about which library is "better."

### Listener lifecycle and notification

These rows use a **plain change listener** in every library. No dependency
tracking, no recomputation, no React.

| Workload | super-tiny | Jotai | Zustand | Legend-State | Preact Signals |
| --- | ---: | ---: | ---: | ---: | ---: |
| subscribe + dispose ×50,000 | 6.43 | 8.57 | **3.40** | 12.42 | 8.11 |
| one listener ×10,000 writes | 1.03 | 7.44 | 0.63 | 5.61 | **0.54** |
| 1,000 listeners ×100 writes | **0.67** | 2.67 | 1.07 | 2.90 | 4.29 |

What stands out:

- **Zustand is fastest at the subscription lifecycle.** A listener is a `Set`
  insert and a `Set` delete. Nothing else in this table is that small.
- **Preact Signals is fastest for a single listener.** Its `subscribe()` is
  implemented as a signal effect internally; one listener is cheap, but that
  per-listener machinery accumulates.
- **super-tiny is fastest at fanout.** One write enters a single flush that walks
  the listener set once under one untracked boundary. Zustand's synchronous loop
  is close, but Preact, Jotai, and Legend-State each carry more per-listener
  work.
- **super-tiny's single-listener path is not the cheapest.** Its `subscribe()`
  runs the callback immediately on registration, and every delivery pays for
  the shared listener queue and per-listener error containment. Both are useful
  guarantees, and both have a cost.

At 1,000 listeners ×100 writes, super-tiny spends about **6.7 ns per listener
notification**. Zustand spends about **10.7 ns**, Jotai about **26.7 ns**,
Legend-State about **29.0 ns**, and Preact Signals about **42.9 ns**.

## Tracked effects

A dependency-tracking effect is a different contract from a plain listener: it
runs immediately, records the signals it reads, and reruns when they change.
Zustand and Jotai have no equivalent primitive in these packages, so they are
absent from this table rather than given a hand-built substitute.

| Workload | super-tiny | Legend-State | Preact Signals |
| --- | ---: | ---: | ---: |
| create + dispose ×10,000 effects | **0.65** | 8.21 | 0.81 |
| 1,000 effects ×100 writes | **2.02** | 48.89 | 2.71 |

super-tiny and Preact Signals are close. Preact's effect setup is 25% slower
here; its fanout is 34% slower. Legend-State's observable effects carry
substantially more per-node bookkeeping in this microbenchmark.

## Store operations

Only super-tiny and Zustand ship a comparable store API: a state object, partial
updates, whole-store reads, selectors, and plain listeners. Jotai is atom-based
and Legend-State is observable-based, so they do not have a like-for-like row.

| Workload | super-tiny | Zustand |
| --- | ---: | ---: |
| store.setState partial ×100,000 | **5.76** | 7.35 |
| store.getState ×1,000,000 | 4.10 | **0.32** |
| selector notification ×100,000 | 38.17 | **8.42** |
| store 1,000 listeners ×100 writes | 1.09 | **1.07** |

What stands out:

- **Partial writes are cheaper in super-tiny.** It writes signal values and
  schedules one coalesced notification. Zustand allocates a new state object per
  `setState`. super-tiny is about 22% faster on this row.
- **Whole-store reads are cheaper in Zustand.** `getState()` returns the current
  object. super-tiny checks a version and returns a cached snapshot. The
  absolute cost is **4.10 ns** per read versus **0.32 ns**; the row looks large
  only because it runs 1,000,000 times.
- **Zustand's selector path is about 4.5× faster.** Both libraries use their own
  selector overload; Zustand's comes from its `subscribeWithSelector`
  middleware, which is the idiomatic vanilla-JS path. The super-tiny number
  deliberately forces one delivery per write: its store normally delivers
  subscribers from the microtask queue, so the harness drains the queue after
  every write and charges that drain to super-tiny. Without the forced drain,
  consecutive writes coalesce into one notification. This is the least
  representative row in the document for super-tiny, and it is included
  because one-notification-per-write is what the Zustand row measures.
- **Plain store fanout is a tie.** 1.09 ms versus 1.07 ms, with super-tiny still
  carrying `(state, previousState)` snapshots and error isolation.

## Computed graphs and batching

Zustand has no built-in computed graph or batch primitive, and Jotai has no
batch primitive in this version, so those cells are absent rather than given a
custom implementation.

| Workload | super-tiny | Preact Signals | Jotai | Legend-State |
| --- | ---: | ---: | ---: | ---: |
| computed chain depth=100 ×2,000 | **4.65** | 7.36 | 236.55 | 423.38 |
| computed chain depth=1,000 ×200 | **6.10** | 9.16 | 232.40 | 516.38 |
| diamond width=100 ×1,000 | **3.03** | 3.80 | 138.71 | 263.00 |
| batch 1,000,000 writes | 9.88 | **9.26** | — | 235.99 |

What stands out:

- **super-tiny and Preact Signals are in the same class.** Both finish the
  chain and diamond workloads in single-digit milliseconds. super-tiny is
  roughly 1.25–1.6× faster on these graphs. Preact wins the batch row by about
  6%, which is close to run noise; call it a near-tie.
- **The graph workload is deliberately extreme.** Updating a 1,000-node derived
  chain 200 times is not a typical application workload. It isolates per-node
  invalidation and recomputation cost. Jotai and Legend-State carry more
  bookkeeping per atom or observable, and this workload amplifies it. The
  numbers are real for this graph; they are not a prediction of app
  performance.
- **Batch writes are a proxy-write test.** super-tiny and Preact Signals write
  1,000,000 signal values inside one batch in under 10 ms. Legend-State's
  observable proxy takes about 24× longer for the same number of writes.

![Scatter plot of super-tiny-signal versus Preact Signals timings](charts/signal-vs-preact.png)

*Each point is one shared signal-core workload. Points below the dashed line are
faster in super-tiny; points above are faster in Preact Signals.*

## React

The React harness mounts 1,000 components once, resets the render counter, and
times only the 100 round-robin updates. Every variant must produce the same
minimum number of React renders; the table reports the actual count so a faster
row cannot come from skipping work.

| Library | Path | Update phase (ms) | Run range (ms) | Renders |
| --- | --- | ---: | ---: | ---: |
| super-tiny-signal | `useStoreSelector` (coarse) | 47.44 | 42.07–50.78 | 100 |
| Zustand | `useStore` (coarse) | 45.88 | 38.41–48.93 | 100 |
| Jotai | `useAtomValue` (fine-grained) | **24.39** | 22.50–29.20 | 100 |
| super-tiny-signal | `useSignalValue(store.field)` (fine-grained) | 26.77 | 25.09–36.18 | 100 |
| Legend-State | `useSelector` (fine-grained) | 28.28 | 23.26–30.55 | 100 |

All five paths render exactly 100 components during the update phase, so none
of them is winning by skipping React work. The coarse paths re-run a selector
in every mounted component on every store notification, then re-render the one
component whose selected value changed. The fine-grained paths subscribe each
component to one field, so an unrelated write does not wake the other 999.

The coarse result is a tie: super-tiny and Zustand fall inside each other's run
ranges. The fine-grained result is a narrow band: Jotai is lowest in this run,
super-tiny and Legend-State are within about 1.5 ms of each other, and all three
ranges overlap. Do not read the single-digit percentage differences in this
table as a stable ranking.

The update paths also differ by design. super-tiny writes the field through the
store's `setState`, which validates the update and invalidates the store
snapshot. Jotai and Legend-State write their atom or observable directly. The
direct-write control below shows that this difference is not material in this
workload.

### Controls: swapping the store under the hook

| Control | Update phase (ms) | Renders |
| --- | ---: | ---: |
| super-tiny `useSyncExternalStore` on its own store | 45.64 | 100 |
| super-tiny `useStoreSelector` on a Zustand store | 43.56 | 100 |
| Zustand `useStore` on a super-tiny store | 45.30 | 100 |
| super-tiny field signal, direct write | 26.22 | 100 |

The first three controls separate hook cost from store cost. They land in a
43–46 ms band, so neither library's hook is dominating the result. Swapping the
store under a hook does not collapse the coarse/fine-grained difference; that
difference tracks subscription granularity, not adapter overhead.

The direct-write control is indistinguishable from the normal `setState` path
(26.22 ms versus 26.77 ms). Store write bookkeeping is not what separates
super-tiny's fine-grained row from Jotai's or Legend-State's.

![Dot plot of React update costs by subscription granularity](charts/react-update-phase.png)

*Each dot is a median; the line is the min–max range across 15 runs. Teal marks
fine-grained field subscriptions; amber marks coarse store selectors. All
measured variants rendered 100 components, and mount time is excluded.*

React runs in development mode under Bun with happy-dom, not in a real browser.
Mount time is excluded. Treat these numbers as relative costs, not frame
budgets.

## How the benchmark stays fair

1. **Same logical work per row.** Every library performs the listed number of
   writes, reads, subscriptions, or updates. No library gets a smaller loop.
2. **Like-for-like contracts.** Plain listeners are compared with plain
   listeners. Dependency-tracking effects are compared only with other
   dependency-tracking effects. Store operations are compared only between
   libraries that have a store API.
3. **No adapters, no emulation.** Each library is called directly. When a
   capability is missing, the cell is `—`. Zustand does not get a custom
   computed graph; Jotai does not get a hand-rolled batch.
4. **Idiomatic APIs.** Zustand selectors use `subscribeWithSelector`. Legend's
   plain path uses `onChange`, and its tracked path uses `observe`. Preact's
   `signal.subscribe` is effect-based internally; that is the library's own
   implementation, not an adapter. Where a listener API offers an
   immediate-on-subscribe option, it is enabled so every listener row has the
   same registration contract; Jotai and Zustand have no such option, and their
   listener callback is empty in the subscription-lifecycle row.
5. **Setup outside the timer when setup is not the subject.** Computed graphs
   are built before measurement. Subscribers are created before measurement.
   The lifecycle rows are the exception: there, creation and disposal are the
   workload.
6. **Every task asserts its result.** Write loops check their sums. Chains and
   diamonds check the final value and assert that the observer ran once per
   write. React variants assert 100 update renders. Dead-code elimination
   cannot hide the work.
7. **Order is rotated.** Five rounds run in rotated library order, so no
   library always runs first. Each cell is the median of the five per-round
   p50s.
8. **Batching is paid for, not hidden.** super-tiny's store delivers
   subscribers on the microtask queue. Rows that require one notification per
   write drain that queue through the library's own flush helper, and the drain
   is included in super-tiny's time. Native signal writes otherwise run outside
   any implicit batch; the explicit `batch` row is the only batched workload.
9. **No source-level advantage.** super-tiny-signal is imported from `src/` so
   the benchmark measures the code in this repository. Competitors are imported
   from their published packages. The hot paths exercised here do not have
   development-only branches.
10. **Production mode for native.** The native harness sets
    `NODE_ENV=production` so development-only checks in third-party packages
    are disabled; Jotai keeps such checks in its hot paths when `NODE_ENV` is
    unset. The React harness stays in development mode because it uses `act()`,
    and every React row shares that environment.

## Methodology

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

For the native harness, Tinybench reports latency percentiles. With
`iterations: 1`, one sample is one full runner invocation: the whole loop listed
in the row. The native tables report the median of the per-round p50s. The React
harness times each 100-update phase directly with `performance.now()` and
reports the median of 15 interleaved runs.

The native harness retains Tinybench's raw samples for deeper distribution
analysis. The heatmap and scatter use the table medians; the React chart shows
each median and its 15-run min–max range.

Slow cells can produce only a few samples inside a 1,000 ms window. The
five-round median reduces that noise, but treat the slowest rows as
lower-precision than the sub-millisecond ones.

## Reproducing

```bash
bun install
bun run bench          # native + React harnesses
bun run bench:native   # native harness only
bun run bench:react    # React selector fanout only
```

The native command runs through `scripts/bench-native.mjs`, which sets
`NODE_ENV=production` before loading the libraries. The React command runs
through `scripts/bench-react.mjs`, which sets `NODE_ENV=development` so `act()`
is available.

The native harness accepts environment overrides:

```bash
BENCH_ROUNDS=7 BENCH_TIME=2000 BENCH_WARMUP=500 \
  bun run bench:native
```

Set `BENCH_JSON` to write the raw samples alongside the summary for deeper
distribution analysis:

```bash
BENCH_JSON=/tmp/native.json bun run bench:native
BENCH_JSON=/tmp/react.json bun run bench:react
```

Native workloads live in `benchmarks/native.bench.ts`. The React workload lives
in `benchmarks/react.bench.tsx`. Charts live in `benchmarks/charts/` and use the
same measurements as the tables.

## What this benchmark does not measure

- Browser layout, paint, or compositor time. The React harness uses happy-dom,
  not Chromium.
- Memory use, allocation rate, or garbage-collection behavior.
- Bundle size. That is measured separately in the [main README](../README.md#bundle-size).
- Production React. The React rows run React's development build because the
  harness uses `act()` to flush updates deterministically.
- Server rendering, hydration, persistence, devtools, or TypeScript build time.
- Cross-task isolation. All native tasks share one process and one garbage
  collector; rotated order and medians reduce order bias but do not remove
  cross-task allocation pressure.
- Human factors: API ergonomics, debuggability, documentation, and migration
  cost.

Absolute numbers move with hardware, runtime version, JIT warmup, and memory
pressure. In this harness, native cells can move by 10–20% between runs,
especially the subscription rows, and React cells can move by roughly 20%
between full-suite runs on the same machine. Treat differences under about 15%
as ties unless they reproduce across runs, and run the benchmark on your target
environment before drawing deployment-specific conclusions.
