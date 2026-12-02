# Core benchmarks

```bash
bun run bench       # native hot-loop comparison (authoritative)
bun run bench:api   # same workloads through a generic adapter
```

Compares `super-tiny-signal`, `@preact/signals-core@1.14.5`, and
`reflex-quant@1.3.2` on Bun. Each runtime is called directly in the hot loop;
results are the median of seven warm samples.

## Native comparison (Bun 1.2.19)

| benchmark | sts (ms) | preact (ms) | reflex (ms) | sts/preact | sts/reflex |
| --- | ---: | ---: | ---: | ---: | ---: |
| signal write+read x1,000,000 | 1.12 | 5.75 | 1.10 | **0.19x** | 1.02x |
| create+dispose 100,000 effects | 10.12 | 13.95 | 7.16 | **0.73x** | 1.41x |
| update+notify 1 effect x10,000 | 0.42 | 0.64 | 0.34 | **0.65x** | 1.22x |
| 1,000 effects x100 updates | 2.67 | 2.85 | 2.17 | **0.94x** | 1.23x |
| computed chain depth=100 x2,000 | 4.65 | 6.96 | 4.74 | **0.67x** | 0.98x |
| computed chain depth=1,000 x200 | 5.72 | 8.20 | 5.84 | **0.70x** | 0.98x |
| diamond width=100 x1,000 | 3.18 | 4.11 | 3.14 | **0.77x** | 1.01x |
| batch 10,000 writes | 0.10 | 0.19 | 0.10 | **0.55x** | 1.01x |

`sts/preact < 1` means super-tiny-signal is faster. It is at parity or faster than Preact on all eight native workloads, and within
~1.5x of Reflex on the remaining lifecycle-heavy cases.

## Why the engine changed

The old Set-based push graph has been replaced by a versioned, linked
dependency engine (`src/core/reactive`): intrusive dependency edges, node
versions, lazy validation, a FIFO watcher ring, and a reusable work stack. The public API stays the same shape: `.value`, tuple destructuring,
`computed().value`, `effect`, `batch`, plus the store/persist/DOM layers.

Effects now flush synchronously, like Preact and Reflex. `flushEffects()` remains
as an awaitable compatibility shim for code and tests that still await it.
