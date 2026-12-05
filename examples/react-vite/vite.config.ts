import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const root = fileURLToPath(new URL(".", import.meta.url));
const lib = fileURLToPath(new URL("../../dist", import.meta.url));

export default defineConfig({
  root,
  resolve: {
    alias: [
      { find: "super-tiny-signal/react", replacement: `${lib}/react/index.js` },
      { find: "super-tiny-signal", replacement: `${lib}/index.js` },
    ],
  },
  build: {
    outDir: `${root}dist`,
    emptyOutDir: true,
  },
});
