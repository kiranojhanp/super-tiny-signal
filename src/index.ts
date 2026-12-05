// The root entry re-exports every non-React subpath for compatibility.
// `super-tiny-signal/devtools` and `super-tiny-signal/react` stay opt-in.
export * from "./core/index.js";
export * from "./store/index.js";
export * from "./persist/index.js";
export * from "./dom/index.js";
export * from "./hooks/index.js";
