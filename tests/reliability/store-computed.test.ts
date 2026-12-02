import { describe, expect, test } from "bun:test";

import { createStore } from "../../src/store/createStore.js";
import { signal } from "../../src/core/signal.js";
import { computed } from "../../src/core/computed.js";
import { flushEffects } from "../../src/core/effect.js";

describe("reliability: computed values in stores", () => {
  test("a computed placed in a store participates in store reactivity", async () => {
    const [source, setSource] = signal(1);
    const doubled = computed(() => source() * 2);

    const store = createStore(() => ({ doubled }));
    let notifications = 0;
    store.subscribe(() => notifications++);

    setSource(2);
    await flushEffects();

    expect(notifications).toBe(1);
    expect(store.getState().doubled).toBe(4);
  });
});
