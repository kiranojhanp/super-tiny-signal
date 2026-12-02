import { strict as assert } from "node:assert";

const esm = await import("../dist/index.js");
const cjs = await import("../dist/index.cjs");
const reactEsm = await import("../dist/react/index.js");
const reactCjs = await import("../dist/react/index.cjs");

for (const api of [esm, cjs]) {
  assert.equal(typeof api.signal, "function");
  assert.equal(typeof api.computed, "function");
  assert.equal(typeof api.effect, "function");
  assert.equal(typeof api.createStore, "function");
  const [read, write] = api.signal(1);
  assert.equal(read(), 1);
  write(2);
  assert.equal(read(), 2);
}

for (const api of [reactEsm, reactCjs]) {
  assert.equal(typeof api.useSignalValue, "function");
  assert.equal(typeof api.Provider, "function");
  assert.equal(typeof api.useStoreSelector, "function");
}

console.log("dist entry points import correctly (ESM + CJS)");
