import { defineConfig } from "tsdown";

export default defineConfig({
  entry: [
    "src/index.ts",
    "src/core/index.ts",
    "src/store/index.ts",
    "src/persist/index.ts",
    "src/dom/index.ts",
    "src/hooks/index.ts",
    "src/react/index.ts",
    "src/devtools/index.ts",
  ],
  outDir: "dist",
  format: ["esm", "cjs"],
  dts: true,
  minify: true,
  sourcemap: process.env.SOURCEMAP === "true",
  clean: true,
  target: "esnext",
  platform: "neutral",
  // React stays an optional peer; everything else is part of this package.
  deps: { neverBundle: ["react"] },
  report: false,
  // ESM uses .js (the package is `"type": "module"`), CJS uses .cjs. The
  // declarations mirror the condition that resolves them.
  outExtensions({ format }) {
    return format === "es" || format === "esm"
      ? { js: ".js", dts: ".d.ts" }
      : { js: ".cjs", dts: ".d.cts" };
  },
});
