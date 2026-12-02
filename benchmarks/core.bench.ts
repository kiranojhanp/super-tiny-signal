/**
 * Core benchmark: super-tiny-signal vs @preact/signals-core vs reflex-quant.
 *
 * Run with: bun run benchmarks/core.bench.ts
 */
import {
  signal as stsSignal,
  computed as stsComputed,
  effect as stsEffect,
  batch as stsBatch,
} from "../src/index.js";
import { flushEffects } from "../src/core/effect.js";
import {
  signal as preactSignal,
  computed as preactComputed,
  effect as preactEffect,
  batch as preactBatch,
} from "@preact/signals-core";
import {
  signal as reflexSignal,
  computed as reflexComputed,
  effect as reflexEffect,
  batch as reflexBatch,
  read as reflexRead,
  set as reflexSet,
  dispose as reflexDispose,
} from "reflex-quant";

interface Adapter {
  name: string;
  signal<T>(value: T): unknown;
  read<T>(source: unknown): T;
  write<T>(source: unknown, value: T): void;
  computed<T>(fn: () => T): unknown;
  effect(fn: () => void): unknown;
  dispose(handle: unknown): void;
  batch<T>(fn: () => T): void;
  settle(): void | Promise<void>;
}

const adapters: Adapter[] = [
  {
    name: "sts",
    signal: (value) => stsSignal(value),
    read: (source) => (source as { value: unknown }).value as never,
    write: (source, value) => {
      (source as { value: unknown }).value = value;
    },
    computed: (fn) => stsComputed(fn),
    effect: (fn) => stsEffect(fn),
    dispose: (handle) => (handle as () => void)(),
    batch: (fn) => {
      stsBatch(fn);
    },
    settle: () => {},
  },
  {
    name: "preact",
    signal: (value) => preactSignal(value),
    read: (source) => (source as { value: unknown }).value as never,
    write: (source, value) => {
      (source as { value: unknown }).value = value;
    },
    computed: (fn) => preactComputed(fn),
    effect: (fn) => preactEffect(fn),
    dispose: (handle) => (handle as () => void)(),
    batch: (fn) => {
      preactBatch(fn);
    },
    settle: () => {},
  },
  {
    name: "reflex",
    signal: (value) => reflexSignal(value),
    read: (source) => reflexRead(source as never) as never,
    write: (source, value) => reflexSet(source as never, value as never),
    computed: (fn) => reflexComputed(() => fn()),
    effect: (fn) => reflexEffect(fn),
    dispose: (handle) => reflexDispose(handle as never),
    batch: (fn) => {
      reflexBatch(fn);
    },
    settle: () => {},
  },
];

type Result = Record<string, number>;

async function measure(
  fn: () => void | Promise<void>,
  iterations = 3
): Promise<number> {
  await fn();
  const samples: number[] = [];
  for (let i = 0; i < iterations; i++) {
    const start = performance.now();
    await fn();
    samples.push(performance.now() - start);
  }
  samples.sort((a, b) => a - b);
  return samples[Math.floor(samples.length / 2)];
}

async function runScenario(
  name: string,
  scenario: (adapter: Adapter) => void | Promise<void>,
  iterations = 3
): Promise<Record<string, number>> {
  const result: Result = {};
  for (const adapter of adapters) {
    result[adapter.name] = await measure(() => scenario(adapter), iterations);
  }
  return result;
}

async function run() {
  const rows: Array<{ benchmark: string } & Result> = [];

  // ---------------------------------------------------------------- signal IO
  {
    const N = 1_000_000;
    rows.push({
      benchmark: `signal write+read x${N}`,
      ...(await runScenario("io", (a) => {
        const s = a.signal(0);
        let sum = 0;
        for (let i = 0; i < N; i++) {
          a.write(s, i);
          sum += a.read<number>(s);
        }
        if (sum !== ((N - 1) * N) / 2) throw new Error("bad sum");
      })),
    });
  }

  // ------------------------------------------------------- effect lifecycle
  {
    const N = 100_000;
    rows.push({
      benchmark: `create+dispose ${N} effects`,
      ...(await runScenario("effects", (a) => {
        const s = a.signal(0);
        const handles: unknown[] = new Array(N);
        for (let i = 0; i < N; i++) {
          handles[i] = a.effect(() => {
            a.read(s);
          });
        }
        for (const handle of handles) a.dispose(handle);
      })),
    });
  }

  // ------------------------------------------------ single effect propagation
  {
    const N = 10_000;
    rows.push({
      benchmark: `update+notify 1 effect x${N}`,
      ...(await runScenario("notify", async (a) => {
        const s = a.signal(0);
        let runs = 0;
        a.effect(() => {
          a.read(s);
          runs++;
        });
        for (let i = 1; i <= N; i++) {
          a.write(s, i);
          await a.settle();
        }
        if (runs !== N + 1) throw new Error(`${a.name} runs ${runs}`);
      })),
    });
  }

  // -------------------------------------------------- many effects, one signal
  {
    const E = 1_000;
    const U = 100;
    rows.push({
      benchmark: `${E} effects x${U} updates`,
      ...(await runScenario("fanout", async (a) => {
        const s = a.signal(0);
        for (let i = 0; i < E; i++) {
          a.effect(() => {
            a.read(s);
          });
        }
        for (let i = 0; i < U; i++) {
          a.write(s, i);
          await a.settle();
        }
      })),
    });
  }

  // ------------------------------------------------------------ computed chain
  for (const depth of [100, 1_000]) {
    const N = depth === 100 ? 2_000 : 200;
    rows.push({
      benchmark: `computed chain depth=${depth} x${N}`,
      ...(await runScenario(
        "chain",
        async (a) => {
          const source = a.signal(0);
          let node = a.computed(() => a.read<number>(source));
          for (let i = 0; i < depth - 1; i++) {
            const previous = node;
            node = a.computed(() => a.read<number>(previous) + 1);
          }
          let seen = 0;
          a.effect(() => {
            seen = a.read<number>(node);
          });
          for (let i = 0; i < N; i++) {
            a.write(source, i);
            await a.settle();
          }
          if (seen !== N - 1 + depth - 1) throw new Error(`${a.name} chain ${seen}`);
        },
        1
      )),
    });
  }

  // ---------------------------------------------------------------- diamond
  {
    const width = 100;
    const N = 1_000;
    rows.push({
      benchmark: `diamond width=${width} x${N}`,
      ...(await runScenario(
        "diamond",
        async (a) => {
          const source = a.signal(0);
          const branches = Array.from({ length: width }, (_, i) =>
            a.computed(() => a.read<number>(source) + i)
          );
          const top = a.computed(() =>
            branches.reduce((sum, branch) => sum + a.read<number>(branch), 0)
          );
          let seen = 0;
          a.effect(() => {
            seen = a.read<number>(top);
          });
          for (let i = 0; i < N; i++) {
            a.write(source, i);
            await a.settle();
          }
          if (seen !== width * (N - 1) + (width * (width - 1)) / 2) {
            throw new Error(`${a.name} diamond`);
          }
        },
        1
      )),
    });
  }

  // ------------------------------------------------------------- batch 10k
  {
    const N = 10_000;
    rows.push({
      benchmark: `batch ${N} writes`,
      ...(await runScenario("batch", async (a) => {
        const s = a.signal(0);
        let runs = 0;
        a.effect(() => {
          a.read(s);
          runs++;
        });
        a.batch(() => {
          for (let i = 0; i < N; i++) a.write(s, i);
        });
        await a.settle();
        if (runs !== 2) throw new Error(`${a.name} batch runs ${runs}`);
      })),
    });
  }

  console.log(`\nBun ${Bun.version}\n`);
  console.table(
    rows.map((row) => ({
      benchmark: row.benchmark,
      "sts (ms)": row.sts.toFixed(2),
      "preact (ms)": row.preact.toFixed(2),
      "reflex (ms)": row.reflex.toFixed(2),
      "sts/reflex": (row.sts / row.reflex).toFixed(2) + "x",
      "preact/reflex": (row.preact / row.reflex).toFixed(2) + "x",
    }))
  );
  console.log(
    "\nNote: this adapter benchmark includes generic dispatch in every hot loop. Use `benchmarks/native.bench.ts` for the authoritative native comparison."
  );
}

await run();
