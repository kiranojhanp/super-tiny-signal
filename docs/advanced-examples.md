# Advanced examples

Copy a working pattern from these recipes, then follow the linked guide for
lifecycle details. Each recipe builds on the public API.

## Table of contents

1. [Async request state](#async-request-state)
2. [Persisted settings with upgrades](#persisted-settings-with-upgrades)
3. [Batched actions](#batched-actions)
4. [React object selectors](#react-object-selectors)
5. [Suspense-backed hydration](#suspense-backed-hydration)
6. [SSR per-request stores](#ssr-per-request-stores)
7. [Vanilla DOM bindings](#vanilla-dom-bindings)
8. [Cross-store derived state](#cross-store-derived-state)

## Async request state

`asyncComputed()` keeps the last successful value while a request is pending and
exposes explicit loading/error signals.

```ts
import { asyncComputed, signal } from "@kiranojhanp/signalry";

const query = signal("");

const search = asyncComputed(async () => {
  const term = query.value.trim(); // tracked before the first await
  if (!term) return [];

  const response = await fetch(`/api/search?q=${encodeURIComponent(term)}`);
  if (!response.ok) throw new Error(`Search failed: ${response.status}`);
  return response.json() as Promise<Array<{ id: string; title: string }>>;
});

function renderResults() {
  if (search.pending.value && !search.settled.value) return "Loading…";
  if (search.failed.value) return `Error: ${String(search.error.value)}`;
  return search.value ?? [];
}
```

Read `query.value` before the first `await` so the computation re-runs when the
query changes. Call `search.dispose()` when the feature is torn down.

## Persisted settings with upgrades

Use `partialize` to persist only durable fields, `version` to track the schema,
and `validate` to reject malformed storage.

```ts
import { createStore, persist, createJSONStorage } from "@kiranojhanp/signalry";

type Theme = "light" | "dark";

type Settings = {
  theme: Theme;
  pageSize: number;
  setTheme: (theme: Theme) => void;
  setPageSize: (pageSize: number) => void;
};

const store = createStore<Settings>(
  persist(
    (set) => ({
      theme: "light",
      pageSize: 20,
      setTheme: (theme) => set({ theme }),
      setPageSize: (pageSize) => set({ pageSize }),
    }),
    {
      name: "settings",
      storage: createJSONStorage(() => localStorage),
      version: 2,
      partialize: (state) => ({
        theme: state.theme,
        pageSize: state.pageSize,
      }),
      migrate: (state, version) => {
        if (version === 1) {
          const old = state as { darkMode?: boolean; pageSize?: number };
          return {
            theme: old.darkMode ? "dark" : "light",
            pageSize: old.pageSize ?? 20,
          };
        }
        return state;
      },
      validate: (state) => {
        const value = state as Partial<Settings>;
        return (
          (value.theme === "light" || value.theme === "dark") &&
          typeof value.pageSize === "number" &&
          value.pageSize > 0
        );
      },
      onError: (error, operation) => {
        console.error(`settings ${operation} failed`, error);
      },
    },
  ),
);

await store.persist?.rehydrate();
if (!store.persist?.hasHydrated()) {
  // Render a loading state before trusting persisted values.
}
```

## Batched actions

`action()` batches writes and reads signals untracked. Use it in event handlers
and command dispatchers where reads should not subscribe.

```ts
import { action, createStore } from "@kiranojhanp/signalry";

const store = createStore(() => ({ count: 0, lastUpdated: 0 }));

const increment = action((amount: number) => {
  const current = store.count.peek();
  store.count.value = current + amount;
  store.lastUpdated.value = Date.now();
});

increment(2);
```

Both fields are committed before store subscribers run, so subscribers never
observe the intermediate `count` without its matching timestamp.

## React object selectors

`useShallow` prevents a component from re-rendering when a selector returns a
new object with the same values.

```tsx
import { createStore } from "@kiranojhanp/signalry";
import {
  useShallow,
  useStoreSelector,
} from "@kiranojhanp/signalry/react";

type AppState = {
  user: { name: string; email: string };
  theme: "light" | "dark";
};

const store = createStore<AppState>(() => ({
  user: { name: "Ada", email: "ada@example.com" },
  theme: "light",
}));

function UserBadge() {
  const select = useShallow((state: AppState) => ({
    name: state.user.name,
    theme: state.theme,
  }));
  const { name, theme } = useStoreSelector(select, store);

  return <span>{name} · {theme}</span>;
}
```

## Suspense-backed hydration

Persisted stores expose a hydration signal. Opt into Suspense when the first
render should wait for storage.

```tsx
import { Suspense } from "react";
import { createStore } from "@kiranojhanp/signalry";
import { useStoreValue } from "@kiranojhanp/signalry/react";

const store = createStore(() => ({ pageSize: 20 }));

function Dashboard() {
  const state = useStoreValue(store, { suspend: true });
  return <main>{state.pageSize}</main>;
}

export function App() {
  return (
    <Suspense fallback={<p>Loading settings…</p>}>
      <Dashboard />
    </Suspense>
  );
}
```

`useStoreHydration(store)` is the non-suspending alternative. The `suspend`
option is client-only: during SSR it renders the current snapshot instead of
throwing a promise.

## SSR per-request stores

Create the store inside the request, pass it through `Provider`, and seed it with
`useHydrateStore`. Never share a store between server requests.

```tsx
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
    return <Counter />;
  }

  function Counter() {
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

Two overlapping requests hold independent stores, so hydration cannot leak
across them. `setDefaultStore` is process-wide and warns in development if it is
called after server rendering begins; use `Provider` instead. See
[React SSR](react.md#ssr-and-per-request-stores) for the full guidance.

## Vanilla DOM bindings

Bindings own their effects and clean up when the node leaves the document.
Unsafe URL attributes and inline event handlers are removed rather than written.

```ts
import { bindAttr, bindText, on, signal } from "@kiranojhanp/signalry";

const count = signal(0);
const output = document.querySelector("#count")!;
const button = document.querySelector("#increment")!;

bindText(output, () => `Count: ${count.value}`);
bindAttr(output, "data-count", () => count.value);

on(button, "click", () => {
  count.value += 1;
});
```

For manual lifecycle control, keep the disposer returned by `bindText`,
`bindAttr`, or `on` and call it during teardown.

## Cross-store derived state

Computed values can combine fields from multiple stores. The computation tracks
only the signals it reads.

```ts
import { computed, createStore } from "@kiranojhanp/signalry";

const cart = createStore(() => ({
  items: [] as Array<{ price: number; quantity: number }>,
}));

const taxRate = createStore(() => ({ value: 0.2 }));

const total = computed(() =>
  cart.items.value.reduce(
    (sum, item) => sum + item.price * item.quantity,
    0,
  ) * (1 + taxRate.value.value),
);

console.log(total.value);
```

Computed values are lazy and do not require disposal unless you create one with
`{ eager: true }`, which installs a hidden subscriber.
