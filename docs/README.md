# Documentation Guide

Last verified: 2026-12-19 · Monorepo (`@spotify-suite/web` 0.5.2 · `@spotify-suite/core` 0.1.0 · `spotify-curate` 0.2.0)

Start with the document that matches the area being changed.

| Task | Read |
| --- | --- |
| Run or configure either app | [README](../README.md) |
| Understand monorepo & web architecture | [Architecture](architecture.md) |
| Find where a web feature lives | [Feature map](features.md) |
| Change shared PKCE auth, HTTP transport, or Spotify models | [Spotify integration](spotify-integration.md) |
| Change CI, Cloudflare Workers deploy, or npm release | [Deployment](deployment.md) |
| Review the BYO Client ID design | [BYO Spotify app](byo-spotify-client-id.md) |
| Review the React-to-Svelte migration | [Svelte migration](svelte-migration.md) |
| Use or extend the experimental `spotify-curate` CLI & skill | [`packages/curate/README.md`](../packages/curate/README.md) |
| Understand the `spotify-curate` deterministic harness | [`packages/curate/docs/system-architecture.md`](../packages/curate/docs/system-architecture.md) |
| Review released changes | [Changelog](../CHANGELOG.md) |

## Architecture in one paragraph

`@spotify-suite/core` provides runtime-agnostic Spotify PKCE OAuth helpers (Web Crypto) and a host-pinned HTTP transport shared by both applications. In `apps/web`, the browser performs PKCE login, stores tokens locally, calls Spotify Web API directly, and renders Svelte 5 views served as static assets by Cloudflare Workers. In `packages/curate` (experimental), a local Node.js CLI enriches tracks/albums/artists from public music sources, compiles compact `AnalysisPack` context files, and executes dry-run-first playlist mutations behind a portable `SKILL.md` agent layer.

## Validation

```text
npm run verify                             Full monorepo verification (build core + 74 automated tests)
npm -w @spotify-suite/web run test:e2e     Playwright OAuth, dashboard, playlists, exports & visual tests
npm run eval:agent                         Opt-in live multi-turn DeepSeek agent evals (4 journeys)
```

Current automated coverage:

```text
 2 core unit tests         (packages/core — PKCE + HTTP transport)
54 web unit/component tests (apps/web — Vitest)
18 curate unit + E2E tests (packages/curate — Node test runner + local mock HTTP server)
19 Playwright E2E specs    (apps/web — desktop & mobile visual baselines)
 4 live agent journeys     (packages/curate/evals — opt-in DeepSeek multi-turn evals)
```

All Tier 1 CI tests use synthetic fixtures or a local `127.0.0.1` mock server and never contact live Spotify production services.
