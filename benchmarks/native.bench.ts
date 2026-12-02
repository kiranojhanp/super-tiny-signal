/**
 * Native core benchmark: super-tiny-signal vs @preact/signals-core vs reflex-quant.
 *
 * Each runtime is called directly (no adapter dispatch in the hot loop).
 * Run with: bun run benchmarks/native.bench.ts
 */
import {
  signal as stsSignal,
  computed as stsComputed,
  effect as stsEffect,
  batch as stsBatch,
} from "../src/index.js";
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

type Row = {
  benchmark: string;
  sts: number;
  preact: number;
  reflex: number;
};

const rows: Row[] = [];
const SAMPLES = 7;

function measure(fn: () => void, warmups = 5): number {
  for (let i = 0; i < warmups; i++) fn();
  const samples: number[] = [];
  for (let i = 0; i < SAMPLES; i++) {
    const start = performance.now();
    fn();
    samples.push(performance.now() - start);
  }
  samples.sort((a, b) => a - b);
  return samples[Math.floor(samples.length / 2)];
}

function row(name: string, sts: number, preact: number, reflex: number) {
  rows.push({ benchmark: name, sts, preact, reflex });
}

// ---------------------------------------------------------------- signal IO
{
  const N = 1_000_000;
  const sts = measure(() => {
    const sig = stsSignal(0);
    let sum = 0;
    for (let i = 0; i < N; i++) {
      sig.value = i;
      sum += sig.value;
    }
    if (sum !== ((N - 1) * N) / 2) throw new Error("sts sum");
  });
  const preact = measure(() => {
    const sig = preactSignal(0);
    let sum = 0;
    for (let i = 0; i < N; i++) {
      sig.value = i;
      sum += sig.value;
    }
    if (sum !== ((N - 1) * N) / 2) throw new Error("preact sum");
  });
  const reflex = measure(() => {
    const sig = reflexSignal(0);
    let sum = 0;
    for (let i = 0; i < N; i++) {
      reflexSet(sig, i);
      sum += reflexRead<number>(sig);
    }
    if (sum !== ((N - 1) * N) / 2) throw new Error("reflex sum");
  });
  row(`signal write+read x${N}`, sts, preact, reflex);
}

// ------------------------------------------------------- effect lifecycle
{
  const N = 100_000;
  const sts = measure(() => {
    const sig = stsSignal(0);
    const handles: Array<() => void> = new Array(N);
    for (let i = 0; i < N; i++) {
      handles[i] = stsEffect(() => {
        sig.value;
      });
    }
    for (const dispose of handles) dispose();
  });
  const preact = measure(() => {
    const sig = preactSignal(0);
    const handles: Array<() => void> = new Array(N);
    for (let i = 0; i < N; i++) {
      handles[i] = preactEffect(() => {
        sig.value;
      });
    }
    for (const dispose of handles) dispose();
  });
  const reflex = measure(() => {
    const sig = reflexSignal(0);
    const handles: unknown[] = new Array(N);
    for (let i = 0; i < N; i++) {
      handles[i] = reflexEffect(() => {
        reflexRead(sig);
      });
    }
    for (const handle of handles) reflexDispose(handle as never);
  });
  row(`create+dispose ${N} effects`, sts, preact, reflex);
}

// ------------------------------------------------ single effect propagation
{
  const N = 10_000;
  const sts = measure(() => {
    const sig = stsSignal(0);
    let runs = 0;
    stsEffect(() => {
      sig.value;
      runs++;
    });
    for (let i = 1; i <= N; i++) sig.value = i;
    if (runs !== N + 1) throw new Error(`sts runs ${runs}`);
  });
  const preact = measure(() => {
    const sig = preactSignal(0);
    let runs = 0;
    preactEffect(() => {
      sig.value;
      runs++;
    });
    for (let i = 1; i <= N; i++) sig.value = i;
    if (runs !== N + 1) throw new Error(`preact runs ${runs}`);
  });
  const reflex = measure(() => {
    const sig = reflexSignal(0);
    let runs = 0;
    reflexEffect(() => {
      reflexRead(sig);
      runs++;
    });
    for (let i = 1; i <= N; i++) reflexSet(sig, i);
    if (runs !== N + 1) throw new Error(`reflex runs ${runs}`);
  });
  row(`update+notify 1 effect x${N}`, sts, preact, reflex);
}

// -------------------------------------------------- many effects, one signal
{
  const E = 1_000;
  const U = 100;
  const sts = measure(() => {
    const sig = stsSignal(0);
    for (let i = 0; i < E; i++) stsEffect(() => void sig.value);
    for (let i = 0; i < U; i++) sig.value = i;
  });
  const preact = measure(() => {
    const sig = preactSignal(0);
    for (let i = 0; i < E; i++) preactEffect(() => void sig.value);
    for (let i = 0; i < U; i++) sig.value = i;
  });
  const reflex = measure(() => {
    const sig = reflexSignal(0);
    for (let i = 0; i < E; i++)
      reflexEffect(() => {
        reflexRead(sig);
      });
    for (let i = 0; i < U; i++) reflexSet(sig, i);
  });
  row(`${E} effects x${U} updates`, sts, preact, reflex);
}

// ------------------------------------------------------------ computed chain
for (const depth of [100, 1_000]) {
  const N = depth === 100 ? 2_000 : 200;
  const sts = measure(() => {
    const source = stsSignal(0);
    let node = stsComputed(() => source.value);
    for (let i = 0; i < depth - 1; i++) {
      const previous = node;
      node = stsComputed(() => previous.value + 1);
    }
    let seen = 0;
    stsEffect(() => {
      seen = node.value;
    });
    for (let i = 0; i < N; i++) source.value = i;
    if (seen !== N - 1 + depth - 1) throw new Error(`sts chain ${seen}`);
  }, 1);
  const preact = measure(() => {
    const source = preactSignal(0);
    let node = preactComputed(() => source.value);
    for (let i = 0; i < depth - 1; i++) {
      const previous = node;
      node = preactComputed(() => previous.value + 1);
    }
    let seen = 0;
    preactEffect(() => {
      seen = node.value;
    });
    for (let i = 0; i < N; i++) source.value = i;
    if (seen !== N - 1 + depth - 1) throw new Error(`preact chain ${seen}`);
  }, 1);
  const reflex = measure(() => {
    const source = reflexSignal(0);
    let node = reflexComputed(() => reflexRead(source));
    for (let i = 0; i < depth - 1; i++) {
      const previous = node;
      node = reflexComputed(() => reflexRead<number>(previous) + 1);
    }
    let seen = 0;
    reflexEffect(() => {
      seen = reflexRead<number>(node);
    });
    for (let i = 0; i < N; i++) reflexSet(source, i);
    if (seen !== N - 1 + depth - 1) throw new Error(`reflex chain ${seen}`);
  }, 1);
  row(`computed chain depth=${depth} x${N}`, sts, preact, reflex);
}

// ---------------------------------------------------------------- diamond
{
  const width = 100;
  const N = 1_000;
  const sts = measure(() => {
    const source = stsSignal(0);
    const branches = Array.from({ length: width }, (_, i) =>
      stsComputed(() => source.value + i)
    );
    const top = stsComputed(() =>
      branches.reduce((sum, branch) => sum + branch.value, 0)
    );
    let seen = 0;
    stsEffect(() => {
      seen = top.value;
    });
    for (let i = 0; i < N; i++) source.value = i;
    if (seen !== width * (N - 1) + (width * (width - 1)) / 2) {
      throw new Error("sts diamond");
    }
  }, 1);
  const preact = measure(() => {
    const source = preactSignal(0);
    const branches = Array.from({ length: width }, (_, i) =>
      preactComputed(() => source.value + i)
    );
    const top = preactComputed(() =>
      branches.reduce((sum, branch) => sum + branch.value, 0)
    );
    let seen = 0;
    preactEffect(() => {
      seen = top.value;
    });
    for (let i = 0; i < N; i++) source.value = i;
    if (seen !== width * (N - 1) + (width * (width - 1)) / 2) {
      throw new Error("preact diamond");
    }
  }, 1);
  const reflex = measure(() => {
    const source = reflexSignal(0);
    const branches = Array.from({ length: width }, (_, i) =>
      reflexComputed(() => reflexRead<number>(source) + i)
    );
    const top = reflexComputed(() =>
      branches.reduce((sum, branch) => sum + reflexRead<number>(branch), 0)
    );
    let seen = 0;
    reflexEffect(() => {
      seen = reflexRead<number>(top);
    });
    for (let i = 0; i < N; i++) reflexSet(source, i);
    if (seen !== width * (N - 1) + (width * (width - 1)) / 2) {
      throw new Error("reflex diamond");
    }
  }, 1);
  row(`diamond width=${width} x${N}`, sts, preact, reflex);
}

// ------------------------------------------------------------- batch 10k
{
  const N = 10_000;
  const sts = measure(() => {
    const sig = stsSignal(0);
    let runs = 0;
    stsEffect(() => {
      sig.value;
      runs++;
    });
    stsBatch(() => {
      for (let i = 0; i < N; i++) sig.value = i;
    });
    if (runs !== 2) throw new Error(`sts batch ${runs}`);
  });
  const preact = measure(() => {
    const sig = preactSignal(0);
    let runs = 0;
    preactEffect(() => {
      sig.value;
      runs++;
    });
    preactBatch(() => {
      for (let i = 0; i < N; i++) sig.value = i;
    });
    if (runs !== 2) throw new Error(`preact batch ${runs}`);
  });
  const reflex = measure(() => {
    const sig = reflexSignal(0);
    let runs = 0;
    reflexEffect(() => {
      reflexRead(sig);
      runs++;
    });
    reflexBatch(() => {
      for (let i = 0; i < N; i++) reflexSet(sig, i);
    });
    if (runs !== 2) throw new Error(`reflex batch ${runs}`);
  });
  row(`batch ${N} writes`, sts, preact, reflex);
}

console.log(`\nBun ${Bun.version}\n`);
console.table(
  rows.map((r) => ({
    benchmark: r.benchmark,
    "sts (ms)": r.sts.toFixed(2),
    "preact (ms)": r.preact.toFixed(2),
    "reflex (ms)": r.reflex.toFixed(2),
    "sts/preact": (r.sts / r.preact).toFixed(2) + "x",
    "sts/reflex": (r.sts / r.reflex).toFixed(2) + "x",
  }))
);
