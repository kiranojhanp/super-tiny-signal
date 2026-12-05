// This file is typechecked against the built package through its exports map.
import {
  action,
  asyncComputed,
  batch,
  computed,
  deepEqual,
  effect,
  shallow,
  signal,
  toPromise,
  untracked,
} from "super-tiny-signal/core";
import {
  createStore as createCoreStore,
  type PersistApi,
  type Store,
} from "super-tiny-signal/store";
import {
  createIndexedDBStorage,
  createJSONStorage,
  persist,
  type PersistenceOptions,
  type StorageAdapter,
} from "super-tiny-signal/persist";
import { bindAttr, bindText, on } from "super-tiny-signal/dom";
import { useEffect, useMemo, useState } from "super-tiny-signal/hooks";
import {
  Provider,
  useAsyncComputed,
  useHydrateStore,
  useSignalValue,
  useStoreSelector,
} from "super-tiny-signal/react";
import {
  devtools,
  getDevtoolsBus,
  inspectComputed,
  inspectSignal,
  type DevtoolsBus,
  type DevtoolsEvent,
  type DevtoolsStore,
} from "super-tiny-signal/devtools";
import {
  createStore as createRootStore,
  signal as rootSignal,
  type ComputedSignal,
  type Store as RootStore,
} from "super-tiny-signal";

const count = signal(0);
const doubled = computed(() => count.value * 2);
const stop = effect(() => void doubled.value);
stop();
batch(() => {
  count.value = 1;
});
action(() => 1)();
untracked(() => count.peek());
void asyncComputed(async () => 1);
void toPromise(count);
void deepEqual({ a: 1 }, { a: 1 });
void shallow({ a: 1 }, { a: 1 });

const store: Store<{ count: number }> = createCoreStore(() => ({ count: 0 }));
store.setState({ count: 1 });
const persistApi: PersistApi<{ count: number }> | null | undefined = store.persist;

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
