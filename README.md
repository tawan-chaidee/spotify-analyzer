# Spotify Top Explorer & Curate

**Your Spotify taste, without the ads—and an AI DJ that actually listens to the music before touching your playlists.**

[![Live Web App](https://img.shields.io/badge/Live_Demo-Cloudflare_Workers-F38020?logo=cloudflare&logoColor=white)](https://spotify-analyzer.tawan-jhaidee.workers.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Svelte](https://img.shields.io/badge/Svelte-5-FF3E00?logo=svelte&logoColor=white)](https://svelte.dev/)
[![Node](https://img.shields.io/badge/Node-22%2B-339933?logo=node.js&logoColor=white)](https://nodejs.org/)

---

## How This Rabbit Hole Started

I built this out of two stubborn annoyances:

1. **Spotify stats websites are surprisingly miserable to use.**
   Most popular stats apps (Stats for Spotify, Receiptify, stats.fm) bury your data under ads, paywalls, or screenshot-only cards. When I just wanted clean plain text of my listening history to paste into ChatGPT, I had to manually drag-select tables across six tabs and clean up the mess. **Spotify Top Explorer (`apps/web`)** turns that whole chore into **one click**—ad-free, zero-backend, and copied straight to your clipboard.
2. **Pasting a raw tracklist into an LLM makes a terrible playlist.**
   Once I had clean exports, I tried to fix a chaotic 100-track playlist of mine. Turns out `Title — Artist` isn't nearly enough context: without loudness, BPM, album labels, or lyrics, an LLM can't tell heavy rock from smooth soul, gets tricked by bad genre tags, and has no safe way to move 50+ tracks on Spotify. **Spotify Curate (`packages/curate`)** extends the same Spotify core into a deterministic music harness + AI agent skill—giving the LLM real musical context and locking every live Spotify edit behind dry-run previews, backups, and explicit approval.

> *An LLM is a great DJ—as long as you hand it a well-labeled crate of records and a safe mixer instead of asking it to wire the sound system itself.*

---

## Two Tools, One Shared Core

### 1. Spotify Top Explorer — Web App (`apps/web`)
Try it live at [**spotify-analyzer.tawan-jhaidee.workers.dev**](https://spotify-analyzer.tawan-jhaidee.workers.dev/) (or run the offline demo with zero login).

- **Your listening taste, clearly laid out:** Top tracks, top artists, inferred album rankings, and rank movement across 4 weeks, 6 months, and 1 year.
- **One-click exports:** Download clean CSV or JSON—for your listening history or any playlist—and copy it to your clipboard in the same click.
- **No-login share links:** Compress your taste snapshot into a URL fragment so friends can view it without connecting Spotify.
- **Zero backend:** Your Spotify tokens never leave your browser.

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

### 2. Spotify Curate — AI Agent CLI & Skill (`packages/curate` · *Experimental*)
Drop [`.agents/skills/spotify-curate/SKILL.md`](.agents/skills/spotify-curate/SKILL.md) into Antigravity, Claude Code, Codex, or Cursor and just talk to your library:

- **`"Analyze my playlist."`** → Lists your playlists, enriches lyrics, BPM, loudness, album labels, and tags from 4 sources, and breaks down the vibe and eras.
- **`"Sort my playlist so it flows better."`** → Breaks up clunky artist clumps into a smooth multi-act arc, shows a **dry-run preview**, backs up your original order, and only writes to Spotify once you say yes.
- **`"Make a private preview playlist"` / `"Remove track X"`** → Every mutation previews first and hands you an exact one-line undo (`restore` / `add-tracks`).

---

## Try It Locally

```bash
git clone https://github.com/tawan-chaidee/spotify-analyzer.git
cd spotify-analyzer
npm install
```

**Web App (`apps/web`)**
```bash
npm -w @spotify-suite/web run dev:demo  # Instant offline demo (no Spotify login)
npm run dev:web                         # Live mode → http://127.0.0.1:8000/
```

**Experimental Agent CLI (`packages/curate`)**
```bash
npm run dev:curate -- --help
npm -w spotify-curate run dev -- inspect demo --source fixtures/demo-playlist.json --human
npm -w spotify-curate run dev -- reorder demo --source fixtures/demo-playlist.json --order fixtures/demo-order.json --view final --human

# Connect your Spotify Client ID (register http://127.0.0.1:43821/callback in Spotify Dashboard)
npm run dev:curate -- auth login --client-id <YOUR_CLIENT_ID>
```

---

## Under the Hood

Both apps run on a single shared, zero-dependency TypeScript core (`@spotify-suite/core`):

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

### Engineering Highlights
- **One Core, Two Runtimes (`packages/core`):** Pure Web Crypto PKCE (S256) and host-pinned `createSpotifyHttp` transport (401 refresh retry, 429 handling) shared identically across Browser and Node 22+.
- **Deterministic Context Harness (`packages/curate`):** TypeScript handles parallel per-host collectors (`LRCLIB`, `iTunes`, `Deezer`, `Wikipedia`), concurrency-safe 30-day per-source caching + patch overlays, Thai/English TF-IDF (`Intl.Segmenter`) + chorus extraction, and playlist-relative loudness bucketing. The LLM only spends tokens on curation and conversation.
- **Minimal, Non-Destructive Reorders:** Uses Longest Increasing Subsequence (LIS) + contiguous block moves with Spotify `snapshot_id` optimistic locking, automatic pre-write backups, and post-write track verification—keeping every song's `added_at` date intact.
- **Two-Tier Verification (74 Offline Tests + Live Agent Evals):**
  - **Tier 1 (CI-safe):** `packages/core` (2 tests), `apps/web` (`svelte-check`, 54 Vitest tests, 19 Playwright E2E/visual specs), `packages/curate` (Biome, `tsc`, 18 unit + hermetic local-mock-server E2E tests).
  - **Tier 2 (Opt-in):** Live multi-turn `deepseek-chat` journeys (`npm run eval:agent`) against an in-memory mock Spotify world-state server, grading both safety policies and real world-state outcomes (`pass^k`).

```bash
npm run verify      # Build core + run all 74 tests, typechecks, lint, and production web build
npm run eval:agent  # Run 4 live multi-turn DeepSeek user journeys (requires DEEPSEEK_API_KEY)
```

---

## Privacy & Spotify Notes

- **Privacy:** Both apps use **Authorization Code with PKCE** and only require a public Spotify Client ID (no Client Secret). Web tokens stay in your browser; CLI tokens stay at `${XDG_CONFIG_HOME:-~/.config}/spotify-reorder/session.json` (`0600`) and are never exposed to any LLM.
- **Spotify API Constraints:** Spotify's Web API returns up to 50 items per `/me/top/*` time range, and Development Mode apps use `/me/playlists` and `/playlists/{id}/items` with user-allowlisted Client IDs (Bring-Your-Own Client ID removes any shared allowlist bottleneck).

## Deep-Dive Docs

- [Documentation guide](docs/README.md) · [Monorepo & web architecture](docs/architecture.md) · [Feature map](docs/features.md)
- [Shared Spotify PKCE & API integration](docs/spotify-integration.md) · [BYO Client ID design](docs/byo-spotify-client-id.md)
- [CI, Cloudflare Workers & npm release](docs/deployment.md)
- [`spotify-curate` CLI reference](packages/curate/README.md) · [`spotify-curate` system architecture & design rationale](packages/curate/docs/system-architecture.md)
