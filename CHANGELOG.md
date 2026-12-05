# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- `createRoot(dispose => ...)`, `onCleanup()`, `getOwner()`, and
  `runWithOwner()` for explicit ownership and cleanup.
- Effects own the nested effects and `onCleanup()` callbacks created during a
  run. They are disposed before the next run and when the effect is stopped.
- `isComputed()` and `isSignal()` are exported from the core entry, and
  `ReadonlySignal<T>` is available as the readable half of a signal.
- `createStore<State>()(initializer)` as an inference-friendly curried form.
- `AbortSignalLike` so core declarations no longer require the DOM lib.
- `signal.update(fn)` and `signal.trigger()` for updater writes and in-place
  mutations. `computed.refresh()` forces a recomputation.
- Computed functions now receive their previous committed value, and
  `computed(..., { unobserved })` runs when the last observer leaves.
- `asyncComputed.settlement` and a promise-returning `refresh()` so callers can
  await the run they started.
- `until(predicate, { timeout, signal })` awaits a reactive condition turning
  truthy.
- Structured errors: `ReactiveError` with a stable `code` (`EVALUATION_DEPTH`,
  `EFFECT_FLUSH`, `LISTENER_FLUSH`, `CYCLE`), `TimeoutError`, and
  `isCycleError()`. Error recovery no longer depends on message text.

### Changed

- **Breaking:** Renamed the package from `super-tiny-signal` to
  `@kiranojhanp/signalry`. Update imports and subpaths to
  `@kiranojhanp/signalry`, `@kiranojhanp/signalry/react`, and so on. npm
  requires the scope because the unscoped `signalry` name is too similar to an
  existing package. The signal brand symbol is now `Symbol.for("signalry")`,
  and the devtools global is now `window.__SIGNALRY__`.
- Store fields are now typed as signals: `store.field.value`,
  `store.field.peek()`, and `useSignalValue(store.field)` typecheck. `getState()`
  and `getInitialState()` keep returning the plain state object.
- `setState()` excludes method fields at the type level.
- Core no longer imports the DOM cleanup registry. `effect()` dropped its
  `scope?: Node` parameter; use `effectOn(node, fn)` from the DOM entry for a
  node-scoped effect.
- Core declarations no longer reference DOM `Node` or `AbortSignal` types, so
  Node/SSR consumers can typecheck without the DOM lib.
- Size: a cleanup pass removed dead diagnostics code, unused capacity/metric
  helpers, error subclasses, and the duplicate `TimeoutError` in core. The
  root/core entry settles at 11.80 kB minified / 4.16 kB gzip, down from the
  12.34 kB peak. The listener fast path is retained for many-listener fanout.
  `./dom` grows by roughly 0.6 kB minified
  because its bindings now include effect ownership. The baseline was updated.

### Fixed

- `onCleanup()` callbacks and nested effects no longer leak after an effect
  reruns or is disposed.
- A computed now detaches from its sources when its last observer is disposed,
  instead of staying subscribed until the source is collected. The cached value
  remains; the next read recomputes. `computed.dispose()` releases an
  unobserved eager or direct-read computed immediately.
- A computed's custom `equals` now applies after the first run even when the
  previous value is `undefined`; it previously skipped equality forever in that
  case.

## [0.2.3] - 2026-12-05

### Fixed

- Redux DevTools now detects the real browser extension, which exposes
  `window.__REDUX_DEVTOOLS_EXTENSION__` as a callable store enhancer with a
  `.connect` method rather than a plain object. Previously the extension was
  never detected, so DevTools reported "No store found".
- `PAUSE_RECORDING` honors the explicit `status` sent by the extension instead
  of blindly toggling recording state.

## [0.2.2] - 2026-12-05

### Added

- Redux DevTools integration now supports explicit action arguments and action
  objects on `setState`, plus `RESET` / `COMMIT` / `ROLLBACK` / `IMPORT_STATE` /
  `PAUSE_RECORDING` controls and `store.devtools.cleanup()`.

## [0.2.1] - 2026-12-05

This is the next release after `0.1.2`. It supersedes the stale `0.2.0` tarball
that exists on npm from an earlier build; `0.1.2` remains the previous `latest`.

### Performance

- `store.getState()` now returns a cached snapshot until a write invalidates it.
  A store-level version counter is bumped by `setState()` and by direct field
  writes (`store.count.value = n`); `getInitialState()` still returns the
  original snapshot. `store.getState()` x1,000,000 drops from 397.89 ms to
  4.71 ms.
- Signal-backed store fields now use a cheap write listener instead of one
  reactive watcher effect per key, removing 2,000 graph nodes from a 2,000-key
  store. Computed fields keep a watcher because they have no write event.
- `Signal.subscribe()` now uses a plain listener set notified once per batch
  instead of allocating a watcher node per listener. The 1,000-listener fanout
  drops from 3.07 ms to 0.69 ms (Zustand: 1.27 ms), and unsubscribing during
  notification is honored.
- `store.setState` x100,000 drops from 46.11 ms to 5.51 ms (Zustand: 7.44 ms)
  after avoiding a snapshot rebuild on every write.
- Store snapshots now update incrementally: writes record changed keys and the
  next `getState()` copies the previous snapshot and applies only those keys
  instead of unwrapping every signal. Selector notification x100,000 drops from
  63.07 ms to 34.70 ms, and store fanout reaches parity with Zustand at 1.44 ms.
- `useStoreSelector` now uses a Zustand-style snapshot fast path for the default
  `Object.is` comparator and only keeps the cached equality path for custom
  comparators. The React 1,000-component selector workload drops from 72.80 ms
  to 49.21 ms versus Zustand's 47.35 ms (~1.5x to ~1.05x).
- Added the fine-grained `useSignalValue(store.field)` pattern to the React
  benchmark; it measures 35.87 ms and matches Legend-State's `useSelector`
  (34.61 ms) by subscribing to one field signal instead of fanning out through
  the whole store.
- Store notifications remain microtask-coalesced. Synchronous-at-batch-end
  delivery was benchmarked and rejected: it was slower in the React workload and
  caused render-phase update warnings in forced hydration.
- Added native store/subscription benchmarks and `benchmarks/react.bench.tsx`.
  The React harness now interleaves variants and includes Legend-State for
  context. Full before/after tables are in `benchmarks/README.md`.

### Added

- `super-tiny-signal/devtools` entry (dev-only, opt-in):
  - Typed event bus on `window.__SUPER_TINY_SIGNAL__` for store actions, signal
    writes, computed/effect runs, batch boundaries, hydration lifecycle, and
    errors.
  - `devtools(store, { name, actionName?, enabled? })` store middleware with
    named actions, `store.action(name, fn)`, automatic Redux DevTools connection,
    and time travel by replaying `setState`.
  - `inspectSignal(signal, name?)` and `inspectComputed(computed, name?)` with
    disposers; signal names fall back to the existing `{ name }` option.
  - Automatic `hydration:start` / `hydration:finish` events for persisted stores.
  - The root entry does not import devtools; core pays only a null batch-hook
    check when the entry is unused.
  - Redux extension lookup falls back to `globalThis` when `window` exists
    without an extension.
- `asyncComputed(fn, { initialValue, equals, signal })` now receives an
  `AbortSignal`, aborts superseded runs when dependencies change, and exposes
  `abort()` and `refresh()` while retaining the last successful value.
- `useAsyncComputed(fn, options?)` returns `{ value, pending, error, refresh }`,
  starts after mount, and aborts on unmount.
- `toPromise(signal | computed | getter)` for one-shot React 19 `use()` reads,
  without importing React.
- Per-request SSR tests covering `Provider` + `useHydrateStore`, overlapping
  requests, non-suspending server snapshots, and the one-time
  `setDefaultStore()` warning after server rendering begins.
- `examples/react-vite` and `examples/vanilla`; both typecheck and build in CI.
- `docs/signals-proposal.md` documents the TC39 proposal position: Stage 1, no
  API rename, no adapter until the shape stabilizes.
- `docs/reactivity.md` names `.value` as canonical and documents tuple/callable
  forms as compatibility helpers.
- Tests for event shape, action naming, time travel, hydration events, and
  disabled mode.
- Tests for snapshot identity and direct-write invalidation, per-field watcher
  removal, coalesced notifications, unsubscribe during notification,
  `onSubscriberError` isolation, and batched `Signal.subscribe` delivery.
- Tests for async-computed abort, supersede, refresh, external cancellation,
  disposal, initial values, equality, and `toPromise`.

### Fixed

- The root and React entry points now share one runtime. Before this change the
  build bundled a private copy of the reactive engine into each entry, so a
  signal created with `super-tiny-signal` never updated `useSignalValue` from
  `super-tiny-signal/react`. Added `tests/package/cross-entry.test.tsx` (runs
  against built output after `bun run build`) and wired it into CI.

### Packaging / release

- Replaced tsup with tsdown (Rolldown-based) code-split builds. ESM and CJS
  entries share hashed runtime chunks, so every entry uses one engine instance.
  In the bundler bake-off this cut published JS from 31.6 kB to 21.7 kB gzip
  (~31%) and consumer core bundles from 4.41 kB to 4.03 kB gzip (~9%) versus the
  previous tsup build.
- Added `super-tiny-signal/core`, `./store`, `./persist`, `./dom`, and `./hooks`
  exports alongside `./react` and `./devtools`. The root entry re-exports the
  framework-agnostic subpaths for compatibility.
- Added a committed size baseline (`size-baseline.json`) and `bun run test:size`,
  which bundles a representative consumer for every entry with `Bun.build` and
  fails CI when minified or gzip bytes grow more than 5%. `bun run size` prints
  the table; `bun run size:update` refreshes the baseline.
- Source maps are no longer published. The tarball drops from ~141 kB to ~72 kB
  packed (~538 kB to ~224 kB unpacked) with no consumer-bundle change. Use
  `bun run build:debug` for a local build with maps.
- Added a consumer typecheck against the built declarations
  (`bun run test:types:package`) and extended dist verification to every ESM/CJS
  entry with export-name parity.
- Documented the single-runtime design, subpath imports, and measured size table
  in `README.md`, `docs/README.md`, and `docs/getting-started.md`, and clarified
  the recommended root-signal/React-hook import style in `docs/react.md`.
- Reworked the documentation entry points: the README now leads with the
  one-graph value proposition, progressive examples, and honest size/perf
  highlights; `docs/README.md` is a task-oriented docs home; and
  `docs/architecture.md` holds the module map, entry-point/runtime explanation,
  and size-budget details. Long guides now have contents lists.

## [0.1.2] - 2026-12-03

No intentional breaking API changes. This release focuses on async/persistence
features, correctness fixes, dual-format packaging, and current documentation.

### Added

- Persist options: `migrate`, `merge`, `partialize`, `skipHydration`, `validate`, `onRehydrateStorage`, `onHydrate`, and `onFinishHydration`.
- Persist API: `store.persist.rehydrate()`, `hasHydrated()`, `clearStorage()`, `onHydrate()`, `onFinishHydration()`, and `getOptions()`.
- Store `getInitialState()` and selector subscriptions with `equalityFn`/`fireImmediately`.
- Subscriber callbacks now receive `(state, previousState)`.
- `shallow` equality utility and React `useShallow` selector.
- `asyncComputed()` with `pending`, `settled`, `failed`, and `error` signals.
- Cached IndexedDB connections, queued transaction completion, `close()`, and `removeItem()`.
- Storage adapters support `removeItem`; persistence stores one JSON layer and reads legacy double-encoded data.

### Performance

- Batched signal writes now skip watchers that are already queued instead of
  re-marking and re-enqueuing them on every write. The 1M-write benchmark drops
  from ~12.1 ms to ~6.6 ms and now beats Preact Signals.
- Effects no longer allocate a per-effect error-policy wrapper. First-run
  failures are handled by the scheduler, so later failures still log without
  tearing down the effect. Creating/disposing 50k subscriptions drops from
  ~5.5 ms to ~4.3 ms.

### Fixed

- `shallow` compares Date and RegExp values structurally instead of by reference.
- Persisted payloads without a numeric version load as legacy state instead of being treated as a version mismatch.
- `bindText` survives values whose `toString()` throws.
- Deep computed chains fail with a clear depth error instead of a stack overflow.
- Pre-hydration absolute object updates and direct-signal ABA batches are documented, tested semantics instead of tracked defects.

### Removed

- `createModel()` is not part of the supported core surface; model composition should use stores or nested signals.

### Packaging / release

- Dual ESM + CJS builds for the root and `./react` entry points.
- Per-condition TypeScript declarations (`.d.ts` / `.d.cts`).
- `publint --strict`, dist entry-point import checks, and typecheck in CI.
- `sideEffects: false`, Node engine metadata, expanded package exports, and a root `LICENSE`.
- React `"use client"` boundary preserved in built output.
- Added `SECURITY.md` and `CONTRIBUTING.md`.
- Updated the README, getting-started guide, React guide, reactivity internals,
  persistence guide, migration guide, benchmark notes, and test-suite guide to
  match the current API and package formats.
- Added an advanced-examples index for async state, persistence, React selectors,
  Suspense, SSR, DOM bindings, and cross-store composition.
- Benchmarks now compare Jotai, Zustand, Legend-State, Preact Signals, and
  super-tiny-signal with Tinybench. Reflex was removed from the comparison.
- Added package-contract, persistence-lifecycle, selector, shallow-equality,
  async-computed race, and React store-switching coverage.

## [0.1.1] - 2026-12-02

### Security

- `bindAttr` now rejects `javascript:` / `vbscript:` / `data:text/html` URLs, inline `on*` handlers, and `srcdoc`.
- `setState` now validates every key before applying anything and ignores inherited enumerable keys.

### Fixed

- `deepEqual` terminates on cyclic objects and handles cyclic Maps/arrays.
- `scopeCleanup` preserves bindings when a node is moved/reconnected instead of removed.
- `persist` reports a load error and finishes hydration when an adapter returns a non-string value.
- Store updates are atomic: a rejected update no longer applies a partial state.

## [0.1.0] - 2026-12-02

### 💥 Breaking changes

- `signal()` now returns a `Signal<T>` object. Read/write through `.value`, use `.peek()`/`.subscribe()`, or destructure (`const [get, set] = signal(0)`) via `Symbol.iterator`. It is no longer an array.
- `computed()` now returns a `Computed<T>` object with `.value`. It is no longer callable; use `.value` or `derived()` when a callable getter is needed.
- Effects now flush synchronously. `flushEffects()` remains as an awaitable compatibility shim.
- Signal branding changed to `Symbol.for("super-tiny-signal")`.
- Package now exposes an `exports` map and a separate `super-tiny-signal/react` subpath. Deep imports outside the documented entry points may need updating.
- `batch()` returns the callback result.
- A signal/computed placed in a store is now recognized as reactive rather than as a method.

### 🚀 Performance

- Replaced the Set-based reactive core with a versioned, intrusive linked-graph engine (`src/core/reactive`).
- Added a native benchmark suite; the engine is at parity or faster than Preact Signals on all eight native workloads.
- Added graph integrity, fuzz, security, memory, and React performance tests.

### ✨ Added

- React adapter at `super-tiny-signal/react`: `Provider`, `useSignal`, `useSignalValue`, `useSetSignal`, `useSignalState`, `useComputed`, `useComputedValue`, `useSignalEffect`, `useStore`, `useStoreValue`, `useSetState`, `useStoreState`, `useStoreSelector`, `useStoreHydration`, `useHydrateStore`, `useStoreCallback`, and `useSignalCallback`.
- OIDC trusted-publishing release workflow, CI workflow, provenance publishing, and package-content verification.
- Async hydration signal for persisted stores and opt-in Suspense via `useStoreValue(store, { suspend: true })`.
- `untracked()`, `action()`, signal `.subscribe()`, `Symbol.dispose` on effect disposers, and store support for computed fields.
- Store and React SSR snapshots, selectors, provider isolation, and hydration helpers.

### 🐛 Fixed

- Eager computed chains no longer hang.
- Computed errors are retained and recover after a dependency changes.
- Subscription callbacks no longer create dependencies.
- Computed equality now cuts off downstream effects.
- Persisted updates are applied during hydration and replayed correctly.
- `createJSONStorage` failures are reported through `onError`.
- `deepEqual` handles Date, RegExp, Map, Set, and NaN.
- Store no-op updates no longer notify subscribers; spread updaters preserve methods.

## [0.0.2-beta.3]

### 💥 Breaking API Revision

#### Tuple Signal API + Derived Getter API
**Changed**: `signal()` now returns `[getter, setter]` instead of a mutable `Signal<T>` instance as the primary public API.

**Details**:
- `const [count, setCount] = signal(0)`
- Read with `count()`
- Write with `setCount(next)` or `setCount(prev => next)`
- New `derived(() => ...)` helper returns a callable getter for derived values

**Why**: This removes call-site ambiguity and keeps read/write intent explicit without dual-purpose call signatures.

**Files Changed**: `src/core/signal.ts`, `src/core/computed.ts`, `src/hooks/useState.ts`, `src/hooks/useMemo.ts`, `src/types/index.ts`, tests

### 🐛 Critical Bug Fixes

#### Computed Signals Not Recomputing
**Fixed**: Computed signals now properly recompute when dependencies change, even in deeply nested chains.

**Root Cause**: The `markDirty` callback was being scheduled asynchronously through the effect system, causing computed signals to return stale values when accessed immediately after a dependency changed.

**Solution**: Implemented synchronous dirty flag propagation by:
- Marking computed signals' `markDirtyEffect` with a `sync` flag
- Calling sync effects synchronously in signal setter, before scheduling async effects
- Propagating sync effects through computed chains to ensure all dirty flags are set immediately

**Impact**: This enables computed signals to work correctly in all scenarios, including:
- Simple computed values (e.g., `doubled = computed(() => count() * 2)`)
- Chained computed signals (e.g., `quadrupled = computed(() => doubled.value * 2)`)
- Complex dependency graphs with multiple levels of derivation

**Files Changed**: `src/core/signal.ts`, `src/core/computed.ts`

#### Memory Leak in Computed Signal Dependencies
**Fixed**: Computed signals now properly clean up old dependencies when recomputing.

**Root Cause**: When a computed signal's dependencies changed (e.g., conditional logic switching which signals are read), the old dependencies were not being unsubscribed, causing memory leaks and incorrect reactivity.

**Solution**: Added proper dependency cleanup in `Computed.recompute()`:
- Track all dependency signals in a `sources` Set
- Before recomputation, remove the `markDirtyEffect` from all old dependencies
- After recomputation, update the `sources` Set with new dependencies

**Files Changed**: `src/core/computed.ts`

#### useEffect Memory Leak
**Fixed**: `useEffect` now returns a disposal function instead of `undefined`.

**Root Cause**: The hook was not returning the disposal function from the underlying `effect()` call, preventing cleanup and causing memory leaks.

**Solution**: Changed `useEffect` to return the disposal function directly.

**Breaking Change**: ⚠️ Applications relying on the (incorrect) `undefined` return value may need updates, though proper usage already expected a disposal function.

**Files Changed**: `src/hooks/useEffect.ts`

#### useMemo Returning Undefined
**Fixed**: `useMemo` now returns a callable getter (`() => T`) via `derived`, preserving reactivity and matching tuple-style ergonomics.

**Root Cause**: Previous implementations alternated between returning raw values and computed wrappers, causing inconsistent behavior and API mismatch.

**Solution**: Changed `useMemo` to return `derived(fn, options)` directly, so consumers use `memo()` consistently.

**Breaking Change**: ⚠️ Code using `useMemo` must call the returned getter function (`memo()`) instead of reading `.value`.

**Files Changed**: `src/hooks/useMemo.ts`

#### Persist Middleware Race Condition
**Fixed**: State persistence now handles race conditions between hydration and setState calls.

**Root Cause**: If `setState` was called while the storage adapter was still loading persisted state, the updates could be lost or overwritten.

**Solution**: Implemented hydration tracking and queueing:
- Track hydration status with `isHydrated` flag
- Queue any `setState` calls that occur during hydration
- Apply queued updates after hydration completes
- Added `onHydrated` callback for applications to know when state is ready

**Files Changed**: `src/persist/persist.ts`, `src/types/index.ts`

#### IndexedDB Storage Type Mismatch
**Fixed**: Removed incorrect `.toString()` call and added version parameter support.

**Root Cause**: The adapter was calling `.toString()` on stored values, corrupting JSON strings. Also lacked version parameter for schema migrations.

**Solution**:
- Store values as-is (persist middleware already stringifies to JSON)
- Added `version` parameter to `createIndexedDBStorage` for database versioning

**Files Changed**: `src/persist/indexedDBStorage.ts`

### 🔧 Code Quality Improvements

#### Standardized ESM Imports
**Fixed**: All imports now use `.js` extensions for proper ESM compliance.

**Rationale**: TypeScript doesn't rewrite import paths, so even though source files are `.ts`, imports must reference the compiled `.js` extensions for runtime compatibility.

**Files Changed**: All source files

#### Infinite Loop Protection in Effects
**Added**: Effect flushing now detects and prevents infinite loops with a maximum iteration limit.

**Details**: If effects keep scheduling themselves beyond `MAX_FLUSH_ITERATIONS` (default: 100), an error is thrown to prevent application hangs.

**Files Changed**: `src/core/effect.ts`

#### Input Validation for Store Property Names
**Added**: `createStore` now validates that property names don't conflict with reserved methods.

**Details**: Throws an error if initialState contains properties named `getState`, `setState`, or `subscribe`.

**Files Changed**: `src/store/createStore.ts`

#### Consolidated Equality Functions
**Fixed**: Removed duplicate `defaultEquals` definitions.

**Details**: Now uses a single `defaultEquals` function exported from `src/utils/equality.ts`.

**Files Changed**: `src/core/signal.ts`, `src/core/computed.ts`, `src/utils/equality.ts`

#### Removed All `any` Types
**Improved**: Replaced all `any` types with proper TypeScript types (`unknown`, `T`, etc.) for better type safety.

**Details**:
- `Signal<any>` → `Signal<unknown>`
- `Record<string, any>` → `Record<string, unknown>`
- `StorageAdapter.getItem(): Promise<any>` → `Promise<unknown>`
- `deepEqual(a: any, b: any)` → `deepEqual(a: unknown, b: unknown)`
- `EqualsFn<any>` → `EqualsFn<unknown>`

**Files Changed**: `src/types/index.ts`, `src/utils/equality.ts`, `src/persist/*.ts`, `src/store/createStore.ts`

#### Fixed Store Subscription Notifications
**Fixed**: Store subscribers are now properly notified when any signal property changes.

**Details**: Added effect watchers for each signal property that trigger subscriber notifications, with guards to skip initial effect runs.

**Files Changed**: `src/store/createStore.ts`

#### Fixed flushEffects Return Type
**Improved**: `flushEffects()` now returns `Promise<void>` for proper async handling.

**Details**: Wrapped effect flushing in `Promise.resolve().then()` to ensure consistent async behavior.

**Files Changed**: `src/core/effect.ts`

### ✅ Testing

#### Added Comprehensive Test Suite
**Added**: 49 tests covering all core functionality using Bun test runner.

**Test Coverage**:
- **Signal Tests** (8 tests): Creation, updates, subscriptions, equality checks
- **Computed Tests** (10 tests): Lazy/eager modes, dependency tracking, chained computed signals
- **Effect Tests** (9 tests): Execution, cleanup, batching, infinite loop protection
- **Hook Tests** (11 tests): useState, useEffect (with cleanup), useMemo
- **Store Tests** (11 tests): State management, subscriptions, reserved property validation

**Files Added**: `tests/core/*.test.ts`, `tests/hooks/*.test.ts`, `tests/store/*.test.ts`

**Package Changes**: Added `@types/bun`, test scripts (`test`, `test:watch`)

### 📝 Documentation

#### Improved Type Definitions
**Enhanced**: Added comprehensive JSDoc comments and better type constraints throughout the codebase.

**Files Changed**: Multiple source files

### 🔄 Migration Guide

#### Breaking Changes

1. **useEffect Return Value**
   ```typescript
   // Before (incorrect)
   useEffect(() => { ... }); // returned undefined

   // After (correct)
   const dispose = useEffect(() => { ... });
   dispose(); // Properly cleanup
   ```

2. **useMemo Return Type**
   ```typescript
   // Before
   const doubled = useMemo(() => count() * 2);
   console.log(doubled.value);

   // After
   const doubled = useMemo(() => count() * 2);
   console.log(doubled()); // Returns current memoized value
   ```

3. **Signal Read/Write Syntax**
   ```typescript
   // Before
   const count = signal(0);
   count.value = 5;
   console.log(count.value);

   // After
   const [count, setCount] = signal(0);
   setCount(5);
   console.log(count());
   ```

4. **Persist Middleware**
   - If relying on synchronous hydration, use the new `onHydrated` callback:
   ```typescript
   persist(store, {
     name: 'my-store',
     storage: jsonStorage,
     onHydrated: (state) => {
       console.log('State loaded:', state);
       // Safe to use state here
     }
   });
   ```

5. **IndexedDB Version Support**
   ```typescript
   // Before
   const storage = createIndexedDBStorage('myDB', 'myStore');

   // After (with optional version)
   const storage = createIndexedDBStorage('myDB', 'myStore', 1);
   ```

### 🎯 Next Steps

- [ ] Add persistence tests
- [ ] Add API documentation
- [ ] Consider adding migration utilities for breaking changes
- [ ] Performance benchmarks

---

## [Previous Versions]

See git history for changes prior to this comprehensive refactoring.
