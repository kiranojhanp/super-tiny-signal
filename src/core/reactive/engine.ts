/**
 * Reactive engine: dependency tracking, version validation, propagation and execution.
 */
import {
  NodeFlag,
  STACK_BASE_CAPACITY,
  VersionLimit,
  EXPIRED,
  SCAN_BUDGET,
  SETTLE_INTERVAL,
  SKIPPED,
  TAIL_BUDGET,
  STACK_TRIM_THRESHOLD,
  UNREAD,
  dropDependenciesAfter,
  moveDependency,
  settleDependencies,
  rotateDependency,
  unlinkDependency,
} from "./graph.js";
import type { Dependency, NodeFlags, ReactiveNode, TraversalStack } from "./graph.js";

export { createReactiveNode } from "./graph.js";

const compare = Object.is;

let active: ReactiveNode | null = null;

let cursor: Dependency | null = null;

const stack: TraversalStack = new Array(256).fill(null);

let top = 0;

let enqueueWatcher: (w: ReactiveNode) => void = () => {};

export function setWakeHandler(fn: (w: ReactiveNode) => void): void {
  enqueueWatcher = fn;
}

function trim(): void {
  if (stack.length > STACK_TRIM_THRESHOLD && top === 0) {

    stack.length = STACK_BASE_CAPACITY;
  }
}

export function writeValue(s: ReactiveNode, value: unknown): boolean {
  const old = s.value;

  

  
  
  if (
    old === value
      ? value !== 0 || 1 / (old as number) === 1 / (value as number)
      : old !== old && value !== value
  )
    return false;

  s.value = value;
  propagateVersion(s);
  return true;
}

function propagateVersion(s: ReactiveNode): void {
  let e = s.firstSub;

  // The value changed. With no graph subscribers there is no version bump to
  // do, but callers (signal listeners) still need to know about the commit.
  if (e === null) return;
  advanceVersion(s);

  for (; e !== null; e = e.nextSub) {
    const n = e.to;
    const f = n.flags;

    // Once a watcher is queued it has already observed this batch. Re-marking
    // it on every write is wasted work; it will read the latest value at flush.
    if ((f & NodeFlag.Queued) !== 0) continue;

    if ((f & NodeFlag.Busy) !== 0) {
      
      if ((f & NodeFlag.Stale) === 0) {
        n.flags = f | NodeFlag.Stale;

        if ((f & NodeFlag.Watch) !== 0) enqueueWatcher(n);
        else {
          const subs = n.firstSub;

          if (subs !== null) markDependencies(subs);
        }
      }
    } else if ((f & NodeFlag.Watch) !== 0) {
      n.flags = f | NodeFlag.Dirty | NodeFlag.Woken;

      enqueueWatcher(n);
    } else if ((f & NodeFlag.Stale) !== 0) {
      n.flags = f | NodeFlag.Dirty;
    } else {
      n.flags = f | NodeFlag.Dirty | NodeFlag.Stale;

      const subs = n.firstSub;

      if (subs !== null) markDependencies(subs);
    }
  }
}

/**
 * Invalidate a signal or computed without writing a new value.
 *
 * Signals bump their version and propagate. Computeds are marked dirty and
 * their observers are marked stale; the next validation pulls them and only
 * reruns dependents when the recomputed value actually changes.
 */
export function triggerNode(n: ReactiveNode): void {
  if (n.fn === null) {
    propagateVersion(n);
    return;
  }

  if ((n.flags & NodeFlag.Busy) !== 0) {
    n.flags |= NodeFlag.Dirty | NodeFlag.Stale;
    return;
  }

  n.flags |= NodeFlag.Dirty;

  const subs = n.firstSub;

  if (subs !== null) markDependencies(subs);
}

function advanceVersion(n: ReactiveNode): void {
  const version = (n.ver + 1) & VersionLimit.Mask;

  if (version === 0) expireObservations(n);
  n.ver = version;
}

function expireObservations(n: ReactiveNode): void {
  for (let e = n.firstSub; e !== null; e = e.nextSub)
    if (e.ver >= 0) e.ver = EXPIRED;
}

function markDependencies(first: Dependency): void {
  const base = top;
  let e: Dependency | null = first;

  for (;;) {
    while (e !== null) {
      const n: ReactiveNode = e.to;
      const f = n.flags;

      if ((f & NodeFlag.Watch) !== 0) {
        n.flags = f | NodeFlag.Stale;
        enqueueWatcher(n);
      } else if ((f & NodeFlag.Stale) === 0) {
        n.flags = f | NodeFlag.Stale;

        const subs = n.firstSub;

        if (subs !== null) {
          const next = e.nextSub;

          if (next !== null) stack[top++] = next;

          e = subs;
          continue;
        }
      }
      e = e.nextSub;
    }

    if (top === base) {
      trim();
      return;
    }

    e = stack[--top] as Dependency;
    stack[top] = null;
  }
}

export function readValue(n: ReactiveNode): unknown {
  if ((n.flags & NodeFlag.Pull) !== 0) pullComputed(n);

  const c = active;

  if (c === null) return n.value;

  const last = cursor;
  const next = last === null ? c.firstDep : last.nextDep;

  if (next !== null && next.from === n) {

    cursor = next;
    next.ver = n.ver;

    return n.value;
  }

  if (last !== null) {

    if (last.from === n) {

      return n.value;
    }
    resolveDependency(c, n, last, next);
  } else if (next !== null) resolveDependency(c, n, last, next);
  
  else linkDependency(c, n, null, null);

  return n.value;
}

export function trackSignal(n: ReactiveNode): unknown {
  const c = active;

  if (c === null) return n.value;

  const last = cursor;
  const next = last === null ? c.firstDep : last.nextDep;

  if (next !== null && next.from === n) {

    cursor = next;
    next.ver = n.ver;

    return n.value;
  }

  if (last !== null) {

    if (last.from === n) {

      return n.value;
    }
    resolveDependency(c, n, last, next);
  } else if (next !== null) resolveDependency(c, n, last, next);
  
  else linkDependency(c, n, null, null);

  return n.value;
}

export function peekValue(n: ReactiveNode): unknown {
  if ((n.flags & NodeFlag.Pull) !== 0) pullComputed(n);

  return n.value;
}

function pullComputed(root: ReactiveNode): void {
  const f = root.flags;

  if ((f & NodeFlag.Dirty) !== 0) return executeNode(root);

  verifyComputed(root, f);
}

function verifyComputed(root: ReactiveNode, f: NodeFlags): void {
  root.flags = f & ~NodeFlag.Validate;
  const base = top;
  let n = root;
  let e = root.firstDep;

  try {
    for (;;) {
      settled: {
        while (e !== null) {
          const s: ReactiveNode = e.from;
          const sf = s.flags;

          

          if ((sf & NodeFlag.Pending) === 0) {
            if (s.ver === e.ver) {
              e = e.nextDep;
              continue;
            }
          } else {
            if ((sf & NodeFlag.Dirty) === 0) {
              s.flags = sf & ~NodeFlag.Validate;
              stack[top++] = e;
              n = s;
              e = s.firstDep;
              continue;
            }
            executeNode(s);

            if (s.ver === e.ver) {
              e = e.nextDep;
              continue;
            }
          }
          if (n.fn !== null) executeNode(n);
          break settled;
        }
      }

      for (;;) {
        if (top === base) {
          trim();

          return;
        }

        const up = stack[--top] as Dependency;
        stack[top] = null;
        n = up.to;

        if (up.from.ver === up.ver) {
          e = up.nextDep;
          break;
        }

        if (n.fn !== null) executeNode(n);
      }
    }
  } catch (error) {
    for (;;) {

      if (n.fn !== null) {
        const flags = n.flags & ~(NodeFlag.Validate | NodeFlag.Checking);
        n.flags = (flags & NodeFlag.Dirty) === 0 ? flags | NodeFlag.Unverified : flags;
      }
      if (top === base) break;
      n = (stack[--top] as Dependency).to;
      stack[top] = null;
    }
    trim();
    throw error;
  }
}

export function validateWatcher(w: ReactiveNode, flags: NodeFlags): NodeFlags {
  const tentative = (w.gen + 1) & VersionLimit.Mask;

  for (;;) {
    let e = w.firstDep;

    if ((flags & NodeFlag.Dirty) === 0) {
      while (e !== null) {
        const s = e.from;

        
        if ((s.flags & NodeFlag.Pending) === 0) {
          if (s.ver === e.ver) {
            e = e.nextDep;
            continue;
          }
        } else {
          pullComputed(s);

          if (s.ver === e.ver) {
            e = e.nextDep;
            continue;
          }
        }
        w.flags |= NodeFlag.Dirty;
        e = e.nextDep;
        break;
      }
    }

    while (e !== null) {

      const s = e.from;

      if (
        (s.flags & NodeFlag.Pending) === 0 ||
        e.gen === tentative
      ) {
        e = e.nextDep;
        continue;
      }
      pullComputed(s);
      e = e.nextDep;
    }

    if (w.fn === null) return 0;
    flags = w.flags;

    if ((flags & NodeFlag.Stale) === 0) return flags;
    w.flags = flags & ~NodeFlag.Stale;
  }
}

export function untracked<T>(fn: () => T): T {
  const prev = active;
  active = null;

  try {
    return fn();
  } finally {
    active = prev;
  }
}

export function executeNode(n: ReactiveNode): void {
  const prev = active;
  const prevCursor = cursor;
  const base = top;

  

  
  
  n.flags = (n.flags & ~(NodeFlag.PendingMarked | NodeFlag.Initial)) | NodeFlag.Busy;
  active = n;
  cursor = null;
  let value: unknown;

  try {
    value = n.fn!(n.value);
  } catch (error) {
    const last = cursor as Dependency | null;
    active = prev;
    cursor = prevCursor;

    n.flags = (n.flags & ~NodeFlag.Busy) | (n.fn !== null ? NodeFlag.Dirty : 0);
    rollbackRun(n, base, last);
    throw error;
  }
  const last = cursor as Dependency | null;
  active = prev;
  cursor = prevCursor;
  const f = n.flags;

  if (last !== null && last.from.slot === last) clearDependencyIndex(n, base);

  n.flags = f & ~NodeFlag.Busy;

  if (n.fn === null) return disposed(n, value);

  if ((last === null ? n.firstDep : last.nextDep) !== null) dropDependenciesAfter(n, last);

  n.gen = (n.gen + 1) & VersionLimit.Mask;

  if ((n.gen & SETTLE_INTERVAL) === 0) settleDependencies(n);

  if (compare(value, n.value) === false) {
    n.value = value;
    advanceVersion(n);
  }
}

function disposed(n: ReactiveNode, value: unknown): void {
  detachNode(n);

  if ((n.flags & NodeFlag.Watch) !== 0) return;

  if (compare(value, n.value) === false) {
    n.value = value;
    advanceVersion(n);
  }
}

function rollbackRun(n: ReactiveNode, base: number, last: Dependency | null): void {
  if (last !== null && last.from.slot === last) clearDependencyIndex(n, base);

  if (n.fn === null) return detachNode(n);

  const tentative = (n.gen + 1) & VersionLimit.Mask;
  for (let e = last === null ? n.firstDep : last.nextDep; e !== null;) {
    const after: Dependency | null = e.nextDep;

    if (e.gen === tentative) {
      const before = e.prevDep;

      if (before !== null) before.nextDep = after;
      else n.firstDep = after;

      if (after !== null) after.prevDep = before;
      else n.lastDep = before;

      unlinkDependency(e);
      e.prevDep = null;
      e.nextDep = null;
    }
    e = after;
  }
}

export function disposeNode(n: ReactiveNode): void {
  if (n.fn === null) return;

  n.fn = null;

  if ((n.flags & NodeFlag.Busy) === 0) detachNode(n);
}

/**
 * Detach an unobserved computed from its sources without making it
 * unusable: the cached value stays, the next read recomputes.
 * @internal
 */
export function detachComputed(n: ReactiveNode): void {
  if (
    n.fn === null ||
    n.firstSub !== null ||
    (n.flags & NodeFlag.Busy) !== 0
  ) {
    return;
  }

  dropDependenciesAfter(n, null);
  n.flags |= NodeFlag.Dirty;
}

function detachNode(n: ReactiveNode): void {
  if ((n.flags & NodeFlag.Watch) === 0) dropDependenciesAfter(n, null);
  else {
    let e = n.firstDep;

    n.firstDep = n.lastDep = null;

    while (e !== null) {
      const next: Dependency | null = e.nextDep;

      unlinkDependency(e);
      e.prevDep = e.nextDep = null;
      e = next;
    }
  }
  n.flags &= ~NodeFlag.PendingMarked;
}

export function indexDependencies(c: ReactiveNode, next: Dependency | null): void {

  let unread = false;

  for (let e = c.firstDep; e !== null; e = e.nextDep) {

    if (e === next) unread = true;

    if (unread) e.ver = UNREAD;

    claimSourceSlot(e.from, e);
  }
}

export function claimSourceSlot(s: ReactiveNode, e: Dependency): void {
  const cell = s.slot;

  if (cell !== null) stack[top++] = cell;
  s.slot = e;
}

function clearDependencyIndex(n: ReactiveNode, base: number): void {
  for (let e = n.firstDep; e !== null; e = e.nextDep) e.from.slot = null;

  while (top > base) {
    const cell = stack[--top] as Dependency;
    stack[top] = null;
    cell.from.slot = cell;
  }
  trim();
}

function linkDependency(c: ReactiveNode, s: ReactiveNode, last: Dependency | null, next: Dependency | null): void {

  const first = s.firstSub;
  const tail = first !== null ? first.prevSub : null;
  
  const e: Dependency = {
    from: s,
    ver: s.ver,
    nextDep: next,
    to: c,
    nextSub: null,
    gen: (c.gen + 1) & VersionLimit.Mask,
    prevDep: last,
    prevSub: tail,
  };

  if (last !== null) last.nextDep = e;
  else c.firstDep = e;

  if (next !== null) next.prevDep = e;
  else c.lastDep = e;

  if (first !== null) {
    tail!.nextSub = e;
    first.prevSub = e;
  } else {
    s.firstSub = e;
    e.prevSub = e;
  }
  cursor = e;

  
  if ((s.flags & NodeFlag.Stale) !== 0) markDependencies(e);
}

function resolveDependency(c: ReactiveNode, s: ReactiveNode, last: Dependency | null, next: Dependency | null): void {
  
  if (last !== null && last.from.slot === last) return slot(c, s, last, next);
  const first = s.firstSub;

  
  if (first === null || isForeignReader(first, c)) return linkDependency(c, s, last, next);

  if (next !== null && next.ver === UNREAD)
    return settleDependency(c, s, last, next, findPair(first, c));

  if (next !== null) {
    let e = next.nextDep;

    if (e !== null && e.from === s) {

      return rotateSkipped(c, s, last, next, e);
    }

    
    let budget = TAIL_BUDGET;
    e = c.lastDep!;

    while (e !== next && e.from !== s && --budget !== 0) e = e.prevDep!;

    if (e.from === s) {

      e.ver = s.ver;
      cursor = e;
      return moveDependency(c, e, last, next);
    }
  }
  resolveNearby(c, s, last, next, first);
}

function resolveNearby(
  c: ReactiveNode,
  s: ReactiveNode,
  last: Dependency | null,
  next: Dependency | null,
  first: Dependency,
): void {

  
  
  let e: Dependency | null = null;

  if (next !== null) {
    let budget = SCAN_BUDGET;
    e = next.nextDep;

    while (e !== null && e.from !== s && --budget !== 0) e = e.nextDep;

    if (e !== null && e.from === s) {

      return rotateSkipped(c, s, last, next, e);
    }
  }
  let p = last !== null ? last.prevDep : null;
  let budget = SCAN_BUDGET;

  while (p !== null && p.from !== s && --budget !== 0) p = p.prevDep;

  if (p !== null && p.from === s) {

    return;
  }

  if (e === null && p === null) return linkDependency(c, s, last, next);

  lookup(c, s, last, next, first);
}

function rotateSkipped(c: ReactiveNode, s: ReactiveNode, last: Dependency | null, next: Dependency, e: Dependency): void {
  e.ver = s.ver;
  cursor = e;

  if (next.ver === SKIPPED) return rotateDependency(c, last, next, e);

  next.ver = SKIPPED;
  moveDependency(c, e, last, next);
}

function lookup(
  c: ReactiveNode,
  s: ReactiveNode,
  last: Dependency | null,
  next: Dependency | null,
  first: Dependency,
): void {
  const found = findPair(first, c);

  if (found !== null && found !== undefined) {
    if (found.ver === SKIPPED) {
      found.ver = s.ver;
      cursor = found;
      return moveDependency(c, found, last, next!);
    }
    beginReuse(c, found, first, next);
  }

  settleDependency(c, s, last, next, found);
}

function settleDependency(
  c: ReactiveNode,
  s: ReactiveNode,
  last: Dependency | null,
  next: Dependency | null,
  found: Dependency | null | undefined,
): void {
  if (found === null) return linkDependency(c, s, last, next);

  if (found !== undefined) return takeEdge(c, found, s, last, next);
  
  indexDependencies(c, next);
  slot(c, s, last, next);
}

function slot(c: ReactiveNode, s: ReactiveNode, last: Dependency | null, next: Dependency | null): void {

  const cell = s.slot;

  if (cell !== null && cell.to === c) return takeEdge(c, cell, s, last, next);
  linkDependency(c, s, last, next);
  claimSourceSlot(s, cursor as Dependency);
}

function isForeignReader(first: Dependency, c: ReactiveNode): boolean {
  const tail = first.prevSub!;

  return (
    first.to !== c &&
    tail.to !== c &&
    (tail === first || first.nextSub === tail)
  );
}

function findPair(first: Dependency | null, c: ReactiveNode): Dependency | null | undefined {

  let budget = SCAN_BUDGET;

  for (let e = first; e !== null; e = e.nextSub) {
    if (e.to === c) return e;

    if (--budget === 0) return undefined;
  }
  return null;
}

function beginReuse(c: ReactiveNode, e: Dependency, first: Dependency | null, next: Dependency | null): void {
  if (next === null) return;

  if (e !== first) return indexDependencies(c, next);

  for (let u: Dependency | null = next; u !== null; u = u.nextDep) {

    u.ver = UNREAD;
  }
}

function takeEdge(
  c: ReactiveNode,
  e: Dependency,
  s: ReactiveNode,
  last: Dependency | null,
  next: Dependency | null,
): void {
  if (e.ver !== UNREAD) {

    return;
  }

  e.ver = s.ver;
  moveDependency(c, e, last, next!);
  cursor = e;
}
