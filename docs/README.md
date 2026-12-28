# Documentation Guide

Last verified: 2026-12-29 · Monorepo (`@spotify-suite/web` 0.5.2 · `@spotify-suite/core` 0.1.0 · `spotify-curate` 0.2.0)

Start with the document that matches the area being changed.

| Task | Read |
| --- | --- |
| Run or configure either app | [README](../README.md) |
| Understand monorepo & web architecture | [Architecture](architecture.md) |
| Find where a web feature lives | [Feature map](features.md) |
| Change shared PKCE auth, HTTP transport, or Spotify models | [Spotify integration](spotify-integration.md) |
| Change CI, Cloudflare Workers deploy, or npm release | [Deployment](deployment.md) |
| Use or extend `music-curator` (`packages/curate`) | [`packages/curate/README.md`](../packages/curate/README.md) |
| Understand the `music-curator` architecture | [`packages/curate/docs/system-architecture.md`](../packages/curate/docs/system-architecture.md) |
| Review multi-source data & survivorship methodology | [`packages/curate/docs/data-methodology.md`](../packages/curate/docs/data-methodology.md) |
| Review released changes | [Changelog](../CHANGELOG.md) |

## Architecture in one paragraph

`@spotify-suite/core` provides runtime-agnostic Spotify PKCE OAuth helpers (Web Crypto) and a host-pinned HTTP transport shared by both applications. In `apps/web`, the browser performs PKCE login, stores tokens locally, calls Spotify Web API directly, and renders Svelte 5 views served by Cloudflare Workers (with a thin D1 `/api/share` store for opt-in short `/s/:id` links). In `packages/curate` (`music-curator`), a local Node.js CLI enriches tracks/albums/artists from public music sources, compiles compact Medallion `AnalysisPack` outputs, and executes dry-run-first, `--confirm`-gated playlist mutations behind a slim `SKILL.md`.

## Validation

```text
npm run verify                             Full monorepo verification (build core + 96 automated tests)
npm -w @spotify-suite/web run test:e2e     Playwright OAuth, dashboard, playlists, exports & visual tests
npm run eval:agent                         Opt-in live multi-turn DeepSeek agent evals (4 journeys)
```

Current automated coverage:

```text
 4 core unit tests         (packages/core — PKCE + HTTP transport)
63 web unit/component tests (apps/web — Vitest)
29 curate unit/integration tests (packages/curate — Node test runner, mock HTTP server, SHA-256 skill bundle)
19 Playwright E2E specs    (apps/web — desktop & mobile visual baselines)
 4 live agent journeys     (packages/curate/evals — opt-in DeepSeek multi-turn evals)
```

All Tier 1 CI tests use synthetic fixtures or a local `127.0.0.1` mock server and never contact live Spotify production services.
