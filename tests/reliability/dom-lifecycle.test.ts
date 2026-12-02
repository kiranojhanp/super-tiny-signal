import { expect, test } from "bun:test";

const probe = new URL("./fixtures/moved-node.ts", import.meta.url).pathname;

function run(connected: boolean) {
  const result = Bun.spawnSync(
    [process.execPath, probe, connected ? "connected" : "disconnected"],
    { stdout: "pipe", stderr: "pipe" }
  );
  if (result.exitCode !== 0) {
    throw new Error(`moved-node probe failed (${result.exitCode})`);
  }
  return JSON.parse(result.stdout.toString().trim()) as {
    removeCalls: number;
    isConnected: boolean;
  };
}

test("a genuinely removed node disposes its bindings", () => {
  const result = run(false);
  expect(result.isConnected).toBe(false);
  expect(result.removeCalls).toBe(1);
});

test.failing(
  "moving a still-connected node does not dispose its bindings",
  () => {
    const result = run(true);
    expect(result.isConnected).toBe(true);
    // Current cleanup ignores isConnected and tears the binding down.
    expect(result.removeCalls).toBe(0);
  }
);
