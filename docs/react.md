# React integration

Read and write signals in React, use store hooks, and handle async values,
hydration, and server rendering. The adapter is optional.

Import it from the React subpath:

```tsx
import { signal } from "@kiranojhanp/signalry";
import { useSignalValue, useSetSignal } from "@kiranojhanp/signalry/react";
```

React 18+ is required. The adapter uses React's external-store API, caches
snapshots, and works with StrictMode, concurrent rendering, and SSR.

Signals from `@kiranojhanp/signalry` work directly with hooks from
`@kiranojhanp/signalry/react`; both entries share one runtime.

## Contents

- [Signal hooks](#signal-hooks)
- [Async values](#async-values)
- [Store hooks](#store-hooks)
- [Provider](#provider)
- [Async hydration and Suspense](#async-hydration-and-suspense)
- [SSR and per-request stores](#ssr-and-per-request-stores)
- [Concurrency and cleanup](#concurrency-and-cleanup)
- [All React exports](#all-react-exports)

## Signal hooks

Use these hooks to read, set, and create signals inside a component.

```tsx
import { signal } from "@kiranojhanp/signalry";
import { useSignalValue, useSetSignal } from "@kiranojhanp/signalry/react";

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
| `useSetSignal(signal)` | Return a stable setter that accepts a value or updater. |
| `useSignalState(signal)` | Return `[value, setValue]`. |
| `useComputed(compute, options?)` | Create a component-stable `Computed`. |
| `useComputedValue(compute, options?)` | Read a computed directly. |
| `useAsyncComputed(fn, options?)` | Create an async value with `{ value, pending, error, refresh }`. |
| `useSignalEffect(fn)` | Run a reactive effect after mount and dispose it on unmount. |
| `useSignalCallback(signal, callback)` | Return a stable imperative `get`/`set` callback. |

`useSignalEffect` starts after mount, does not run during server rendering, and
is disposed on unmount.

## Async values

`useAsyncComputed` starts after mount and passes an `AbortSignal` to your
function. It aborts on unmount and keeps the last successful value while a
newer request is pending or after a failure:

```tsx
import { signal } from "@kiranojhanp/signalry";
import { useAsyncComputed } from "@kiranojhanp/signalry/react";

const userId = signal(1);

function User() {
  const { value, pending, error, refresh } = useAsyncComputed(
    async (signal) => {
      const id = userId.value;
      const response = await fetch(`/api/users/${id}`, { signal });
      return response.json() as Promise<{ name: string }>;
    },
    { initialValue: undefined }
  );

  if (error) return <button onClick={refresh}>Retry</button>;
  if (pending && value === undefined) return <p>Loading…</p>;
  return <p>{value?.name}</p>;
}
```

The hook tracks only signals read before the first `await`. Set options when
you create the hook: `initialValue`, `equals`, and an external `signal` for
cancellation.

### React 19 `use` and `toPromise`

`toPromise(source)` turns a signal, computed value, or getter into a promise for
a one-shot React 19 `use()` read:

```tsx
import { use } from "react";
import { computed, toPromise } from "@kiranojhanp/signalry";

const greeting = computed(() => `Hello ${name.value}`);

function Greeting() {
  const text = use(toPromise(greeting));
  return <p>{text}</p>;
}
```

`toPromise` is a plain promise helper and does not import React, so React 18
users are unaffected. It is a one-shot read: use `useSignalValue` when the
component must re-render on changes. For async values, prefer
`useAsyncComputed` over suspending on a promise that can change.

## Store hooks

```tsx
import { createStore } from "@kiranojhanp/signalry";
import { useSetState, useStoreSelector, useStoreValue } from "@kiranojhanp/signalry/react";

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
| `useStoreValue(store?, options?)` | Read a cached whole-store snapshot. |
| `useSetState(store?)` | Return a stable `setState`. |
| `useStoreState(store?)` | Return `[state, setState]`. |
| `useStoreSelector(selector, store?, equals?)` | Subscribe to a slice; skips unrelated renders. |
| `useShallow(selector)` | Memoize object/array selector results with shallow equality. |
| `useStoreCallback(callback, store?)` | Return a stable imperative `get`/`set` callback. |
| `useStoreHydration(store?)` | Read a boolean hydration status. |
| `useHydrateStore(state, store?, options?)` | Seed a store once (SSR-friendly). |

For a single field, subscribe to the field signal directly. This is the
single-field path: only components reading that field re-render, even in a
large store.

```tsx
import { useSignalValue } from "@kiranojhanp/signalry/react";

function Count() {
  const count = useSignalValue(store.count);
  return <span>{count}</span>;
}
```

Use `useStoreSelector` for derived slices that combine multiple fields. The
single-field path is the fastest option for large stores. The selector path
still wakes every component that subscribes to the store, because a plain state
selector cannot know which keys it read.

If a selector returns a new object each time, use `useShallow` to avoid a render
when the contents are equal:

```tsx
import { useShallow, useStoreSelector } from "@kiranojhanp/signalry/react";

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

`Provider` supplies a store through React context. If you do not pass a `store`,
it creates one empty store for its subtree. `SignalProvider` is an alias.

```tsx
import { Provider, useStoreValue } from "@kiranojhanp/signalry/react";

function App() {
  return (
    <Provider store={store}>
      <Counter />
    </Provider>
  );
}
```

Hooks outside a Provider use the process-wide default store. Replace it for
tests or server-side bootstrapping:

```ts
import { getDefaultStore, setDefaultStore } from "@kiranojhanp/signalry/react";

setDefaultStore(createStore(() => ({ count: 0 })));
const store = getDefaultStore();
```

Explicit stores and Provider stores take precedence over the default.

## Async hydration and Suspense

`persist()` attaches a hydration signal to the store. `useStoreHydration`
reports whether loading has finished, and
`useStoreValue(store, { suspend: true })` can suspend until it does:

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

## SSR and per-request stores

Server rendering must not share a mutable store between requests. Create one
store per request, pass it through `Provider`, and seed it with
`useHydrateStore` before children read it:

```tsx
// server.tsx
import { renderToString } from "react-dom/server";
import { createStore } from "@kiranojhanp/signalry";
import {
  Provider,
  useHydrateStore,
  useStoreValue,
} from "@kiranojhanp/signalry/react";

function renderRequest(snapshot: { count: number }) {
  const store = createStore(() => ({ count: 0 }));

  function App() {
    useHydrateStore(snapshot, store);
    const state = useStoreValue(store);
    return <span>{state.count}</span>;
  }

  return renderToString(
    <Provider store={store}>
      <App />
    </Provider>
  );
}
```

Two overlapping requests get different store objects, so hydrating one cannot
change the other. This is covered by
`tests/react/ssr-server.test.ts`, which also runs without a browser global.

`Provider` is the SSR path. `setDefaultStore` is process-wide; in development it
warns once if you call it after server rendering has begun, because that can
leak state between requests:

```ts
// Avoid on the server:
setDefaultStore(createStore(() => ({ count: 0 })));
```

`useHydrateStore` applies once per store instance. Pass
`{ dangerouslyForceHydrate: true }` only when you intentionally want to reapply.

`useSignalValue` and store hooks provide server snapshots, so `renderToString`
works without hydration. `useStoreValue(store, { suspend: true })` only suspends
in the browser (`window` is present); on the server it renders the current
snapshot immediately. Without persistence, `store.hydrated` is considered
resolved.

For Next.js App Router, create the store per request in a server component,
wrap the subtree in `Provider`, and hydrate from server data. The React entry
already carries the `"use client"` boundary. A Next example is intentionally not
shipped because it would add a heavy framework dependency; the
[`examples/react-vite`](../examples/react-vite) app shows the client wiring and
[`examples/vanilla`](../examples/vanilla) shows the DOM bindings.

## Concurrency and cleanup

- The adapter creates subscriptions after mount and disposes them on unmount.
- StrictMode's double subscribe/unsubscribe stays balanced.
- The adapter caches snapshots, so concurrent renders never observe partially
  applied state.
- `useSignalEffect` disposes its effects with the component.
- `useAsyncComputed` aborts its in-flight run and disposes its tracking effect on
  unmount.
- `useStoreValue` and `useStoreSelector` handle a changed store prop by
  resubscribing and refreshing their snapshots.
- On the server, create a store per request and pass it through `Provider`; do
  not rely on the process-wide default store.

## All React exports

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
  useAsyncComputed,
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
} from "@kiranojhanp/signalry/react";
```
