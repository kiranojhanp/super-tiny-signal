# Reactivity internals

The runtime lives in `src/core/reactive`. It uses intrusive dependency edges
and monotonic versions instead of allocating a fresh `Set` for every effect
run. The public API stays intentionally small.

## Contents

- [Dependency tracking flow](#dependency-tracking-flow)
- [Signals](#signals)
- [Effects and the scheduler](#effects-and-the-scheduler)
- [API shape: `.value` is canonical](#api-shape-value-is-canonical)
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

- `.value` reads and tracks the current consumer.
- `.value = next` writes, then the host drains affected effects synchronously.
- `[Symbol.iterator]` yields `[get, set]`, so `const [count, setCount] = signal(0)` works.
- `.peek()` reads without tracking.
- `.subscribe(fn)` runs immediately and then on every committed change.
- The default comparison is `Object.is`; pass `{ equals }` to customize it.
- The signal is branded with `Symbol.for("super-tiny-signal")`.
- A signal is also serializable via `toJSON()` and usable in string coercion.

Custom equality suppresses writes when it returns true:

```ts
const user = signal(
  { id: 1, name: "Ada" },
  { equals: (a, b) => a.id === b.id },
);

user.value = { id: 1, name: "Grace" }; // no write; ids match
```

## Effects and the scheduler

`effect(fn)` runs immediately and then on every committed dependency change.

- The host keeps a FIFO ring of woken watchers and drains it in the same task.
- `batch(fn)` holds delivery until the outermost batch completes and returns the
  callback's value.
- A direct-signal `A → B → A` batch wakes signal subscribers; computeds use
  version cutoffs, so an ABA change through a computed does not rerun effects.
- The kernel validates versions before a watcher runs, so a diamond or a batch
  that reverts to the same value does not duplicate work.
- A per-drain guard stops an effect that keeps waking itself
  (`Effect flush exceeded maximum iterations (100)`).
- Effect disposers implement `Symbol.dispose`.
- `flushEffects()` is an internal scheduler helper. There is no public promise
  to await for normal effect delivery because effects are synchronous.

## API shape: `.value` is canonical

New code should use the object accessors:

```ts
const count = signal(0);
const doubled = computed(() => count.value * 2);

count.value = 1;
console.log(doubled.value);
```

Two compatibility forms remain from earlier 0.1.x releases:

- Tuple signals: `const [read, write] = signal(0); read(); write(1)`.
- Callable derived values: `const read = derived(() => count.value * 2); read()`.

The framework-agnostic hooks in `super-tiny-signal/hooks` also return callable
getters (`useMemo` returns `() => T`, `useState` returns `[get, set]`). These
forms are supported and documented, but `.value` is the canonical API because it
is directly typed, has no extra call layer, and makes reads versus writes
obvious. Tuple/callable forms allocate a wrapper and are best treated as
compatibility helpers rather than the primary surface. The root entry still
re-exports the hooks for compatibility; prefer `super-tiny-signal/hooks` for new
framework-agnostic code.

`untracked(fn)` runs a callback without recording dependencies. `action(fn)`
wraps a function so its writes are batched and its reads are untracked.

```ts
import { action, signal } from "super-tiny-signal";

const a = signal(0);
const b = signal(0);

const update = action((next: number) => {
  a.value = next;
  b.value = next * 2;
});
```

## Computed values

`computed<T>(fn, options?)` returns a lazy `Computed<T>` object;
`derived<T>(fn)` returns the callable `() => T` form.

- A computed recomputes on demand when a source version changes.
- Downstream effects only run when the computed's committed value changes.
- `{ equals }` implements a cutoff: the previous value and version are kept when equal.
- Evaluation depth is capped at 1,024 computed frames; deeper graphs throw a
  clear depth error instead of overflowing the stack.
- `{ eager: true }` keeps a hidden subscriber so the value stays hot.
- Writes are blocked (`Cannot set value of a computed signal`).
- Errors are stored; the next source change retries, and `value` rethrows until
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

`asyncComputed(fn, options?)` returns a signal-like value with lifecycle
signals. `fn` receives an `AbortSignal` that is aborted when the run is
superseded, manually aborted, or disposed.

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
- `abort()` — abort the in-flight run, keep the last successful value, and leave
  dependency tracking active for a later change or `refresh()`.
- `refresh()` — start a fresh run even when no tracked dependency changed.
- `dispose()` — stop tracking, abort the current run, and ignore late results.

Dependencies read before the first `await` are tracked. Async reads after an
await cannot be tracked, so read reactive inputs before awaiting.

A dependency change aborts the previous run through its `AbortSignal` and
supersedes it. Results and rejections from stale runs are ignored, so an
`AbortError` from a superseded fetch does not overwrite the current value or set
`failed`. Values are only replaced by a successful latest run; failures retain
the last success.

## Stores and batching boundary

Store state fields are signal-backed. `setState()` validates all keys before
mutating anything, then updates changed signals. Store subscribers are notified
through a microtask queue, while core effects still flush synchronously. This
coalesces multiple writes into one subscriber notification without delaying
reactive graph correctness.

### Snapshot cache and invalidation

`getState()` caches the plain snapshot object and returns the same reference
until a write invalidates it. A store-level version counter is compared with the
snapshot's version; `getInitialState()` still returns the original snapshot.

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

Signal fields no longer allocate one graph watcher per key. A 2,000-key store
therefore has no 2,000-node dependency graph; it has one cheap write-listener
registration per field. The write listener records the changed key and schedules
the microtask notification. Store subscribers still coalesce through that
microtask, so a batch produces one notification with one consistent snapshot.

### `Signal.subscribe` fast path

`Signal.subscribe()` uses a plain listener set instead of allocating a watcher
node per listener:

- The listener runs immediately with the current value.
- Outside a batch, writes notify listeners synchronously after the reactive
  graph drains.
- Inside `batch()`, the signal is added to a pending set and listeners run once
  at batch end with the final value, preserving the effect-based contract.
- Listener reads are untracked, errors are isolated, and unsubscribing during
  notification is honored.

The scheduler exposes an internal post-batch hook for this. Store subscriptions
were already a plain listener collection; they still coalesce through a
microtask so persistence and selectors observe one committed state per batch.

## DOM bindings and cleanup

`bindText`, `bindAttr`, and `on` register their disposer against the bound node.
A `MutationObserver` cleans bindings when a node is removed from the document.
A node that is moved within the same mutation batch keeps its bindings.

## Practical tips

- Use `batch()` around grouped writes.
- Prefer `computed()` for derivations instead of duplicating state.
- Use `peek()` when you must read without creating a dependency.
- Use `untracked()` or `action()` at integration boundaries where reads should
  not subscribe.
- Do not rely on `flushEffects()` as a public API; effects are synchronous.
