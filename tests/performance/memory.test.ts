import { describe, expect, test } from "bun:test";

const MB = 1024 * 1024;
const N = 100_000;
const RETENTION_BUDGET = 32 * MB;
const probe = new URL("./fixtures/memory-probe.ts", import.meta.url).pathname;

interface ProbeResult {
  kind: string;
  baseline: number;
  after: number;
  retained: number;
  effectsSize: number;
}

async function runProbe(kind: string): Promise<ProbeResult> {
  const child = Bun.spawn([process.execPath, probe, kind, String(N)], {
    stdout: "pipe",
    stderr: "pipe",
  });
  const exitCode = await child.exited;
  const stdout = await new Response(child.stdout).text();
  const stderr = await new Response(child.stderr).text();

  if (exitCode !== 0) {
    throw new Error(`memory probe ${kind} failed (${exitCode}): ${stderr}`);
  }

  return JSON.parse(stdout.trim()) as ProbeResult;
}

function expectClean(result: ProbeResult): void {
  expect(result.effectsSize).toBe(0);
  expect(result.retained).toBeLessThan(RETENTION_BUDGET);
  console.log(
    `[mem] ${result.kind} N=${N} retained=${(result.retained / MB).toFixed(2)}MB ` +
      `(baseline=${(result.baseline / MB).toFixed(1)}MB after=${(result.after / MB).toFixed(1)}MB)`
  );
}

describe("performance: memory", () => {
  test(
    "100k effects return to baseline after dispose",
    async () => {
      expectClean(await runProbe("effects"));
    },
    120_000
  );

  test(
    "100k DOM bindings return to baseline after dispose",
    async () => {
      expectClean(await runProbe("bindings"));
    },
    120_000
  );

  test(
    "100k store subscribe/unsubscribe cycles do not grow without bound",
    async () => {
      expectClean(await runProbe("store"));
    },
    120_000
  );

  test(
    "200 rounds of 500 create/dispose cycles do not retain dependencies",
    async () => {
      expectClean(await runProbe("cycles"));
    },
    120_000
  );
});
