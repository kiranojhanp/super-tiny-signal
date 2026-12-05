import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const pkg = JSON.parse(
  readFileSync(new URL("../../package.json", import.meta.url), "utf8")
) as {
  name: string;
  version: string;
  main: string;
  module: string;
  types: string;
  sideEffects: boolean;
  engines?: Record<string, string>;
  files: string[];
  exports: Record<string, unknown>;
  peerDependencies?: Record<string, string>;
  peerDependenciesMeta?: Record<string, { optional?: boolean }>;
  publishConfig?: Record<string, unknown>;
};

describe("package contract", () => {
  test("declares dual ESM/CJS entry points", () => {
    expect(pkg.main).toBe("./dist/index.cjs");
    expect(pkg.module).toBe("./dist/index.js");
    expect(pkg.types).toBe("./dist/index.d.ts");
    expect(pkg.sideEffects).toBe(false);
    expect(pkg.engines?.node).toBe(">=18");
  });

  test("exports import, require, and declaration paths", () => {
    const entries = [
      ".",
      "./core",
      "./store",
      "./persist",
      "./dom",
      "./hooks",
      "./react",
      "./devtools",
    ];
    for (const path of entries) {
      const entry = pkg.exports[path] as {
        import: { types: string; default: string };
        require: { types: string; default: string };
      };
      expect(entry.import.types.endsWith(".d.ts")).toBe(true);
      expect(entry.import.default.endsWith(".js")).toBe(true);
      expect(entry.require.types.endsWith(".d.cts")).toBe(true);
      expect(entry.require.default.endsWith(".cjs")).toBe(true);
    }
    expect(pkg.exports["./package.json"]).toBe("./package.json");
  });

  test("ships runtime, docs, and notices", () => {
    expect(pkg.files).toContain("dist");
    expect(pkg.files).toContain("docs");
    expect(pkg.files).toContain("LICENSE");
    expect(pkg.files).toContain("SECURITY.md");
    expect(pkg.files).toContain("CONTRIBUTING.md");
  });

  test("React remains an optional peer and publishing uses provenance", () => {
    expect(pkg.peerDependencies?.react).toBe(">=18");
    expect(pkg.peerDependenciesMeta?.react?.optional).toBe(true);
    expect(pkg.publishConfig?.provenance).toBe(true);
  });
});
