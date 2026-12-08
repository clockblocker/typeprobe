# typeprobe v5 Documentation

Live site: **[https://clockblocker.github.io/typeprobe/](https://clockblocker.github.io/typeprobe/)**

## Pages

- **[Overview](./index.md)** — what `typeprobe` guards vs `tsc --noEmit`, division of labor, `better-gh` empirical benchmark, quick start, and command summary.
- **[CLI Reference](./cli.md)** — complete flag reference, smart defaults, and examples for `audit`, `diff`, `hover`, `api`, `eval`, and `guide`.
- **[Testing Library (`typeprobe/testing`)](./testing.md)** — async `bun:test` assertions, completion locks, readability rules, fixture patterns, and Effect v4 `Typeprobe` service usage.
- **[Type-Craft & Monorepo Guide](./type-craft.md)** — the 5 type-craft & stopping rules, thin `CodecLike` patterns, Bun workspace exports, `@effect/tsgo`, and CI / `AGENTS.md` integration.
- **[Architecture & Compiler Model](./architecture.md)** — TS7 virtual FS overlays, compiler resolution order, lazy TS6 fresh-checker `surface` vs `check` cost counting, and single-binary compilation.

## Local Docs Build

```bash
bun run docs:build   # builds static HTML into site/ and validates all internal links
```
