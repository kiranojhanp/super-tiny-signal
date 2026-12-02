// Fixture: simulate a node that was removed from the DOM but immediately
// reinserted (a move). MutationObserver reports it in removedNodes, but
// `isConnected` is true. scopeCleanup currently disposes bindings anyway.
import { on } from "../../../src/dom/on.js";

const connected = process.argv[2] === "connected";
let removeCalls = 0;
let callback: MutationCallback = () => {};

class MockMutationObserver {
  constructor(cb: MutationCallback) {
    callback = cb;
  }
  observe(): void {}
  disconnect(): void {}
  takeRecords(): MutationRecord[] {
    return [];
  }
}

(globalThis as unknown as { MutationObserver: unknown }).MutationObserver =
  MockMutationObserver;
(globalThis as unknown as { document: unknown }).document = {
  documentElement: {},
};

const element = {
  isConnected: connected,
  childNodes: { length: 0, item: () => null },
  addEventListener() {},
  removeEventListener() {
    removeCalls++;
  },
};

on(element as unknown as HTMLElement, "click", () => {});

const record = {
  addedNodes: { length: 0, item: () => null },
  removedNodes: {
    length: 1,
    item: (index: number) => (index === 0 ? element : null),
  },
} as unknown as MutationRecord;

callback([record], {} as MutationObserver);

console.log(JSON.stringify({ removeCalls, isConnected: element.isConnected }));
