// Child-process memory probe. Running the measurement outside the test runner
// avoids the runner's own retained frames skewing heap numbers.
import { Signal } from "../../../src/core/signal.js";
import { effect } from "../../../src/core/effect.js";
import { bindText } from "../../../src/dom/bindText.js";
import { createStore } from "../../../src/store/createStore.js";

const kind = process.argv[2] ?? "effects";
const N = Number(process.argv[3] ?? "100000");

async function settle(): Promise<number> {
  // Take the minimum observed heap across several GC cycles. This is robust
  // to the machine being busy (GC may need more than one pass to reclaim).
  let min = Infinity;
  for (let i = 0; i < 50; i++) {
    await new Promise((resolve) => setTimeout(resolve, 10));
    if (typeof Bun.gc === "function") Bun.gc(true);
    min = Math.min(min, process.memoryUsage().heapUsed);
  }
  return min;
}

function fakeNode(): Node {
  return {
    textContent: "",
    childNodes: { length: 0, item: () => null },
  } as unknown as Node;
}

const signal = new Signal(0);
const baseline = await settle();
let effectsSize = 0;

if (kind === "effects") {
  let disposers: Array<() => void> | null = new Array(N);
  for (let i = 0; i < N; i++) {
    disposers[i] = effect(() => {
      signal.value;
    });
  }
  for (const dispose of disposers) dispose();
  disposers.length = 0;
  disposers = null;
} else if (kind === "bindings") {
  let disposers: Array<() => void> | null = new Array(N);
  for (let i = 0; i < N; i++) {
    disposers[i] = bindText(fakeNode(), () => signal.value);
  }
  for (const dispose of disposers) dispose();
  disposers.length = 0;
  disposers = null;
} else if (kind === "store") {
  const store = createStore(() => ({ n: 0 }));
  for (let i = 0; i < N; i++) {
    const unsubscribe = store.subscribe(() => {});
    unsubscribe();
  }
} else if (kind === "cycles") {
  for (let round = 0; round < 200; round++) {
    let disposers: Array<() => void> | null = [];
    for (let i = 0; i < 500; i++) {
      disposers.push(
        effect(() => {
          signal.value;
        })
      );
    }
    for (const dispose of disposers) dispose();
    disposers.length = 0;
    disposers = null;
  }
}

effectsSize = (signal as unknown as { _node: { firstSub: unknown } })._node.firstSub === null ? 0 : 1;
const after = await settle();
console.log(
  JSON.stringify({
    kind,
    baseline,
    after,
    retained: after - baseline,
    effectsSize,
  })
);
