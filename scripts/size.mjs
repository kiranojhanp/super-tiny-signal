import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { join } from "node:path";

const ROOT = process.cwd();
const CACHE = join(ROOT, "node_modules/.cache/signalry-size");
const BASELINE = join(ROOT, "size-baseline.json");
const TOLERANCE = 0.05;

function coreConsumer(specifier) {
  return `
import { signal, computed, effect } from ${JSON.stringify(specifier)};
const count = signal(0);
const doubled = computed(() => count.value * 2);
const stop = effect(() => void doubled.value);
count.value = 1;
stop();
`;
}

const entries = [
  {
    key: ".",
    label: "signalry",
    source: coreConsumer("@kiranojhanp/signalry"),
  },
  {
    key: "./core",
    label: "./core",
    source: coreConsumer("@kiranojhanp/signalry/core"),
  },
  {
    key: "./store",
    label: "./store",
    source: `
import { createStore } from "@kiranojhanp/signalry/store";
const store = createStore(() => ({ count: 0 }));
store.setState({ count: 1 });
store.getState();
`,
  },
  {
    key: "./persist",
    label: "./persist",
    source: `
import { persist } from "@kiranojhanp/signalry/persist";
globalThis.__signalrySize = persist;
`,
  },
  {
    key: "./dom",
    label: "./dom",
    source: `
import { bindText } from "@kiranojhanp/signalry/dom";
globalThis.__signalrySize = bindText;
`,
  },
  {
    key: "./hooks",
    label: "./hooks",
    source: `
import { useState } from "@kiranojhanp/signalry/hooks";
const [value, setValue] = useState(0);
setValue(1);
void value;
`,
  },
  {
    key: "./react",
    label: "./react",
    source: `
import { signal } from "@kiranojhanp/signalry";
import { useSignalValue } from "@kiranojhanp/signalry/react";
globalThis.__signalrySize = [signal, useSignalValue];
`,
  },
  {
    key: "./devtools",
    label: "./devtools",
    source: `
import { signal } from "@kiranojhanp/signalry";
import { devtools, inspectSignal } from "@kiranojhanp/signalry/devtools";
globalThis.__signalrySize = [signal, devtools, inspectSignal];
`,
  },
];

const contextEntries = [
  {
    key: "context:zustand",
    label: "Zustand vanilla",
    source: `
import { createStore } from "zustand/vanilla";
const store = createStore(() => ({ count: 0 }));
store.setState({ count: 1 });
store.getState();
`,
  },
  {
    key: "context:preact-signals",
    label: "Preact Signals core",
    source: coreConsumer("@preact/signals-core"),
  },
];

async function bundle(name, source) {
  const dir = join(CACHE, name);
  await mkdir(dir, { recursive: true });
  const entry = join(dir, "consumer.mjs");
  await writeFile(entry, source);

  const result = await Bun.build({
    entrypoints: [entry],
    outdir: join(dir, "out"),
    format: "esm",
    minify: true,
    target: "browser",
    external: ["react"],
  });

  if (!result.success) {
    throw new Error(`${name}: ${result.logs.join("\n")}`);
  }

  const output = result.outputs[0];
  const text = await output.text();
  return {
    raw: Buffer.byteLength(text),
    gzip: gzipSync(Buffer.from(text)).length,
    text,
  };
}

async function measure() {
  await rm(CACHE, { recursive: true, force: true });
  const results = new Map();

  for (const entry of [...entries, ...contextEntries]) {
    results.set(
      entry.key,
      await bundle(entry.key.replaceAll("/", "_"), entry.source)
    );
  }

  const core = results.get("./core");
  for (const marker of [
    "createStore",
    "persist",
    "bindText",
    "useSignalValue",
    "getState",
    "useState",
  ]) {
    if (core.text.includes(marker)) {
      throw new Error(
        `@kiranojhanp/signalry/core import pulled in ${marker}; core must stay independent`
      );
    }
  }
  if (/from\s*["']react["']|require\(["']react["']\)/.test(core.text)) {
    throw new Error("@kiranojhanp/signalry/core must not import React");
  }

  return results;
}

function formatKb(bytes) {
  return (bytes / 1024).toFixed(2);
}

function readBaseline() {
  return readFile(BASELINE, "utf8")
    .then(JSON.parse)
    .catch(() => null);
}

const args = new Set(process.argv.slice(2));
const results = await measure();
const baseline = await readBaseline();
const rows = [];

for (const entry of entries) {
  const current = results.get(entry.key);
  const previous = baseline?.entries?.[entry.key];
  rows.push({
    entry: entry.label,
    "minified kB": formatKb(current.raw),
    "gzip kB": formatKb(current.gzip),
    "vs baseline":
      previous === undefined
        ? "—"
        : `${(((current.gzip - previous.gzip) / previous.gzip) * 100).toFixed(1)}%`,
  });
}

console.log("\nBundle size (Bun.build, minified, React external)\n");
console.table(rows);

console.log("\nContext\n");
console.table(
  contextEntries.map((entry) => {
    const value = results.get(entry.key);
    return {
      library: entry.label,
      "minified kB": formatKb(value.raw),
      "gzip kB": formatKb(value.gzip),
    };
  })
);

console.log("\nMarkdown\n");
console.log("| Entry | Minified | Gzip |");
console.log("| --- | ---: | ---: |");
for (const row of rows) {
  console.log(
    `| \`${row.entry}\` | ${row["minified kB"]} kB | ${row["gzip kB"]} kB |`
  );
}
for (const entry of contextEntries) {
  const value = results.get(entry.key);
  console.log(
    `| ${entry.label} | ${formatKb(value.raw)} kB | ${formatKb(value.gzip)} kB |`
  );
}

if (args.has("--update")) {
  const payload = {
    tolerance: TOLERANCE,
    entries: Object.fromEntries(
      entries.map((entry) => {
        const value = results.get(entry.key);
        return [entry.key, { raw: value.raw, gzip: value.gzip }];
      })
    ),
  };
  await writeFile(BASELINE, `${JSON.stringify(payload, null, 2)}\n`);
  console.log(`\nUpdated ${BASELINE}`);
}

if (args.has("--check")) {
  if (baseline === null) {
    throw new Error("size-baseline.json is missing; run `bun run size:update`");
  }

  const failures = [];

  for (const entry of entries) {
    const current = results.get(entry.key);
    const previous = baseline.entries?.[entry.key];
    if (previous === undefined) {
      failures.push(`${entry.key}: missing from size-baseline.json`);
      continue;
    }
    for (const metric of ["raw", "gzip"]) {
      const limit = previous[metric] * (1 + TOLERANCE);
      if (current[metric] > limit) {
        failures.push(
          `${entry.key}: ${metric} ${current[metric]} > ${Math.floor(limit)} (baseline ${previous[metric]})`
        );
      }
    }
  }

  if (failures.length > 0) {
    console.error("\nSize budget exceeded:\n");
    for (const failure of failures) console.error(`- ${failure}`);
    console.error(
      "\nRun `bun run size` to inspect, or `bun run size:update` with a justified increase."
    );
    process.exit(1);
  }

  console.log(`\nSize budget OK (tolerance ${TOLERANCE * 100}%)`);
}
