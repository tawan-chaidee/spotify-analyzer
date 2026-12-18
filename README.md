# Spotify Top Explorer & Curate

A privacy-first Spotify insights web app and experimental AI-agent curation CLI, sharing one runtime-agnostic Spotify core (`@spotify-suite/core`).

[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Svelte](https://img.shields.io/badge/Svelte-5-FF3E00?logo=svelte&logoColor=white)](https://svelte.dev/)
[![Vite](https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white)](https://vite.dev/)
[![Node](https://img.shields.io/badge/Node-22%2B-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-F38020?logo=cloudflare&logoColor=white)](https://workers.cloudflare.com/)

> **Live Web App:** [spotify-analyzer.tawan-jhaidee.workers.dev](https://spotify-analyzer.tawan-jhaidee.workers.dev/)

---

## Overview

This monorepo houses two complementary Spotify tools built on a shared Web-Standard TypeScript core:

| Package | Status | What it is |
| :--- | :---: | :--- |
| [**`apps/web`**](apps/web) (`@spotify-suite/web`) | **Production** | Static Svelte 5 dashboard for exploring Top 50 listening history (4w / 6m / 1y), inferred album rankings, playlist exports (CSV/JSON), and no-login compressed share links. |
| [**`packages/curate`**](packages/curate) (`spotify-curate`) | **Experimental** | Agent-first Node.js CLI & portable [`SKILL.md`](.agents/skills/spotify-curate/SKILL.md) that lets AI coding agents (Antigravity, Claude Code, Codex, Cursor) discover, analyze, reorganize, edit, and clone Spotify playlists safely. |
| [**`packages/core`**](packages/core) (`@spotify-suite/core`) | **Shared** | Zero-dependency Browser + Node Spotify PKCE OAuth helpers (Web Crypto) and HTTP transport (host pinning, 401 refresh retry, 429 backoff). |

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

---

## 1. Spotify Top Explorer (`apps/web`)

A zero-backend static web app deployed on Cloudflare Workers—OAuth tokens stay strictly in the visitor's browser.

### Key Capabilities
- **Bring-your-own Spotify Client ID** (no backend or deployment required) + optional Owner Access.
- **Top 50 tracks & artists** across 4 weeks, 6 months, and 1 year with inferred album rankings and movement vs. yearly baseline.
- **Playlist library & exports:** Search owned/followed playlists and export CSV/JSON snapshots.
- **No-login sharing:** Generates compressed URL-fragment taste snapshots with zero tokens or account IDs.
- **Offline fixture demo & mock auth:** Try the full UI with zero Spotify credentials (`dev:demo` / `dev:mock-auth`).

### Preview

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

---

## 2. Spotify Curate (`packages/curate` — Experimental)

An experimental **agent-first CLI and deterministic context harness** that separates flaky network I/O, music IR math, and transactional playlist writes from subjective LLM sequencing.

### In a Nutshell: What It Does
Talk to your AI agent in plain language—even vague prompts like *"Analyze my playlist"* or *"Sort my Weekend Rotation playlist so it flows better"*:
- **Discover & Analyze:** Lists your playlists (plus `top:4w|6m|1y` and `liked`), enriches tracks/albums/artists in parallel from `LRCLIB`, `iTunes`, `Deezer`, and `Wikipedia` into a 30-day per-source JSON cache, extracts chorus-aware `lyricArc` + Thai/English TF-IDF `motifs` (`Intl.Segmenter("th")`) + playlist-relative `intensity`, and flags/patches metadata conflicts.
- **Re-organize Safely:** Validates positional permutations, computes minimal Spotify moves (LIS + contiguous block coalescing), shows dry-run previews, saves pre-write backups, verifies live track order post-write, and returns a `restore` undo command.
- **Create & Edit With Approval Gates:** Clones plans into new **private** preview playlists (`create-playlist`), or adds/removes tracks (`add-tracks`, `remove-tracks`) and edits metadata (`edit-playlist`)—every mutation is dry-run by default and gated behind explicit `--yes` approval.

### How It Works
```text
User ("Analyze my playlist" / "Sort it so it flows better")
  → AI Agent reads .agents/skills/spotify-curate/SKILL.md
      • Triage & intake (lists playlists if target is omitted)
      • Tier 1 silent reads vs. Tier 2 approval-gated writes (--yes)
  → Deterministic CLI (spotify-curate):
      playlists / inspect → parallel enrich (cached) → compact AnalysisPack JSON
  → AI Agent proposes arcs, patches conflicts, or writes a ReorderPlan JSON
  → Dry-run preview → User approval → --yes write + automatic backup & undo
```

See [`packages/curate/README.md`](packages/curate/README.md) for the full CLI command reference and [`packages/curate/docs/system-architecture.md`](packages/curate/docs/system-architecture.md) for the harness architecture.

---

## Engineering & Testing Highlights

- **Shared Runtime-Agnostic Core:** PKCE S256 (Web Crypto) and Spotify HTTP transport run identically in both Browser (`apps/web`) and Node 22+ (`packages/curate`) with host-pinning credential protection.
- **Reusable Domain-Agnostic Harness:** `packages/curate/src/harness/` extracts generic `Result<T, E>` HTTP utilities, per-host parallel collectors, concurrency-safe JSON evidence repositories (with per-key write locking and patch overlays), and agent-friendly CLI JSON envelopes.
- **Two-Tier Verification Suite (74 deterministic tests + live LLM evals):**
  - **Tier 1 (Offline & CI-safe):** `packages/core` (2 tests), `apps/web` (`svelte-check`, 54 Vitest unit/component tests, 17 Playwright E2E/visual specs), `packages/curate` (Biome, `tsc`, 18 unit + hermetic local-mock-server E2E tests).
  - **Tier 2 (Opt-in Multi-Turn Agent Evals):** Runs live multi-turn `deepseek-chat` conversations against the compiled CLI and an in-memory mock Spotify world-state server (`pass^k` consistency + policy/world-state grading).

---

## Quick Start

```bash
npm install
npm run verify            # Build core + test core + check/build web + lint/typecheck/test curate
```

### Run the Web App (`apps/web`)
```bash
npm run dev:web                        # Live mode (http://127.0.0.1:8000/)
npm -w @spotify-suite/web run dev:demo # Offline 50-item fixture demo (no Spotify login)
npm -w @spotify-suite/web run test:e2e # Playwright E2E + visual regression
```

### Run the Experimental CLI & Skill (`packages/curate`)
```bash
npm run dev:curate -- --help
npm -w spotify-curate run dev -- inspect demo --source fixtures/demo-playlist.json --human
npm -w spotify-curate run dev -- reorder demo --source fixtures/demo-playlist.json --order fixtures/demo-order.json --view final --human

# Authenticate with your own Spotify Client ID (redirect URI: http://127.0.0.1:43821/callback)
npm run dev:curate -- auth login --client-id <YOUR_CLIENT_ID>

# Optional: run multi-turn DeepSeek agent evals (requires DEEPSEEK_API_KEY in packages/curate/.env)
npm run eval:agent
```

---

## Spotify Setup & Privacy

Both apps use Spotify's **Authorization Code with PKCE** flow and only require a public **Spotify Client ID** (never a Client Secret):
- **Web App redirect URIs:** `https://spotify-analyzer.tawan-jhaidee.workers.dev/` (prod) or `http://127.0.0.1:8000/callback` (local).
- **CLI redirect URI:** `http://127.0.0.1:43821/callback`.

**Privacy:** Web tokens stay in your browser; CLI tokens stay local at `${XDG_CONFIG_HOME:-~/.config}/spotify-reorder/session.json` (`0600`) and are never exposed to any LLM. Share links contain only compressed public-safe taste summaries.

## Documentation

- [Web app docs & architecture](docs/README.md)
- [BYO Spotify Client ID guide](docs/byo-spotify-client-id.md)
- [Cloudflare Workers deployment](docs/deployment.md)
- [`spotify-curate` CLI reference](packages/curate/README.md)
- [`spotify-curate` system architecture](packages/curate/docs/system-architecture.md)
