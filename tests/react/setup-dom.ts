// Installs a happy-dom browser environment on globalThis for React tests.
// This module must be imported before `react-dom` / `@testing-library/react`.
import { Window } from "happy-dom";

const window = new Window({ url: "http://localhost/" });

const globals = globalThis as unknown as Record<string, unknown>;

globals.window = window;
globals.document = window.document;
globals.navigator = window.navigator;

const forwarded = [
  "HTMLElement",
  "HTMLDivElement",
  "HTMLButtonElement",
  "HTMLInputElement",
  "HTMLAnchorElement",
  "HTMLIFrameElement",
  "Element",
  "Node",
  "NodeList",
  "DocumentFragment",
  "Text",
  "Comment",
  "SVGElement",
  "Event",
  "CustomEvent",
  "MouseEvent",
  "KeyboardEvent",
  "FocusEvent",
  "InputEvent",
  "MutationObserver",
  "DOMParser",
  "XMLSerializer",
  "screen",
  "location",
  "history",
] as const;

for (const key of forwarded) {
  const value = (window as unknown as Record<string, unknown>)[key];
  if (value !== undefined) globals[key] = value;
}

globals.getComputedStyle = window.getComputedStyle.bind(window);
globals.requestAnimationFrame = window.requestAnimationFrame.bind(window);
globals.cancelAnimationFrame = window.cancelAnimationFrame.bind(window);
globals.IS_REACT_ACT_ENVIRONMENT = true;

export { window };
