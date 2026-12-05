import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const root = fileURLToPath(new URL(".", import.meta.url));
const lib = fileURLToPath(new URL("../../dist", import.meta.url));

export default defineConfig({
  root,
  resolve: {
    alias: [
      { find: "@kiranojhanp/signalry/react", replacement: `${lib}/react/index.js` },
      { find: "@kiranojhanp/signalry", replacement: `${lib}/index.js` },
    ],
  },
  build: {
    outDir: `${root}dist`,
    emptyOutDir: true,
  },
});
