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
bun run bench            # native + React benchmarks
```

## Guidelines

- Add regression tests for bug fixes.
- Keep the public surface documented in `README.md` / `docs/`.
- Add runtime dependencies only when absolutely necessary.
- Preserve the React `"use client"` boundary in `@kiranojhanp/signalry/react`.
- Run every check before you open a PR.
- Do not commit generated `dist/` output.

## Release

Update `CHANGELOG.md`, `README.md`, and the guides before tagging. Then publish
from `main` with a tag that matches `package.json`:

```bash
VERSION=$(node -p "require('./package.json').version")
git tag "v$VERSION"
git push origin "v$VERSION"
```

For an interactive version bump that commits, tags, and pushes in one step, run:

```bash
bun run release
```

The tag triggers `.github/workflows/npm-publish.yml`. That workflow runs tests,
typecheck, build, package lint, dist import checks, and package-content checks,
then publishes with npm OIDC trusted publishing.

The publish workflow verifies that the tag matches `package.json` and that the
third-party license notice remains in the README Credits section.
