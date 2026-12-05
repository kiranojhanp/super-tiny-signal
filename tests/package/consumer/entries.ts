// This file is typechecked against the built package through its exports map.
import {
  action,
  asyncComputed,
  batch,
  computed,
  createRoot,
  deepEqual,
  effect,
  getOwner,
  isComputed,
  isCycleError,
  isSignal,
  onCleanup,
  ReactiveError,
  runWithOwner,
  shallow,
  signal,
  TimeoutError,
  toPromise,
  until,
  untracked,
  type ComputedFn,
  type Owner,
  type ReadonlySignal,
} from "@kiranojhanp/signalry/core";
import {
  createStore as createCoreStore,
  type PersistApi,
  type Store,
} from "@kiranojhanp/signalry/store";
import {
  createIndexedDBStorage,
  createJSONStorage,
  persist,
  type PersistenceOptions,
  type StorageAdapter,
} from "@kiranojhanp/signalry/persist";
import { bindAttr, bindText, effectOn, on } from "@kiranojhanp/signalry/dom";
import { useEffect, useMemo, useState } from "@kiranojhanp/signalry/hooks";
import {
  Provider,
  useAsyncComputed,
  useHydrateStore,
  useSignalValue,
  useStoreSelector,
} from "@kiranojhanp/signalry/react";
import {
  devtools,
  getDevtoolsBus,
  inspectComputed,
  inspectSignal,
  type DevtoolsBus,
  type DevtoolsEvent,
  type DevtoolsStore,
} from "@kiranojhanp/signalry/devtools";
import {
  createStore as createRootStore,
  signal as rootSignal,
  type ComputedSignal,
  type Store as RootStore,
} from "@kiranojhanp/signalry";

const count = signal(0);
const doubled = computed(() => count.value * 2);
const increment: ComputedFn<number> = (previous) => (previous ?? 0) + 1;
const incremented = computed(increment);
const stop = effect(() => void doubled.value);
stop();
batch(() => {
  count.value = 1;
});
action(() => 1)();
untracked(() => count.peek());
const asyncValue = asyncComputed(async () => 1);
void asyncValue.refresh();
const settlement: Promise<void> | undefined = asyncValue.settlement;
void until(() => count.value > 0);
void toPromise(count);
count.trigger();
count.update((previous) => previous + 1);
doubled.refresh();
incremented.refresh();
const cyclic: boolean = isCycleError(new ReactiveError("CYCLE", "Cycle detected"));
const flushError: ReactiveError = new ReactiveError("EFFECT_FLUSH", "Effect flush");
const timeoutError: TimeoutError = new TimeoutError();
void settlement;
void cyclic;
void flushError;
void timeoutError;
void deepEqual({ a: 1 }, { a: 1 });
void shallow({ a: 1 }, { a: 1 });

const store: Store<{ count: number }> = createCoreStore(() => ({ count: 0 }));
store.setState({ count: 1 });
const persistApi: PersistApi<{ count: number }> | null | undefined = store.persist;

type CounterState = { count: number; increment: () => void };
const typedStore = createCoreStore<CounterState>((set, get) => ({
  count: 0,
  increment: () => set({ count: get().count + 1 }),
}));
const fieldValue: number = typedStore.count.value;
const fieldPeek: number = typedStore.count.peek();
const plainState: CounterState = typedStore.getState();
void fieldValue;
void fieldPeek;
void plainState;
useSignalValue(typedStore.count);
typedStore.setState({ count: 2 });
// @ts-expect-error store methods cannot be replaced through setState
typedStore.setState({ increment: () => {} });

const curriedStore = createCoreStore<CounterState>()((set, get) => ({
  count: 0,
  increment: () => set({ count: get().count + 1 }),
}));
curriedStore.increment();

const readonlySignal: ReadonlySignal<number> = count;
const isComputedValue: boolean = isComputed(doubled);
const isSignalValue: boolean = isSignal(count);
void readonlySignal;
void isComputedValue;
void isSignalValue;

let rootOwner: Owner | null = null;
const disposeRoot = createRoot((dispose) => {
  rootOwner = getOwner();
  onCleanup(() => {});
  effect(() => {});
  return dispose;
});
if (rootOwner !== null) runWithOwner(rootOwner, () => {});
disposeRoot();

const storage: StorageAdapter = {
  getItem: async () => null,
  setItem: async () => {},
};
const options: PersistenceOptions<{ count: number }> = {
  name: "counter",
  storage,
};
void persist(() => ({ count: 0 }), options);
void createJSONStorage(() => localStorage);
void createIndexedDBStorage("db", "store");

void bindText;
void bindAttr;
void effectOn;
void on;
void useState;
void useMemo;
void useEffect;
void Provider;
void useSignalValue;
void useStoreSelector;
void useHydrateStore;
void useAsyncComputed;

const dev: DevtoolsStore<{ count: number }> = devtools(store, { name: "counter" });
const devBus: DevtoolsBus = getDevtoolsBus();
const event: DevtoolsEvent | undefined = devBus.getEvents()[0];
void event;
void inspectSignal(count);
void inspectComputed(doubled);
void persistApi;

const rootStore: RootStore<{ count: number }> = createRootStore(() => ({ count: 0 }));
void rootStore;
const rootCount = rootSignal(0);
void rootCount;
const computedSignal: ComputedSignal<number> = doubled;
void computedSignal;
