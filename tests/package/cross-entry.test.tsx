import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";

// This suite intentionally imports the *built* output, not `src`. The root
// entry and the React entry must share one runtime module instance; otherwise a
// signal created by `dist/index.js` is invisible to hooks from
// `dist/react/index.js`.
import { act, cleanup, render, screen } from "../react/harness.js";

const hasDist = existsSync(new URL("../../dist/index.js", import.meta.url));
const builtTest = hasDist ? test : test.skip;

afterEach(() => {
  cleanup();
});

describe("cross-entry runtime identity", () => {
  builtTest("a root signal updates a hook imported from the react entry", async () => {
    const { signal } = await import("../../dist/index.js");
    const { useSignalValue } = await import("../../dist/react/index.js");

    const count = signal(0);

    function Counter() {
      const value = useSignalValue(count);
      return <span data-testid="value">{value}</span>;
    }

    render(<Counter />);
    expect(screen.getByTestId("value").textContent).toBe("0");

    await act(async () => {
      count.value = 42;
      // Let the store/scheduler microtask queues settle.
      await Promise.resolve();
    });

    expect(screen.getByTestId("value").textContent).toBe("42");
  });

  builtTest("the react entry imports the shared runtime in ESM and CJS", () => {
    const esm = readFileSync(
      new URL("../../dist/react/index.js", import.meta.url),
      "utf8"
    );
    const cjs = readFileSync(
      new URL("../../dist/react/index.cjs", import.meta.url),
      "utf8"
    );

    expect(esm).toMatch(/from"\.\.\/(signal|computed|effect)-[^"]+\.js"/);
    expect(cjs).toMatch(/require\("\.\.\/(signal|computed|effect)-[^"]+\.cjs"\)/);
    // A duplicate engine would define the graph helpers inline.
    expect(esm).not.toContain("firstSub:null");
    expect(cjs).not.toContain("firstSub:null");
  });
});
