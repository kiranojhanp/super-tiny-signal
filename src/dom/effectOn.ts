import { effect } from "../core/effect.js";
import type { Cleanup } from "../core/effect.js";
import { registerNodeCleanup } from "./scopeCleanup.js";

/**
 * Run an effect for as long as `node` is connected. The node cleanup registry
 * disposes it when the node is removed from the document, and the returned
 * function also stops it immediately.
 *
 * This is the node-scoped form of `effect()`. Use it when a binding should
 * follow the lifetime of a DOM node; the core `effect()` no longer accepts a
 * node argument.
 */
export function effectOn(node: Node, fn: () => Cleanup): () => void {
  let unregister = () => {};
  const stop = effect(fn);

  unregister = registerNodeCleanup(node, stop);

  return () => {
    unregister();
    stop();
  };
}
