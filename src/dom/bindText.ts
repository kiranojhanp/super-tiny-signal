import { effectOn } from "./effectOn.js";

export function bindText(node: Node, read: () => unknown): () => void {
  return effectOn(node, () => {
    let text = "";
    try {
      text = String(read() ?? "");
    } catch {
      // A hostile or broken toString must not tear down the binding.
    }
    node.textContent = text;
  });
}
