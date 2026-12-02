import { expect, test } from "bun:test";

const fixture = new URL("./fixtures/eager-chain-hang.ts", import.meta.url).pathname;

test(
  "a chain of eager computeds recomputes without hanging",
  async () => {
    const child = Bun.spawn([process.execPath, fixture], {
      stdout: "pipe",
      stderr: "pipe",
    });

    // If the implementation regresses into a spin, kill it and fail.
    const timer = setTimeout(() => child.kill(), 1_500);
    const exitCode = await child.exited;
    clearTimeout(timer);

    expect(exitCode).toBe(0);
    const stdout = await new Response(child.stdout).text();
    expect(stdout).toContain("completed");
  },
  10_000
);
