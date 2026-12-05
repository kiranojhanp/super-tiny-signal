// The React harness uses act() to flush updates deterministically, and act()
// is only available in React's development build. Set the environment before
// React is loaded so the harness does not depend on the caller's shell.
process.env.NODE_ENV = "development";

await import("../benchmarks/react.bench.tsx");
