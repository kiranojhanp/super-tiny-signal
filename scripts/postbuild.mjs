import { copyFile, readFile, writeFile } from "node:fs/promises";

await copyFile("dist/index.d.ts", "dist/index.d.cts");
await copyFile("dist/react/index.d.ts", "dist/react/index.d.cts");

// The bundler drops module-level directives. React consumers need the client
// boundary preserved for Next.js App Router / RSC.
for (const file of ["dist/react/index.js", "dist/react/index.cjs"]) {
  const source = await readFile(file, "utf8");
  if (!source.startsWith('"use client"')) {
    await writeFile(file, `"use client";\n${source}`);
  }
}
