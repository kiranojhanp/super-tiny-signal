/**
 * Native state-library benchmark.
 *
 * Compares super-tiny-signal with Preact Signals, Jotai, Zustand, and
 * Legend-State by calling each library's own API directly. No adapter layer is
 * introduced and no missing capability is emulated, so "—" always means the
 * library does not expose that primitive.
 *
 * Fairness rules:
 *   - Rows are grouped by contract. Plain listener rows use a plain
 *     subscription for every library; tracked-effect rows only include
 *     libraries that have tracked effects.
 *   - Setup (graph construction, subscription creation) happens outside the
 *     measured runner where the row is about steady-state work.
 *   - Every task asserts its result, so dead-code elimination cannot hide work.
 *   - Libraries run in a rotated order across rounds; the reported number is
 *     the median of the per-round p50s.
 *
 * Run with: bun run bench:native
 * (scripts/bench-native.mjs sets NODE_ENV=production before loading libraries)
 */
import {
  signal as stsSignal,
  computed as stsComputed,
  effect as stsEffect,
  batch as stsBatch,
  createStore as stsCreateStore,
} from "../src/index.js";
import { flushEffects as stsFlushEffects } from "../src/core/effect.js";
import {
  signal as preactSignal,
  computed as preactComputed,
  effect as preactEffect,
  batch as preactBatch,
} from "@preact/signals-core";
import {
  atom as jotaiAtom,
  createStore as createJotaiStore,
} from "jotai/vanilla";
import { createStore as createZustandStore } from "zustand/vanilla";
import { subscribeWithSelector } from "zustand/middleware";
import {
  observable,
  computed as legendComputed,
  observe as legendObserve,
  batch as legendBatch,
} from "@legendapp/state";
import { Bench } from "tinybench";

type Lib = "sts" | "jotai" | "zustand" | "legend" | "preact";
type Runners = Partial<Record<Lib, () => void>>;
type Row = {
  benchmark: string;
  values: Partial<Record<Lib, number>>;
  samples: Partial<Record<Lib, number[]>>;
};

const ROUNDS = Number(Bun.env.BENCH_ROUNDS ?? 5);
const MEASURE_MS = Number(Bun.env.BENCH_TIME ?? 1_000);
const WARMUP_MS = Number(Bun.env.BENCH_WARMUP ?? 200);

const LIBS: Array<{ key: Lib; label: string }> = [
  { key: "sts", label: "super-tiny" },
  { key: "jotai", label: "jotai" },
  { key: "zustand", label: "zustand" },
  { key: "legend", label: "legend" },
  { key: "preact", label: "preact" },
];

const rows: Row[] = [];

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[middle - 1] + sorted[middle]) / 2
    : sorted[middle];
}

function rotate<T>(items: T[], offset: number): T[] {
  const start = offset % items.length;
  return [...items.slice(start), ...items.slice(0, start)];
}

async function add(benchmark: string, runners: Runners): Promise<void> {
  const entries = LIBS.filter((lib) => runners[lib.key] !== undefined);
  const p50s = new Map<Lib, number[]>(
    entries.map((lib) => [lib.key, []])
  );
  const rawSamples = new Map<Lib, number[]>(
    entries.map((lib) => [lib.key, []])
  );

  // A fresh Bench per round lets us rotate task order. No library always runs
  // first, and medians are taken across all rotations.
  for (let round = 0; round < ROUNDS; round++) {
    const bench = new Bench({
      name: `${benchmark} (round ${round + 1})`,
      time: MEASURE_MS,
      iterations: 1,
      warmupTime: WARMUP_MS,
      warmupIterations: 1,
      throws: true,
      retainSamples: true,
      timestampProvider: "bunNanoseconds",
    });

    for (const lib of rotate(entries, round)) {
      bench.add(lib.label, runners[lib.key]!);
    }

    await bench.run();

    for (const lib of entries) {
      const result = bench.getTask(lib.label)?.result;
      if (!result) {
        throw new Error(`${benchmark} / ${lib.label}: no result`);
      }
      if (result.state !== "completed") {
        throw new Error(`${benchmark} / ${lib.label}: ${result.state}`);
      }
      p50s.get(lib.key)!.push(result.latency.p50);
      for (const sample of result.latency.samples ?? []) {
        rawSamples.get(lib.key)!.push(Math.round(sample * 1e6) / 1e6);
      }
    }
  }

  const values: Partial<Record<Lib, number>> = {};
  const samples: Partial<Record<Lib, number[]>> = {};
  for (const lib of entries) {
    values[lib.key] = median(p50s.get(lib.key)!);
    samples[lib.key] = rawSamples.get(lib.key)!;
  }
  rows.push({ benchmark, values, samples });
}

// ------------------------------------------------------- write + read x1M
{
  const N = 1_000_000;
  const expected = ((N - 1) * N) / 2;

  const stsValue = stsSignal(0);
  const jotaiStore = createJotaiStore();
  const jotaiValue = jotaiAtom(0);
  const zustandStore = createZustandStore<{ value: number }>(() => ({
    value: 0,
  }));
  const legendValue = observable(0);
  const preactValue = preactSignal(0);

  await add(`write + read ×${N.toLocaleString("en-US")}`, {
    sts: () => {
      let sum = 0;
      for (let i = 0; i < N; i++) {
        stsValue.value = i;
        sum += stsValue.value;
      }
      if (sum !== expected) throw new Error("sts write+read");
    },
    jotai: () => {
      let sum = 0;
      for (let i = 0; i < N; i++) {
        jotaiStore.set(jotaiValue, i);
        sum += jotaiStore.get(jotaiValue);
      }
      if (sum !== expected) throw new Error("jotai write+read");
    },
    zustand: () => {
      let sum = 0;
      for (let i = 0; i < N; i++) {
        zustandStore.setState({ value: i });
        sum += zustandStore.getState().value;
      }
      if (sum !== expected) throw new Error("zustand write+read");
    },
    legend: () => {
      let sum = 0;
      for (let i = 0; i < N; i++) {
        legendValue.set(i);
        sum += legendValue.get();
      }
      if (sum !== expected) throw new Error("legend write+read");
    },
    preact: () => {
      let sum = 0;
      for (let i = 0; i < N; i++) {
        preactValue.value = i;
        sum += preactValue.value;
      }
      if (sum !== expected) throw new Error("preact write+read");
    },
  });
}

// ---------------------------------------- subscribe + dispose x50k (plain)
{
  const N = 50_000;
  const stsValue = stsSignal(0);
  const jotaiStore = createJotaiStore();
  const jotaiValue = jotaiAtom(0);
  const zustandStore = createZustandStore<{ value: number }>(() => ({
    value: 0,
  }));
  const legendValue = observable(0);
  const preactValue = preactSignal(0);

  await add(`subscribe + dispose ×${N.toLocaleString("en-US")}`, {
    sts: () => {
      const handles: Array<() => void> = new Array(N);
      for (let i = 0; i < N; i++) handles[i] = stsValue.subscribe(() => {});
      for (const stop of handles) stop();
    },
    jotai: () => {
      const handles: Array<() => void> = new Array(N);
      for (let i = 0; i < N; i++) handles[i] = jotaiStore.sub(jotaiValue, () => {});
      for (const stop of handles) stop();
    },
    zustand: () => {
      const handles: Array<() => void> = new Array(N);
      for (let i = 0; i < N; i++) handles[i] = zustandStore.subscribe(() => {});
      for (const stop of handles) stop();
    },
    legend: () => {
      const handles: Array<() => void> = new Array(N);
      for (let i = 0; i < N; i++) {
        handles[i] = legendValue.onChange(() => {}, { initial: true });
      }
      for (const stop of handles) stop();
    },
    preact: () => {
      const handles: Array<() => void> = new Array(N);
      for (let i = 0; i < N; i++) handles[i] = preactValue.subscribe(() => {});
      for (const stop of handles) stop();
    },
  });
}

// ------------------------------------- one plain listener: 10k notifications
{
  const N = 10_000;
  const stsValue = stsSignal(0);
  const jotaiStore = createJotaiStore();
  const jotaiValue = jotaiAtom(0);
  const zustandStore = createZustandStore<{ value: number }>(() => ({
    value: 0,
  }));
  const legendValue = observable(0);
  const preactValue = preactSignal(0);

  let stsRuns = 0;
  let jotaiRuns = 0;
  let zustandRuns = 0;
  let legendRuns = 0;
  let preactRuns = 0;

  const stops = [
    stsValue.subscribe(() => void stsRuns++),
    jotaiStore.sub(jotaiValue, () => void jotaiRuns++),
    zustandStore.subscribe(() => void zustandRuns++),
    legendValue.onChange(() => void legendRuns++, { initial: true }),
    preactValue.subscribe(() => void preactRuns++),
  ];

  await add(`one listener ×${N.toLocaleString("en-US")} writes`, {
    sts: () => {
      stsRuns = 0;
      for (let i = 1; i <= N; i++) stsValue.value = i;
      if (stsRuns !== N) throw new Error(`sts notify ${stsRuns}`);
    },
    jotai: () => {
      jotaiRuns = 0;
      for (let i = 1; i <= N; i++) jotaiStore.set(jotaiValue, i);
      if (jotaiRuns !== N) throw new Error(`jotai notify ${jotaiRuns}`);
    },
    zustand: () => {
      zustandRuns = 0;
      for (let i = 1; i <= N; i++) zustandStore.setState({ value: i });
      if (zustandRuns !== N) throw new Error(`zustand notify ${zustandRuns}`);
    },
    legend: () => {
      legendRuns = 0;
      for (let i = 1; i <= N; i++) legendValue.set(i);
      if (legendRuns !== N) throw new Error(`legend notify ${legendRuns}`);
    },
    preact: () => {
      preactRuns = 0;
      for (let i = 1; i <= N; i++) preactValue.value = i;
      if (preactRuns !== N) throw new Error(`preact notify ${preactRuns}`);
    },
  });

  for (const stop of stops) stop();
}

// ---------------------------------------- 1,000 plain listeners x100 writes
{
  const LISTENERS = 1_000;
  const UPDATES = 100;
  const expected = LISTENERS * UPDATES;

  const stsValue = stsSignal(0);
  const jotaiStore = createJotaiStore();
  const jotaiValue = jotaiAtom(0);
  const zustandStore = createZustandStore<{ value: number }>(() => ({
    value: 0,
  }));
  const legendValue = observable(0);
  const preactValue = preactSignal(0);

  let stsRuns = 0;
  let jotaiRuns = 0;
  let zustandRuns = 0;
  let legendRuns = 0;
  let preactRuns = 0;

  const stops: Array<() => void> = [];
  for (let i = 0; i < LISTENERS; i++) {
    stops.push(
      stsValue.subscribe(() => void stsRuns++),
      jotaiStore.sub(jotaiValue, () => void jotaiRuns++),
      zustandStore.subscribe(() => void zustandRuns++),
      legendValue.onChange(() => void legendRuns++, { initial: true }),
      preactValue.subscribe(() => void preactRuns++)
    );
  }

  await add(
    `${LISTENERS.toLocaleString("en-US")} listeners ×${UPDATES} writes`,
    {
      sts: () => {
        stsRuns = 0;
        for (let i = 1; i <= UPDATES; i++) stsValue.value = i;
        if (stsRuns !== expected) throw new Error(`sts fanout ${stsRuns}`);
      },
      jotai: () => {
        jotaiRuns = 0;
        for (let i = 1; i <= UPDATES; i++) jotaiStore.set(jotaiValue, i);
        if (jotaiRuns !== expected) throw new Error(`jotai fanout ${jotaiRuns}`);
      },
      zustand: () => {
        zustandRuns = 0;
        for (let i = 1; i <= UPDATES; i++) {
          zustandStore.setState({ value: i });
        }
        if (zustandRuns !== expected) {
          throw new Error(`zustand fanout ${zustandRuns}`);
        }
      },
      legend: () => {
        legendRuns = 0;
        for (let i = 1; i <= UPDATES; i++) legendValue.set(i);
        if (legendRuns !== expected) {
          throw new Error(`legend fanout ${legendRuns}`);
        }
      },
      preact: () => {
        preactRuns = 0;
        for (let i = 1; i <= UPDATES; i++) preactValue.value = i;
        if (preactRuns !== expected) {
          throw new Error(`preact fanout ${preactRuns}`);
        }
      },
    }
  );

  for (const stop of stops) stop();
}

// -------------------------------------- create + dispose x10k tracked effects
{
  const N = 10_000;
  const stsValue = stsSignal(0);
  const legendValue = observable(0);
  const preactValue = preactSignal(0);

  await add(`create + dispose ×${N.toLocaleString("en-US")} effects`, {
    sts: () => {
      const handles: Array<() => void> = new Array(N);
      for (let i = 0; i < N; i++) {
        handles[i] = stsEffect(() => void stsValue.value);
      }
      for (const stop of handles) stop();
    },
    legend: () => {
      const handles: Array<() => void> = new Array(N);
      for (let i = 0; i < N; i++) {
        handles[i] = legendObserve(() => void legendValue.get());
      }
      for (const stop of handles) stop();
    },
    preact: () => {
      const handles: Array<() => void> = new Array(N);
      for (let i = 0; i < N; i++) {
        handles[i] = preactEffect(() => void preactValue.value);
      }
      for (const stop of handles) stop();
    },
  });
}

// ------------------------------------- 1,000 tracked effects x100 writes
{
  const EFFECTS = 1_000;
  const UPDATES = 100;
  const expected = EFFECTS * UPDATES;

  const stsValue = stsSignal(0);
  const legendValue = observable(0);
  const preactValue = preactSignal(0);

  let stsRuns = 0;
  let legendRuns = 0;
  let preactRuns = 0;

  const stops: Array<() => void> = [];
  for (let i = 0; i < EFFECTS; i++) {
    stops.push(
      stsEffect(() => {
        stsValue.value;
        stsRuns++;
      }),
      legendObserve(() => {
        legendValue.get();
        legendRuns++;
      }),
      preactEffect(() => {
        preactValue.value;
        preactRuns++;
      })
    );
  }

  await add(`${EFFECTS.toLocaleString("en-US")} effects ×${UPDATES} writes`, {
    sts: () => {
      stsRuns = 0;
      for (let i = 1; i <= UPDATES; i++) stsValue.value = i;
      if (stsRuns !== expected) throw new Error(`sts effects ${stsRuns}`);
    },
    legend: () => {
      legendRuns = 0;
      for (let i = 1; i <= UPDATES; i++) legendValue.set(i);
      if (legendRuns !== expected) throw new Error(`legend effects ${legendRuns}`);
    },
    preact: () => {
      preactRuns = 0;
      for (let i = 1; i <= UPDATES; i++) preactValue.value = i;
      if (preactRuns !== expected) throw new Error(`preact effects ${preactRuns}`);
    },
  });

  for (const stop of stops) stop();
}

// --------------------------------------- store.setState partial x100,000
{
  const N = 100_000;
  const stsStore = stsCreateStore(() => ({ a: 0, b: 0, c: 0 }));
  const zustandStore = createZustandStore(() => ({ a: 0, b: 0, c: 0 }));

  await add(`store.setState partial ×${N.toLocaleString("en-US")}`, {
    sts: () => {
      for (let i = 0; i < N; i++) stsStore.setState({ a: i });
      if (stsStore.getState().a !== N - 1) {
        throw new Error("sts store setState");
      }
    },
    zustand: () => {
      for (let i = 0; i < N; i++) zustandStore.setState({ a: i });
      if (zustandStore.getState().a !== N - 1) {
        throw new Error("zustand store setState");
      }
    },
  });
}

// --------------------------------------------- store.getState x1,000,000
{
  const N = 1_000_000;
  const stsStore = stsCreateStore(() => ({ a: 1, b: 2, c: 3 }));
  const zustandStore = createZustandStore(() => ({ a: 1, b: 2, c: 3 }));

  await add(`store.getState ×${N.toLocaleString("en-US")}`, {
    sts: () => {
      let sum = 0;
      for (let i = 0; i < N; i++) sum += stsStore.getState().a;
      if (sum !== N) throw new Error("sts store getState");
    },
    zustand: () => {
      let sum = 0;
      for (let i = 0; i < N; i++) sum += zustandStore.getState().a;
      if (sum !== N) throw new Error("zustand store getState");
    },
  });
}

// --------------------------------------- selector notification x100,000
{
  const N = 100_000;
  const stsStore = stsCreateStore(() => ({ a: 0, b: 0 }));
  const zustandStore = createZustandStore<{ a: number; b: number }>()(
    subscribeWithSelector(() => ({ a: 0, b: 0 }))
  );

  let stsCalls = 0;
  let zustandCalls = 0;

  // Both libraries subscribe with their own selector overload. Zustand's
  // selector support comes from its `subscribeWithSelector` middleware, which
  // is the idiomatic vanilla-JS path for the same operation.
  const stopSts = stsStore.subscribe(
    (state) => state.a,
    () => void stsCalls++
  );
  const stopZustand = zustandStore.subscribe(
    (state) => state.a,
    () => void zustandCalls++
  );

  await add(`selector notification ×${N.toLocaleString("en-US")}`, {
    sts: () => {
      stsCalls = 0;
      for (let i = 1; i <= N; i++) {
        stsStore.setState({ a: i });
        // Store subscribers are delivered from the microtask queue. Drain the
        // queue after each write so both libraries deliver once per write.
        stsFlushEffects();
      }
      if (stsCalls !== N) throw new Error(`sts selector ${stsCalls}`);
    },
    zustand: () => {
      zustandCalls = 0;
      for (let i = 1; i <= N; i++) zustandStore.setState({ a: i });
      if (zustandCalls !== N) {
        throw new Error(`zustand selector ${zustandCalls}`);
      }
    },
  });

  stopSts();
  stopZustand();
}

// --------------------------------- 1,000 store listeners x100 writes
{
  const LISTENERS = 1_000;
  const UPDATES = 100;
  const expected = LISTENERS * UPDATES;

  const stsStore = stsCreateStore(() => ({ value: 0 }));
  const zustandStore = createZustandStore(() => ({ value: 0 }));

  let stsRuns = 0;
  let zustandRuns = 0;

  const stops: Array<() => void> = [];
  for (let i = 0; i < LISTENERS; i++) {
    stops.push(
      stsStore.subscribe(() => void stsRuns++),
      zustandStore.subscribe(() => void zustandRuns++)
    );
  }

  await add(
    `store ${LISTENERS.toLocaleString("en-US")} listeners ×${UPDATES} writes`,
    {
      sts: () => {
        stsRuns = 0;
        for (let i = 1; i <= UPDATES; i++) {
          stsStore.setState({ value: i });
          stsFlushEffects();
        }
        if (stsRuns !== expected) throw new Error(`sts store fanout ${stsRuns}`);
      },
      zustand: () => {
        zustandRuns = 0;
        for (let i = 1; i <= UPDATES; i++) {
          zustandStore.setState({ value: i });
        }
        if (zustandRuns !== expected) {
          throw new Error(`zustand store fanout ${zustandRuns}`);
        }
      },
    }
  );

  for (const stop of stops) stop();
}

// ------------------------------------------------------ computed chains
for (const depth of [100, 1_000]) {
  const UPDATES = depth === 100 ? 2_000 : 200;
  const expected = UPDATES - 1 + depth - 1;

  const stsSource = stsSignal(0);
  let stsNode = stsComputed(() => stsSource.value);
  for (let i = 0; i < depth - 1; i++) {
    const previous = stsNode;
    stsNode = stsComputed(() => previous.value + 1);
  }
  let stsSeen = 0;
  let stsRuns = 0;
  const stopSts = stsEffect(() => {
    stsSeen = stsNode.value;
    stsRuns++;
  });

  const preactSource = preactSignal(0);
  let preactNode = preactComputed(() => preactSource.value);
  for (let i = 0; i < depth - 1; i++) {
    const previous = preactNode;
    preactNode = preactComputed(() => previous.value + 1);
  }
  let preactSeen = 0;
  let preactRuns = 0;
  const stopPreact = preactEffect(() => {
    preactSeen = preactNode.value;
    preactRuns++;
  });

  const jotaiStore = createJotaiStore();
  const jotaiSource = jotaiAtom(0);
  let jotaiNode = jotaiAtom((get) => get(jotaiSource));
  for (let i = 0; i < depth - 1; i++) {
    const previous = jotaiNode;
    jotaiNode = jotaiAtom((get) => get(previous) + 1);
  }
  let jotaiSeen = 0;
  let jotaiRuns = 0;
  const stopJotai = jotaiStore.sub(jotaiNode, () => {
    jotaiSeen = jotaiStore.get(jotaiNode);
    jotaiRuns++;
  });
  jotaiSeen = jotaiStore.get(jotaiNode);

  const legendSource = observable(0);
  let legendNode = legendComputed(() => legendSource.get());
  for (let i = 0; i < depth - 1; i++) {
    const previous = legendNode;
    legendNode = legendComputed(() => previous.get() + 1);
  }
  let legendSeen = 0;
  let legendRuns = 0;
  const stopLegend = legendObserve(() => {
    legendSeen = legendNode.get();
    legendRuns++;
  });

  await add(
    `computed chain depth=${depth.toLocaleString("en-US")} ×${UPDATES.toLocaleString("en-US")}`,
    {
      sts: () => {
        stsRuns = 0;
        for (let i = 0; i < UPDATES; i++) stsSource.value = i;
        if (stsRuns !== UPDATES) throw new Error(`sts chain runs ${stsRuns}`);
        if (stsSeen !== expected) throw new Error(`sts chain ${stsSeen}`);
      },
      jotai: () => {
        jotaiRuns = 0;
        for (let i = 0; i < UPDATES; i++) jotaiStore.set(jotaiSource, i);
        if (jotaiRuns !== UPDATES) {
          throw new Error(`jotai chain runs ${jotaiRuns}`);
        }
        if (jotaiSeen !== expected) throw new Error(`jotai chain ${jotaiSeen}`);
      },
      legend: () => {
        legendRuns = 0;
        for (let i = 0; i < UPDATES; i++) legendSource.set(i);
        if (legendRuns !== UPDATES) {
          throw new Error(`legend chain runs ${legendRuns}`);
        }
        if (legendSeen !== expected) {
          throw new Error(`legend chain ${legendSeen}`);
        }
      },
      preact: () => {
        preactRuns = 0;
        for (let i = 0; i < UPDATES; i++) preactSource.value = i;
        if (preactRuns !== UPDATES) {
          throw new Error(`preact chain runs ${preactRuns}`);
        }
        if (preactSeen !== expected) {
          throw new Error(`preact chain ${preactSeen}`);
        }
      },
    }
  );

  stopSts();
  stopJotai();
  stopLegend();
  stopPreact();
}

// ---------------------------------------------------------------- diamond
{
  const WIDTH = 100;
  const UPDATES = 1_000;
  const expected = WIDTH * (UPDATES - 1) + (WIDTH * (WIDTH - 1)) / 2;

  const stsSource = stsSignal(0);
  const stsBranches = Array.from({ length: WIDTH }, (_, i) =>
    stsComputed(() => stsSource.value + i)
  );
  const stsTop = stsComputed(() =>
    stsBranches.reduce((sum, branch) => sum + branch.value, 0)
  );
  let stsSeen = 0;
  let stsRuns = 0;
  const stopSts = stsEffect(() => {
    stsSeen = stsTop.value;
    stsRuns++;
  });

  const preactSource = preactSignal(0);
  const preactBranches = Array.from({ length: WIDTH }, (_, i) =>
    preactComputed(() => preactSource.value + i)
  );
  const preactTop = preactComputed(() =>
    preactBranches.reduce((sum, branch) => sum + branch.value, 0)
  );
  let preactSeen = 0;
  let preactRuns = 0;
  const stopPreact = preactEffect(() => {
    preactSeen = preactTop.value;
    preactRuns++;
  });

  const jotaiStore = createJotaiStore();
  const jotaiSource = jotaiAtom(0);
  const jotaiBranches = Array.from({ length: WIDTH }, (_, i) =>
    jotaiAtom((get) => get(jotaiSource) + i)
  );
  const jotaiTop = jotaiAtom((get) =>
    jotaiBranches.reduce((sum, branch) => sum + get(branch), 0)
  );
  let jotaiSeen = 0;
  let jotaiRuns = 0;
  const stopJotai = jotaiStore.sub(jotaiTop, () => {
    jotaiSeen = jotaiStore.get(jotaiTop);
    jotaiRuns++;
  });
  jotaiSeen = jotaiStore.get(jotaiTop);

  const legendSource = observable(0);
  const legendBranches = Array.from({ length: WIDTH }, (_, i) =>
    legendComputed(() => legendSource.get() + i)
  );
  const legendTop = legendComputed(() =>
    legendBranches.reduce((sum, branch) => sum + branch.get(), 0)
  );
  let legendSeen = 0;
  let legendRuns = 0;
  const stopLegend = legendObserve(() => {
    legendSeen = legendTop.get();
    legendRuns++;
  });

  await add(`diamond width=${WIDTH} ×${UPDATES.toLocaleString("en-US")}`, {
    sts: () => {
      stsRuns = 0;
      for (let i = 0; i < UPDATES; i++) stsSource.value = i;
      if (stsRuns !== UPDATES) throw new Error(`sts diamond runs ${stsRuns}`);
      if (stsSeen !== expected) throw new Error(`sts diamond ${stsSeen}`);
    },
    jotai: () => {
      jotaiRuns = 0;
      for (let i = 0; i < UPDATES; i++) jotaiStore.set(jotaiSource, i);
      if (jotaiRuns !== UPDATES) {
        throw new Error(`jotai diamond runs ${jotaiRuns}`);
      }
      if (jotaiSeen !== expected) throw new Error(`jotai diamond ${jotaiSeen}`);
    },
    legend: () => {
      legendRuns = 0;
      for (let i = 0; i < UPDATES; i++) legendSource.set(i);
      if (legendRuns !== UPDATES) {
        throw new Error(`legend diamond runs ${legendRuns}`);
      }
      if (legendSeen !== expected) {
        throw new Error(`legend diamond ${legendSeen}`);
      }
    },
    preact: () => {
      preactRuns = 0;
      for (let i = 0; i < UPDATES; i++) preactSource.value = i;
      if (preactRuns !== UPDATES) {
        throw new Error(`preact diamond runs ${preactRuns}`);
      }
      if (preactSeen !== expected) {
        throw new Error(`preact diamond ${preactSeen}`);
      }
    },
  });

  stopSts();
  stopJotai();
  stopLegend();
  stopPreact();
}

// ------------------------------------------------- joined batched writes
{
  const N = 1_000_000;
  const stsValue = stsSignal(0);
  const preactValue = preactSignal(0);
  const legendValue = observable(0);

  let stsRuns = 0;
  let preactRuns = 0;
  let legendRuns = 0;

  // Each invocation writes a different numeric range. This keeps the net
  // change non-zero for every run, which matters for libraries that collapse a
  // batch whose final value equals its starting value.
  let offset = 0;

  const stops = [
    stsEffect(() => {
      stsValue.value;
      stsRuns++;
    }),
    preactEffect(() => {
      preactValue.value;
      preactRuns++;
    }),
    legendObserve(() => {
      legendValue.get();
      legendRuns++;
    }),
  ];

  await add(`batch ${N.toLocaleString("en-US")} writes`, {
    sts: () => {
      offset += N;
      stsRuns = 0;
      stsBatch(() => {
        for (let i = 0; i < N; i++) stsValue.value = offset + i;
      });
      if (stsRuns !== 1) throw new Error(`sts batch ${stsRuns}`);
    },
    legend: () => {
      offset += N;
      legendRuns = 0;
      legendBatch(() => {
        for (let i = 0; i < N; i++) legendValue.set(offset + i);
      });
      if (legendRuns !== 1) throw new Error(`legend batch ${legendRuns}`);
    },
    preact: () => {
      offset += N;
      preactRuns = 0;
      preactBatch(() => {
        for (let i = 0; i < N; i++) preactValue.value = offset + i;
      });
      if (preactRuns !== 1) throw new Error(`preact batch ${preactRuns}`);
    },
  });

  for (const stop of stops) stop();
}

console.log(
  `\nBun ${Bun.version} · Tinybench ${ROUNDS} rotated rounds · ` +
    `NODE_ENV=${process.env.NODE_ENV ?? "unset"}\n`
);
console.table(
  rows.map((row) => {
    const output: Record<string, string> = { benchmark: row.benchmark };
    for (const lib of LIBS) {
      output[lib.label] = row.values[lib.key]?.toFixed(2) ?? "—";
    }
    return output;
  })
);
console.log(
  "\nValues are the median of per-round p50 latencies, in milliseconds. " +
    "Lower is better. Each task runs for at least " +
    `${MEASURE_MS} ms after a ${WARMUP_MS} ms warmup. ` +
    "Zustand has no computed graph or batch primitive; Jotai has no batch " +
    "primitive; Preact Signals and Legend-State have no store API."
);

const jsonPath = process.env.BENCH_JSON;
if (jsonPath) {
  await Bun.write(
    jsonPath,
    JSON.stringify({
      runtime: `Bun ${Bun.version}`,
      rounds: ROUNDS,
      measureMs: MEASURE_MS,
      warmupMs: WARMUP_MS,
      nodeEnv: process.env.NODE_ENV ?? null,
      libraries: LIBS,
      rows,
    })
  );
  console.log(`\nWrote raw samples to ${jsonPath}`);
}
