# React integration

Import the adapter from the React subpath so React stays an optional peer:

```tsx
import {
  Provider,
  SignalProvider,
  getDefaultStore,
  setDefaultStore,
  useSignal,
  useSignalValue,
  useSetSignal,
  useSignalState,
  useComputed,
  useComputedValue,
  useSignalEffect,
  useSignalCallback,
  useStore,
  useStoreValue,
  useSetState,
  useStoreState,
  useShallow,
  useStoreSelector,
  useStoreHydration,
  useStoreCallback,
  useHydrateStore,
} from "super-tiny-signal/react";
```

The adapter uses `useSyncExternalStore`, cached snapshots, and cached
observations. It is StrictMode-safe, concurrent-safe (no torn snapshots), and
SSR-safe (`getServerSnapshot` is provided). React 18+ is required.

The React subpath and the root entry share one runtime module instance. Importing
`signal` from `super-tiny-signal` and `useSignalValue` from
`super-tiny-signal/react` is supported and recommended; there is no need to
import signals from the React subpath. See
[architecture and package formats](README.md#one-runtime-across-entry-points).

## Signal hooks

```tsx
import { signal } from "super-tiny-signal";
import { useSignalValue, useSetSignal } from "super-tiny-signal/react";

const count = signal(0);

function Counter() {
  const value = useSignalValue(count);
  const setValue = useSetSignal(count);

  return (
    <button onClick={() => setValue((previous) => previous + 1)}>
      {value}
    </button>
  );
}
```

| Hook | Purpose |
| --- | --- |
| `useSignalValue(source)` | Read a `Signal`, `Computed`, or getter and subscribe. |
| `useSignal(initial, options?)` | Create a component-stable `Signal`. |
| `useSetSignal(signal)` | Stable setter accepting a value or updater. |
| `useSignalState(signal)` | `[value, setValue]`. |
| `useComputed(compute, options?)` | Create a component-stable `Computed`. |
| `useComputedValue(compute, options?)` | Read a computed directly. |
| `useSignalEffect(fn)` | Run a reactive effect after mount; disposed on unmount. |
| `useSignalCallback(signal, callback)` | Stable imperative `get`/`set` callback. |

`useSignalEffect` starts after mount, so it is not run during server rendering.
The effect is disposed on unmount.

## Store hooks

```tsx
import { createStore } from "super-tiny-signal";
import { useSetState, useStoreSelector, useStoreValue } from "super-tiny-signal/react";

type Counter = { count: number; theme: "light" | "dark" };

const store = createStore<Counter>(() => ({ count: 0, theme: "light" }));

function Counter() {
  const count = useStoreSelector((state) => state.count, store);
  const setState = useSetState(store);

  return (
    <button onClick={() => setState({ count: count + 1 })}>
      {count}
    </button>
  );
}
```

| Hook | Purpose |
| --- | --- |
| `useStore(options?)` | Resolve an explicit store, Provider store, or default. |
| `useStoreValue(store?, options?)` | Cached whole-store snapshot. |
| `useSetState(store?)` | Stable `setState`. |
| `useStoreState(store?)` | `[state, setState]`. |
| `useStoreSelector(selector, store?, equals?)` | Subscribe to a slice; skips unrelated renders. |
| `useShallow(selector)` | Memoize object/array selector results with shallow equality. |
| `useStoreCallback(callback, store?)` | Stable imperative `get`/`set` callback. |
| `useStoreHydration(store?)` | Boolean hydration status. |
| `useHydrateStore(state, store?, options?)` | Seed a store once (SSR-friendly). |

Selecting an object without causing a render for every new object identity:

```tsx
import { useShallow, useStoreSelector } from "super-tiny-signal/react";

function Summary() {
  const select = useShallow(
    (state: { count: number; theme: "light" | "dark" }) => ({
      count: state.count,
      theme: state.theme,
    }),
  );
  const summary = useStoreSelector(select, store);

  return <span>{summary.count} / {summary.theme}</span>;
}
```

When switching the `store` argument, hooks resubscribe and read from the new
store without keeping the old subscription.

## Provider

`Provider` supplies a store through React context. If no `store` is passed, the
Provider creates one empty store for its subtree. `SignalProvider` is an alias.

```tsx
import { Provider, useStoreValue } from "super-tiny-signal/react";

function App() {
  return (
    <Provider store={store}>
      <Counter />
    </Provider>
  );
}
```

Hooks outside a Provider use the process-wide default store. It can be replaced
for tests or SSR bootstrapping:

```ts
import { getDefaultStore, setDefaultStore } from "super-tiny-signal/react";

setDefaultStore(createStore(() => ({ count: 0 })));
const store = getDefaultStore();
```

Explicit stores and Provider stores take precedence over the default.

## Async hydration and Suspense

`persist()` attaches a hydration signal to the store. `useStoreHydration`
reports it, and `useStoreValue(store, { suspend: true })` can suspend until
hydration finishes:

```tsx
function Dashboard() {
  const state = useStoreValue(store, { suspend: true });
  return <div>{state.count}</div>;
}

<Suspense fallback={<Spinner />}>
  <Dashboard />
</Suspense>;
```

Without persistence, the store is considered hydrated immediately. The
hydration promise is cached per store so concurrent Suspense retries share it.

## SSR

`useSignalValue` and store hooks provide server snapshots, so `renderToString`
works. Use `useHydrateStore` to seed a store from server data before children
read it. It applies once per store instance; pass
`{ dangerouslyForceHydrate: true }` only when you intentionally want to reapply.

```tsx
useHydrateStore(serverSnapshot, store);
```

## Concurrency and cleanup

- Subscriptions are created after mount and disposed on unmount.
- StrictMode's double subscribe/unsubscribe is balanced.
- Snapshots are cached, so concurrent renders never observe partially applied
  state.
- Effects created by `useSignalEffect` are disposed with the component.
- `useStoreValue` and `useStoreSelector` handle a changed store prop by
  resubscribing and refreshing their snapshots.
