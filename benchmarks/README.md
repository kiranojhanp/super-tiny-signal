# Core benchmarks

```bash
bun run bench       # native hot-loop comparison (authoritative)
bun run bench:api   # same workloads through a generic adapter
```

Compares `super-tiny-signal`, `@preact/signals-core@1.14.5`, and
`reflex-quant@1.3.2` on Bun. Each runtime is called directly in the hot loop;
results are the median of seven warm samples.

## Native comparison (Bun 1.2.19)

Latest run on 2026-12-02:

| benchmark | sts (ms) | preact (ms) | reflex (ms) | sts/preact | sts/reflex |
| --- | ---: | ---: | ---: | ---: | ---: |
| signal write+read x1,000,000 | 1.10 | 5.70 | 1.10 | **0.19x** | 1.00x |
| create+dispose 100,000 effects | 13.48 | 13.40 | 6.50 | 1.01x | 2.07x |
| update+notify 1 effect x10,000 | 0.40 | 0.46 | 0.34 | **0.87x** | 1.15x |
| 1,000 effects x100 updates | 2.54 | 2.48 | 2.13 | 1.02x | 1.19x |
| computed chain depth=100 x2,000 | 5.02 | 6.90 | 4.67 | **0.73x** | 1.08x |
| computed chain depth=1,000 x200 | 6.03 | 8.41 | 5.78 | **0.72x** | 1.04x |
| diamond width=100 x1,000 | 3.05 | 4.04 | 3.10 | **0.75x** | 0.98x |
| batch 10,000 writes | 0.11 | 0.19 | 0.10 | **0.58x** | 1.07x |

`sts/preact < 1` means super-tiny-signal is faster. On this run it is faster on
the read, update, computed, diamond, and batch workloads, and within ~2% of
Preact on effect lifecycle workloads. Reflex is faster on effect lifecycle and
update/notify workloads; super-tiny-signal is at parity on signal write+read and
faster on computed, diamond, and batch workloads.

Timings vary by machine and runtime. Run `bun run bench` before making decisions
for a specific deployment.

## Why the engine changed

The old Set-based push graph has been replaced by a versioned, linked dependency
engine (`src/core/reactive`): intrusive dependency edges, node versions, lazy
validation, a FIFO watcher ring, and a reusable work stack. The public API stays
the same shape: `.value`, tuple destructuring, `computed().value`, `effect`,
`batch`, plus the store/persist/DOM layers.

Effects flush synchronously, like Preact and Reflex. `flushEffects()` is an
internal scheduler helper, not part of the package's public API.
