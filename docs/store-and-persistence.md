# Store and persistence

Build a store with `createStore`, subscribe to changes, and save state with
`persist`. Start with a small store, then add persistence, storage adapters,
and hydration.

## Contents

- [Creating a store](#creating-a-store)
- [Updates and subscribers](#updates-and-subscribers)
- [Persistence flow](#persistence-flow)
- [Persist options](#persist-options)
- [Hydration races and pending updates](#hydration-races-and-pending-updates)
- [Storage adapters](#storage-adapters)
- [Security and validation](#security-and-validation)
- [Common mistakes](#common-mistakes)

## Creating a store

A store groups state and the functions that change it. Start with a counter:

```ts
import { createStore } from "@kiranojhanp/signalry";

type Counter = {
  count: number;
  label: string;
  increment: () => void;
  incrementBy: (amount: number) => void;
};

const store = createStore<Counter>((set, get) => ({
  count: 0,
  label: "counter",
  increment: () => set({ count: get().count + 1 }),
  incrementBy: (amount) => set((state) => ({ count: state.count + amount })),
}));
```

Creating the store turns non-function fields into signals, keeps functions as
actions, and freezes the store. Each field is typed as a signal, so
`store.count.value` and `useSignalValue(store.count)` work without casts.
`createStore<State>()(initializer)` is the inference-friendly form when you do
not write the state type separately. The store also exposes these methods:
   - `getState()`
   - `getInitialState()`
   - `setState(partial | updater)`
   - `subscribe(listener)` / `subscribe(selector, listener, options?)`

```mermaid
flowchart TD
  A[initializer set/get => state object] --> B[wrap non-function fields in Signal objects]
  B --> C[attach actions unchanged]
  C --> D[attach getState getInitialState setState subscribe]
  D --> E[freeze store object]
```

`getState()` returns a plain snapshot with signals unwrapped. Methods and
actions are included; functions are not saved as JSON.

The snapshot is cached. Repeated `getState()` calls return the same object until
a write invalidates it (`setState` or a direct `store.field.value = next`).
Treat the returned object as read-only. Read a signal field when you need the
latest value immediately. `getInitialState()` keeps returning the original
snapshot.

The names `getState`, `getInitialState`, `setState`, and `subscribe` are
reserved. Initializing a field with one of those names throws.

## Updates and subscribers

`setState` accepts either:

- a partial object (`{ count: 1 }`)
- an updater function (`(state) => ({ count: state.count + 1 })`)

Every key is checked before anything changes, so a rejected update changes
nothing. Unknown keys are ignored with a warning. Method fields cannot be
replaced.

For each changed key:

- Signal-backed keys compare old/new values.
- Equality uses `deepEqual` when the store is created with
  `{ deepEquality: true }`; otherwise `Object.is`.
- Changed values are written through the signal.
- Store subscribers are notified once per microtask, so several writes in one
  tick produce one notification.

Core effects are synchronous. Only store subscriber notifications are batched
into a microtask.

```ts
const store = createStore(() => ({ count: 0 }), {
  deepEquality: true,
  onSubscriberError: (error, subscriber) => {
    console.error("subscriber failed", error, subscriber);
  },
});
```

### Subscriptions

```ts
store.subscribe((state, previousState) => {
  console.log(previousState.count, "->", state.count);
});

const unsubscribe = store.subscribe(
  (state) => state.count,
  (count, previousCount) => {
    console.log(count, previousCount);
  },
  { equalityFn: Object.is, fireImmediately: true },
);
```

A selector subscription compares the newly selected value with the previous one
and skips the listener when they are equal. This works outside React too; the
same mechanism powers `useStoreSelector`.

## Persistence flow

`persist(initializer, options)` saves a store's state and restores it later.

On startup:

- It asynchronously asks the storage adapter for the saved value.
- If nothing is stored, the current state stays in place.
- If something is stored, it is optionally upgraded, validated, merged, and applied.
- Hydration finishes on success or through the error path; either way,
  `hasHydrated()` becomes true.

On each persisted update:

- The update is applied to the store.
- `partialize` runs if configured.
- One payload is saved: `{ version, state }`.

```mermaid
sequenceDiagram
  autonumber
  participant App as app
  participant Store as persisted store
  participant SA as storage adapter

  Note over Store,SA: startup hydration
  Store->>SA: getItem(name)
  SA-->>Store: stored payload or null
  Store->>Store: migrate / validate / merge
  Store->>Store: apply merged state
  Store-->>Store: mark hydrated, replay pending updates

  Note over App,SA: runtime updates
  App->>Store: setState / action
  Store->>Store: apply state update
  Store->>SA: setItem(name, JSON.stringify({ version, state }))
```

## Persist options

| Option | Purpose |
|---|---|
| `name` | Storage key. Required. |
| `storage` | Async storage adapter. Required. |
| `version` | Persisted schema version. Defaults to `1`. |
| `partialize(state)` | Persist only selected fields. |
| `merge(persisted, current)` | Custom hydration merge. Defaults to a shallow merge. |
| `validate(state)` | Reject persisted state before applying it. |
| `migrate(state, version)` | Convert older saved payloads when the version changed; may be async. |
| `skipHydration` | Skip startup hydration; call `store.persist.rehydrate()` manually. |
| `onRehydrateStorage(state)` | Called before hydration; return a callback to run afterwards. |
| `onHydrate(state)` | Called when hydration starts. |
| `onHydrated(state)` | Called when hydration succeeds. |
| `onFinishHydration(state)` | Called after hydration succeeds or fails. |
| `onError(error, operation)` | Centralized load/save error handling. |

### Version and unversioned payloads

A current payload is stored as:

```json
{
  "version": 2,
  "state": { "theme": "dark" }
}
```

- A stored version that differs from the current version runs `migrate` when
  provided. Without `migrate`, the payload is rejected and defaults stay.
- A payload without a numeric version is treated as unversioned state and loaded
  without migration.
- A non-numeric `version` field is also treated as unversioned state.
- An upgraded payload is written back with the current version.
- `validate` runs after migration and before merge.

### Persist API

```ts
await store.persist?.rehydrate();
store.persist?.hasHydrated();
await store.persist?.clearStorage();

const stop = store.persist?.onFinishHydration((state) => {
  console.log("hydrated", state);
});

store.persist?.getOptions();
```

`clearStorage()` removes the stored key and invalidates an in-flight hydration,
so a late load cannot re-apply stale state. It does not reset the in-memory
store.

## Hydration races and pending updates

Loading saved state is asynchronous. Updates made before hydration finishes are
queued:

- If stored state is applied, pending updates replay on top of it.
- Functional updates compound against the hydrated state.
- Absolute object updates intentionally override the stored base for those keys.
- If no stored state is applied, the current in-memory state remains the base.
- The latest requested hydration wins; stale loads are discarded.

Updates made inside `onRehydrateStorage` callbacks are persisted normally.

## Storage adapters

### JSON storage

```ts
import { createJSONStorage } from "@kiranojhanp/signalry";

const localStorageAdapter = createJSONStorage(() => localStorage);
const sessionStorageAdapter = createJSONStorage(() => sessionStorage);
```

`createJSONStorage` accepts any `Storage`-compatible object, including a
synchronous in-memory shim. `persist` handles serialization, so the adapter
receives one string and does not encode it twice. Double-encoded payloads from
earlier writes remain readable.

### IndexedDB

```ts
import { createIndexedDBStorage } from "@kiranojhanp/signalry";

const indexedDBAdapter = createIndexedDBStorage("my-app", "kv", 1);
// ...
indexedDBAdapter.close();
```

One connection is cached per adapter and reused. Writes resolve after the
transaction completes. Call `close()` during teardown to release the connection.

### Adapter interface

```ts
interface StorageAdapter {
  getItem(key: string): Promise<unknown | null>;
  setItem(key: string, value: unknown): Promise<void>;
  removeItem?(key: string): Promise<void>;
}
```

If `removeItem` is unavailable, `clearStorage()` falls back to writing an empty
string.

## Security and validation

Persisted data is untrusted input. Use `validate()` when the shape is important,
and prefer a schema validator over hand-written checks for complex state.
`setState` validates keys before mutation and ignores inherited enumerable
properties, but that is not a substitute for domain validation.

## Common mistakes

- Loading saved state is asynchronous. Use `store.hydrated`,
  `store.persist?.hasHydrated()`, or `useStoreHydration()` to handle the first
  render.
- Read a field with `store.field.value`, or destructure it with
  `const [read] = store.field`.
- Unknown keys passed to `setState` are ignored with a warning.
- If a subscriber throws, `onSubscriberError` can handle it in one place.
- IndexedDB adapters reuse one connection; call `close()` during teardown.
- Saves are asynchronous. A failed save is reported through `onError`, not
  thrown from the update call.
