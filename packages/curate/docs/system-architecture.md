# System Architecture — Music Curator (`packages/curate` / `spotify-curate`)

> **Status:** Active · **Category:** Local-First, Agent-Ready Curation Harness (`Agent = Model + Harness`)
> **Stack:** Node.js `>=22` · TypeScript (strict ESM) · `@spotify-suite/core` · Zod v4 · Citty · `stopword` · JSON Storage · Biome

---

## 1. Mission & Product Scope

`music-curator` (`packages/curate`) is the deterministic data and safety engine behind AI-assisted playlist curation. Shared Spotify PKCE (Web Crypto) and host-pinned HTTP transport live in `packages/core` (`@spotify-suite/core`).

### Two Core Product Pillars
1. **Gather Data, Context & Analyze** — Turn any playlist (URL/ID), personal listening window (`top:4w|6m|1y`, `liked`), or local snapshot into structured musical, lyrical, structural, and cultural evidence via a Medallion pipeline (`Bronze → Silver → Gold`), with persistent scoped overrides (`patch`).
2. **Create, Edit & Manipulate Playlists** — Turn curatorial intent into deterministic, reversible playlist mutations (`reorder`, `create-playlist`, `add-tracks`, `remove-tracks`, `edit-playlist`, `search`, `restore`) guarded by dry-run previews, Before → After `orderDiff` metrics, cryptographic `--confirm <token>` gates, optimistic `snapshot_id` locking, and pre-write backups.

### Core Responsibility Split

| Layer | Owns | Never Owns |
| --- | --- | --- |
| **TypeScript Harness** | Spotify OAuth & API (`@spotify-suite/core`), parallel per-host collection with 429 circuit-breaker, per-source 30d caching, Medallion feature extraction, conflict detection, permutation & `orderDiff` math, `--confirm <token>` enforcement, pre-write backups, and live verification | Musical taste, act structure, personal meaning, inferring user approval |
| **LLM (`SKILL.md`)** | Intake & vague-request triage, proposing 2–3 curatorial arcs when requests are open-ended, resolving flagged conflicts, presenting previews, waiting for explicit human approval | OAuth tokens, raw Spotify HTTP calls, bypassing dry-run / `--confirm` gates |

---

## 2. Architecture: Domain-Agnostic Harness + Concrete Music Domain

```mermaid
flowchart TD
  User["User + AI Tool (Antigravity / Claude Code / Codex / Cursor)"]
  Skill[".agents/skills/spotify-curate/SKILL.md + AGENTS.md"]
  App["Domain App: src/app/ (Workflows, Citty CLI, Progress, Formatting)"]

  subgraph Domain["Music & Spotify Domain"]
    Spotify["src/spotify/ (PKCE Auth, API Client, LIS/Block Reorder)"]
    Collectors["src/collectors/ (LRCLIB, iTunes, Deezer, Wikipedia, Last.fm, MusicBrainz)"]
    Analyzer["src/analyzer/ (Pure Medallion: ref/ -> silver/ -> gold/ -> compile)"]
    Storage["src/storage/ (Paths, Snapshots, Backups, MusicRepository)"]
  end

  subgraph Harness["Reusable Harness Toolkit (src/harness/)"]
    Http["http.ts (ipv4first, bounded retries, waterfallResult)"]
    Runner["collector.ts (paced per-host pool, 429 circuit-breaker, progress events)"]
    Store["store.ts (per-source JSON evidence repo + patch overlay + write locks)"]
    Cli["cli.ts (auto-JSON envelope, EPIPE guard, exit codes 0-5)"]
  end

  User --> Skill
  Skill --> App
  App --> Spotify
  App --> Collectors
  App --> Analyzer
  App --> Storage
  Collectors --> Http
  App --> Runner
  Storage --> Store
  App --> Cli
```

### Dependency Rules
- **`src/harness/`** is domain-agnostic and never imports from `spotify/`, `collectors/`, `analyzer/`, or `app/`.
- **`src/spotify/`** owns Spotify URLs, PKCE auth, API calls, and LIS + block-range move math.
- **`src/analyzer/`** is **100% pure** (zero network, zero disk, zero URL construction).
- **`src/app/`** wires workflows, CLI commands, progress renderers, and confirmation-token enforcement.

---

## 3. Repository & Runtime Layout

```text
packages/curate/
├── package.json                      # Node >=22, zod, citty, stopword (dev: typescript, tsx, biome)
├── tsconfig.json                     # Strict ESM TypeScript -> dist/
├── AGENTS.md                         # Always-on safety & module boundary rules
├── README.md
├── docs/
│   ├── system-architecture.md        # This document
│   └── data-methodology.md           # 4-tier Source-of-Truth & survivorship methodology
│
├── .agents/skills/spotify-curate/
│   ├── SKILL.md                      # Slim curatorial guide (~20 lines)
│   └── references/archetypes.md      # Multi-act sequencing archetypes
│
├── src/
│   ├── schemas.ts                    # Zod v4 schemas & TS contracts (AnalysisPack, ReorderPlan, Conflict, Patches)
│   ├── harness/                      # Domain-agnostic harness toolkit
│   │   ├── cli.ts                    # Auto-JSON/human envelope, EPIPE guard, exit codes
│   │   ├── collector.ts              # Paced per-host concurrency pool, 429 circuit-breaker, progress stream
│   │   ├── http.ts                   # fetchJsonResult (ipv4first, timeout, retry), waterfallResult
│   │   ├── result.ts                 # Typed Result<T, E>
│   │   └── store.ts                  # Per-source JSON store with per-key write serialization
│   ├── spotify/                      # Spotify Remote Gateway
│   │   ├── urls.ts                   # API, OAuth, and Web URL builders
│   │   ├── auth.ts                   # PKCE OAuth, inFlightRefresh lock, local callback server
│   │   ├── client.ts                 # Playlists, search, top/liked, add/remove/edit/reorder/create
│   │   └── reorder.ts                # desiredOrder/desiredTrackIds validation, LIS + block moves, buildRestorePlan
│   ├── storage/                      # Local Entity Persistence (.spotify-reorder/)
│   │   ├── paths.ts                  # XDG session path & .spotify-reorder/{cache,patches,snapshots,analysis,backups}
│   │   ├── snapshots.ts              # Snapshot/AnalysisPack/ReorderPlan loaders & pre-write backups
│   │   └── repository.ts             # MusicRepository over harness/store.ts (tracks, albums, artists, patches)
│   ├── collectors/                   # External Entity Collectors
│   │   ├── types.ts, match.ts, registry.ts
│   │   ├── lrclib.ts                 # Track -> plainLyrics (with ±20s duration guard)
│   │   ├── itunes.ts                 # Track/Album -> genre, releaseDate (concurrency: 1; album opt-in)
│   │   ├── deezer.ts                 # Track -> bpm, gain | Album -> label, recordType
│   │   ├── wikipedia.ts              # Artist & Album -> tags, subgenres, origin, culturalContext (smart Thai guard)
│   │   ├── lastfm.ts                 # Opt-in Artist & Track folksonomy (LASTFM_API_KEY)
│   │   └── musicbrainz.ts            # Free zero-key Artist folksonomy (1 req/sec)
│   ├── analyzer/                     # Pure Medallion Compiler (Bronze -> Silver -> Gold)
│   │   ├── ref/
│   │   │   ├── stopwords.ts          # `stopword` (8 scripts) + vocal fillers + empirical lyric stopwords
│   │   │   └── taxonomy.ts           # Declarative SCENE_RULES, LABEL_SCENE_HINTS, SUBGENRE_RULES
│   │   ├── silver/
│   │   │   └── normalize.ts          # Untrusted-text sanitization, survivorship, scoped patch overlay
│   │   ├── gold/
│   │   │   ├── lyrics.ts             # Filler stripping + chorus-aware lyricArc
│   │   │   ├── motifs.ts             # Intl.Segmenter("th") + per-track TF-IDF + cross-artist globalMotifs
│   │   │   ├── intensity.ts          # Set-relative loudness thirds (soft / mid / loud)
│   │   │   ├── order.ts              # clumpingRatio, artistBlocks, intensityJumps, bpmJumps, albumOrderStreaks
│   │   │   ├── hierarchy.ts          # document -> artist -> album (edition-merged) -> track tree
│   │   │   └── conflicts.ts          # Conflict detector (with artistId/albumId) + deterministic auto-patch
│   │   └── compile.ts                # Slim Bronze -> Silver -> Gold orchestrator
│   └── app/                          # Orchestration & Agent-First CLI
│       ├── errors.ts                 # Typed CliError + semantic exit codes (0-5)
│       ├── format.ts                 # Compact, hierarchy, orderDiff, and dry-run human formatters
│       ├── progress.ts               # Multi-mode stderr renderer (auto | bar | json NDJSON | none)
│       ├── workflows/                # discovery.ts, curation.ts, mutations.ts, shared.ts, index.ts
│       ├── commands/                 # Citty commands (discovery, curation, mutations, shared)
│       └── cli.ts                    # Thin CLI entrypoint
│
└── test/
    ├── unit/                         # analyzer, collectors, harness, reorder
    └── integration/                  # cli.test.ts, e2e.test.ts (hermetic mock Spotify + mock collectors)
```

### Runtime Artifact Directory (`.spotify-reorder/`, gitignored)
```text
.spotify-reorder/
├── cache/{tracks,albums,artists}/<id>.json   # Per-source 30d TTL evidence
├── patches/<id|artist:id|album:id>.json      # Persistent scoped overrides
├── snapshots/<playlistId>.json               # Auto-saved live snapshots
├── analysis/<playlistId>.json                # Auto-saved full AnalysisPacks
├── backups/<playlistId>-<timestamp>.json     # Automatic pre-mutation backups
└── plans/<playlistId>-plan.json              # Reorder plans (desiredTrackIds or desiredOrder)
```

---

## 4. Resilience, Self-Guiding Outputs & Safety

### Collector Pool & 429 Circuit-Breaker (`src/harness/collector.ts`)
- Independent hosts run in parallel via `Promise.all`; each host uses a paced concurrency pool (default `3`, `itunes` capped at `1`, `itunes-album` excluded from default `all`).
- **Per-host 429 circuit-breaker:** After 2 consecutive `rate_limited` responses on a host, remaining uncached misses for that host are fast-skipped (`skipped` counter) instead of stalling the run.
- Only `not_found` is negative-cached; transient `network` and `rate_limited` errors are never cached.
- Progress streams on `stderr` (`--progress auto|bar|json|none`, `--quiet`, `NO_COLOR`) while keeping `stdout` pure JSON when piped.

### Token-Safe, Self-Guiding CLI Contract (`src/app/`)
- **One-shot `analyze <URL_OR_ID> --enrich`** automatically persists both the live snapshot and full `AnalysisPack`, defaults `stdout` to `--view compact` (dense 1-line-per-track digest + `orderAnalysis` + `globalMotifs` + unresolved `conflicts` with `artistId`), and returns exact copy-pasteable `nextActions`.
- **`--source` flexibility:** `reorder` and `create-playlist` accept a snapshot JSON or an `AnalysisPack` JSON (auto-resolving its saved snapshot).
- **Zero-glue reordering:** `ReorderPlanSchema` accepts flat `desiredTrackIds: string[]` (or `desiredOrder: number[]`), with optional `baseSnapshotId`. Dry-run automatically computes an audio-aware **Before → After `orderDiff`** (`clumpingRatio`, `artistBlocks`, `intensityJumps`, `bpmJumps`, `albumOrderStreaks`).
- **Batch primitives:** `patch --from <file|->` (JSON array / NDJSON) and multi-query `search "q1" "q2"`.

### Code-Enforced Mutation Safety
- **Read-only guard:** `assertMutableLiveTarget` rejects virtual targets (`top:*`, `liked`, `demo`) and `--yes` with `--source` before any network call.
- **Cryptographic `--confirm <token>` gate:** Every mutating dry-run (`create-playlist`, `reorder`, `restore`, `add-tracks`, `remove-tracks`, `edit-playlist`) computes a deterministic 12-char `sha256` token over `(op, playlistId, snapshotId, payload)`. Running with `--yes` without a matching `--confirm <token>` fails fast (`CONFIRM_TOKEN_REQUIRED` / `CONFIRM_TOKEN_MISMATCH`).
- **Recovery:** Every live mutation writes a pre-mutation backup to `.spotify-reorder/backups/` and returns a safe dry-run `undoCommand` (or `restore --backup <path>`).

### Semantic Exit Codes

| Exit Code | Meaning | Expected Agent Action |
| --- | --- | --- |
| `0` | Success | Follow `nextActions` |
| `1` | Validation / missing `--confirm` / read-only target | Run `fixCommand` or repair input |
| `2` | Auth missing / revoked | Ask user to run `auth login` |
| `3` | Resource / file not found | Verify playlist ID or path |
| `4` | Snapshot or `--confirm` token conflict | Re-run dry-run / `inspect` |
| `5` | Upstream API / rate-limit error | Back off and retry |

---

## 5. Command Reference

`<TARGET>` accepts a Spotify playlist URL, URI, ID, `top:4w`, `top:6m`, `top:1y`, or `liked`.

```text
spotify-curate auth login --client-id ID [--port 43821]
spotify-curate auth status
spotify-curate playlists [--limit 50]
spotify-curate search "QUERY 1" ["QUERY 2" ...] [--type track|album|artist] [--limit 5]

spotify-curate inspect <TARGET> [--source FILE] [--output FILE]
spotify-curate enrich <TARGET> [--source FILE] [--sources all|tracks|albums|artists|culture|...]
               [--limit N] [--budget N] [--concurrency 1-6] [--progress auto|bar|json|none] [--refresh]
spotify-curate cache clear [--scope tracks|albums|artists|all]
spotify-curate analyze <TARGET> [--enrich] [--source FILE] [--output FILE]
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

---

## 6. Extension Path
- **Thin MCP Server (`spotify-curate mcp`):** Expose `src/app/workflows/` over stdio MCP with typed schemas and native progress notifications.
- **SQLite Storage Swap:** Swap `harness/store.ts` to `node:sqlite` for cross-playlist SQL queries without touching domain code.
- **Additional Providers:** Plug Apple Music or YouTube Music gateways behind the same Medallion analyzer and mutation safety contract.
