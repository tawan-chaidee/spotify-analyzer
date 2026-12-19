# System Architecture — Spotify Curate (`packages/curate`)

> **Status:** Experimental · **Category:** Agent-First CLI & Deterministic Context Harness (`Agent = Model + Harness`)
> **Stack:** Node.js `>=22` · TypeScript (strict ESM) · `@spotify-suite/core` · Zod v4 · Citty · JSON Storage · Biome

---

## 1. Mission & Product Scope

Turn raw Spotify playlists into cohesive, intentional listening experiences by pairing a **deterministic TypeScript data & safety harness** with an **LLM app-layer router** delivered via a portable `SKILL.md` (compatible with Codex, Cursor, Claude Code, and Antigravity). Shared Spotify PKCE (Web Crypto) and host-pinned HTTP transport live in `packages/core` (`@spotify-suite/core`).

### Core Responsibility Split

| Layer | Owns | Never Owns |
| --- | --- | --- |
| **TypeScript Harness** | Shared Spotify OAuth & API (`@spotify-suite/core`), playlist discovery (`playlists`), multi-source collection, per-source caching with per-key write locks, deterministic feature extraction, conflict detection, permutation/snapshot validation, pre-write backups, undo commands, and safe writes | Musical taste, act structure, personal meaning, inferring user approval |
| **LLM (`SKILL.md`)** | Intake & vague-request triage, interpreting musical intent, resolving flagged conflicts from evidence, proposing act/wave structure, presenting concrete previews, discussing tradeoffs with the user | OAuth tokens, raw Spotify HTTP calls, unapproved `--yes` live mutations |

### Core Features
1. **Discovery, Analysis & Patching:** List playlists (`playlists`), inspect any Spotify track source (`playlist:<id>`, `top:4w|6m|1y`, `liked`), gather multi-source entity evidence (`LRCLIB`, `iTunes`, `Deezer`, `Wikipedia`), compile a compact `AnalysisPack` (`--view full|summary|conflicts`), detect tag/metadata conflicts, and persist deterministic or LLM-assisted overrides (`patch`).
2. **Playlist Creation & Editing (Approval-Gated):** Create a new **private** Spotify playlist (`create-playlist`), add/remove tracks (`add-tracks`, `remove-tracks`), or update playlist metadata (`edit-playlist`)—every mutation is dry-run by default and writes a pre-mutation backup + exact `undoCommand` on `--yes`.
3. **Playlist Ordering & Rollback:** Validate complete positional permutations against a live playlist's `snapshot_id`, preview moves or final order (`--view moves|final`), apply minimal Spotify range moves (LIS + contiguous block moves) with automatic pre-write backups, verify the live sequence afterward, and support `restore`.
4. **Two-Tier Testing & Multi-Turn Evals:** Fast offline unit tests (`test/unit/`), hermetic local-mock-server CLI/E2E tests (`test/integration/`), and opt-in multi-turn DeepSeek `pass^k` user-journey evals (`evals/journeys.ts` + `evals/runner.ts`) verifying both policy invariants and mock Spotify world state.

### Entity-First Domain Model
Instead of coupling every module to playlists, the domain is split into 3 clean layers:
- **Entities (`Track`, `Album`, `Artist`):** The real core data model. `collectors/`, `storage/` (`MusicRepository`), `patches/`, `lyricArc`, `tags`, `bpm`, `gain`, and `label` all operate strictly on entities.
- **Track Set (`TrackSet` / `Track[]`):** Any ordered list of tracks (a playlist, Top 50, Liked Songs, or album). Set-relative features (`TF-IDF motifs`, relative `intensity` thirds, era/artist stats, and sequencing) run on any `TrackSet`.
- **Mutable Playlist (`kind: "playlist"` + `snapshotId`):** Required *only* for live Spotify write operations (`reorder`, `restore`).

---

## 2. Architecture: 3 Reusable Toolkit Bricks + Concrete Spotify Domain

Instead of a rigid framework that forces every domain into one lifecycle, the codebase separates **3 domain-agnostic toolkit bricks** (*Senses · Memory · Hands*) from the **concrete Spotify music domain**:

```mermaid
flowchart TD
  User["User + AI Tool (Codex / Cursor / Antigravity / Claude Code)"]
  Skill[".agents/skills/spotify-curate/SKILL.md + AGENTS.md"]
  App["Domain App: app/ (Spotify Workflows & CLI)"]

  subgraph Domain["Spotify Music Domain (Concrete)"]
    Spotify["spotify/ (Remote Gateway: Auth, API, LIS Reorder)"]
    Analyzer["analyzer/ (Pure Music Features & Conflicts)"]
  end

  subgraph Toolkit["Reusable Harness Toolkit (Domain-Agnostic)"]
    Collectors["1. collectors/ — Senses (createApiClient, waterfall, paced runner)"]
    Store["2. store/ — Memory (Per-Source Evidence Repository + Patch Overlay)"]
    Agent["3. agent/ — Hands (Auto-JSON Envelope, Exit Codes 0-5, Mutation Guard)"]
  end

  User --> Skill
  Skill --> App
  App --> Spotify
  App --> Analyzer
  App --> Collectors
  App --> Store
  App --> Agent
```

### The 3 Reusable Bricks (Zero Domain Lock-In)
1. **`collectors` (Senses — *gather facts*):** `createApiClient`, `waterfall` early-stop fallbacks, per-source pacing, bounded retries, and negative caching.
2. **`store` (Memory — *merged storage + repository*):** One repository API (`get`, `getMany`, `saveSource`, `savePatch`, `clear`) over per-source external evidence (30d TTL) + a separate human/LLM patch overlay that never gets overwritten by re-scraping. JSON-backed today; swappable to `node:sqlite` or in-memory inside `store/`.
3. **`agent` (Hands — *safe AI boundary*):** Agent-First CLI envelope (auto-JSON when piped, `stderr` progress, `nextActions` / `fixCommand`, semantic exit codes `0–5`) + guarded mutations (dry-run default → backup → `--yes` gate → verify).

### Dependency Rules
- **Toolkit bricks (`store/`, collector primitives, agent envelope)** never import from `spotify/` or `analyzer/`.
- **`spotify/`** owns all Spotify URLs, OAuth, API calls, and LIS/block-range move math.
- **`analyzer/`** is **100% pure** (zero network, zero disk, zero URL construction).
- **`app/`** stays in charge of wiring the Spotify domain with the 3 toolkit bricks.

---

## 3. Repository & Runtime Layout

```text
spotify-curate/
├── package.json                      # Node >=22, zod, citty (dev: typescript, tsx, biome)
├── tsconfig.json                     # Strict ESM TypeScript -> dist/
├── biome.json                        # Linting & formatting
├── AGENTS.md                         # Always-on safety guardrails
├── README.md
│
├── .agents/
│   └── skills/
│       └── spotify-curate/
│           ├── SKILL.md              # Portable curation workflow (progressive disclosure)
│           └── references/
│               └── archetypes.md     # Example act structures & ordering motifs
│
├── src/
│   ├── schemas.ts                    # Single source of truth (Zod v4 -> TS types + JSON Schema)
│   │
│   ├── spotify/                      # MODULE 1: Spotify Remote Gateway
│   │   ├── urls.ts                   # Module-owned Spotify API, OAuth, and Web URLs
│   │   ├── auth.ts                   # PKCE OAuth, ipv4first, inFlightRefresh lock, callback server
│   │   ├── client.ts                 # inspectPlaylist, fetchTopTracks, reorderItems, createPrivatePlaylist
│   │   └── reorder.ts                # Permutation check, LIS + block-range move planner, buildRestorePlan
│   │
│   ├── storage/                      # MODULE 2: Local Entity Repository (JSON)
│   │   ├── paths.ts                  # XDG config & .spotify-reorder/ path resolution
│   │   ├── cache.ts                  # Per-source cache (30d TTL + manual refresh/clear + legacy upgrade)
│   │   ├── snapshots.ts              # TrackSet/playlist snapshots & pre-write backups
│   │   ├── patches.ts                # Persistent conflict overrides (patches/<trackId>.json)
│   │   └── repository.ts             # MusicRepository interface + createJsonMusicRepository()
│   │
│   ├── collectors/                   # MODULE 3: External Entity Collectors (Scatter-Gather)
│   │   ├── http.ts                   # Shared fetch (ipv4first, timeout, bounded retry, pacing)
│   │   ├── base.ts                   # buildUrl, createApiClient, waterfall, defineCollector
│   │   ├── match.ts                  # Shared title cleaner, artist/title matchers, number parsers
│   │   ├── types.ts                  # Collector<TEntity, TSignals> & CollectorPayload<TSignals>
│   │   ├── registry.ts               # Collector registry + alias groups (all, tracks, albums, artists)
│   │   ├── lrclib.ts                 # Track -> plainLyrics
│   │   ├── itunes.ts                 # Track & Album -> genre, releaseDate, trackCount, appleMusicUrl
│   │   ├── deezer.ts                 # Track -> bpm, gain, previewUrl | Album -> label, recordType, deezerUrl
│   │   └── wikipedia.ts              # Artist -> tags, description, wikidataId (en + th fallback)
│   │
│   ├── analyzer/                     # MODULE 4: Pure Feature Extraction & Conflicts
│   │   ├── lyrics.ts                 # Filler/scat stripping + chorus-aware lyricArc
│   │   ├── motifs.ts                 # Intl.Segmenter("th") + set-level TF-IDF
│   │   ├── tags.ts                   # Scene normalization, label scene hints & copyright parsing
│   │   ├── intensity.ts              # Set-relative loudness thirds (soft / mid / loud)
│   │   ├── conflicts.ts              # Post-analyze conflict & gap detector + deterministic auto-patch
│   │   └── compile.ts                # TrackSet + entity signals + patches -> AnalysisPack
│   │
│   └── app/                          # MODULE 5: Orchestration & Agent-First CLI
│       ├── errors.ts                 # Typed CliError with semantic exit codes & fixCommand
│       ├── format.ts                 # Human & JSON CLI formatters
│       ├── workflows/                # Domain workflows (discovery, curation, mutations, shared)
│       ├── commands/                 # Citty subcommand definitions (discovery, curation, mutations, shared)
│       └── cli.ts                    # Thin CLI entrypoint wiring subcommands
│
├── test/
│   ├── reorder.test.ts
│   ├── analyzer.test.ts
│   └── collectors.test.ts
│
└── fixtures/
    ├── demo-playlist.json
    └── demo-order.json
```

### Runtime Artifact Directory (`.spotify-reorder/`, gitignored)
```text
.spotify-reorder/
├── cache/
│   ├── tracks/<trackId>.json         # { id, sources: { lrclib, itunes, deezer } }
│   ├── albums/<albumId>.json         # { id, sources: { itunes, deezer } }
│   └── artists/<artistId>.json       # { id, sources: { wikipedia } }
├── patches/<trackId>.json            # Persistent LLM/user conflict overrides
├── snapshots/                        # Inspected playlist snapshots
├── backups/                          # Automatic pre-write backups
├── contexts/                         # Compiled AnalysisPack outputs
└── plans/                            # Validated reorder plans + readable Markdown previews
```

---

## 4. Core Interfaces & Data Contracts

### Modular Collector Contract (`src/collectors/types.ts` + `base.ts`)
Adding a new external source (e.g., Last.fm or MusicBrainz) requires adding **one file** using `defineCollector`, `createApiClient`, and `waterfall`, then registering it in `registry.ts`. The runner stamps `source` and `fetchedAt` centrally.

```ts
export interface CollectorPayload<TSignals> {
  confidence?: "high" | "medium-high" | "medium" | "low";
  data: Partial<TSignals>;
}

export interface Collector<TEntity, TSignals> {
  readonly id: string;                     // e.g. "lrclib", "itunes-track", "deezer-album"
  readonly scope: "tracks" | "albums" | "artists";
  readonly provides: ReadonlyArray<keyof TSignals>;
  readonly rateLimitMs: number;            // Per-source pacing (e.g. 250ms iTunes, 1000ms MusicBrainz)
  keyOf(entity: TEntity): string;
  fetch(entity: TEntity): Promise<CollectorPayload<TSignals> | null>;
}
```

### Unified Store / Repository Contract (`src/storage/`)
`storage` and `repository` are merged into one unified store interface (`get`, `getMany`, `saveSource`, `savePatch`, `clear`) so callers never deal with raw file paths or separate wrapper layers, while keeping JSON files swappable with `node:sqlite` or an in-memory test store:

```ts
export interface EntitySignalStore {
  get(id: string): Promise<CachedEntity | null>;
  getMany(ids: string[]): Promise<Record<string, CachedEntity>>;
  saveSource(id: string, record: SourceRecord): Promise<CachedEntity>;
  isFresh(record: SourceRecord | undefined, maxAgeMs?: number): boolean;
}

export interface EvidenceRepository<TPatch> {
  scope(name: "tracks" | "albums" | "artists"): EntitySignalStore;
  patches: {
    get(id: string): Promise<TPatch | null>;
    getAll(): Promise<Record<string, TPatch>>;
    save(input: TPatch): Promise<TPatch>;
  };
  clear(scope?: "tracks" | "albums" | "artists" | "all"): Promise<{ clearedFiles: number; scopes: string[] }>;
}
```

### Per-Source Caching (`src/storage/cache.ts`)
Each entity stores results **keyed by collector ID** (30-day default TTL, overridable via `--refresh` or `cache clear`). Refreshing one collector never clobbers sibling providers:

```json
{
  "id": "7BIfruOxdmV47pZ8beTNqS",
  "sources": {
    "deezer-track": { "fetchedAt": "2026-12-18T12:00:00Z", "data": { "bpm": 98, "gain": -7.8 } },
    "itunes-track": { "fetchedAt": "2026-12-18T12:01:00Z", "data": { "genre": "Pop", "releaseDate": "2006-08-25" } },
    "lrclib":       { "fetchedAt": "2026-12-18T12:01:00Z", "data": { "plainLyrics": "..." } }
  }
}
```

### Declarative Survivorship & Signal Compilation (`src/analyzer/`)
- **Tags (source-separated + priority):** `{ track, album, artist, patch }` so single-source storefront outliers (e.g., iTunes tagging a dance track as `rock`) never masquerade as verified truth. Deezer's generic album genre is ignored when iTunes has a genre.
- **Audio:** `{ bpm, intensity }` where `bpm: 0` is normalized to `null` (omitted) and `intensity` (`soft` / `mid` / `loud`) is computed from playlist-relative `gain` thirds.
- **Lyric Compression:** Raw `plainLyrics` stays in `.spotify-reorder/cache/tracks/` only. `AnalysisPack` emits:
  - `lyricArc: { opening, chorus, closing }` — strips metadata headers, parentheticals, scat syllables, interjections, artist-name chants, and consecutive duplicates; detects the most-repeated 2-line chorus block (falling back to midpoint).
  - `motifs: string[]` — top 5 playlist-distinctive keywords via Node 22's built-in `Intl.Segmenter("th", { granularity: "word" })` + playlist-level TF-IDF.
- **Albums & Refs:** Shared `albums` registry (`label`, `totalTracks`, `type`, `spotifyUrl`, `appleMusicUrl`, `deezerUrl`) + per-track `album` and `refs`.

---

## 5. End-to-End Workflows

### Workflow A: Analysis, Conflict Detection & Patching

```mermaid
flowchart LR
  Inspect["inspect (Spotify -> Snapshot)"] --> Enrich["enrich (Scatter-Gather Collectors -> Per-Source Cache)"]
  Enrich --> Analyze["analyze (Pure Compile -> AnalysisPack + Conflicts)"]
  Analyze --> AutoPatch["Deterministic Auto-Patch (Label / Sibling Tracks)"]
  AutoPatch --> Check{"Unresolved Conflicts?"}
  Check -- "No" --> Ready["Ready for LLM Curation"]
  Check -- "Yes" --> LLMPatch["LLM / User inspects lyricArc & metadata -> patch command"]
  LLMPatch --> PatchStore[".spotify-reorder/patches/"]
  PatchStore --> Analyze
```

**Conflict types flagged by `analyzer/conflicts.ts`:**
1. **Tag conflict:** e.g., `track: pop` vs. `album: rock` or single-source outlier against label/sibling tracks.
2. **Missing core signals:** Track missing both `tags` and `album.label`, or missing `lyricArc`.
3. **Compilation date skew:** `albumType === "compilation"` with no earlier studio release year found.

Saved patches in `.spotify-reorder/patches/<trackId>.json` carry `{ trackId, override: { tags?, year?, note? }, source: "llm" | "user", reason, updatedAt }` and are automatically merged on all future `analyze` runs.

### Workflow B: Audition & Safe Live Ordering
1. **Cluster & Plan:** LLM reads `AnalysisPack` + `SKILL.md`, discusses acts/waves with the user, and produces a `ReorderPlan` (`{ schemaVersion: 1, playlistId, baseSnapshotId, desiredOrder }`).
2. **Non-Destructive Preview (`create-playlist --yes`):** Creates a new private Spotify playlist (`POST /me/playlists` + batched `POST /playlists/{id}/items`) so the user can audition the flow safely.
3. **Dry-Run Reorder (`reorder`):** Validates exact permutation + live `snapshot_id`, computes minimal moves (LIS + contiguous block `range_length > 1`), and outputs a readable final-order preview.
4. **Apply & Verify (`reorder --yes`):** Requires explicit user confirmation → saves backup to `.spotify-reorder/backups/` → applies range moves sequentially with updated `snapshot_id` → re-reads live items and verifies exact track-ID sequence.
5. **Rollback (`restore --backup FILE --yes`):** Matches current live tracks to a saved backup by `(trackId, occurrenceIndex)` and generates a validated reorder plan to restore the previous order.

---

## 6. Agent-First CLI Contract (`src/app/`)

Designed specifically for reliable execution by AI coding agents and humans alike:

### 1. Streams & Output Format
- **`stdout`:** Strictly structured output. Emits JSON automatically when `stdout` is non-TTY (piped by an agent) or when `--json` is passed; emits concise human-readable text in interactive terminals.
- **`stderr`:** Progress updates, rate-limit pauses, and diagnostic warnings only.
- **No interactive prompts:** Commands never block on `y/N` stdin. Mutations dry-run by default and require `--yes`.

### 2. Self-Descriptive JSON Envelopes
Every command returns a uniform envelope with `nextActions` (on success) or `fixCommand` (on failure):

```json
{
  "ok": false,
  "error": {
    "code": "SNAPSHOT_STALE",
    "message": "Playlist changed after the reorder plan was created.",
    "fixCommand": "spotify-curate inspect 6hcKRJRhaHZOP2HYCTGGc3 --output snapshot.json"
  }
}
```

### 3. Semantic Exit Codes

| Exit Code | Meaning | Expected Agent Action |
| --- | --- | --- |
| `0` | Success | Proceed to `nextActions` |
| `1` | Validation / bad input | Fix flags or repair invalid plan schema |
| `2` | Auth missing / revoked | Ask user to run `auth login` |
| `3` | Resource not found | Verify playlist ID or file path |
| `4` | Snapshot conflict | Re-run `inspect` and rebuild plan |
| `5` | Upstream API / rate-limit error | Back off and retry (idempotent) |

### 4. Command Reference

`<TARGET>` accepts a bare Spotify playlist ID, `playlist:<ID>`, `top:4w`, `top:6m`, `top:1y`, or `liked`.

```text
spotify-curate auth login --client-id ID [--port 43821]
spotify-curate auth status
spotify-curate playlists [--limit 50]

spotify-curate inspect <TARGET> [--source FILE] [--output FILE]
spotify-curate enrich <TARGET> [--source FILE] [--sources all|tracks|albums|artists|...]
               [--limit N] [--budget N] [--refresh]
spotify-curate cache clear [--scope tracks|albums|artists|all]
spotify-curate analyze <TARGET> [--source FILE] [--output FILE] [--view full|summary|conflicts]
spotify-curate patch TRACK_ID [--tags a,b] [--year YYYY] [--summary TEXT] [--by user|llm] [--reason TEXT]

spotify-curate create-playlist --name NAME --source FILE --order FILE [--description TEXT] [--yes]
spotify-curate add-tracks PLAYLIST_ID --tracks ID1,ID2 [--position N] [--yes]
spotify-curate remove-tracks PLAYLIST_ID --tracks ID1,ID2 [--yes]
spotify-curate edit-playlist PLAYLIST_ID [--name NAME] [--description TEXT] [--public true|false] [--yes]
spotify-curate reorder PLAYLIST_ID --order FILE [--source FILE] [--view moves|final] [--yes]
spotify-curate restore PLAYLIST_ID --backup FILE [--source FILE] [--yes]
```

---

## 7. Security & Safety Model

- **Credential isolation:** Spotify OAuth tokens live in `${XDG_CONFIG_HOME:-~/.config}/spotify-reorder/session.json` (`0600` owner-only) and are never printed or passed to the LLM.
- **Host pinning:** `spotify/client.ts` refuses to send `Authorization` headers to any host other than `api.spotify.com`.
- **Reliable auth:** `ipv4first` DNS ordering, `15s` request timeouts, `inFlightRefresh` deduplication lock for concurrent requests, and clean callback server shutdown (`closeAllConnections`).
- **Two-layer safety guardrails:**
  - `AGENTS.md` enforces always-on rules (*never infer permission to mutate from "sort it" or "rearrange it"*).
  - `SKILL.md` guides the step-by-step workflow (*analyze → patch conflicts → discuss acts → private preview → explicit approval → dry-run → `--yes` → verify*).

---

## 8. Extension Path (Future Work)

- **SQLite Storage Swap:** Replace `storage/cache.ts` with Node's built-in `node:sqlite` for cross-playlist SQL queries without touching any other module.
- **MCP Server Surface:** Add a thin `src/app/mcp.ts` exposing the exact same `workflows/` functions over stdio MCP.
- **Golden Edge-Case Eval Harness:** Curate 10–15 tricky tracks (`Musketeers`, `Season Five`, `Sheranut`, `J Jetrin`, `Peacemaker` OST, `Slot Machine`) as a regression suite for collectors and `analyzer/`.
- **Richer Artist Metadata in `AnalysisPack`:** Surface compact artist context already fetched by the Wikipedia collector (`description`, short 1-sentence `bio`, origin/scene, active era, and Wikidata ID) directly on `artists[id]` so the LLM gets immediate cultural/scene context for lesser-known and local artists.
- **Local Audio Analysis:** Optional `ffmpeg` spectral brightness + dynamic range pass over cached 30s Deezer previews for objective sonic energy on obscure tracks.

---

## 9. Why This Architecture Works (Design Rationale)

Most "AI playlist" tools fail because they ask an LLM to fetch raw APIs, track dozens of opaque IDs, compute move indices, and guess song vibes from titles alone. `spotify-curate` works reliably in practice because of four deliberate choices:

1. **Strict Split Between "Facts" and "Taste" (`Deterministic Harness + LLM`):**
   TypeScript owns 100% of deterministic work—OAuth, parallel multi-source collection, caching, loudness math, Zod permutation checks, LIS minimal moves, pre-write backups, and post-write verification. The LLM only does what LLMs excel at: subjective sequencing, narrative arcs, and resolving flagged metadata conflicts.
2. **High-Signal, Low-Noise Context Engineering:**
   Every field in `AnalysisPack` earns its tokens—playlist-relative `intensity` (`soft` / `mid` / `loud`) prevents abrupt loudness whiplash; multi-source tags + sibling auto-patching resolve missing storefront genres; chorus-aware `lyricArc` + Thai/English TF-IDF `motifs` capture emotional themes without dumping full lyric sheets. Dropping noisy metadata (`topAffinity`, `artistRole`, redundant `era`) keeps an entire 76–100+ track playlist small enough for holistic reasoning.
3. **Safe Transactional Math (`LIS + Optimistic Locking`):**
   Rather than deleting and re-adding tracks (which destroys `added_at` timestamps and risks partial data loss), Longest Increasing Subsequence + contiguous block moves reorder playlists in minimal range-move API calls—guarded by Spotify's `snapshot_id`, backed up beforehand, and verified track-by-track afterward.
4. **Resilient Caching & Approval-Gated Guardrails:**
   Per-source 30-day caching with typed `Result<T, E>` errors ensures transient upstream rate limits (`429`) or timeouts never abort a batch or poison the cache. Dry-run-by-default commands, `--yes` gating, and automatic `undoCommand` / `restore` paths make experimentation safe.

> **In one sentence:** *An LLM is a great DJ—as long as you hand it a well-labeled crate of records and a safe mixer instead of asking it to wire the sound system itself.*
