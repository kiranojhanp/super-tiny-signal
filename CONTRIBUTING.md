# Contributing

## Setup

```bash
bun install
bun test
bun run build
```

## Checks

```bash
bun test                 # full suite
bun run test:types       # TypeScript check
bun run build            # ESM + CJS + declarations
bun run test:build       # publint --strict
bun run test:dist        # import both entry points
bun run bench            # native benchmark
```

## Guidelines

- Add regression tests for bug fixes.
- Keep the public surface documented in `README.md` / `docs/`.
- Do not add runtime dependencies unless absolutely necessary.
- Preserve the React `"use client"` boundary in `super-tiny-signal/react`.
- Run the full check set before opening a PR.
- Do not commit generated `dist/` output.

## Release

Versions are tagged from `main`:

```bash
bun run release
```

The tag triggers `.github/workflows/npm-publish.yml`, which runs tests, typecheck,
build, package lint, dist import checks, and publishes with npm OIDC trusted
publishing.

The third-party license notice lives in the README Credits section and must be
present before publishing.
