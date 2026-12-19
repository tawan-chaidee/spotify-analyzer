# Spotify Top Explorer & Curate

Two Spotify apps sharing one TypeScript core: an ad-free listening-insights web app and an experimental AI-agent playlist curation CLI.

[![CI](https://github.com/tawan-chaidee/spotify-analyzer/actions/workflows/ci.yml/badge.svg)](https://github.com/tawan-chaidee/spotify-analyzer/actions/workflows/ci.yml)
[![Live Web App](https://img.shields.io/badge/Live_Web_App-Cloudflare_Workers-F38020?logo=cloudflare&logoColor=white)](https://spotify-analyzer.tawan-jhaidee.workers.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Svelte](https://img.shields.io/badge/Svelte-5-FF3E00?logo=svelte&logoColor=white)](https://svelte.dev/)
[![Node](https://img.shields.io/badge/Node-22%2B-339933?logo=node.js&logoColor=white)](https://nodejs.org/)

| Package | Status | What it does | Docs |
| :--- | :---: | :--- | :--- |
| [**`apps/web`**](apps/web) — **Spotify Top Explorer** | **Production** | Ad-free Svelte 5 dashboard for Top 50 history, playlist exports (CSV/JSON), and no-login share links. | [Live App](https://spotify-analyzer.tawan-jhaidee.workers.dev/) · [Web Docs](docs/README.md) |
| [**`packages/curate`**](packages/curate) — **Spotify Curate** | **Experimental** | AI-agent CLI & [`SKILL.md`](.agents/skills/spotify-curate/SKILL.md) that enriches music context and safely reorders/edits playlists. | [CLI Reference](packages/curate/README.md) · [Architecture](packages/curate/docs/system-architecture.md) |
| [**`packages/core`**](packages/core) — **`@spotify-suite/core`** | **Shared** | Runtime-agnostic Web Crypto PKCE auth & host-pinned Spotify HTTP client (Browser + Node). | [Spotify Integration](docs/spotify-integration.md) |

---

## Why I Built This

1. **Spotify stats sites are painful to use.** Popular tools (Stats for Spotify, Receiptify, stats.fm) are packed with ads or image-only cards, forcing manual drag-select copy-pasting across six tabs just to get clean text for ChatGPT. **`apps/web`** turns that into **one click**—ad-free, zero-backend, downloaded and copied to clipboard.
2. **Raw tracklists aren't enough for an LLM to sort a playlist.** Pasting 100 `Title — Artist` lines fails—especially for lesser-known or local/Thai artists, the model doesn't actually know how the songs sound, how heavy or soft they are, or what the lyrics feel like, and it can't safely apply 50+ moves to Spotify. **`packages/curate`** gathers real musical context (lyrics, BPM, loudness, album labels, artist background) locally and previews every change before touching Spotify.

---

## App 1: Spotify Top Explorer (`apps/web`)

Live at [**spotify-analyzer.tawan-jhaidee.workers.dev**](https://spotify-analyzer.tawan-jhaidee.workers.dev/) — zero backend, tokens stay in your browser.

- **Multi-range insights:** Top tracks, top artists, and inferred album rankings across 4 weeks, 6 months, and 1 year.
- **1-click export + copy:** Clean CSV/JSON for listening history or any playlist, copied straight to clipboard.
- **No-login share links:** Compressed URL-fragment snapshots anyone can view without connecting Spotify.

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

## App 2: Spotify Curate (`packages/curate` · *Experimental*)

Agent-first Node.js CLI + portable [`SKILL.md`](.agents/skills/spotify-curate/SKILL.md) for Antigravity, Claude Code, Codex, and Cursor.

- **`"Analyze my playlist."`** → Lists playlists, enriches lyrics, BPM, loudness, album labels, and tags from 4 APIs, and compiles a compact `AnalysisPack`.
- **`"Sort my playlist so it flows better."`** → Designs a multi-act arc, runs a **dry-run preview**, backs up the original order, and applies minimal LIS moves only after approval.
- **`"Create a preview playlist"` / `"Remove track X"`** → Every write previews first and returns a one-line undo (`restore` / `add-tracks`).

→ Full commands & architecture: [**`packages/curate/README.md`**](packages/curate/README.md) · [**`system-architecture.md`**](packages/curate/docs/system-architecture.md)

---

## Quick Start

```bash
git clone https://github.com/tawan-chaidee/spotify-analyzer.git && cd spotify-analyzer
npm install

npm -w @spotify-suite/web run dev:demo  # Web app offline demo (no Spotify login)
npm run dev:web                         # Web app live → http://127.0.0.1:8000/
npm run dev:curate -- --help            # Experimental CLI
npm run verify                          # Build core + run all 85 unit & integration tests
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
          │   apps/web (Production)  │          │ packages/curate (Experimental)│
          │ Svelte 5 · Vite · Static │          │ Agent-First CLI · SKILL.md    │
          │ Charts · Exports · Share │          │ Enrich · Analyze · Safe Write │
          └──────────────────────────┘          └───────────────────────────────┘
```

- **Shared Browser + Node Core (`packages/core`):** Zero-dependency Web Crypto PKCE (S256) and origin-pinned `createSpotifyHttp` (401 refresh retry, 429 backoff).
- **Deterministic Context Harness (`packages/curate`):** Parallel per-host collectors (`LRCLIB`, `iTunes`, `Deezer`, `Wikipedia`), atomic concurrency-safe 30-day cache + patch overlay, Thai/English TF-IDF + chorus extraction.
- **Non-Destructive Transactional Writes:** LIS + contiguous block moves with Spotify `snapshot_id` locking, pre-write backups, post-write verification, and prompt-injection guardrails.
- **Hardened CI/CD & Observability:** **104 automated CI tests** (`core` 4, `web` 63 Vitest + 19 Playwright E2E/visual, `curate` 18 unit/E2E) with coverage ratchet floors, live Step Summary reports, `npm audit` gate, SHA-pinned Actions, npm provenance, Dependabot, PR-protected `main`, post-deploy live smoke checks, and Grafana Cloud Synthetic Monitoring + **4 opt-in live multi-turn LLM journeys** (`npm run eval:agent`).

**Privacy & Spotify API:** Both apps use PKCE with a public Client ID (never a Client Secret). Spotify's Web API caps `/me/top/*` at 50 items per range; BYO Client ID avoids shared Development Mode allowlists.

**Docs:** [Guide](docs/README.md) · [Architecture](docs/architecture.md) · [Features](docs/features.md) · [Spotify Integration](docs/spotify-integration.md) · [Deployment](docs/deployment.md) · [Curate CLI](packages/curate/README.md)
