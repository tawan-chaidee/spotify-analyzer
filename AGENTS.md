# Repository Documentation Map

This file is an index for humans and AI coding agents working in the `spotify-analyzer` monorepo (`spotify-suite`).

The repository contains two Spotify applications sharing one runtime-agnostic core (`@spotify-suite/core`):
- **`apps/web`** (`@spotify-suite/web`, **Production**): Static Svelte 5 dashboard served by Cloudflare Workers with no custom backend.
- **`packages/curate`** (`spotify-curate`, **Experimental**): Agent-first Node.js CLI and portable skill (`.agents/skills/spotify-curate/SKILL.md`) for AI-assisted playlist discovery, analysis, safe reordering, and editing.
- **`packages/core`** (`@spotify-suite/core`, **Shared**): Web Crypto PKCE helpers, Spotify URL constants, and host-pinned `createSpotifyHttp` transport shared by Browser and Node.

## Start here

| Topic | Document |
| --- | --- |
| Project overview & quick start | [README.md](README.md) |
| Documentation guide | [docs/README.md](docs/README.md) |
| Web & monorepo architecture | [docs/architecture.md](docs/architecture.md) |
| Web feature-to-code map | [docs/features.md](docs/features.md) |
| Shared Spotify auth & API integration | [docs/spotify-integration.md](docs/spotify-integration.md) |
| CI, Cloudflare Workers & npm release | [docs/deployment.md](docs/deployment.md) |
| Bring-your-own Spotify app design | [docs/byo-spotify-client-id.md](docs/byo-spotify-client-id.md) |
| Svelte migration history | [docs/svelte-migration.md](docs/svelte-migration.md) |
| Experimental `spotify-curate` CLI & skill | [packages/curate/README.md](packages/curate/README.md) |
| `spotify-curate` harness architecture | [packages/curate/docs/system-architecture.md](packages/curate/docs/system-architecture.md) |
| Release history | [CHANGELOG.md](CHANGELOG.md) |

## Quick commands (monorepo root)

```text
npm install                                Install all workspaces
npm run verify                             Build core + test core, web, and curate (74 tests)
npm run dev:web                            Start Svelte web app (http://127.0.0.1:8000)
npm -w @spotify-suite/web run dev:demo     Web fixture demo without Spotify login
npm -w @spotify-suite/web run test:e2e     Playwright browser & visual regression tests
npm run dev:curate -- <cmd>                Run experimental spotify-curate CLI
npm -w spotify-curate run test:unit        Fast curate unit tests (~230ms)
npm run eval:agent                         Opt-in live multi-turn DeepSeek agent evals
```

## Primary source locations

```text
packages/core/src/                     Shared PKCE (Web Crypto), URLs, and createSpotifyHttp
packages/curate/src/harness/           Reusable domain-agnostic collector, store, and CLI primitives
packages/curate/src/                   Music collectors, analyzer, Spotify CLI adapter, and workflows
packages/curate/evals/                 Multi-turn agent journeys (journeys.ts) & DeepSeek runner
.agents/skills/spotify-curate/         Symlink to packages/curate/.agents/skills/spotify-curate/
apps/web/src/App.svelte                Web app bootstrap and page orchestration
apps/web/src/pages/                    Web page composition (auth, dashboard, playlists)
apps/web/src/api/spotify/              Web Spotify client (backed by @spotify-suite/core) & mappers
apps/web/src/services/                 Web auth (backed by @spotify-suite/core), rankings, exports, share
apps/web/e2e/                          Playwright browser and visual regression tests
```

## Safety rule for `spotify-curate`

Never run `--yes` mutations (`reorder --yes`, `restore --yes`, `create-playlist --yes`, `add-tracks --yes`, `remove-tracks --yes`, `edit-playlist --yes`) against a live Spotify playlist without first showing a dry-run preview and receiving explicit user approval.
