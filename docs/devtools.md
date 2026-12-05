# Devtools

`@kiranojhanp/signalry/devtools` is an optional debugging entry. It records signal,
store, effect, and batch activity, and can send named actions to Redux DevTools.
Read this page when you want to inspect updates at runtime or wire the library
into Redux DevTools. Keep the entry out of production bundles.

The root entry never imports it, so builds that do not import it ship no
devtools code. Gate the import behind a development check.

## Contents

- [Event bus](#event-bus)
- [Store middleware](#store-middleware)
- [Inspecting signals and computed values](#inspecting-signals-and-computed-values)
- [Hydration](#hydration)
- [Production and tree-shaking](#production-and-tree-shaking)
- [Types](#types)

```bash
npm install @kiranojhanp/signalry
```

```ts
import {
  devtools,
  getDevtoolsBus,
  inspectSignal,
  inspectComputed,
} from "@kiranojhanp/signalry/devtools";
```

## Event bus

Subscribe to the bus to observe events as they happen. It is available on
`window.__SIGNALRY__` (or `globalThis` in non-browser runtimes), keeps
the last 1,000 events, and sends each new event to every subscriber.

```ts
import { getDevtoolsBus } from "@kiranojhanp/signalry/devtools";

const bus = getDevtoolsBus();

const unsubscribe = bus.subscribe((event) => {
  console.log(event.type, event);
});

bus.getEvents(); // readonly snapshot of recent events
unsubscribe();
```

| Event | Payload |
| --- | --- |
| `store:action` | `name`, `storeName`, `partial`, `prevState`, `nextState`, `timestamp` |
| `signal:write` | `name`, `prev`, `next`, `timestamp` |
| `computed:run` | `name`, `value`, `duration`, `timestamp` |
| `effect:run` | `name`, `duration`, `timestamp` |
| `batch:begin` / `batch:end` | `timestamp` |
| `hydration:start` / `hydration:finish` | `storeName`, `timestamp` |
| `error` | `source`, `error`, `timestamp` |

`batch:begin` / `batch:end` are emitted only for the outer `batch()` call.

## Store middleware

Wrap a store to give actions names and send events to the bus.

```ts
import { createStore } from "@kiranojhanp/signalry";
import { devtools } from "@kiranojhanp/signalry/devtools";

const base = createStore(() => ({ count: 0 }));

const store = devtools(base, {
  name: "counter",
  // Optional: name used for direct setState calls.
  // Defaults to "counter/setState".
  actionName: "update",
});

store.setState({ count: 1 });
// -> store:action { name: "update", ... }

// An explicit action argument wins over actionName/current action.
store.setState({ count: 2 }, "counter/increment");
// -> store:action { name: "counter/increment", ... }

// Action objects are sent to Redux DevTools with their extra fields intact.
store.setState(
  { count: 3 },
  { type: "counter/incrementBy", amount: 2 }
);

const increment = store.action("counter/increment", () => {
  store.setState((state) => ({ count: state.count + 1 }));
});

increment();
// -> store:action { name: "counter/increment", ... }
```

Use the returned store. Actions defined in the original initializer still work,
but devtools names only the calls that go through the returned `setState` or
`store.action(...)`.

### Redux DevTools

When `window.__REDUX_DEVTOOLS_EXTENSION__` exists, `devtools()` connects
automatically and sends each named action with the next state. No Redux
dependency is added; the extension is detected at runtime.

```ts
const store = devtools(base, { name: "counter" });
```

The extension can be a callable store enhancer with a `.connect` method or a
plain object with the same method. The integration accepts both shapes, so it
works with the real extension and with test doubles.

If DevTools shows **"No store found"**, check that:

- Confirm the Redux DevTools extension is installed and enabled for the tab you
  are inspecting (not a different window or iframe), then reload the page after
  installing or enabling it.
- Confirm `devtools(base, { name })` ran and you are using the returned store.
- Confirm the import is not hidden behind a bundler-specific flag such as
  `import.meta.env?.DEV` when your bundler does not define `import.meta.env`.

The connection supports the standard Redux DevTools controls:

- `JUMP_TO_STATE` / `JUMP_TO_ACTION`
- `RESET` / `COMMIT` / `ROLLBACK`
- `IMPORT_STATE`
- `PAUSE_RECORDING`

Replay applies state through the underlying store without recording it as a new
action. To stop recording and unsubscribe from the extension and hydration
listeners, call `store.devtools.cleanup()`:

```ts
const store = devtools(base, { name: "counter" });

// Later, for example on HMR disposal or in a test teardown:
store.devtools.cleanup();
```

### Disable explicitly

```ts
const store = devtools(base, { name: "counter", enabled: false });
```

`enabled: false` wraps the store (including `action` and `devtools.cleanup`) but
emits no events and does not connect to Redux DevTools.

## Inspecting signals and computed values

```ts
import { signal, computed } from "@kiranojhanp/signalry";
import {
  inspectSignal,
  inspectComputed,
} from "@kiranojhanp/signalry/devtools";

const count = signal(0, { name: "count" });
const doubled = computed(() => count.value * 2);

const stopSignal = inspectSignal(count);
const stopComputed = inspectComputed(doubled, "doubled");

count.value = 1;
// signal:write { name: "count", prev: 0, next: 1 }
// computed:run { name: "doubled", value: 2, ... }
// effect:run { name: "doubled:observe", duration, ... }

stopSignal();
stopComputed();
```

`inspectSignal` uses the signal's `{ name }` option when no explicit name is
passed. Each inspector returns a disposer.

## Hydration

If a store uses `persist()`, `devtools(store, ...)` subscribes to its hydration
lifecycle and emits `hydration:start` / `hydration:finish` events. Attach
devtools synchronously after creating the store so it observes the events.

```ts
const store = devtools(
  createStore(persist(initializer, { name: "settings", storage })),
  { name: "settings" }
);
```

## Production and tree-shaking

- The root entry never imports `@kiranojhanp/signalry/devtools`.
- `sideEffects: false` is preserved, so an unused import is tree-shaken.
- Core only checks whether devtools is loaded before a batch begins or ends.
  When the devtools entry is absent, that check does nothing.
- Use a development-only entry when you want devtools in development but zero
  bytes in production. Keep the store returned by `devtools()` and use it
  everywhere. Calling `devtools()` and discarding the result registers the
  store but drops its action names:

```ts
// store.dev.ts — imported instead of ./store in development.
import { devtools } from "@kiranojhanp/signalry/devtools";
import { base } from "./store";

// `store` is the wrapped store. Read and write through this reference.
export const store = devtools(base, { name: "counter" });
```

```ts
// main.tsx
import { store } from "./store.dev"; // mapped to ./store in production
```

If you must use a dynamic import, assign its return value to the store
reference the app reads, and guard the condition with a flag your bundler
actually defines:

```ts
import { createStore } from "@kiranojhanp/signalry";
import type { DevtoolsStore } from "@kiranojhanp/signalry/devtools";
import type { Store } from "@kiranojhanp/signalry";

const base = createStore(() => ({ count: 0 }));
export let store: Store<{ count: number }> | DevtoolsStore<{ count: number }> =
  base;

if (import.meta.env?.DEV) {
  void import("@kiranojhanp/signalry/devtools").then(({ devtools }) => {
    store = devtools(base, { name: "counter" });
  });
}
```

## Types

```ts
import type {
  DevtoolsBus,
  DevtoolsEvent,
  DevtoolsEventListener,
  DevtoolsOptions,
  DevtoolsStore,
} from "@kiranojhanp/signalry/devtools";
```
