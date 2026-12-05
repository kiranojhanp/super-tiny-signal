/**
 * Graph primitives: intrusive dependency lists, node flags and version bookkeeping.
 */
export type NodeFlags = number;
export type Version = number;
export type Generation = number;

export type ComputeFn = (prev: unknown) => unknown;

export type Cleanup = () => unknown;

export interface ReactiveNode {
  flags: NodeFlags;
  value: unknown;
  
  ver: Version;
  
  fn: ComputeFn | null;
  
  firstDep: Dependency | null;
  lastDep: Dependency | null;
  
  firstSub: Dependency | null;
  
  slot: Dependency | null;
  
  gen: Generation;
  
  runEpoch: number;
  runCount: number;
  /** @internal Called when a computed loses its last subscriber. */
  onUnwatched?: () => void;
}

export interface Dependency {
  readonly from: ReactiveNode;
  readonly to: ReactiveNode;
  
  ver: Version | typeof UNREAD | typeof SKIPPED | typeof EXPIRED;
  
  gen: Generation;
  
  prevDep: Dependency | null;
  nextDep: Dependency | null;
  
  prevSub: Dependency | null;
  nextSub: Dependency | null;
}

export type TraversalStack = (Dependency | null)[];

export const enum NodeFlag {
  
  Stale = 1 << 0,
  
  Dirty = 1 << 1,
  
  Busy = 1 << 2,
  
  Unverified = 1 << 3,
  
  Watch = 1 << 4,
  
  Woken = 1 << 5,
  
  Checking = 1 << 5,
  
  Auto = 1 << 6,
  
  Queued = 1 << 7,

  /** The watcher has not completed its first execution yet. */
  Initial = 1 << 8,
  
  Validate = Stale | Unverified,
  Pending = Validate | Dirty,
  Active = Busy | Checking,
  Pull = Pending | Active,
  
  PendingMarked = Pending | Checking,
  Wake = Stale | Woken,
  AutoQueued = Auto | Queued,
}

export const enum VersionLimit {
  Mask = 0x3fffffff,
}

export const UNREAD = -1;

export const SKIPPED = -2;

export const EXPIRED = -3;

export const SETTLE_INTERVAL = 0x1fffffff;

export const SCAN_BUDGET = 8;

export const TAIL_BUDGET = 2;

export const STACK_BASE_CAPACITY = 256;
export const STACK_TRIM_THRESHOLD = 512;

export function createReactiveNode(fn: ReactiveNode["fn"], value: unknown, flags: NodeFlags): ReactiveNode {
  return {
    flags,
    value,
    ver: 0,
    fn,
    firstDep: null,
    lastDep: null,
    firstSub: null,
    slot: null,
    gen: 0,
    runEpoch: 0,
    runCount: 0,
  };
}

export function moveDependency(c: ReactiveNode, e: Dependency, last: Dependency | null, next: Dependency): void {
  const before = e.prevDep!;
  const after = e.nextDep;
  before.nextDep = after;

  if (after !== null) after.prevDep = before;
  else c.lastDep = before;

  e.prevDep = last;
  e.nextDep = next;

  if (last !== null) last.nextDep = e;
  else c.firstDep = e;
  next.prevDep = e;
}

export function rotateDependency(c: ReactiveNode, last: Dependency | null, next: Dependency, e: Dependency): void {
  const after = next.nextDep!;
  const tail = c.lastDep!;

  if (last !== null) last.nextDep = after;
  else c.firstDep = after;
  after.prevDep = last;

  next.prevDep = tail;
  next.nextDep = null;
  tail.nextDep = next;
  c.lastDep = next;
  
  if (tail.ver === UNREAD) next.ver = UNREAD;

  if (e !== after) moveDependency(c, e, last, after);
}

export function dropDependenciesAfter(c: ReactiveNode, last: Dependency | null): void {
  let e = last === null ? c.firstDep : last.nextDep;

  if (e === null) return;

  if (last === null) c.firstDep = null;
  else last.nextDep = null;
  c.lastDep = last;

  e.prevDep = null;

  for (; e !== null; e = e.nextDep) unlinkDependency(e);
}

export function settleDependencies(c: ReactiveNode): void {
  const gen = c.gen;

  for (let e = c.firstDep; e !== null; e = e.nextDep) e.gen = gen;
}

export function unlinkDependency(e: Dependency): void {

  const s = e.from;
  const before = e.prevSub!;
  const after = e.nextSub;

  if (e === s.firstSub) s.firstSub = after;
  else before.nextSub = after;

  if (after !== null) after.prevSub = before;
  else if (s.firstSub !== null) s.firstSub.prevSub = before;

  e.prevSub = null;
  e.nextSub = null;

  // A computed that nobody observes has no reason to stay linked to its own
  // sources. Detach it and mark it dirty so a later read recomputes from a
  // clean slate. Direct reads do not trigger this: only losing the last
  // subscriber does, so an unobserved computed still memoizes between reads.
  if (
    s.firstSub === null &&
    s.fn !== null &&
    (s.flags & NodeFlag.Watch) === 0
  ) {
    scheduleUnwatched(s);
  }
}

const unwatchedQueue: ReactiveNode[] = [];
let drainingUnwatched = false;

/**
 * Detach unobserved computeds iteratively. A detached computed may itself be a
 * source of another computed that just lost its last subscriber, so the work
 * is a queue rather than recursion.
 */
function scheduleUnwatched(node: ReactiveNode): void {
  unwatchedQueue.push(node);
  if (drainingUnwatched) return;

  drainingUnwatched = true;
  try {
    while (unwatchedQueue.length !== 0) {
      const candidate = unwatchedQueue.pop()!;

      if (
        candidate.firstSub !== null ||
        candidate.fn === null ||
        (candidate.flags & (NodeFlag.Watch | NodeFlag.Busy)) !== 0
      ) {
        continue;
      }

      dropDependenciesAfter(candidate, null);
      candidate.flags |= NodeFlag.Dirty;

      if (candidate.onUnwatched !== undefined) {
        try {
          candidate.onUnwatched();
        } catch (error) {
          console.error("Unobserved callback failed:", error);
        }
      }
    }
  } finally {
    drainingUnwatched = false;
  }
}
