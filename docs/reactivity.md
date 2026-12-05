# Reactivity internals

Read this page when you need to understand why an update ran, why an effect was
skipped, or what the scheduler guarantees. It describes the runtime internals;
you do not need it to use the library.

The runtime lives in `src/core/reactive` and keeps the public API intentionally
small. Each signal keeps a linked list of the effects and computed values that
read it, plus a counter that changes on every write. That avoids allocating a
new set on every effect run.

## Contents

- [Dependency tracking flow](#dependency-tracking-flow)
- [Signals](#signals)
- [Effects and the scheduler](#effects-and-the-scheduler)
- [API shape: `.value` is standard](#api-shape-value-is-standard)
- [Computed values](#computed-values)
- [Async computed](#async-computed)
- [Stores and batching boundary](#stores-and-batching-boundary)
- [DOM bindings and cleanup](#dom-bindings-and-cleanup)
- [Practical tips](#practical-tips)

## Dependency tracking flow

```mermaid
sequenceDiagram
  autonumber
  participant App as app code
  participant Sig as signal
  participant Q as kernel graph
  participant H as host queue
  participant Eff as effect

  App->>Eff: effect(() => read())
  Eff->>Q: enter tracking pass
  Q->>Sig: read value, record/refresh edge
  App->>Sig: write(newValue)
  Sig->>Q: bump version, mark subscribers
  Q->>H: wake affected watchers
  H->>Eff: drain synchronously
  Eff->>Q: validate versions, run at most once
```

## Signals

`signal<T>(initial, options?)` returns a `Signal<T>` object.

- `.value` reads the value and records that the current effect depends on it.
- `.value = next` writes, then runs affected effects before returning.
- Destructure a signal into a getter and setter:
  `const [count, setCount] = signal(0)`.
- `.peek()` reads without creating a dependency.
- `.update(fn)` writes `fn(current)`.
- `.trigger()` forces dependents to re-read after an in-place mutation of an
  array or object, without replacing the value.
- `.subscribe(fn)` runs immediately and then on every committed change.
- The default comparison is `Object.is`; pass `{ equals }` to customize it.
- The library marks signals with `Symbol.for("signalry")` so other
  copies can recognize them.
- A signal also works with `toJSON()` and string coercion.

If your equality function says the values are the same, the write is skipped:

```ts
const user = signal(
  { id: 1, name: "Ada" },
  { equals: (a, b) => a.id === b.id },
);

user.value = { id: 1, name: "Grace" }; // no write; ids match
```

## Effects and the scheduler

`effect(fn)` runs immediately and then on every committed dependency change.

- The scheduler queues effects that need to rerun and drains them in the same
  task.
- Each effect run is an owner. Nested effects and `onCleanup()` callbacks
  registered during the run are disposed before the next run and when the
  effect is stopped.
- `createRoot(fn)` creates an independent owner; `fn` receives a disposer that
  tears down everything created inside it. `getOwner()` and `runWithOwner()` are
  available for code that attaches to an owner later.
- `batch(fn)` holds delivery until the outer batch completes and returns the
  callback’s value.
- If a batch changes a value and then changes it back, plain signal listeners
  still run. Computed values compare versions, so an effect that only reads the
  computed does not rerun.
- Before an effect runs, the runtime checks whether its inputs actually changed.
  A diamond or a batch that ends at the old value does not run it twice.
- If an effect keeps waking itself, the runtime stops after 100 iterations with
  a clear error (`Effect flush exceeded maximum iterations (100)`).
- Effect disposers implement `Symbol.dispose`.
- `flushEffects()` is an internal scheduler helper. There is no public promise
  to await for normal effect delivery because effects are synchronous.

## API shape: `.value` is standard

New code should use the object accessors:

```ts
const count = signal(0);
const doubled = computed(() => count.value * 2);

count.value = 1;
console.log(doubled.value);
```

Two alternate API forms are also supported:

- Tuple signals: `const [read, write] = signal(0); read(); write(1)`.
- Callable derived values: `const read = derived(() => count.value * 2); read()`.

The framework-agnostic hooks in `@kiranojhanp/signalry/hooks` also return callable
getters (`useMemo` returns `() => T`, `useState` returns `[get, set]`). These
forms are supported and documented, but `.value` is the standard API because it
is directly typed, has no extra call layer, and makes reads versus writes
obvious. Tuple and callable forms allocate a wrapper, so treat them as secondary
helpers rather than the primary surface. The root entry also re-exports the
hooks; prefer `@kiranojhanp/signalry/hooks` for new framework-agnostic code.

`untracked(fn)` runs a callback without recording dependencies. `action(fn)`
wraps a function so its writes are batched and its reads are untracked.

```ts
import { action, signal } from "@kiranojhanp/signalry";

const a = signal(0);
const b = signal(0);

const update = action((next: number) => {
  a.value = next;
  b.value = next * 2;
});
```

## Computed values

`computed<T>(fn, options?)` derives a value from other signals.
`derived<T>(fn)` returns the same idea as a callable function.

- The compute function receives its previous committed value as `prev`, so a
  derived object can keep its identity when the new value is equivalent.
- A computed recalculates when you read it after a source changed.
- Effects that read the computed run only when its committed value changes.
- `refresh()` forces a recomputation. Observers rerun only if the value changes.
- `{ equals }` acts as a cutoff: equal values keep the previous value and version.
  It applies to every run after the first, including when the previous value is
  `undefined`.
- Evaluation stops at 1,024 computed frames with a clear depth error instead of
  overflowing the stack.
- `{ eager: true }` keeps a hidden subscriber so the value stays warm.
- `{ unobserved }` runs when the computed loses its last observer.
- Writing to a computed throws (`Cannot set value of a computed signal`).
- A computed detaches from its sources when its last observer is disposed. The
  cached value is kept, and the next read recomputes. `dispose()` also releases
  an unobserved eager or direct-read computed immediately.
- Errors are stored. The next source change retries, and `value` rethrows until
  a run succeeds.

```mermaid
flowchart LR
  A[source version changes] --> B[computed marked stale]
  B --> C{read or effect validation}
  C --> D[recompute]
  D --> E{equals cutoff?}
  E -- equal --> F[keep previous version]
  E -- changed --> G[bump version, run dependents]
```

## Async computed

`asyncComputed(fn, options?)` runs an async function and gives you signals for
its value and status. `fn` receives an `AbortSignal`; the runtime aborts it when
the run is replaced, aborted manually, or disposed.

```ts
const user = asyncComputed(
  async (signal) => {
    const id = userId.value; // tracked before the first await
    const response = await fetch(`/api/users/${id}`, { signal });
    return response.json();
  },
  {
    initialValue: undefined,
    equals: (a, b) => a?.id === b?.id,
    // Optional external cancellation:
    signal: requestController.signal,
  }
);
```

Lifecycle:

- `value` — the retained last successful value, or `initialValue` before the
  first success.
- `pending` — true while the latest promise is in flight.
- `settled` — true after the first settlement.
- `failed` / `error` — latest failure state; `error` clears on success.
- `settlement` — the current run's stable promise, or `undefined` when idle.
- `abort()` — abort the in-flight run, keep the last successful value, and leave
  dependency tracking active for a later change or `refresh()`.
- `refresh()` — start a fresh run even when no tracked dependency changed, and
  return a promise that resolves when that run settles.
- `until(predicate, options?)` — await a reactive condition becoming truthy,
  with optional `timeout` and abort `signal`.
- `dispose()` — stop tracking, abort the current run, and ignore late results.

Read signals before the first `await`. Async reads after an await cannot be
tracked, so reactive inputs read later will not trigger a re-run.

A dependency change aborts the previous run through its `AbortSignal` and
supersedes it. Results and rejections from stale runs are ignored, so an
`AbortError` from a superseded fetch does not overwrite the current value or set
`failed`. Values are only replaced by a successful latest run; failures retain
the last success.

## Stores and batching boundary

Store state fields are signals. `setState()` checks every key before changing
anything, then updates the changed signals. Store subscribers are notified
through a microtask queue, while core effects still run synchronously. The queue
batches several writes into one subscriber notification without delaying the
reactive graph.

### Snapshot cache and invalidation

`getState()` caches the plain snapshot object and returns the same reference
until a write invalidates it. A store-level version counter is compared with the
snapshot’s version. `getInitialState()` still returns the original snapshot.

Updates are applied incrementally. Each committed write records its key and new
value in a pending map and bumps the version; the next `getState()` copies the
previous snapshot and applies only those keys instead of unwrapping every signal
in the store. This matters for large stores: a 1,000-key store updates its
snapshot by copying the object and assigning the changed keys, not by walking
every signal.

Invalidation is immediate, including inside a batch:

- `setState()` writes signal fields, and each committed signal write notifies
  the store's write listener with its key and value.
- Direct writes such as `store.count.value = 1` use the same path.
- Computed fields, whose changes are derived rather than written directly, keep
  a small watcher effect because there is no write event to hook.

Signal fields do not allocate one graph watcher per key. A 2,000-key store
therefore has no 2,000-node dependency graph; it has one cheap write-listener
registration per field. The write listener records the changed key and schedules
the microtask notification. Store subscribers still batch through that
microtask, so a batch produces one notification with one consistent snapshot.

### `Signal.subscribe` fast path

`Signal.subscribe()` uses a plain listener set instead of allocating a watcher
node per listener:

- The listener runs immediately with the current value.
- Outside a batch, writes notify listeners synchronously after the reactive
  graph drains.
- Inside `batch()`, the signal is added to a pending set and listeners run once
  at batch end with the final value, so it behaves the same as an effect would.
- Listener reads are untracked, errors are isolated, and unsubscribing during a
  notification takes effect immediately.

The scheduler exposes an internal post-batch hook for this. Store subscriptions
were already a plain listener collection; they still batch through a microtask
so persistence and selectors observe one committed state per batch.

## DOM bindings and cleanup

`bindText`, `bindAttr`, and `on` register their disposer against the bound node.
A `MutationObserver` cleans bindings when a node is removed from the document.
A node that is moved within the same mutation batch keeps its bindings.

## Errors

Runtime guards throw `ReactiveError` with a stable `code`:

- `EVALUATION_DEPTH` — a computed chain passed 1,024 frames.
- `EFFECT_FLUSH` / `LISTENER_FLUSH` — a delivery loop did not settle.
- `CYCLE` — reserved for cycle guards in diagnostic builds.
- `TIMEOUT` — `until()` timed out via `TimeoutError`.

Use `isCycleError(error)` instead of matching message text. Ordinary effect
failures are still logged and isolated; cycle and flush errors reach the caller.

## Practical tips

- Use `batch()` around grouped writes.
- Prefer `computed()` for derivations instead of duplicating state.
- Use `peek()` when you must read without creating a dependency.
- Use `untracked()` or `action()` at integration boundaries where reads should
  not subscribe.
- Do not rely on `flushEffects()` as a public API; effects are synchronous.
