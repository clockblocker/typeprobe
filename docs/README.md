# typeprobe Documentation

Live site: **[https://clockblocker.github.io/typeprobe/](https://clockblocker.github.io/typeprobe/)**

## Pages

- **[Overview](./index.md)** — quick start, 7-command summary, and coding-agent setup.
- **[CLI Reference](./cli.md)** — commands, flags, defaults, and exit codes.
- **[Testing Library](./testing.md)** — async test assertions, completion locks, readability rules, and Effect v4 service usage.
- **[Type-Craft Guide](./type-craft.md)** — patterns for deep modules behind thin interfaces, `eval` probes, and monorepo CI gates.
- **[Architecture](./architecture.md)** — TS7 engine, virtual FS overlays, binary resolution, lazy TS6 cost checking, and single-binary builds.

## Local Build

```bash
bun run docs:build   # builds static HTML into site/ and validates internal links
```
