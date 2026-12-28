# Spotify Top Explorer & Music Curator

**Ad-free, zero-backend Spotify stats & playlist CSV/JSON exporter** (Svelte 5 on Cloudflare Workers) + **local-first AI agent CLI & self-contained `SKILL.md`** for evidence-driven, rollback-safe Spotify playlist curation in Claude Code, Cursor, Codex, and Antigravity.

[![CI](https://github.com/tawan-chaidee/spotify-analyzer/actions/workflows/ci.yml/badge.svg)](https://github.com/tawan-chaidee/spotify-analyzer/actions/workflows/ci.yml)
[![Live Web App](https://img.shields.io/badge/Live_Web_App-Cloudflare_Workers-F38020?logo=cloudflare&logoColor=white)](https://spotify-analyzer.tawan-jhaidee.workers.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Svelte](https://img.shields.io/badge/Svelte-5-FF3E00?logo=svelte&logoColor=white)](https://svelte.dev/)
[![Node](https://img.shields.io/badge/Node-22%2B-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

| Package | Status | What it does | Docs |
| :--- | :---: | :--- | :--- |
| [**`apps/web`**](apps/web) — **Spotify Top Explorer** | **Production** | Ad-free Svelte 5 Spotify stats dashboard for Top 50 tracks/artists/inferred albums, 1-click playlist CSV/JSON export, and no-login share links. | [Live App](https://spotify-analyzer.tawan-jhaidee.workers.dev/) · [Web Docs](docs/README.md) |
| [**`packages/curate`**](packages/curate) — **Music Curator** | **Active** | Local-first AI playlist curation CLI & zero-install [`skills/spotify-curate/`](skills/spotify-curate/SKILL.md) bundle for deep musical/lyrical analysis and rollback-safe editing. | [CLI Reference](packages/curate/README.md) · [Architecture](packages/curate/docs/system-architecture.md) |
| [**`packages/core`**](packages/core) — **`@spotify-suite/core`** | **Shared** | Runtime-agnostic Web Crypto PKCE auth & host-pinned Spotify HTTP client (Browser + Node). | [Spotify Integration](docs/spotify-integration.md) |

---

## Why I Built This

1. **Spotify stats sites are painful to use.** Popular tools (Stats for Spotify, Receiptify, stats.fm) are packed with ads or image-only cards, forcing manual drag-select copy-pasting across six tabs just to get clean text for ChatGPT or Claude. **`apps/web`** turns that into **one click**—ad-free, zero-backend, downloaded and copied to clipboard.
2. **Raw tracklists aren't enough for an LLM to sort a playlist.** Pasting 100 `Title — Artist` lines fails—especially for lesser-known or local/Thai artists, the model doesn't actually know how the songs sound, how heavy or soft they are, or what the lyrics feel like, and it can't safely apply 50+ moves to Spotify. **`packages/curate`** gathers real musical context (lyrics, BPM, loudness, album labels, artist background) locally and previews every change before touching Spotify.

---

## App 1: Spotify Top Explorer (`apps/web`)

Live at [**spotify-analyzer.tawan-jhaidee.workers.dev**](https://spotify-analyzer.tawan-jhaidee.workers.dev/) — zero backend, tokens stay in your browser.

- **Multi-range Spotify stats:** Top 50 tracks, top artists, and inferred album rankings across 4 weeks, 6 months, and 1 year—plus movement deltas between ranges.
- **1-click CSV/JSON export + clipboard copy:** Export listening history or any owned/followed Spotify playlist as clean, LLM-ready CSV or JSON.
- **No-login share links:** Compressed URL-fragment snapshots anyone can view without connecting Spotify.
- **Open-source & ad-free alternative** to Stats for Spotify, stats.fm, and Receiptify with no tracking server or database.

<table>
  <tr>
    <th>Desktop</th>
    <th>Mobile</th>
  </tr>
  <tr>
    <td><img src="docs/screenshots/dashboard-desktop.png" alt="Desktop dashboard showing ranked tracks and the CSV/JSON Export panel" width="900"></td>
    <td><img src="docs/screenshots/dashboard-mobile.png" alt="Mobile dashboard showing navigation and the top track and album spotlights" width="260"></td>
  </tr>
</table>

Desktop preview shows ranked tracks alongside the one-click CSV/JSON Export panel.

---

## App 2: Music Curator (`packages/curate` / `skills/spotify-curate`)

Self-contained Node.js 22+ agent skill ([`skills/spotify-curate/SKILL.md`](skills/spotify-curate/SKILL.md)) + local-first CLI built for **Claude Code, Codex, Cursor, and Antigravity**.

### Install the Skill (Zero `git clone`, Zero `npm install`)

**Requirements:** Node.js `>= 22.18` (the bundled CLI ships inside `skills/spotify-curate/scripts/spotify-curate.mjs`, SHA-256 verified in CI) + a free Spotify Developer **Client ID** for live playlists (local snapshot `.json` files work offline without auth).

```bash
# Option 1: Install via the open skills CLI (auto-configures your agent)
npx skills add tawan-chaidee/spotify-analyzer                           # current project
npx skills add -g tawan-chaidee/spotify-analyzer                        # global (all projects)
npx skills add tawan-chaidee/spotify-analyzer --agent claude-code cursor
```

**Option 2 (Manual):** Copy [`skills/spotify-curate/`](skills/spotify-curate) directly into your agent's skills directory:
- **Claude Code:** `~/.claude/skills/spotify-curate/` (or `.claude/skills/spotify-curate/`)
- **Codex / Antigravity / `.agents`:** `~/.agents/skills/spotify-curate/` (or `~/.codex/skills/spotify-curate/`)
- **Cursor:** `.cursor/skills/spotify-curate/`

**First prompt to try:**
> *"Analyze my Spotify playlist `<URL>` and propose 3 ways to reorder it (show a dry-run diff before touching Spotify)."*

*(On first run, the agent checks `auth status` and walks you through the 30-second PKCE Client ID login, or works offline with `--source <SNAPSHOT.json>`.)*

### Capabilities

- **Gather Data, Context & Analyze:** Enriches tracks, albums, and artists across 6 public sources (`LRCLIB`, `Deezer`, `iTunes`, `Wikipedia`, `MusicBrainz`, opt-in `Last.fm`), compiles a Medallion `AnalysisPack` (multi-script TF-IDF motifs, order diagnostics, hierarchy), and supports scoped `patch` overrides.
- **Self-Describing CLI Contract:** Built-in `schema [reorder-plan | patch-batch | playlist-snapshot]` generated live from Zod v4 schemas (`z.toJSONSchema`), self-healing `error.fixCommand` hints, and optional `<target>` inference with `--source <FILE>`.
- **Create, Edit & Manipulate Safely:** Reorders via `desiredOrder` or `desiredTrackIds` with audio-aware Before → After `orderDiff`, clones or builds private playlists (`create-playlist`), searches in batch (`search`), edits tracks/metadata, and enforces dry-run `--confirm <token>` gates + pre-write backups + `restore`.

→ Full commands & architecture: [**`packages/curate/README.md`**](packages/curate/README.md) · [**`system-architecture.md`**](packages/curate/docs/system-architecture.md) · [**`data-methodology.md`**](packages/curate/docs/data-methodology.md)

---

## Quick Start (Local Development)

```bash
git clone https://github.com/tawan-chaidee/spotify-analyzer.git && cd spotify-analyzer
npm install

npm -w @spotify-suite/web run dev:demo  # Web app offline demo (no Spotify login)
npm run dev:web                         # Web app live → http://127.0.0.1:8000/
npm run dev:curate -- --help            # Music Curator CLI from source
npm run build:skill                     # Rebuild skills/spotify-curate/scripts/spotify-curate.mjs
npm run verify                          # Build core + run all 96 unit & integration tests
npm -w @spotify-suite/web run test:e2e  # 19 Playwright browser & visual regression tests
```

---

## Engineering Highlights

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

- **Shared Browser + Node Core (`packages/core`):** Zero-dependency Web Crypto PKCE (S256) and origin-pinned `createSpotifyHttp` (401 refresh retry, 429 backoff).
- **Deterministic Context Harness (`packages/curate`):** Parallel per-host collectors with 429 circuit-breaker, atomic concurrency-safe 30-day cache (XDG data dir) + scoped patch overlay, Medallion compiler (`ref → silver → gold`), and multi-script TF-IDF + chorus extraction.
- **Self-Contained Auditable Skill (`skills/spotify-curate/`):** Unminified single-file ESM bundle (`scripts/spotify-curate.mjs`) verified on every PR by a SHA-256 hash-match test and an isolated zero-`node_modules` smoke test, plus live Zod `schema` introspection.
- **Non-Destructive Transactional Writes:** LIS + contiguous block moves with cryptographic `--confirm <token>` gates, Spotify `snapshot_id` locking, audio-aware `orderDiff`, pre-write backups, and post-write verification.
- **Hardened CI/CD & Observability:** **115 automated CI tests** (`core` 4, `web` 63 Vitest + 19 Playwright E2E/visual, `curate` 29 unit/integration/bundle) with coverage ratchet floors, live Step Summary reports, `npm audit` gate, SHA-pinned Actions, Dependabot, PR-protected `main`, post-deploy live smoke checks, and Grafana Cloud Synthetic Monitoring + **4 opt-in live multi-turn LLM journeys** (`npm run eval:agent`).

**Privacy & Spotify API:** Both apps use PKCE with a public Client ID (never a Client Secret). Spotify's Web API caps `/me/top/*` at 50 items per range; BYO Client ID avoids shared Development Mode allowlists.

**Docs:** [Guide](docs/README.md) · [Architecture](docs/architecture.md) · [Features](docs/features.md) · [Spotify Integration](docs/spotify-integration.md) · [Deployment](docs/deployment.md) · [Curate CLI](packages/curate/README.md)