/**
 * React selector fanout benchmark.
 *
 * Mounts 1,000 components, then applies 100 round-robin field updates. The
 * mount is outside the timer; the reported number is the median update-phase
 * time across interleaved runs. Each variant also reports how many React
 * renders the update phase produced, so a faster result cannot come from
 * skipping work.
 *
 * Run with: bun run bench:react
 * (scripts/bench-react.mjs sets NODE_ENV=development so act() is available)
 */
import "../tests/react/setup-dom.js";

import { act, type ReactNode, useCallback, useSyncExternalStore } from "react";
import { cleanup, render } from "@testing-library/react";
import { createStore as createStsStore, type Signal } from "../src/index.js";
import {
  useSignalValue,
  useStoreSelector,
} from "../src/react/index.js";
import { createStore as createZustandStore } from "zustand/vanilla";
import { useStore as useZustandStore } from "zustand";
import { observable } from "@legendapp/state";
import { useSelector as useLegendSelector } from "@legendapp/state/react";
import { atom as jotaiAtom, createStore as createJotaiStore } from "jotai/vanilla";
import { Provider as JotaiProvider, useAtomValue } from "jotai";

const COMPONENTS = 1_000;
const UPDATES = 100;
const RUNS = 15;

type State = Record<string, number>;

type RunResult = {
  elapsed: number;
  renders: number;
  mountRenders: number;
};

function createState(): State {
  return Object.fromEntries(
    Array.from({ length: COMPONENTS }, (_, i) => [`k${i}`, 0])
  );
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[middle - 1] + sorted[middle]) / 2
    : sorted[middle];
}

async function timeUpdatePhase(
  mount: (onRender: () => void) => ReactNode,
  update: (index: number) => void
): Promise<RunResult> {
  let renders = 0;
  const onRender = () => void renders++;

  render(mount(onRender));
  const mountRenders = renders;

  // Measure only the update phase. Mount cost is identical in structure across
  // variants but would otherwise dilute the selector-fanout difference.
  renders = 0;
  const start = performance.now();
  for (let i = 0; i < UPDATES; i++) {
    await act(async () => {
      update(i);
    });
  }
  const elapsed = performance.now() - start;
  cleanup();

  return { elapsed, renders, mountRenders };
}

async function measureAll(
  runners: Record<string, () => Promise<RunResult>>
): Promise<
  Record<
    string,
    {
      time: number;
      min: number;
      max: number;
      renders: number;
      samples: number[];
    }
  >
> {
  const samples = Object.fromEntries(
    Object.keys(runners).map((name) => [
      name,
      { times: [] as number[], renders: new Set<number>() },
    ])
  ) as Record<string, { times: number[]; renders: Set<number> }>;

  // One discarded pass warms every variant before the interleaved samples
  // begin, so the first variant does not pay for cold JIT compilation.
  for (const run of Object.values(runners)) {
    await run();
  }

  // Interleave variants so JIT warmup and machine drift do not favor whichever
  // happens to run first.
  for (let i = 0; i < RUNS; i++) {
    for (const [name, run] of Object.entries(runners)) {
      const result = await run();
      const sample = samples[name];

      if (result.mountRenders < COMPONENTS) {
        throw new Error(
          `${name}: mounted ${result.mountRenders} rows, expected ${COMPONENTS}`
        );
      }
      if (result.renders < UPDATES) {
        throw new Error(
          `${name}: ${result.renders} update renders, expected at least ${UPDATES}`
        );
      }

      sample.times.push(result.elapsed);
      sample.renders.add(result.renders);
    }
  }

  return Object.fromEntries(
    Object.entries(samples).map(([name, sample]) => {
      if (sample.renders.size !== 1) {
        throw new Error(
          `${name}: render count varied across runs: ${[
            ...sample.renders,
          ].join(", ")}`
        );
      }
      return [
        name,
        {
          time: median(sample.times),
          min: Math.min(...sample.times),
          max: Math.max(...sample.times),
          renders: [...sample.renders][0],
          samples: [...sample.times],
        },
      ];
    })
  );
}

async function runSts(): Promise<RunResult> {
  const store = createStsStore(() => createState());

  return timeUpdatePhase(
    (onRender) => {
      function Row({ index }: { index: number }) {
        onRender();
        const value = useStoreSelector(
          (state: State) => state[`k${index}`],
          store
        );
        return <span>{value}</span>;
      }

      return (
        <div>
          {Array.from({ length: COMPONENTS }, (_, i) => (
            <Row key={i} index={i} />
          ))}
        </div>
      );
    },
    (i) => store.setState({ [`k${i}`]: i + 1 })
  );
}

async function runStsSignalField(): Promise<RunResult> {
  const store = createStsStore(() => createState());

  return timeUpdatePhase(
    (onRender) => {
      function Row({ index }: { index: number }) {
        onRender();
        const value = useSignalValue(
          store[`k${index}`] as unknown as Signal<number>
        );
        return <span>{value}</span>;
      }

      return (
        <div>
          {Array.from({ length: COMPONENTS }, (_, i) => (
            <Row key={i} index={i} />
          ))}
        </div>
      );
    },
    (i) => store.setState({ [`k${i}`]: i + 1 })
  );
}

async function runStsSignalFieldDirect(): Promise<RunResult> {
  const store = createStsStore(() => createState());

  return timeUpdatePhase(
    (onRender) => {
      function Row({ index }: { index: number }) {
        onRender();
        const value = useSignalValue(
          store[`k${index}`] as unknown as Signal<number>
        );
        return <span>{value}</span>;
      }

      return (
        <div>
          {Array.from({ length: COMPONENTS }, (_, i) => (
            <Row key={i} index={i} />
          ))}
        </div>
      );
    },
    (i) => {
      // Control: write the field signal directly instead of going through the
      // store's setState path. This isolates store write bookkeeping from the
      // field-subscription render cost.
      (store[`k${i}`] as unknown as Signal<number>).value = i + 1;
    }
  );
}

async function runStsSimple(): Promise<RunResult> {
  const store = createStsStore(() => createState());

  return timeUpdatePhase(
    (onRender) => {
      function Row({ index }: { index: number }) {
        onRender();
        const subscribe = useCallback(
          (onStoreChange: () => void) =>
            store.subscribe(() => onStoreChange()),
          [store]
        );
        const getSnapshot = useCallback(
          () => store.getState()[`k${index}`],
          [store, index]
        );
        return (
          <span>
            {useSyncExternalStore(subscribe, getSnapshot, getSnapshot)}
          </span>
        );
      }

      return (
        <div>
          {Array.from({ length: COMPONENTS }, (_, i) => (
            <Row key={i} index={i} />
          ))}
        </div>
      );
    },
    (i) => store.setState({ [`k${i}`]: i + 1 })
  );
}

async function runStsHookOnZustand(): Promise<RunResult> {
  const store = createZustandStore<State>(() => createState());

  return timeUpdatePhase(
    (onRender) => {
      function Row({ index }: { index: number }) {
        onRender();
        const value = useStoreSelector(
          (state: State) => state[`k${index}`],
          store as never
        );
        return <span>{value}</span>;
      }

      return (
        <div>
          {Array.from({ length: COMPONENTS }, (_, i) => (
            <Row key={i} index={i} />
          ))}
        </div>
      );
    },
    (i) => store.setState({ [`k${i}`]: i + 1 })
  );
}

async function runZustandOnSts(): Promise<RunResult> {
  const store = createStsStore(() => createState());

  return timeUpdatePhase(
    (onRender) => {
      function Row({ index }: { index: number }) {
        onRender();
        const value = useZustandStore(store as never, (state) => {
          return (state as State)[`k${index}`];
        });
        return <span>{value}</span>;
      }

      return (
        <div>
          {Array.from({ length: COMPONENTS }, (_, i) => (
            <Row key={i} index={i} />
          ))}
        </div>
      );
    },
    (i) => store.setState({ [`k${i}`]: i + 1 })
  );
}

async function runZustand(): Promise<RunResult> {
  const store = createZustandStore<State>(() => createState());

  return timeUpdatePhase(
    (onRender) => {
      function Row({ index }: { index: number }) {
        onRender();
        const value = useZustandStore(store, (state) => state[`k${index}`]);
        return <span>{value}</span>;
      }

      return (
        <div>
          {Array.from({ length: COMPONENTS }, (_, i) => (
            <Row key={i} index={i} />
          ))}
        </div>
      );
    },
    (i) => store.setState({ [`k${i}`]: i + 1 })
  );
}

async function runLegend(): Promise<RunResult> {
  const state = observable(createState());

  return timeUpdatePhase(
    (onRender) => {
      function Row({ index }: { index: number }) {
        onRender();
        const value = useLegendSelector(() => state[`k${index}`].get());
        return <span>{value}</span>;
      }

      return (
        <div>
          {Array.from({ length: COMPONENTS }, (_, i) => (
            <Row key={i} index={i} />
          ))}
        </div>
      );
    },
    (i) => state[`k${i}`].set(i + 1)
  );
}

async function runJotai(): Promise<RunResult> {
  const store = createJotaiStore();
  const atoms = Array.from({ length: COMPONENTS }, () => jotaiAtom(0));

  return timeUpdatePhase(
    (onRender) => {
      function Row({ index }: { index: number }) {
        onRender();
        const value = useAtomValue(atoms[index]);
        return <span>{value}</span>;
      }

      return (
        <JotaiProvider store={store}>
          <div>
            {Array.from({ length: COMPONENTS }, (_, i) => (
              <Row key={i} index={i} />
            ))}
          </div>
        </JotaiProvider>
      );
    },
    (i) => store.set(atoms[i], i + 1)
  );
}

const results = await measureAll({
  "super-tiny useStoreSelector": runSts,
  "super-tiny useSignalValue(store.field)": runStsSignalField,
  "Zustand useStore": runZustand,
  "Legend-State useSelector": runLegend,
  "Jotai useAtomValue": runJotai,
  "control: super-tiny useSyncExternalStore": runStsSimple,
  "control: super-tiny hook on Zustand store": runStsHookOnZustand,
  "control: Zustand hook on super-tiny store": runZustandOnSts,
  "control: super-tiny field signal, direct write": runStsSignalFieldDirect,
});

console.log(
  `\nReact ${COMPONENTS.toLocaleString("en-US")} components ×${UPDATES} updates · ` +
    `mount excluded · interleaved median of ${RUNS} runs (Bun ${Bun.version})\n`
);
console.table(
  Object.entries(results).map(([library, result]) => ({
    library,
    "update phase (ms)": result.time.toFixed(2),
    "run range (ms)": `${result.min.toFixed(2)}–${result.max.toFixed(2)}`,
    "update renders": result.renders,
  }))
);

const jsonPath = process.env.BENCH_JSON;
if (jsonPath) {
  await Bun.write(
    jsonPath,
    JSON.stringify({
      runtime: `Bun ${Bun.version}`,
      components: COMPONENTS,
      updates: UPDATES,
      runs: RUNS,
      results,
    })
  );
  console.log(`\nWrote raw samples to ${jsonPath}`);
}
