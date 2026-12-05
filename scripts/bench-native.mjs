// Run the native benchmark with production builds of the third-party
// libraries. Several packages (notably Jotai) keep development-only checks in
// their hot paths when NODE_ENV is unset, which would make the comparison
// depend on an environment variable instead of the library design.
process.env.NODE_ENV = "production";

await import("../benchmarks/native.bench.ts");
