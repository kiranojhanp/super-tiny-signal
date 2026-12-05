import {
  renderToReadableStream,
  renderToString,
} from "react-dom/server";

import { createStore } from "../../../src/store/createStore.js";
import { persist } from "../../../src/persist/persist.js";
import {
  Provider,
  setDefaultStore,
  useHydrateStore,
  useStoreValue,
} from "../../../src/react/index.js";
import type { StorageAdapter } from "../../../src/types/index.js";

function request(snapshot: { count: number; id: string }) {
  const store = createStore(() => ({ count: 0, id: "" }));

  function App() {
    useHydrateStore(snapshot, store);
    const state = useStoreValue(store);
    return <span data-id={state.id}>{state.count}</span>;
  }

  return {
    store,
    element: (
      <Provider store={store}>
        <App />
      </Provider>
    ),
  };
}

const first = request({ count: 1, id: "a" });
const second = request({ count: 2, id: "b" });

// Start both server renders before either stream is consumed, so the requests
// genuinely overlap in the React server runtime.
const [streamA, streamB] = await Promise.all([
  renderToReadableStream(first.element),
  renderToReadableStream(second.element),
]);
const [htmlA, htmlB] = await Promise.all([
  new Response(streamA).text(),
  new Response(streamB).text(),
]);

console.log(`A:${htmlA}`);
console.log(`B:${htmlB}`);
console.log(`storeA:${first.store.getState().count}`);
console.log(`storeB:${second.store.getState().count}`);

// `suspend: true` is a client-side hydration feature. On the server the
// snapshot must render immediately instead of throwing a promise.
const storage: StorageAdapter = {
  getItem: async () => null,
  setItem: async () => {},
};
const persisted = createStore(
  persist(() => ({ count: 0 }), {
    name: "request-store",
    storage,
    skipHydration: true,
  })
);

function Suspended() {
  const state = useStoreValue(persisted, { suspend: true });
  return <span data-suspend>{state.count}</span>;
}

console.log(
  `suspend:${renderToString(
    <Provider store={persisted}>
      <Suspended />
    </Provider>
  )}`
);

// Once a server render has begun, replacing the process-wide default store is
// unsafe. It must warn once in development.
const warnings: string[] = [];
const originalWarn = console.warn;
console.warn = (...args: unknown[]) => {
  warnings.push(args.join(" "));
};
setDefaultStore(createStore(() => ({ count: 0 })));
setDefaultStore(createStore(() => ({ count: 1 })));
console.warn = originalWarn;

console.log(`warnings:${warnings.length}`);
console.log(`warningText:${warnings[0] ?? ""}`);
