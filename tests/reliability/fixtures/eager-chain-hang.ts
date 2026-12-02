// Fixture: a chain of eager computeds. Changing an upstream signal should
// recompute both and finish. Current implementation enters an infinite loop:
// the downstream eager computed removes itself from the upstream computed's
// `_effects` set during recompute and re-adds itself while that set is being
// iterated, so markDirtyEffect keeps visiting it.
import { signal } from "../../../src/core/signal.js";
import { computed } from "../../../src/core/computed.js";
import { effect, flushEffects } from "../../../src/core/effect.js";

const [source, setSource] = signal(0);
const first = computed(() => source() + 1, { eager: true });
const second = computed(() => first.value + 1, { eager: true });

let observed = second.value;
effect(() => {
  observed = second.value;
});

setSource(1);

await flushEffects();

if (observed !== 3) {
  console.error(`unexpected value: ${observed}`);
  process.exit(1);
}

console.log("completed");
