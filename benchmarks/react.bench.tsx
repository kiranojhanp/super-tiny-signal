/**
 * React hook fanout benchmark: 1,000 `useStoreSelector` components with 100
 * round-robin updates, compared with Zustand's React `useStore`.
 *
 * Run with: bun run benchmarks/react.bench.tsx
 */
import "../tests/react/setup-dom.js";

import { act } from "react";
import { cleanup, render } from "@testing-library/react";
import { createStore as createStsStore } from "../src/index.js";
import { useStoreSelector } from "../src/react/index.js";
import { createStore as createZustandStore } from "zustand/vanilla";
import { useStore as useZustandStore } from "zustand";

const COMPONENTS = 1_000;
const UPDATES = 100;
const RUNS = 5;

type State = Record<string, number>;

function createState(): State {
  return Object.fromEntries(
    Array.from({ length: COMPONENTS }, (_, i) => [`k${i}`, 0])
  );
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

async function measure(run: () => Promise<number>): Promise<number> {
  const times: number[] = [];
  for (let i = 0; i < RUNS; i++) times.push(await run());
  return median(times);
}

async function runSts(): Promise<number> {
  const store = createStsStore(() => createState());
  let renders = 0;

  function Row({ index }: { index: number }) {
    renders++;
    const value = useStoreSelector(
      (state: State) => state[`k${index}`],
      store
    );
    return <span>{value}</span>;
  }

  function App() {
    return (
      <div>
        {Array.from({ length: COMPONENTS }, (_, i) => (
          <Row key={i} index={i} />
        ))}
      </div>
    );
  }

  const start = performance.now();
  render(<App />);
  for (let i = 0; i < UPDATES; i++) {
    await act(async () => {
      store.setState({ [`k${i}`]: i + 1 });
    });
  }
  const elapsed = performance.now() - start;
  cleanup();

  if (renders < COMPONENTS + UPDATES) {
    throw new Error(`sts rendered ${renders} times`);
  }
  return elapsed;
}

async function runZustand(): Promise<number> {
  const store = createZustandStore<State>(() => createState());
  let renders = 0;

  function Row({ index }: { index: number }) {
    renders++;
    const value = useZustandStore(store, (state) => state[`k${index}`]);
    return <span>{value}</span>;
  }

  function App() {
    return (
      <div>
        {Array.from({ length: COMPONENTS }, (_, i) => (
          <Row key={i} index={i} />
        ))}
      </div>
    );
  }

  const start = performance.now();
  render(<App />);
  for (let i = 0; i < UPDATES; i++) {
    await act(async () => {
      store.setState({ [`k${i}`]: i + 1 });
    });
  }
  const elapsed = performance.now() - start;
  cleanup();

  if (renders < COMPONENTS + UPDATES) {
    throw new Error(`zustand rendered ${renders} times`);
  }
  return elapsed;
}

const sts = await measure(runSts);
const zustand = await measure(runZustand);

console.log(
  `\nReact ${COMPONENTS.toLocaleString("en-US")} components x${UPDATES} updates · median of ${RUNS} runs (Bun ${Bun.version})\n`
);
console.table([
  {
    library: "super-tiny-signal useStoreSelector",
    "time (ms)": sts.toFixed(2),
  },
  { library: "Zustand useStore", "time (ms)": zustand.toFixed(2) },
]);
