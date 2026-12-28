# Spotify Top Explorer & Music Curator

An ad-free Spotify stats & playlist exporter (**Svelte 5** on Cloudflare Workers, browser-direct PKCE) paired with a local-first AI agent skill (**`spotify-curate`**) for analyzing and safely reordering playlists.

[![CI](https://github.com/tawan-chaidee/spotify-analyzer/actions/workflows/ci.yml/badge.svg)](https://github.com/tawan-chaidee/spotify-analyzer/actions/workflows/ci.yml)
[![Live Web App](https://img.shields.io/badge/Live_Web_App-Cloudflare_Workers-F38020?logo=cloudflare&logoColor=white)](https://spotify-analyzer.tawan-jhaidee.workers.dev/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

---

## 1. Spotify Top Explorer (`apps/web`)

Live at [**spotify-analyzer.tawan-jhaidee.workers.dev**](https://spotify-analyzer.tawan-jhaidee.workers.dev/) — an ad-free alternative to Stats for Spotify, stats.fm, and Receiptify where Spotify tokens never leave your browser.

- **Multi-range insights & instant search:** Top 50 tracks, top artists, and inferred album rankings across 4 weeks, 6 months, and 1 year with zero-dep hybrid search.
- **1-click export + copy:** Download and copy clean CSV/JSON for listening history or playlists—ready for spreadsheets or LLMs.
- **No-login share links:** Short `/s/:id` links backed by Cloudflare D1 (SHA-256 deduplicated, auto-expiring) with compressed URL-fragment fallback.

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

---

## 2. Music Curator (`skills/spotify-curate`)

Raw tracklists aren't enough for an LLM to sort a playlist—especially for indie or non-Western artists. **`spotify-curate`** enriches tracks locally with real musical and lyrical context, then previews every change before touching Spotify.

```bash
npx skills add tawan-chaidee/spotify-analyzer
```

*Requires **Node.js >= 22.18** (no `git clone` or `npm install`—the CLI is bundled inside `skills/spotify-curate/scripts/spotify-curate.mjs`). Prefer manual setup? Copy [`skills/spotify-curate/`](skills/spotify-curate) into your agent's skills folder (`~/.claude/skills/`, `~/.agents/skills/`, `~/.codex/skills/`, or `.cursor/skills/`).*

**Try asking your agent:**
> *"Analyze my Spotify playlist `<URL>` and propose 3 ways to reorder it (show a dry-run diff first)."*

- **6-source local enrichment:** Pulls lyrics (`LRCLIB`), BPM/loudness (`Deezer`), metadata (`iTunes`, `MusicBrainz`, `Wikipedia`, opt-in `Last.fm`), and multi-script TF-IDF motifs into a local cache.
- **Rollback-safe mutations:** Dry-run `orderDiff` previews, cryptographic `--confirm <token>` gates, `snapshot_id` locking, pre-write backups, and `restore`.
- **Self-describing CLI:** Built-in `schema [reorder-plan | patch-batch | playlist-snapshot]` and offline `--source <FILE>` support without Spotify login.

Full CLI reference: [**`packages/curate/README.md`**](packages/curate/README.md)

---

## Local Development

```bash
git clone https://github.com/tawan-chaidee/spotify-analyzer.git && cd spotify-analyzer
npm install
npm -w @spotify-suite/web run dev:demo  # Web app offline demo (no Spotify login)
npm run dev:web                         # Web app live → http://127.0.0.1:8000/
npm run verify                          # Build core + run all unit & integration tests
```

**Privacy:** Both apps use PKCE with a public BYO Spotify Client ID (no Client Secret; tokens stay on your device and never touch Cloudflare).

**Docs:** [Architecture & Engineering](docs/architecture.md) · [Web Guide](docs/README.md) · [Deployment & CI](docs/deployment.md) · [Curate CLI](packages/curate/README.md)