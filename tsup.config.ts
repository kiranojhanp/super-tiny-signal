import { defineConfig } from "tsup";

export default defineConfig({
  clean: true,
  dts: true,
  bundle: true,
  entry: {
    index: "src/index.ts",
    "react/index": "src/react/index.ts",
  },
  format: ["esm", "cjs"],
  target: "esnext",
  minify: true,
  outDir: "./dist",
  sourcemap: true,
  splitting: false,
  treeshake: true,
  external: ["react"],
});
