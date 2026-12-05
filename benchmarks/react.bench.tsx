/**
 * React hook fanout benchmark: 1,000 `useStoreSelector` components with 100
 * round-robin updates, compared with Zustand's React `useStore`.
 *
 * Run with: bun run benchmarks/react.bench.tsx
 */
import "../tests/react/setup-dom.js";

import { act, useCallback, useSyncExternalStore } from "react";
import { cleanup, render } from "@testing-library/react";
import { createStore as createStsStore } from "../src/index.js";
import {
  useSignalValue,
  useStoreSelector,
} from "../src/react/index.js";
import { createStore as createZustandStore } from "zustand/vanilla";
import { useStore as useZustandStore } from "zustand";
import { observable } from "@legendapp/state";
import { useSelector as useLegendSelector } from "@legendapp/state/react";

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

async function measureAll(
  runners: Record<string, () => Promise<number>>
): Promise<Record<string, number>> {
  const samples = Object.fromEntries(
    Object.keys(runners).map((name) => [name, [] as number[]])
  ) as Record<string, number[]>;

  // Interleave variants so JIT warmup and machine drift do not favor whichever
  // happens to run first.
  for (let i = 0; i < RUNS; i++) {
    for (const [name, run] of Object.entries(runners)) {
      samples[name].push(await run());
    }
  }

  return Object.fromEntries(
    Object.entries(samples).map(([name, times]) => [name, median(times)])
  );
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

async function runStsSignalField(): Promise<number> {
  const store = createStsStore(() => createState());
  let renders = 0;

  function Row({ index }: { index: number }) {
    renders++;
    const value = useSignalValue(store[`k${index}`]);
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
    throw new Error(`sts-signal-field rendered ${renders} times`);
  }
  return elapsed;
}

async function runStsSimple(): Promise<number> {
  const store = createStsStore(() => createState());
  let renders = 0;

  function Row({ index }: { index: number }) {
    renders++;
    const subscribe = useCallback(
      (onStoreChange: () => void) => store.subscribe(() => onStoreChange()),
      [store]
    );
    const getSnapshot = useCallback(
      () => store.getState()[`k${index}`],
      [store, index]
    );
    return (
      <span>{useSyncExternalStore(subscribe, getSnapshot, getSnapshot)}</span>
    );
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
    throw new Error(`sts-simple rendered ${renders} times`);
  }
  return elapsed;
}

async function runStsHookOnZustand(): Promise<number> {
  const store = createZustandStore<State>(() => createState());
  let renders = 0;

  function Row({ index }: { index: number }) {
    renders++;
    const value = useStoreSelector(
      (state: State) => state[`k${index}`],
      store as never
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
    throw new Error(`sts-on-zustand rendered ${renders} times`);
  }
  return elapsed;
}

async function runZustandOnSts(): Promise<number> {
  const store = createStsStore(() => createState());
  let renders = 0;

  function Row({ index }: { index: number }) {
    renders++;
    const value = useZustandStore(store as never, (state) => state[`k${index}`]);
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
    throw new Error(`zustand-on-sts rendered ${renders} times`);
  }
  return elapsed;
}

async function runLegend(): Promise<number> {
  const state = observable(createState());
  let renders = 0;

  function Row({ index }: { index: number }) {
    renders++;
    const value = useLegendSelector(() => state[`k${index}`].get());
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
      state[`k${i}`].set(i + 1);
    });
  }
  const elapsed = performance.now() - start;
  cleanup();

  if (renders < COMPONENTS + UPDATES) {
    throw new Error(`legend rendered ${renders} times`);
  }
  return elapsed;
}

const results = await measureAll({
  "super-tiny-signal useStoreSelector": runSts,
  "super-tiny-signal useSignalValue(store.field)": runStsSignalField,
  "super-tiny-signal simple useSyncExternalStore": runStsSimple,
  "super-tiny-signal hook on Zustand store": runStsHookOnZustand,
  "Zustand hook on super-tiny store": runZustandOnSts,
  "Zustand useStore": runZustand,
  "Legend-State useSelector": runLegend,
});

console.log(
  `\nReact ${COMPONENTS.toLocaleString("en-US")} components x${UPDATES} updates · interleaved median of ${RUNS} runs (Bun ${Bun.version})\n`
);
console.table(
  Object.entries(results).map(([library, time]) => ({
    library,
    "time (ms)": time.toFixed(2),
  }))
);
