import { access, readFile, writeFile } from "node:fs/promises";

const entries = [
  "index",
  "core/index",
  "store/index",
  "persist/index",
  "dom/index",
  "hooks/index",
  "react/index",
  "devtools/index",
];

// Fail the build early if a public entry or declaration is missing.
for (const entry of entries) {
  for (const extension of [".js", ".cjs", ".d.ts", ".d.cts"]) {
    const file = `dist/${entry}${extension}`;
    try {
      await access(file);
    } catch {
      throw new Error(`missing build output: ${file}`);
    }
  }
}

// The bundler can drop module-level directives. React consumers need the client
// boundary preserved for Next.js App Router / RSC.
for (const file of ["dist/react/index.js", "dist/react/index.cjs"]) {
  const source = await readFile(file, "utf8");
  if (!source.startsWith('"use client"')) {
    await writeFile(file, `"use client";\n${source}`);
  }
}
