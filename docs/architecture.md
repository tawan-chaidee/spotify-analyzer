# Architecture

Last verified: 2026-12-29 · Monorepo (`@spotify-suite/web` 0.5.2 · `@spotify-suite/core` 0.1.0 · `spotify-curate` 0.2.0)

## Monorepo & Shared Core

The repository is an npm workspaces monorepo with three packages:

| Workspace | Runtime | Responsibility |
| --- | --- | --- |
| `packages/core` (`@spotify-suite/core`) | Browser + Node 22+ | Web Crypto PKCE helpers, Spotify URL constants, and `createSpotifyHttp` transport |
| `apps/web` (`@spotify-suite/web`) | Browser (Cloudflare Workers static assets) | Production Svelte 5 listening & playlist explorer |
| `packages/curate` (`spotify-curate` / `music-curator`) | Node 22+ CLI + Agent Skill | Local-first, agent-ready playlist analysis & rollback-safe curation harness ([architecture](../packages/curate/docs/system-architecture.md)) |

```text
                       ┌──────────────────────────────────────┐
                       │         @spotify-suite/core          │
                       │  Web Crypto PKCE · Spotify HTTP · URL │
                       └──────────┬────────────────┬──────────┘
                                  │                │
          ┌───────────────────────▼──┐          ┌──▼────────────────────────────┐
          │   apps/web (Production)  │          │ packages/curate (Active)      │
          │ Svelte 5 · Vite · Static │          │ Agent-First CLI · SKILL.md    │
          │ Charts · Exports · Share │          │ Enrich · Analyze · Safe Write │
          └──────────────────────────┘          └───────────────────────────────┘
```

### Engineering Highlights

- **Shared Browser + Node Core (`packages/core`):** Zero-dependency Web Crypto PKCE (S256) and origin-pinned `createSpotifyHttp` (`401` refresh retry, `429` backoff).
- **Deterministic Context Harness (`packages/curate`):** Parallel per-host collectors with `429` circuit-breaker, atomic concurrency-safe 30-day cache (XDG data dir) + scoped patch overlay, Medallion compiler (`ref → silver → gold`), and multi-script TF-IDF + chorus extraction.
- **Self-Contained Auditable Skill (`skills/spotify-curate/`):** Unminified single-file ESM bundle (`scripts/spotify-curate.mjs`, built via `npm run build:skill`) verified on every PR by a SHA-256 hash-match test and an isolated zero-`node_modules` smoke test, plus live Zod v4 `schema` introspection (`z.toJSONSchema`).
- **Non-Destructive Transactional Writes:** LIS + contiguous block moves with cryptographic `--confirm <token>` gates, Spotify `snapshot_id` locking, audio-aware `orderDiff`, pre-write backups, and post-write verification.
- **Hardened CI/CD & Observability:** **115 automated CI tests** (`core` 4, `web` 63 Vitest + 19 Playwright E2E/visual, `curate` 29 unit/integration/bundle) with coverage ratchet floors, live Step Summary reports, `npm audit` gate, SHA-pinned Actions, Dependabot, PR-protected `main`, post-deploy live smoke checks, and Grafana Cloud Synthetic Monitoring + **4 opt-in live multi-turn LLM journeys** (`npm run eval:agent`).

## Web System Context (`apps/web`)

Spotify Top Explorer is a static browser application. It does not own,
aggregate, proxy, or persist Spotify data on an application server.

```text
┌──────────────────────────── Browser ────────────────────────────┐
│ Svelte UI                                                       │
│   ├── connection and loading states                             │
│   ├── listening charts                                          │
│   └── playlist library                                          │
│                                                                  │
│ Browser services                                                │
│   ├── PKCE authorization and token refresh                      │
│   ├── Spotify Web API requests                                  │
│   ├── ranking and album inference                               │
│   ├── CSV/JSON export and clipboard                             │
│   └── compressed share snapshots                                │
└───────────────┬──────────────────────────────┬───────────────────┘
                │                              │
                ▼                              ▼
      Spotify Accounts                 Spotify Web API
      OAuth and tokens                 user data and metadata

GitHub main
  → GitHub Actions
  → Vite production build
  → Cloudflare Worker static assets
  → browser receives HTML, CSS, and JavaScript
```

## Backend terminology

There are three remote services involved, but only one can be described as the
data backend:

| Service | Responsibility |
| --- | --- |
| Spotify Accounts | Authorization Code with PKCE and token refresh |
| Spotify Web API | Top tracks, artists, profile, playlists, and playlist items |
| Cloudflare Workers | Static asset hosting for the compiled SPA |

There is no custom API, server session, database, queue, or server-side token
store in the deployed application.

## Application bootstrap

`apps/web/src/App.svelte` owns top-level routing between three states:

```text
booting
  ├── valid share hash → decode snapshot → shared dashboard
  ├── OAuth callback → complete token exchange → private dashboard
  ├── saved auth → load Spotify data → private dashboard
  └── no saved auth → connection page
```

The initial `booting` state prevents the connection page from flashing before a
stored session is checked. `apps/web/src/pages/LoadingPage.svelte` renders during this
phase.

## Page boundaries

```text
apps/web/src/pages/auth/        Authentication and BYO Spotify setup
apps/web/src/pages/dashboard/   Listening and playlist dashboard composition
apps/web/src/pages/LoadingPage  Startup state
apps/web/src/shell/             Shared page layout and visual header
apps/web/src/ui/components/     Reusable presentation primitives
```

`App.svelte` selects the page and connects controllers to page callbacks.
Dashboard-specific controls and workspaces remain under `pages/dashboard`.

## State ownership

### Spotify session

`src/features/spotify/session.svelte.ts` owns:

- Selected Spotify app source and Client ID
- Connection status and messages
- Remember-me preference
- OAuth start, callback completion, reconnect, and disconnect actions

### Dashboard

`src/features/dashboard/dashboard.svelte.ts` owns:

- Track, artist, and album selection
- Time range selection
- Listening and playlist dashboard views
- Lazy playlist and playlist-item loading
- Playlist permission and error state

The dashboard model is derived from normalized data rather than stored as a
second source of truth.

## Authentication flow

1. The user chooses their own Spotify app or configured Owner Access.
2. The browser creates a PKCE verifier and challenge.
3. The browser redirects to Spotify Accounts.
4. Spotify returns an authorization code to the registered redirect URI.
5. The browser exchanges the code directly with Spotify’s token endpoint.
6. Tokens are stored in `localStorage` or `sessionStorage`.
7. Expiring access tokens are refreshed through Spotify.

No Client Secret is used. The Spotify Client ID is public, but the refresh token
must remain private to the browser.

## Listening data flow

```text
SpotifyClient
  → GET /me/top/tracks and /me/top/artists for three ranges
  → map Spotify DTOs to normalized Track and Artist models
  → DashboardController stores ListeningData
  → createDashboardModel derives rankings, stats, and insights
  → Svelte components render the model
```

Albums are not fetched from a top-albums endpoint. `src/services/albums.ts`
groups the current top tracks by album and ranks them using ranked-track points.

## Playlist data flow

```text
Dashboard Playlists mode
  → GET /me and GET /me/playlists (paginated)
  → normalize PlaylistSummary
  → user selects a playlist
  → GET /playlists/{id}/items (paginated)
  → normalize playlist tracks
```

Spotify currently permits playlist-item access only for playlists owned by the
current user or playlists where the user is a collaborator. Followed,
non-collaborative playlists remain visible in the library but do not expose
track contents.

## Sharing flow

```text
ListeningData
  → compact v1 snapshot
  → JSON
  → gzip CompressionStream
  → Base64URL
  → URL fragment (#share=...)
```

The fragment is decoded entirely in the browser. Shared snapshots include track
and artist rankings for all three ranges. They exclude OAuth tokens, account
identifiers, and playlist data.

## Download and clipboard flow

CSV and JSON builders return an `ExportFile`. Export actions:

1. Copy the content, stripping the CSV BOM from clipboard text.
2. Trigger a browser download.
3. Report whether both actions succeeded.

If clipboard access is denied, the download still proceeds.

## Runtime profiles

| Command | Data | Authentication |
| --- | --- | --- |
| `npm run dev` | Live Spotify | Real Spotify OAuth |
| `npm run dev:demo` | Synthetic fixtures | Skipped |
| `npm run dev:mock-auth` | Synthetic fixtures | Browser-only mock |

Live and mock paths implement the same `SpotifyClient` interface. UI components
do not know whether data came from Spotify or a fixture.

## Privacy boundaries

- OAuth tokens remain in browser storage.
- The app does not send tokens to Cloudflare.
- Playlist data is available only in the authenticated playlist workspace.
- Shared links never include playlists or account identifiers.
- Ignored local files such as `.env.local`, `.spotify-tokens.json`, and `.data/`
  are not part of the repository or deployment.
