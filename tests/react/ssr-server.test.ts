import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";

describe("server rendering isolation", () => {
  test("per-request stores do not leak, SSR does not suspend, default store warns", () => {
    const result = spawnSync(
      "bun",
      ["run", "tests/react/fixtures/ssr-server.tsx"],
      {
        cwd: process.cwd(),
        encoding: "utf8",
      }
    );

    expect(result.status).toBe(0);
    expect(result.stderr).toBe("");

    const output = result.stdout;
    expect(output).toMatch(/A:<span data-id="a">1<\/span>/);
    expect(output).toMatch(/B:<span data-id="b">2<\/span>/);
    expect(output).toContain("storeA:1");
    expect(output).toContain("storeB:2");
    expect(output).toContain('suspend:<span data-suspend="true">0</span>');
    expect(output).toContain("warnings:1");
    expect(output).toContain("setDefaultStore() was called after server rendering");
    expect(output).toContain("Use <Provider");
  });
});
