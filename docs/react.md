# React integration

Import the adapter from the React subpath so React stays an optional peer:

```ts
import { signal } from "super-tiny-signal";
import {
  useSignalValue,
  useSetSignal,
  useSignalState,
  useComputed,
  useComputedValue,
  useSignalEffect,
  Provider,
  useStore,
  useStoreValue,
  useSetState,
  useStoreState,
  useShallow,
  useStoreSelector,
  useStoreHydration,
  useStoreCallback,
  useSignalCallback,
  useHydrateStore,
} from "super-tiny-signal/react";
```

The adapter uses `useSyncExternalStore`, cached snapshots, and cached
observations. It is StrictMode-safe, concurrent-safe (no torn snapshots), and
SSR-safe (`getServerSnapshot` is provided).

## Signal hooks

```tsx
import { signal } from "super-tiny-signal";
import { useSignalValue, useSetSignal } from "super-tiny-signal/react";

const count = signal(0);

function Counter() {
  const value = useSignalValue(count);
  const setValue = useSetSignal(count);
  return <button onClick={() => setValue((n) => n + 1)}>{value}</button>;
}
```

| Hook | Purpose |
| --- | --- |
| `useSignalValue(source)` | Read a `Signal`, `Computed`, or getter and subscribe. |
| `useSignal(initial, options?)` | Create a component-stable `Signal`. |
| `useSetSignal(signal)` | Stable setter. |
| `useSignalState(signal)` | `[value, setValue]`. |
| `useComputed(compute, options?)` | Component-stable `Computed`. |
| `useComputedValue(compute, options?)` | Read a computed directly. |
| `useSignalEffect(fn)` | Run a reactive effect after mount; disposed on unmount. |
| `useSignalCallback(signal, callback)` | Stable imperative `get`/`set` callback. |

## Store hooks

```tsx
import { createStore } from "super-tiny-signal";

const store = createStore(() => ({ count: 0, theme: "light" }));

function Counter() {
  const state = useStoreValue(store);
  const setState = useSetState(store);
  return (
    <button onClick={() => setState({ count: state.count + 1 })}>
      {state.count}
    </button>
  );
}
```

| Hook | Purpose |
| --- | --- |
| `useStore(options?)` | Resolve an explicit store, provider store, or default. |
| `useStoreValue(store?, options?)` | Cached whole-store snapshot. |
| `useSetState(store?)` | Stable `setState`. |
| `useStoreState(store?)` | `[state, setState]`. |
| `useStoreSelector(selector, store?, equals?)` | Subscribe to a slice; skips unrelated renders. |
| `useShallow(selector)` | Memoize object/array selector results with shallow equality. |
| `useStoreCallback(callback, store?)` | Stable imperative `get`/`set` callback. |
| `useStoreHydration(store?)` | Boolean hydration status. |
| `useHydrateStore(state, store?, options?)` | Seed a store once (SSR-friendly). |

## Provider

`Provider` supplies a store through React context. If no `store` is passed, the
Provider creates one empty store for its subtree.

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

`SignalProvider` is an alias.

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

Without persistence, the store is considered hydrated immediately.

## SSR

`useSignalValue` and store hooks provide server snapshots, so
`renderToString` works. Use `useHydrateStore` to seed a store from server data
before children read it.

## Concurrency and cleanup

- Subscriptions are created after mount and disposed on unmount.
- StrictMode’s double subscribe/unsubscribe is balanced.
- Snapshots are cached, so concurrent renders never observe partially applied
  state.
- Effects created by `useSignalEffect` are disposed with the component.
