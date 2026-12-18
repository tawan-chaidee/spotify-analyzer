# Spotify Top Explorer & Curate

Explore your Spotify listening history in a zero-backend web dashboard, or let an AI agent analyze, reorganize, and edit your playlists safely from your terminal.

[![Live Web App](https://img.shields.io/badge/Live_Demo-Cloudflare_Workers-F38020?logo=cloudflare&logoColor=white)](https://spotify-analyzer.tawan-jhaidee.workers.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Svelte](https://img.shields.io/badge/Svelte-5-FF3E00?logo=svelte&logoColor=white)](https://svelte.dev/)
[![Node](https://img.shields.io/badge/Node-22%2B-339933?logo=node.js&logoColor=white)](https://nodejs.org/)

---

## Why This Exists

This project started from two real frustrations:

1. **Existing Spotify stats sites are painful to actually use.** Popular stats tools (e.g. Stats for Spotify, Receiptify, stats.fm) are crowded with ads, paywalled upsells, or image-only share cards—and none of them make it easy to grab clean plain text, CSV, or JSON across all three time ranges (4 weeks, 6 months, 1 year). I used to manually drag-select tables across six different tabs just to paste my listening taste into ChatGPT. **Spotify Top Explorer (`apps/web`)** replaces that ad-heavy, multi-page copy-paste chore with a fast, ad-free dashboard that exports and copies your full listening history or playlist library in **one click**.
2. **Raw tracklists aren't enough for an LLM to curate a playlist.** Once I had clean exports, I wanted to fix a messy 100-track playlist whose order made no sense. Pasting `Title — Artist` into an LLM quickly hit a wall: without loudness, BPM, album labels, or lyric themes, the model couldn't tell heavy rock apart from smooth soul, got misled by noisy genre tags, and had no safe way to apply 50+ moves back to Spotify. **Spotify Curate (`packages/curate`)** extends the same Spotify core into a deterministic context harness + AI agent skill—enriching real musical signals locally and gating every live Spotify change behind dry-run previews, backups, and explicit approval.

---

## What You Can Do With It

### 1. Explore & Share Your Listening History — **Web App** (`apps/web`)
Open [**spotify-analyzer.tawan-jhaidee.workers.dev**](https://spotify-analyzer.tawan-jhaidee.workers.dev/) — no account creation, no backend server, and your Spotify tokens never leave your browser.

- **See your taste across time:** Browse your top tracks, top artists, inferred album rankings, and movement across 4 weeks, 6 months, and 1 year.
- **Browse & export playlists:** Search owned/followed playlists and download clean CSV or JSON snapshots.
- **Share without logins:** Create a compressed share link that anyone can open read-only without connecting Spotify.

<table>
  <tr>
    <th>Desktop</th>
    <th>Mobile</th>
  </tr>
  <tr>
    <td>
      <img
        src="docs/screenshots/dashboard-desktop.png"
        alt="Spotify Top Explorer desktop dashboard"
        width="900"
      >
    </td>
    <td>
      <img
        src="docs/screenshots/dashboard-mobile.png"
        alt="Spotify Top Explorer mobile dashboard"
        width="260"
      >
    </td>
  </tr>
</table>

### 2. Curate Playlists With an AI Agent — **CLI & Skill** (`packages/curate` · *Experimental*)
Connect `spotify-curate` to Antigravity, Claude Code, Codex, or Cursor (via [`.agents/skills/spotify-curate/SKILL.md`](.agents/skills/spotify-curate/SKILL.md)) and talk in plain language:

- *"Analyze my playlist."* → Lists your playlists, enriches lyrics, BPM, loudness, album labels, and tags, and gives you a full vibe & era breakdown.
- *"Sort my playlist so it flows better."* → Breaks up artist clumps into a smooth multi-act arc, shows a **dry-run preview** first, backs up your original order, and only touches Spotify after you approve.
- *"Make a private preview playlist"* / *"Remove track X"* → Every write is dry-run by default and returns an exact one-command undo (`restore` / `add-tracks`).

---

## Quick Start

```bash
git clone https://github.com/tawan-chaidee/spotify-analyzer.git
cd spotify-analyzer
npm install
```

### Try the Web App Locally
```bash
npm -w @spotify-suite/web run dev:demo  # Instant offline demo (no Spotify login needed)
npm run dev:web                         # Live mode at http://127.0.0.1:8000/
```

### Try the Experimental Agent CLI
```bash
npm run dev:curate -- --help
npm -w spotify-curate run dev -- inspect demo --source fixtures/demo-playlist.json --human
npm -w spotify-curate run dev -- reorder demo --source fixtures/demo-playlist.json --order fixtures/demo-order.json --view final --human

# Connect your own Spotify Client ID (add http://127.0.0.1:43821/callback in Spotify Dashboard)
npm run dev:curate -- auth login --client-id <YOUR_CLIENT_ID>
```

---

## Under the Hood (Architecture & Engineering)

This repository is an npm workspaces monorepo built around one shared, runtime-agnostic Spotify core:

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

### Key Engineering Decisions
- **Runtime-Agnostic Core (`packages/core`):** Zero-dependency Web Crypto PKCE (S256) and host-pinned `createSpotifyHttp` transport (401 refresh retry, 429 handling) shared identically between Browser (`apps/web`) and Node 22+ (`packages/curate`).
- **Deterministic Harness + LLM Separation (`packages/curate`):** TypeScript owns all flaky I/O, parallel per-host collectors (`LRCLIB`, `iTunes`, `Deezer`, `Wikipedia`), concurrency-safe 30-day per-source caching + patch overlays, Thai/English TF-IDF (`Intl.Segmenter`) + chorus extraction, and minimal LIS block-move diffing. The LLM only handles conversation, subjective sequencing, and conflict judgment.
- **Safe Transactional Writes:** Reorders use Longest Increasing Subsequence (LIS) + contiguous block moves with Spotify `snapshot_id` optimistic locking, pre-write backups, and post-write live track-ID verification—preserving `added_at` timestamps instead of deleting/re-adding tracks.
- **Two-Tier Testing & Live Agent Evals:**
  - **Tier 1 (CI-safe, offline — 74 automated tests):** `packages/core` (2 unit tests), `apps/web` (`svelte-check`, 54 Vitest tests, 19 Playwright E2E/visual specs), `packages/curate` (Biome, `tsc`, 18 unit + hermetic local-mock-server E2E tests).
  - **Tier 2 (Opt-in multi-turn LLM evals):** Runs live multi-turn `deepseek-chat` journeys (`npm run eval:agent`) against the compiled CLI and an in-memory mock Spotify world-state server, grading both policy invariants (never mutating before approval) and world-state outcomes (`pass^k`).

```bash
npm run verify      # Build core + run all 74 tests, typechecks, lint, and production web build
npm run eval:agent  # Run 4 live multi-turn DeepSeek user journeys (requires DEEPSEEK_API_KEY)
```

---

## Privacy & Spotify Platform Notes

- **Privacy:** Both apps use Spotify's **Authorization Code with PKCE** flow with a public Client ID (never a Client Secret). Web tokens stay in browser storage; CLI tokens stay at `${XDG_CONFIG_HOME:-~/.config}/spotify-reorder/session.json` (`0600`) and are never exposed to any LLM.
- **Spotify API Constraints:** Spotify's Web API caps `/me/top/*` responses at 50 items per time range, and Development Mode apps use `/me/playlists` and `/playlists/{id}/items` endpoints with user-allowlisted Client IDs (BYO Client ID removes any shared allowlist bottleneck).

## Deep-Dive Documentation

- [Documentation guide](docs/README.md) · [Monorepo & web architecture](docs/architecture.md) · [Feature map](docs/features.md)
- [Shared Spotify PKCE & API integration](docs/spotify-integration.md) · [BYO Client ID design](docs/byo-spotify-client-id.md)
- [CI, Cloudflare Workers & npm release](docs/deployment.md)
- [`spotify-curate` CLI reference](packages/curate/README.md) · [`spotify-curate` system architecture & design rationale](packages/curate/docs/system-architecture.md)
