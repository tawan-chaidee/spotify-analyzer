# Spotify Curate (`spotify-curate`)

> **Experimental** — An agent-first TypeScript CLI and deterministic context harness for AI-assisted Spotify playlist curation, packaged inside the `spotify-analyzer` monorepo (`packages/curate`) and sharing Spotify PKCE + HTTP transport via [`@spotify-suite/core`](../core).

## In a Nutshell

### What it does
Talk to your AI coding agent (Antigravity, Claude Code, Codex, Cursor) in plain language—even vague asks like *"Analyze my playlist."* or *"Sort my Weekend Rotation playlist so it flows better"*:

1. **Discover & Analyze:** Lists your playlists (plus `top:4w|6m|1y` and `liked`), enriches tracks/albums/artists from `LRCLIB`, `iTunes`, `Deezer`, and `Wikipedia`, computes chorus-aware `lyricArc`, playlist-level TF-IDF `motifs` (`Intl.Segmenter("th")`), BPM/intensity, and surfaces metadata conflicts with persistent `patch` overrides.
2. **Re-organize Safely:** Validates positional permutations, previews the exact final track order in dry-run mode, executes minimal LIS + contiguous block moves with `snapshot_id` optimistic locking, saves a pre-write backup, and returns a `restore` undo command.
3. **Create & Edit With Approval Gates:** Clones any plan into a new **private** preview playlist (`create-playlist`), or adds/removes tracks (`add-tracks`, `remove-tracks`) and updates playlist metadata (`edit-playlist`)—every mutation is dry-run by default and requires explicit `--yes` approval.

### How it works
```text
User prompt (natural language)
  → Agent Skill (.agents/skills/spotify-curate/SKILL.md)
      • Intake & triage (lists playlists if target is omitted)
      • Tier 1 silent reads vs. Tier 2 gated mutations (--yes)
  → Deterministic CLI (spotify-curate)
      • Parallel per-host collectors + 30-day per-source JSON cache + patch overlay
      • Pure analyzer -> compact AnalysisPack JSON
      • Dry-run previews, pre-write backups, and post-write undo commands
```

All credentials, caching, enrichment math, and mutation guards live in deterministic TypeScript; the LLM only spends tokens on conversation and subjective curation.

See [`docs/system-architecture.md`](docs/system-architecture.md) for the architecture and [`docs/data-methodology.md`](docs/data-methodology.md) for the multi-source taxonomy & survivorship methodology.

---

## Quick Start

```bash
# Run from monorepo root
npm run dev:curate -- --help

# Try offline fixture mode
npm -w spotify-curate run dev -- inspect demo --source fixtures/demo-playlist.json --human
npm -w spotify-curate run dev -- reorder demo --source fixtures/demo-playlist.json --order fixtures/demo-order.json --view final --human

# Lint, typecheck, build, and run unit + E2E tests
npm -w spotify-curate run verify

# Optional: run live multi-turn DeepSeek agent evals (requires DEEPSEEK_API_KEY in .env)
npm run eval:agent
```

## Authenticate With Spotify

Register `http://127.0.0.1:43821/callback` in your Spotify Developer app, then run:

```bash
npm run dev:curate -- auth login --client-id YOUR_CLIENT_ID
npm run dev:curate -- auth status --human
```

Tokens are stored locally at `${XDG_CONFIG_HOME:-~/.config}/spotify-reorder/session.json` (`0600`) and are never exposed to the planning LLM.

## Commands

```text
spotify-curate auth login --client-id ID [--port 43821]
spotify-curate auth status
spotify-curate playlists [--limit 50]

spotify-curate inspect TARGET [--source FILE] [--output FILE]
spotify-curate enrich TARGET [--source FILE] [--sources all|tracks|albums|artists|...]
               [--limit N] [--budget N] [--refresh]
spotify-curate cache clear [--scope tracks|albums|artists|all]
spotify-curate analyze TARGET [--source FILE] [--output FILE] [--view full|summary|conflicts]
spotify-curate patch TRACK_ID [--tags a,b] [--year YYYY] [--summary TEXT] [--by user|llm] [--reason TEXT]

spotify-curate create-playlist --name NAME --source FILE --order FILE [--description TEXT] [--yes]
spotify-curate add-tracks PLAYLIST_ID --tracks ID1,ID2 [--position N] [--yes]
spotify-curate remove-tracks PLAYLIST_ID --tracks ID1,ID2 [--yes]
spotify-curate edit-playlist PLAYLIST_ID [--name NAME] [--description TEXT] [--public true|false] [--yes]
spotify-curate reorder PLAYLIST_ID --order FILE [--source FILE] [--view moves|final] [--yes]
spotify-curate restore PLAYLIST_ID --backup FILE [--source FILE] [--yes]
```

*(Where `TARGET` is a Spotify playlist ID, `top:4w`, `top:6m`, `top:1y`, `liked`, or `demo` with `--source`.)*

## Using With AI Coding Tools

The package includes [`.agents/skills/spotify-curate/SKILL.md`](.agents/skills/spotify-curate/SKILL.md) (also symlinked at the monorepo root `.agents/skills/spotify-curate`). Piped CLI calls automatically emit structured JSON (`ok`, `nextActions`, `error.fixCommand`) on `stdout` with semantic exit codes (`0–5`), keeping progress logs on `stderr`.
