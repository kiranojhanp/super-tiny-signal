/**
 * Watcher scheduler: FIFO delivery queue, batches and cleanup lifecycle.
 */
const DEV_DIAGNOSTICS = false;

import { NodeFlag, STACK_BASE_CAPACITY, STACK_TRIM_THRESHOLD } from "./graph.js";
import type { Cleanup, NodeFlags, ReactiveNode, ComputeFn } from "./graph.js";
import { validateWatcher, createReactiveNode, disposeNode, executeNode, setWakeHandler, untracked } from "./engine.js";

let queue: (ReactiveNode | null)[] = new Array<ReactiveNode | null>(STACK_BASE_CAPACITY).fill(null);
let mask = STACK_BASE_CAPACITY - 1;
let head = 0;

let spare = 0;
let calm = 0;

export let queueSize = 0;

export let batchDepth = 0;

const batchEndHooks: Array<() => void> = [];

/**
 * Register work that must run once the outermost batch (or synchronous drain)
 * completes. Used by signal listeners; it does not participate in the graph.
 * @internal
 */
export function registerBatchEndHook(hook: () => void): void {
  batchEndHooks.push(hook);
}

function runBatchEndHooks(): void {
  if (batchDepth !== 0) return;

  for (let i = 0; i < batchEndHooks.length; i++) batchEndHooks[i]();
}

type BatchEventHook = (phase: "begin" | "end") => void;
let batchEventHook: BatchEventHook | null = null;

/**
 * Optional devtools hook for outermost batch begin/end events. It stays null
 * for normal consumers, so the batch path pays only a null check.
 * @internal
 */
export function setBatchEventHook(hook: BatchEventHook | null): void {
  batchEventHook = hook;
}

export function enqueueWatcher(w: ReactiveNode): void {
  const flags = w.flags;

  if ((flags & NodeFlag.AutoQueued) !== NodeFlag.Auto) return;
  
  if (queueSize > mask) growQueue();

  queue[(head + queueSize++) & mask] = w;
  w.flags = flags | NodeFlag.Queued;
}

setWakeHandler(enqueueWatcher);

function growQueue(): void {
  const next = new Array<ReactiveNode | null>(queueSize + queueSize).fill(null);

  for (let i = 0; i < queueSize; i++) next[i] = queue[(head + i) & mask] as ReactiveNode;

  queue = next;
  mask = queueSize + queueSize - 1;
  head = 0;
}

export function createWatcher(fn: ComputeFn, auto: boolean): ReactiveNode {
  return createReactiveNode(
    fn,
    undefined,
    NodeFlag.Watch |
      NodeFlag.Stale |
      NodeFlag.Dirty |
      NodeFlag.Initial |
      (auto ? NodeFlag.Auto : 0),
  );
}

export function runWatcher(w: ReactiveNode): void {
  deliverWatcher(w, w.flags);
}

function deliverWatcher(w: ReactiveNode, flags: NodeFlags): void {
  if (w.fn === null || (flags & NodeFlag.Wake) === 0) {
    w.flags = flags;
    return;
  }
  w.flags = flags & ~NodeFlag.Wake;

  if ((flags & NodeFlag.Stale) !== 0) {
    try {
      if ((validateWatcher(w, flags) & NodeFlag.Dirty) === 0) return;
    } catch (error) {
      w.flags |= NodeFlag.Stale;
      throw error;
    }
  }
  const cleanup = w.value;

  if (typeof cleanup === "function") {
    w.value = undefined;
    untracked(cleanup as Cleanup);

    if (w.fn === null) return;
  }

  try {
    executeNode(w);
  } catch (error) {
    // The initial run is allowed to fail fast. Later failures are reported
    // without tearing down the watcher, matching the public effect contract.
    if ((flags & NodeFlag.Initial) !== 0) throw error;
    console.error("Error running effect:", error);
  }
}

export function stopWatcher(w: ReactiveNode): void {
  if (w.fn === null) return;

  const cleanup = w.value;
  w.value = undefined;
  disposeNode(w);

  if (typeof cleanup === "function") untracked(cleanup as Cleanup);
}

export function flushQueue(): void {
  if (queueSize === 0 || batchDepth !== 0) return;

  drainQueue();
}

export function drainQueue(): void {
  batchDepth = 1;
  drainLoop(false, undefined);
}

export function startWatcher(w: ReactiveNode): void {
  if (batchDepth !== 0 || queueSize !== 0) {
    enqueueWatcher(w);
    return flushQueue();
  }
  batchDepth = 1;

  try {
    executeNode(w);
  } catch (error) {
    return drainLoop(true, error);
  }
  drainLoop(false, undefined);
}

let drainEpoch = 0;

function drainLoop(failed: boolean, first: unknown): void {
  let taken = 0;
  const epoch = ++drainEpoch;

  for (; queueSize !== 0; taken++) {
    const queuedWatcher = queue[head]!;
    queue[head] = null;
    head = (head + 1) & mask;
    queueSize--;
    
    const flags = queuedWatcher.flags & ~NodeFlag.Queued;
    queuedWatcher.flags = flags;

    if (queuedWatcher.runEpoch !== epoch) {
      queuedWatcher.runEpoch = epoch;
      queuedWatcher.runCount = 1;
    } else if (++queuedWatcher.runCount > 100) {

      queueSize = 0;
      head = 0;
      batchDepth = 0;
      throw new Error(
        "Effect flush exceeded maximum iterations (100). " +
          "This likely indicates an infinite loop where effects keep scheduling themselves."
      );
    }

    try {
      deliverWatcher(queuedWatcher, flags);
    } catch (error) {
      if (!failed) first = error;

      failed = true;
    }
  }
  head = 0;

  if (mask >= STACK_TRIM_THRESHOLD) {
    if (taken + taken < mask >> 1) {
      if (taken > calm) calm = taken;

      if ((spare += taken) > mask) shrinkQueue(calm);
    } else spare = calm = 0;
  }
  batchDepth = 0;
  runBatchEndHooks();

  if (failed) throw first;
}

function shrinkQueue(taken: number): void {
  let length = STACK_BASE_CAPACITY;

  while (length < taken + taken) length += length;

  queue.length = length;
  mask = length - 1;
  spare = calm = 0;
}

export function batch<T>(fn: () => T): T {
  const outermost = batchDepth === 0;
  if (outermost && batchEventHook !== null) batchEventHook("begin");
  batchDepth++;
  let value: T;

  try {
    value = fn();
  } catch (error) {
    if (--batchDepth === 0) {
      try {
        flushQueue();
      } catch {
        
      }
      runBatchEndHooks();
      if (outermost && batchEventHook !== null) batchEventHook("end");
    }
    throw error;
  }
  if (--batchDepth === 0) {
    flushQueue();
    // `flushQueue` returns early when only signal listeners (no graph
    // watchers) are pending, so always run the hooks here too.
    runBatchEndHooks();
    if (outermost && batchEventHook !== null) batchEventHook("end");
  }

  return value;
}

export function queueCapacity(): number {
  return queue.length;
}
