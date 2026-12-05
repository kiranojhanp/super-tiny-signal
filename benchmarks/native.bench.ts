/**
 * State-library benchmark: super-tiny-signal vs Jotai, Zustand, Legend-State,
 * and Preact Signals.
 *
 * Each library is called directly in the hot loop. Unsupported capabilities
 * (for example, Zustand has no built-in computed chain) are reported as "—"
 * rather than replaced with a custom implementation.
 *
 * Run with: bun run benchmarks/native.bench.ts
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
import {
  observable,
  computed as legendComputed,
  observe as legendObserve,
  batch as legendBatch,
} from "@legendapp/state";
import { Bench } from "tinybench";

type Lib = "sts" | "jotai" | "zustand" | "legend" | "preact";
type Runners = Partial<Record<Lib, () => void>>;
type Row = { benchmark: string; values: Partial<Record<Lib, number>> };

const LIBS: Array<{ key: Lib; label: string }> = [
  { key: "sts", label: "super-tiny" },
  { key: "jotai", label: "jotai" },
  { key: "zustand", label: "zustand" },
  { key: "legend", label: "legend" },
  { key: "preact", label: "preact" },
];

const rows: Row[] = [];

async function add(benchmark: string, runners: Runners): Promise<void> {
  const bench = new Bench({
    name: benchmark,
    time: 1_000,
    iterations: 1,
    warmupTime: 100,
    warmupIterations: 1,
    throws: true,
    timestampProvider: "bunNanoseconds",
  });

  for (const lib of LIBS) {
    const runner = runners[lib.key];
    if (runner) bench.add(lib.label, runner);
  }

  await bench.run();

  const values: Partial<Record<Lib, number>> = {};
  for (const lib of LIBS) {
    const result = bench.getTask(lib.label)?.result;
    if (!result) continue;
    if (result.state !== "completed") {
      throw new Error(`${benchmark} / ${lib.label}: ${result.state}`);
    }
    values[lib.key] = result.latency.p50;
  }
  rows.push({ benchmark, values });
}

// ------------------------------------------------------- write + read x1M
{
  const N = 1_000_000;
  const expected = ((N - 1) * N) / 2;

  await add(`write+read x${N}`, {
    sts: () => {
      const sig = stsSignal(0);
      let sum = 0;
      for (let i = 0; i < N; i++) {
        sig.value = i;
        sum += sig.value;
      }
      if (sum !== expected) throw new Error("sts write+read");
    },
    jotai: () => {
      const store = createJotaiStore();
      const value = jotaiAtom(0);
      let sum = 0;
      for (let i = 0; i < N; i++) {
        store.set(value, i);
        sum += store.get(value);
      }
      if (sum !== expected) throw new Error("jotai write+read");
    },
    zustand: () => {
      const store = createZustandStore(() => ({ value: 0 }));
      let sum = 0;
      for (let i = 0; i < N; i++) {
        store.setState({ value: i });
        sum += store.getState().value;
      }
      if (sum !== expected) throw new Error("zustand write+read");
    },
    legend: () => {
      const value = observable(0);
      let sum = 0;
      for (let i = 0; i < N; i++) {
        value.set(i);
        sum += value.get();
      }
      if (sum !== expected) throw new Error("legend write+read");
    },
    preact: () => {
      const sig = preactSignal(0);
      let sum = 0;
      for (let i = 0; i < N; i++) {
        sig.value = i;
        sum += sig.value;
      }
      if (sum !== expected) throw new Error("preact write+read");
    },
  });
}

// ------------------------------------------------ create+dispose 50k subs
{
  const N = 50_000;

  await add(`create+dispose ${N.toLocaleString("en-US")} subscriptions`, {
    sts: () => {
      const sig = stsSignal(0);
      const handles: Array<() => void> = new Array(N);
      for (let i = 0; i < N; i++) {
        handles[i] = stsEffect(() => void sig.value);
      }
      for (const stop of handles) stop();
    },
    jotai: () => {
      const store = createJotaiStore();
      const value = jotaiAtom(0);
      const handles: Array<() => void> = new Array(N);
      for (let i = 0; i < N; i++) {
        handles[i] = store.sub(value, () => {});
      }
      for (const stop of handles) stop();
    },
    zustand: () => {
      const store = createZustandStore(() => ({ value: 0 }));
      const handles: Array<() => void> = new Array(N);
      for (let i = 0; i < N; i++) {
        handles[i] = store.subscribe(() => {});
      }
      for (const stop of handles) stop();
    },
    legend: () => {
      const value = observable(0);
      const handles: Array<() => void> = new Array(N);
      for (let i = 0; i < N; i++) {
        handles[i] = legendObserve(() => void value.get());
      }
      for (const stop of handles) stop();
    },
    preact: () => {
      const sig = preactSignal(0);
      const handles: Array<() => void> = new Array(N);
      for (let i = 0; i < N; i++) {
        handles[i] = preactEffect(() => void sig.value);
      }
      for (const stop of handles) stop();
    },
  });
}

// -------------------------------------- update+notify one subscriber x10k
{
  const N = 10_000;

  await add(`update+notify 1 subscriber x${N.toLocaleString("en-US")}`, {
    sts: () => {
      const sig = stsSignal(0);
      let runs = 0;
      const stop = stsEffect(() => {
        sig.value;
        runs++;
      });
      runs = 0;
      for (let i = 1; i <= N; i++) sig.value = i;
      stop();
      if (runs !== N) throw new Error(`sts notify ${runs}`);
    },
    jotai: () => {
      const store = createJotaiStore();
      const value = jotaiAtom(0);
      let runs = 0;
      const stop = store.sub(value, () => {
        runs++;
      });
      for (let i = 1; i <= N; i++) store.set(value, i);
      stop();
      if (runs !== N) throw new Error(`jotai notify ${runs}`);
    },
    zustand: () => {
      const store = createZustandStore(() => ({ value: 0 }));
      let runs = 0;
      const stop = store.subscribe(() => {
        runs++;
      });
      for (let i = 1; i <= N; i++) store.setState({ value: i });
      stop();
      if (runs !== N) throw new Error(`zustand notify ${runs}`);
    },
    legend: () => {
      const value = observable(0);
      let runs = 0;
      const stop = legendObserve(() => {
        value.get();
        runs++;
      });
      runs = 0;
      for (let i = 1; i <= N; i++) value.set(i);
      stop();
      if (runs !== N) throw new Error(`legend notify ${runs}`);
    },
    preact: () => {
      const sig = preactSignal(0);
      let runs = 0;
      const stop = preactEffect(() => {
        sig.value;
        runs++;
      });
      runs = 0;
      for (let i = 1; i <= N; i++) sig.value = i;
      stop();
      if (runs !== N) throw new Error(`preact notify ${runs}`);
    },
  });
}

// ---------------------------------------- 1,000 subscribers x100 updates
{
  const SUBSCRIBERS = 1_000;
  const UPDATES = 100;
  const expected = SUBSCRIBERS * UPDATES;

  await add(`${SUBSCRIBERS.toLocaleString("en-US")} subscribers x${UPDATES} updates`, {
    sts: () => {
      const sig = stsSignal(0);
      let runs = 0;
      const handles: Array<() => void> = new Array(SUBSCRIBERS);
      for (let i = 0; i < SUBSCRIBERS; i++) {
        handles[i] = stsEffect(() => {
          sig.value;
          runs++;
        });
      }
      runs = 0;
      for (let i = 1; i <= UPDATES; i++) sig.value = i;
      for (const stop of handles) stop();
      if (runs !== expected) throw new Error(`sts fanout ${runs}`);
    },
    jotai: () => {
      const store = createJotaiStore();
      const value = jotaiAtom(0);
      let runs = 0;
      const handles: Array<() => void> = new Array(SUBSCRIBERS);
      for (let i = 0; i < SUBSCRIBERS; i++) {
        handles[i] = store.sub(value, () => {
          runs++;
        });
      }
      for (let i = 1; i <= UPDATES; i++) store.set(value, i);
      for (const stop of handles) stop();
      if (runs !== expected) throw new Error(`jotai fanout ${runs}`);
    },
    zustand: () => {
      const store = createZustandStore(() => ({ value: 0 }));
      let runs = 0;
      const handles: Array<() => void> = new Array(SUBSCRIBERS);
      for (let i = 0; i < SUBSCRIBERS; i++) {
        handles[i] = store.subscribe(() => {
          runs++;
        });
      }
      for (let i = 1; i <= UPDATES; i++) store.setState({ value: i });
      for (const stop of handles) stop();
      if (runs !== expected) throw new Error(`zustand fanout ${runs}`);
    },
    legend: () => {
      const value = observable(0);
      let runs = 0;
      const handles: Array<() => void> = new Array(SUBSCRIBERS);
      for (let i = 0; i < SUBSCRIBERS; i++) {
        handles[i] = legendObserve(() => {
          value.get();
          runs++;
        });
      }
      runs = 0;
      for (let i = 1; i <= UPDATES; i++) value.set(i);
      for (const stop of handles) stop();
      if (runs !== expected) throw new Error(`legend fanout ${runs}`);
    },
    preact: () => {
      const sig = preactSignal(0);
      let runs = 0;
      const handles: Array<() => void> = new Array(SUBSCRIBERS);
      for (let i = 0; i < SUBSCRIBERS; i++) {
        handles[i] = preactEffect(() => {
          sig.value;
          runs++;
        });
      }
      runs = 0;
      for (let i = 1; i <= UPDATES; i++) sig.value = i;
      for (const stop of handles) stop();
      if (runs !== expected) throw new Error(`preact fanout ${runs}`);
    },
  });
}

// ------------------------------ 1,000 signal.subscribe listeners x100 updates
{
  const SUBSCRIBERS = 1_000;
  const UPDATES = 100;
  const expected = SUBSCRIBERS * UPDATES;

  await add(
    `${SUBSCRIBERS.toLocaleString("en-US")} signal.subscribe x${UPDATES} updates`,
    {
      sts: () => {
        const sig = stsSignal(0);
        let runs = 0;
        const handles: Array<() => void> = new Array(SUBSCRIBERS);
        for (let i = 0; i < SUBSCRIBERS; i++) {
          handles[i] = sig.subscribe(() => {
            runs++;
          });
        }
        runs = 0;
        for (let i = 1; i <= UPDATES; i++) sig.value = i;
        for (const stop of handles) stop();
        if (runs !== expected) throw new Error(`sts subscribe fanout ${runs}`);
      },
      zustand: () => {
        const store = createZustandStore(() => ({ value: 0 }));
        let runs = 0;
        const handles: Array<() => void> = new Array(SUBSCRIBERS);
        for (let i = 0; i < SUBSCRIBERS; i++) {
          handles[i] = store.subscribe(() => {
            runs++;
          });
        }
        for (let i = 1; i <= UPDATES; i++) store.setState({ value: i });
        for (const stop of handles) stop();
        if (runs !== expected) throw new Error(`zustand fanout ${runs}`);
      },
    }
  );
}

// --------------------------------------- store.setState partial x100,000
{
  const N = 100_000;

  await add(`store.setState partial x${N.toLocaleString("en-US")}`, {
    sts: () => {
      const store = stsCreateStore(() => ({ a: 0, b: 0, c: 0 }));
      for (let i = 0; i < N; i++) store.setState({ a: i });
      if (store.a.value !== N - 1) throw new Error("sts store setState");
    },
    zustand: () => {
      const store = createZustandStore(() => ({ a: 0, b: 0, c: 0 }));
      for (let i = 0; i < N; i++) store.setState({ a: i });
      if (store.getState().a !== N - 1) throw new Error("zustand store setState");
    },
  });
}

// --------------------------------------------- store.getState x1,000,000
{
  const N = 1_000_000;

  await add(`store.getState x${N.toLocaleString("en-US")}`, {
    sts: () => {
      const store = stsCreateStore(() => ({ a: 1, b: 2, c: 3 }));
      let sum = 0;
      for (let i = 0; i < N; i++) sum += store.getState().a;
      if (sum !== N) throw new Error("sts store getState");
    },
    zustand: () => {
      const store = createZustandStore(() => ({ a: 1, b: 2, c: 3 }));
      let sum = 0;
      for (let i = 0; i < N; i++) sum += store.getState().a;
      if (sum !== N) throw new Error("zustand store getState");
    },
  });
}

// --------------------------------------- selector notification x100,000
{
  const N = 100_000;

  await add(`selector notification x${N.toLocaleString("en-US")}`, {
    sts: () => {
      const store = stsCreateStore(() => ({ a: 0, b: 0 }));
      let calls = 0;
      const stop = store.subscribe(
        (state) => state.a,
        () => {
          calls++;
        }
      );
      for (let i = 1; i <= N; i++) {
        store.setState({ a: i });
        stsFlushEffects();
      }
      stop();
      if (calls !== N) throw new Error(`sts selector ${calls}`);
    },
    zustand: () => {
      const store = createZustandStore(() => ({ a: 0, b: 0 }));
      let calls = 0;
      let current = store.getState().a;
      const stop = store.subscribe((state) => {
        if (state.a !== current) {
          current = state.a;
          calls++;
        }
      });
      for (let i = 1; i <= N; i++) store.setState({ a: i });
      stop();
      if (calls !== N) throw new Error(`zustand selector ${calls}`);
    },
  });
}

// -------------------------------- 1,000 plain subscribers x100 updates
{
  const SUBSCRIBERS = 1_000;
  const UPDATES = 100;
  const expected = SUBSCRIBERS * UPDATES;

  await add(
    `store ${SUBSCRIBERS.toLocaleString("en-US")} subscribers x${UPDATES} updates`,
    {
      sts: () => {
        const store = stsCreateStore(() => ({ value: 0 }));
        let runs = 0;
        const handles: Array<() => void> = new Array(SUBSCRIBERS);
        for (let i = 0; i < SUBSCRIBERS; i++) {
          handles[i] = store.subscribe(() => {
            runs++;
          });
        }
        for (let i = 1; i <= UPDATES; i++) {
          store.setState({ value: i });
          stsFlushEffects();
        }
        for (const stop of handles) stop();
        if (runs !== expected) throw new Error(`sts store fanout ${runs}`);
      },
      zustand: () => {
        const store = createZustandStore(() => ({ value: 0 }));
        let runs = 0;
        const handles: Array<() => void> = new Array(SUBSCRIBERS);
        for (let i = 0; i < SUBSCRIBERS; i++) {
          handles[i] = store.subscribe(() => {
            runs++;
          });
        }
        for (let i = 1; i <= UPDATES; i++) store.setState({ value: i });
        for (const stop of handles) stop();
        if (runs !== expected) throw new Error(`zustand store fanout ${runs}`);
      },
    }
  );
}

// ------------------------------------------------------ computed chains
for (const depth of [100, 1_000]) {
  const UPDATES = depth === 100 ? 2_000 : 200;
  const expected = UPDATES - 1 + depth - 1;

  await add(`computed chain depth=${depth.toLocaleString("en-US")} x${UPDATES.toLocaleString("en-US")}`, {
    sts: () => {
      const source = stsSignal(0);
      let node = stsComputed(() => source.value);
      for (let i = 0; i < depth - 1; i++) {
        const previous = node;
        node = stsComputed(() => previous.value + 1);
      }
      let seen = 0;
      const stop = stsEffect(() => {
        seen = node.value;
      });
      for (let i = 0; i < UPDATES; i++) source.value = i;
      stop();
      if (seen !== expected) throw new Error(`sts chain ${seen}`);
    },
    jotai: () => {
      const store = createJotaiStore();
      const source = jotaiAtom(0);
      let node = jotaiAtom((get) => get(source));
      for (let i = 0; i < depth - 1; i++) {
        const previous = node;
        node = jotaiAtom((get) => get(previous) + 1);
      }
      let seen = 0;
      const stop = store.sub(node, () => {
        seen = store.get(node);
      });
      seen = store.get(node);
      for (let i = 0; i < UPDATES; i++) store.set(source, i);
      stop();
      if (seen !== expected) throw new Error(`jotai chain ${seen}`);
    },
    legend: () => {
      const source = observable(0);
      let node = legendComputed(() => source.get());
      for (let i = 0; i < depth - 1; i++) {
        const previous = node;
        node = legendComputed(() => previous.get() + 1);
      }
      let seen = 0;
      const stop = legendObserve(() => {
        seen = node.get();
      });
      for (let i = 0; i < UPDATES; i++) source.set(i);
      stop();
      if (seen !== expected) throw new Error(`legend chain ${seen}`);
    },
    preact: () => {
      const source = preactSignal(0);
      let node = preactComputed(() => source.value);
      for (let i = 0; i < depth - 1; i++) {
        const previous = node;
        node = preactComputed(() => previous.value + 1);
      }
      let seen = 0;
      const stop = preactEffect(() => {
        seen = node.value;
      });
      for (let i = 0; i < UPDATES; i++) source.value = i;
      stop();
      if (seen !== expected) throw new Error(`preact chain ${seen}`);
    },
  });
}

// ---------------------------------------------------------------- diamond
{
  const WIDTH = 100;
  const UPDATES = 1_000;
  const expected = WIDTH * (UPDATES - 1) + (WIDTH * (WIDTH - 1)) / 2;

  await add(`diamond width=${WIDTH} x${UPDATES.toLocaleString("en-US")}`, {
    sts: () => {
      const source = stsSignal(0);
      const branches = Array.from({ length: WIDTH }, (_, i) =>
        stsComputed(() => source.value + i)
      );
      const top = stsComputed(() =>
        branches.reduce((sum, branch) => sum + branch.value, 0)
      );
      let seen = 0;
      const stop = stsEffect(() => {
        seen = top.value;
      });
      for (let i = 0; i < UPDATES; i++) source.value = i;
      stop();
      if (seen !== expected) throw new Error(`sts diamond ${seen}`);
    },
    jotai: () => {
      const store = createJotaiStore();
      const source = jotaiAtom(0);
      const branches = Array.from({ length: WIDTH }, (_, i) =>
        jotaiAtom((get) => get(source) + i)
      );
      const top = jotaiAtom((get) =>
        branches.reduce((sum, branch) => sum + get(branch), 0)
      );
      let seen = 0;
      const stop = store.sub(top, () => {
        seen = store.get(top);
      });
      seen = store.get(top);
      for (let i = 0; i < UPDATES; i++) store.set(source, i);
      stop();
      if (seen !== expected) throw new Error(`jotai diamond ${seen}`);
    },
    legend: () => {
      const source = observable(0);
      const branches = Array.from({ length: WIDTH }, (_, i) =>
        legendComputed(() => source.get() + i)
      );
      const top = legendComputed(() =>
        branches.reduce((sum, branch) => sum + branch.get(), 0)
      );
      let seen = 0;
      const stop = legendObserve(() => {
        seen = top.get();
      });
      for (let i = 0; i < UPDATES; i++) source.set(i);
      stop();
      if (seen !== expected) throw new Error(`legend diamond ${seen}`);
    },
    preact: () => {
      const source = preactSignal(0);
      const branches = Array.from({ length: WIDTH }, (_, i) =>
        preactComputed(() => source.value + i)
      );
      const top = preactComputed(() =>
        branches.reduce((sum, branch) => sum + branch.value, 0)
      );
      let seen = 0;
      const stop = preactEffect(() => {
        seen = top.value;
      });
      for (let i = 0; i < UPDATES; i++) source.value = i;
      stop();
      if (seen !== expected) throw new Error(`preact diamond ${seen}`);
    },
  });
}

// --------------------------------------------------------- batched writes
{
  const N = 1_000_000;

  await add(`batch ${N.toLocaleString("en-US")} writes`, {
    sts: () => {
      const sig = stsSignal(0);
      let runs = 0;
      const stop = stsEffect(() => {
        sig.value;
        runs++;
      });
      runs = 0;
      stsBatch(() => {
        for (let i = 0; i < N; i++) sig.value = i;
      });
      stop();
      if (runs !== 1) throw new Error(`sts batch ${runs}`);
    },
    legend: () => {
      const value = observable(0);
      let runs = 0;
      const stop = legendObserve(() => {
        value.get();
        runs++;
      });
      runs = 0;
      legendBatch(() => {
        for (let i = 0; i < N; i++) value.set(i);
      });
      stop();
      if (runs !== 1) throw new Error(`legend batch ${runs}`);
    },
    preact: () => {
      const sig = preactSignal(0);
      let runs = 0;
      const stop = preactEffect(() => {
        sig.value;
        runs++;
      });
      runs = 0;
      preactBatch(() => {
        for (let i = 0; i < N; i++) sig.value = i;
      });
      stop();
      if (runs !== 1) throw new Error(`preact batch ${runs}`);
    },
  });
}

console.log(`\nBun ${Bun.version} · Tinybench\n`);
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
  "\nValues are p50 latency in milliseconds; lower is better. " +
    "Each task runs for at least 1 second after a 100 ms warmup. " +
    "Jotai and Zustand are store libraries, so computed/batch rows are not applicable."
);
