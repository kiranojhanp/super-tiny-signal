import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);

const entries = {
  ".": {
    esm: "../dist/index.js",
    cjs: "../dist/index.cjs",
  },
  "./core": {
    esm: "../dist/core/index.js",
    cjs: "../dist/core/index.cjs",
  },
  "./store": {
    esm: "../dist/store/index.js",
    cjs: "../dist/store/index.cjs",
  },
  "./persist": {
    esm: "../dist/persist/index.js",
    cjs: "../dist/persist/index.cjs",
  },
  "./dom": {
    esm: "../dist/dom/index.js",
    cjs: "../dist/dom/index.cjs",
  },
  "./hooks": {
    esm: "../dist/hooks/index.js",
    cjs: "../dist/hooks/index.cjs",
  },
  "./react": {
    esm: "../dist/react/index.js",
    cjs: "../dist/react/index.cjs",
  },
  "./devtools": {
    esm: "../dist/devtools/index.js",
    cjs: "../dist/devtools/index.cjs",
  },
};

const loaded = new Map();

for (const [name, paths] of Object.entries(entries)) {
  const esm = await import(new URL(paths.esm, import.meta.url));
  const cjs = require(fileURLToPath(new URL(paths.cjs, import.meta.url)));
  assert.deepEqual(
    Object.keys(esm).sort(),
    Object.keys(cjs).sort(),
    `${name}: ESM and CJS export different names`
  );
  loaded.set(name, { esm, cjs });
}

for (const format of ["esm", "cjs"]) {
  const root = loaded.get(".")[format];
  assert.equal(typeof root.signal, "function");
  assert.equal(typeof root.computed, "function");
  assert.equal(typeof root.effect, "function");
  assert.equal(typeof root.createStore, "function");
  assert.equal(typeof root.persist, "function");
  assert.equal(typeof root.bindText, "function");
  assert.equal(typeof root.useState, "function");
  const count = root.signal(1);
  count.value = 2;
  assert.equal(count.value, 2);

  assert.equal(typeof loaded.get("./core")[format].signal, "function");
  assert.equal(typeof loaded.get("./core")[format].deepEqual, "function");
  assert.equal(typeof loaded.get("./store")[format].createStore, "function");
  assert.equal(typeof loaded.get("./persist")[format].persist, "function");
  assert.equal(typeof loaded.get("./dom")[format].bindText, "function");
  assert.equal(typeof loaded.get("./hooks")[format].useState, "function");
  assert.equal(typeof loaded.get("./react")[format].useSignalValue, "function");
  assert.equal(typeof loaded.get("./devtools")[format].devtools, "function");
}

// The root entry must not pull in the devtools module.
const rootEsmSource = readFileSync(
  new URL("../dist/index.js", import.meta.url),
  "utf8"
);
const rootCjsSource = readFileSync(
  new URL("../dist/index.cjs", import.meta.url),
  "utf8"
);
assert.doesNotMatch(rootEsmSource, /__SUPER_TINY_SIGNAL__|REDUX_DEVTOOLS/);
assert.doesNotMatch(rootCjsSource, /__SUPER_TINY_SIGNAL__|REDUX_DEVTOOLS/);

// The React and core entries must reference shared runtime chunks instead of
// embedding a second copy of the reactive engine.
const reactEsmSource = readFileSync(
  new URL("../dist/react/index.js", import.meta.url),
  "utf8"
);
const reactCjsSource = readFileSync(
  new URL("../dist/react/index.cjs", import.meta.url),
  "utf8"
);
assert.match(reactEsmSource, /from"\.\.\/(signal|computed|effect)-[^"]+\.js"/);
assert.match(
  reactCjsSource,
  /require\("\.\.\/(signal|computed|effect)-[^"]+\.cjs"\)/
);
assert.doesNotMatch(reactEsmSource, /firstSub:null/);
assert.doesNotMatch(reactCjsSource, /firstSub:null/);

// The core entry must not reach store, persistence, DOM, React, or devtools.
const coreEsmSource = readFileSync(
  new URL("../dist/core/index.js", import.meta.url),
  "utf8"
);
const coreCjsSource = readFileSync(
  new URL("../dist/core/index.cjs", import.meta.url),
  "utf8"
);
for (const source of [coreEsmSource, coreCjsSource]) {
  assert.doesNotMatch(source, /createStore|persist|bindText|useSignalValue/);
  assert.doesNotMatch(source, /from"react"|require\("react"\)/);
}

// The devtools entry must detect the Redux DevTools browser extension, which is
// exposed as a callable store enhancer with a `.connect` method attached, not
// as a plain object. This guards the "No store found" regression in the
// published build.
for (const format of ["esm", "cjs"]) {
  const globals = globalThis;
  const previous = globals.__REDUX_DEVTOOLS_EXTENSION__;
  const initialized = [];
  let connects = 0;

  const extension = () => {};
  extension.connect = () => {
    connects += 1;
    return {
      init: (state) => initialized.push(state),
      send: () => {},
      subscribe: () => {},
    };
  };
  globals.__REDUX_DEVTOOLS_EXTENSION__ = extension;

  try {
    const { createStore } = loaded.get(".")[format];
    const { devtools } = loaded.get("./devtools")[format];
    const store = createStore(() => ({ count: 0 }));
    devtools(store, { name: `dist-${format}` });
    assert.equal(
      connects,
      1,
      `${format}: devtools did not connect to a callable extension`
    );
    assert.deepEqual(
      initialized,
      [{ count: 0 }],
      `${format}: devtools did not initialise the connection`
    );
  } finally {
    if (previous === undefined) {
      delete globals.__REDUX_DEVTOOLS_EXTENSION__;
    } else {
      globals.__REDUX_DEVTOOLS_EXTENSION__ = previous;
    }
  }
}

console.log("all package entry points import correctly (ESM + CJS)");
