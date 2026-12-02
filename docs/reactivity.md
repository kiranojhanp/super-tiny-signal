# reactivity internals

The runtime lives in `src/core/reactive`. It uses intrusive dependency edges
and monotonic versions instead of allocating a `Set` per effect run.

## dependency tracking flow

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

## signals

`signal<T>()` returns a `Signal<T>` object.

- `.value` reads and tracks the current consumer.
- `.value = next` writes, then the host drains affected effects synchronously.
- `[Symbol.iterator]` yields `[get, set]`, so `const [count, setCount] = signal(0)` still works.
- `.peek()` reads without tracking.
- `.subscribe(fn)` is a convenience effect over the value.
- Default comparison is `Object.is`; pass `{ equals }` for a custom check.
- The signal is branded with `Symbol.for("super-tiny-signal")`.

## effects and scheduler

`effect(fn)` runs immediately, then on every committed dependency change.

- The host keeps a FIFO ring of woken watchers and drains it in the same task.
- `batch(fn)` holds delivery until the outermost batch completes and returns the
  callback's value.
- A direct-signal `A → B → A` batch wakes signal subscribers; computeds use
  version cutoffs, so an ABA change through a computed does not rerun effects.
- The kernel validates versions before a watcher runs, so a diamond or a batch
  that reverts to the same value does not duplicate work.
- A per-drain guard stops an effect that keeps waking itself
  (`Effect flush exceeded maximum iterations (100)`).
- `flushEffects()` remains as an awaitable compatibility shim; delivery is
  already synchronous.

## computed values

`computed<T>()` returns a lazy `Computed<T>` object; `derived<T>()` returns the
callable `() => T` form.

- A computed recomputes on demand when a source version changes.
- Downstream effects only run when the computed's committed value changes.
- `{ equals }` implements a cutoff: the previous value is kept when equal.
- Evaluation depth is capped at 1,024 computed frames; deeper graphs throw a clear depth error instead of overflowing the stack.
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

## async computed

`asyncComputed(fn)` returns a signal-like value with lifecycle signals:

- `value` — the last successful value
- `pending` — true while a promise is in flight
- `settled` — true after the first settlement
- `failed` / `error` — latest failure state
- `dispose()` — stop tracking and ignore in-flight results

Dependencies read before the first `await` are tracked. Read dependencies before
awaiting; async reads after an await cannot be tracked.

## practical tips

- Use `batch` around grouped writes.
- Prefer `computed` for derivations instead of duplicating state.
- Use `peek()` when you must read without creating a dependency.
- Effects are synchronous; `await flushEffects()` is only needed for the
  historical store-notification queue.
