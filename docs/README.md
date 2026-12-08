# typeprobe v5 Documentation

Live site: **[https://clockblocker.github.io/typeprobe/](https://clockblocker.github.io/typeprobe/)**

## Pages

- **[Overview](./index.md)** — problem statement, 30-second quick start, 7-command summary, verified ROI, and coding-agent setup.
- **[CLI Reference](./cli.md)** — complete flag reference, smart defaults, and examples for `audit`, `diff`, `hover`, `api`, `eval`, `trace`, and `guide`.
- **[Testing Library (`typeprobe/testing`)](./testing.md)** — async test assertions, completion locks, readability rules, fixture patterns, and Effect v4 `Typeprobe` service usage.
- **[Benchmarks & Field Notes](./benchmarks.md)** — blinded A/B protocol, verified `better-gh` and `texteater` case studies, honest tradeoffs, and failure modes that shaped v5.
- **[Type-Craft & Monorepo Guide](./type-craft.md)** — the 6 type-craft & stopping rules, thin `CodecLike` patterns, Bun workspace exports, `@effect/tsgo`, and CI / `AGENTS.md` integration.
- **[Architecture & Compiler Model](./architecture.md)** — TS7 virtual FS overlays, compiler resolution order, lazy TS6 shared-worker `surface` vs `check` cost counting, and single-binary compilation.

## Local Docs Build

```bash
bun run docs:build   # builds static HTML into site/ and validates all internal links
```
