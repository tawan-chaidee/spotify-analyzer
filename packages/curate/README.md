# Music Curator (`packages/curate` / `spotify-curate`)

> Local-first, agent-ready TypeScript CLI harness for evidence-driven, rollback-safe music curation — packaged inside the `spotify-analyzer` monorepo and sharing Spotify PKCE + HTTP transport via [`@spotify-suite/core`](../core).

## Product Scope

1. **Gather Data, Context & Analyze** — Turn any Spotify playlist (URL/ID), personal listening window (`top:4w|6m|1y`, `liked`), or local snapshot into structured musical, lyrical (TF-IDF motifs), structural (`clumpingRatio`, artist blocks, BPM/intensity jumps), and cultural evidence (`LRCLIB`, `iTunes`, `Deezer`, `Wikipedia`, `MusicBrainz`, opt-in `Last.fm`), with persistent scoped `patch` overrides (`track`, `artist`, `album`).
2. **Create, Edit & Manipulate Playlists** — Re-sequence playlists (`reorder` with `desiredTrackIds` + audio-aware Before → After `orderDiff`), clone or build private playlists from scratch (`create-playlist`), search verified catalog IDs in batch (`search`), edit tracks/metadata (`add-tracks`, `remove-tracks`, `edit-playlist`), and roll back anytime (`restore`). Every mutation is dry-run by default and gated by a cryptographic `--confirm <token>`.

```text
User prompt (natural language)
  → Slim Agent Skill (.agents/skills/spotify-curate/SKILL.md)
      • Proposes 2–3 curatorial arcs when requests are vague
      • Shows dry-run diffs and waits for explicit approval
  → Deterministic CLI (spotify-curate)
      • Parallel per-host collectors + 429 circuit-breaker + 30d per-source cache
      • Pure Medallion analyzer (ref -> silver -> gold) -> compact self-guiding output
      • Dry-run previews, --confirm <token> gates, pre-write backups, and live verification
```

See [`docs/system-architecture.md`](docs/system-architecture.md) for architecture details and [`docs/data-methodology.md`](docs/data-methodology.md) for the 4-tier Source-of-Truth & survivorship methodology.

---

## Quick Start

```bash
# Run from monorepo root
npm run dev:curate -- --help

# Offline fixture smoke test
npm -w spotify-curate run dev -- inspect demo --source fixtures/demo-playlist.json --human
npm -w spotify-curate run dev -- reorder demo --source fixtures/demo-playlist.json --order fixtures/demo-order.json --view final --human

# Lint, typecheck, build, and run unit + E2E tests
npm -w spotify-curate run verify
```

## Authenticate With Spotify

Register `http://127.0.0.1:43821/callback` in your Spotify Developer app, then run:

```bash
npm run dev:curate -- auth login --client-id YOUR_CLIENT_ID
npm run dev:curate -- auth status --human
```

Tokens are stored locally at `${XDG_CONFIG_HOME:-~/.config}/spotify-reorder/session.json` (`0600`) and are never exposed to the LLM.

## Commands

```text
spotify-curate auth login --client-id ID [--port 43821]
spotify-curate auth status
spotify-curate playlists [--limit 50]
spotify-curate search "QUERY 1" ["QUERY 2" ...] [--type track|album|artist] [--limit 5]

spotify-curate inspect TARGET [--source FILE] [--output FILE]
spotify-curate enrich TARGET [--source FILE] [--sources all|tracks|albums|artists|culture|...]
               [--limit N] [--budget N] [--concurrency 1-6] [--progress auto|bar|json|none] [--refresh]
spotify-curate cache clear [--scope tracks|albums|artists|all]
spotify-curate analyze TARGET [--enrich] [--source FILE] [--output FILE]
               [--view compact|full|summary|hierarchy|conflicts] [--sources ...] [--progress ...]
spotify-curate patch [ENTITY_ID] [--scope track|artist|album] [--tags a,b] [--cultural-tags a,b]
               [--year YYYY] [--summary TEXT] [--reason TEXT] [--by user|llm] [--from FILE|-]

spotify-curate create-playlist --name NAME (--source FILE [--order FILE] | --tracks ID1,ID2)
               [--description TEXT] [--yes --confirm TOKEN]
spotify-curate add-tracks PLAYLIST --tracks ID1,ID2 [--position N] [--yes --confirm TOKEN]
spotify-curate remove-tracks PLAYLIST --tracks ID1,ID2 [--yes --confirm TOKEN]
spotify-curate edit-playlist PLAYLIST [--name NAME] [--description TEXT] [--public true|false]
               [--yes --confirm TOKEN]
spotify-curate reorder PLAYLIST --order FILE|- [--source FILE] [--view moves|final]
               [--yes --confirm TOKEN]
spotify-curate restore PLAYLIST --backup FILE [--source FILE] [--yes --confirm TOKEN]
```

*(Where `TARGET` is a Spotify playlist URL, URI, ID, `top:4w`, `top:6m`, `top:1y`, `liked`, or `demo` with `--source`.)*

## Using With AI Coding Tools

The package includes [`.agents/skills/spotify-curate/SKILL.md`](.agents/skills/spotify-curate/SKILL.md) (symlinked at the monorepo root `.agents/skills/spotify-curate`). Piped CLI calls emit structured JSON (`ok`, `nextActions`, `error.fixCommand`) on `stdout` with semantic exit codes (`0–5`), keeping progress bars / NDJSON events on `stderr`.
