/**
 * Internal handshake between middleware (e.g. `persist`) and `createStore`.
 *
 * A middleware may attach a wrapped setter to the state object returned by its
 * initializer under this (non-enumerable) key. `createStore` then uses it as
 * the public `store.setState`, so that updates made from outside the store's
 * own actions go through the middleware too (e.g. get persisted).
 *
 * Not part of the public API.
 */
export const SET_STATE_OVERRIDE: unique symbol = Symbol.for(
  "super-tiny-signal.setStateOverride"
);

/**
 * Middleware attaches a hydration signal under this key. createStore exposes it
 * as `store.hydrated` so React can show a fallback or suspend until loaded.
 *
 * Not part of the public API.
 */
export const HYDRATED_SIGNAL: unique symbol = Symbol.for(
  "super-tiny-signal.hydratedSignal"
);

/**
 * Middleware attaches its public persistence API under this key. createStore
 * exposes it as `store.persist`.
 *
 * Not part of the public API.
 */
export const PERSIST_API: unique symbol = Symbol.for(
  "super-tiny-signal.persistApi"
);
