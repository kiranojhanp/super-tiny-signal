# store and persistence

This doc covers how `createStore` manages state and how `persist` saves it.

## createStore lifecycle

At creation time:

1. Your initializer returns a state object with fields and actions.
2. Non-function fields are wrapped in Signal objects.
3. Function fields are kept as store methods/actions.
4. The returned store is frozen and extended with helpers:
   - `getState()`
   - `getInitialState()`
   - `setState(...)`
   - `subscribe(listener)` / `subscribe(selector, listener, options?)`

```mermaid
flowchart TD
  A[initializer set/get => state object] --> B[wrap non-function fields in Signal objects]
  B --> C[attach actions unchanged]
  C --> D[attach getState setState subscribe]
  D --> E[freeze store object]
```

## updates and subscribers

`setState` accepts either:

- a partial object (`{ count: 1 }`)
- an updater function (`prev => ({ count: prev.count + 1 })`)

For each changed key:

- Signal-backed keys compare old/new values.
- Equality check uses `deepEqual` when `deepEquality: true`; otherwise `Object.is`.
- If changed, the signal value is updated through `.value`.
- After updates, store subscribers are notified through a microtask queue.

Core effects flush synchronously; store subscriber notifications are coalesced in a microtask.

### Subscriptions

```ts
store.subscribe((state, previousState) => {
  console.log(previousState.count, "->", state.count);
});

const unsubscribe = store.subscribe(
  (state) => state.count,
  (count, previousCount) => console.log(count, previousCount),
  { equalityFn: Object.is, fireImmediately: true }
);
```

## persistence flow

`persist(initializer, { name, storage })` wraps a store initializer.

On startup:

- It asynchronously calls `storage.getItem(name)`.
- If data is found, it parses and hydrates state with `set(...)`.

On each persisted set:

- It performs the original `set(...)`.
- It applies `partialize` if configured.
- It saves one JSON payload: `{ version, state }`.

```mermaid
sequenceDiagram
  autonumber
  participant App as app
  participant Store as persisted store
  participant SA as storage adapter

  Note over Store,SA: startup hydration
  Store->>SA: getItem(name)
  SA-->>Store: stored payload or null
  Store->>Store: parse and set state

  Note over App,SA: runtime updates
  App->>Store: setState/update action
  Store->>Store: apply state update
  Store->>SA: setItem(name, JSON.stringify(getState()))
```

## Persist options

| Option | Purpose |
|---|---|
| `version` | Persisted schema version. Defaults to `1`. |
| `partialize(state)` | Persist only selected fields. |
| `merge(persisted, current)` | Custom hydration merge. Defaults to shallow merge. |
| `validate(state)` | Reject persisted state before applying it. |
| `migrate(state, version)` | Convert old versions; may be async. |
| `skipHydration` | Skip startup hydration; call `store.persist.rehydrate()` manually. |
| `onRehydrateStorage(state)` | Return a callback to run after hydration succeeds or fails. |
| `onHydrate` / `onFinishHydration` | Convenience lifecycle callbacks. |
| `onHydrated` / `onError` | Existing completion/error callbacks. |

### Persist API

```ts
await store.persist?.rehydrate();
store.persist?.hasHydrated();
await store.persist?.clearStorage();
const stop = store.persist?.onFinishHydration((state) => {});
```

## adapter options

- `createJSONStorage(() => localStorage)` for browser local storage.
- `createIndexedDBStorage(dbName, storeName)` for IndexedDB.

Both implement a common async adapter interface:

```ts
interface StorageAdapter {
  getItem(key: string): Promise<any | null>;
  setItem(key: string, value: any): Promise<void>;
  removeItem?(key: string): Promise<void>;
}
```

`persist` owns serialization: adapters receive one JSON string, so values are not double-encoded. Legacy double-encoded payloads are still readable.

## gotchas

- Hydration is async. Use `store.hydrated`, `store.persist.hasHydrated()`, or `useStoreHydration()` to handle the initial render.
- Functional updates made before hydration replay on top of stored state. Absolute object updates (`set({ n: get().n + 1 })`) capture their value before hydration and intentionally override the stored base.
- IndexedDB adapters reuse one connection; call the adapter's `close()` during teardown.
- Unknown keys passed to `setState` are ignored with a warning.
- If a subscriber throws, `onSubscriberError` can centralize handling.
- Read store fields with `store.field.value` (or destructure with `const [read] = store.field`).
