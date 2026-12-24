# Spotify Curate — Roadmap & Unimplemented Ideas

Captured from curation & architecture sessions (Dec 2026). These are **planned / exploratory ideas not yet implemented** in `packages/curate`.

> **Implemented on `feat/curate-medallion-and-roadmap`:**
> - Medallion `ref/` → `silver/` → `gold/` analyzer split + table-invariant tests
> - `hierarchy` (`document → artist → album → track` with edition deduplication) + `orderAnalysis` + `globalMotifs`
> - Objective Wikipedia artist & album enrichment (`wikipedia-album`, deep `Themes`/`Legacy`/`Cultural impact` section excerpts, `subgenres`, `culturalTags`, `origin`, `extract`), opt-in Last.fm folksonomy (`lastfm-artist`, `lastfm-track`), free MusicBrainz collector (`musicbrainz-artist`), and artist/album `patch --scope` + `--cultural-tags`
> - Paced per-host concurrency pool (`concurrency: 3`) + typed `CollectorProgressEvent` + `--progress auto|bar|json|none` / `--quiet` + smart Thai fallback guard
> - `spotify-curate search` subcommand + `analyze --enrich` one-shot flag + LRCLIB live-medley duration guard
>
> **Remaining future ideas below:** Scheduled cron fixtures, opt-in Genius blurbs, and EN+TH log-odds background word-frequency table.

---

## 1. Cultural Context Layer (Objective Signals, No Hardcoded Stereotype Mapping)

Official streaming APIs only expose catalog metadata, not audience reception (e.g., queer anthems, TV/film syncs, internet/meme archetypes, local scenes). Keep cultural evidence **objective and raw** so the LLM interprets nuance itself:

- **Last.fm Folksonomy Collector (`lastfm-artist`, `lastfm-track`):**
  - Crowdsourced listener tags with `0–100` weights (`queer`, `wlw`, `doomer`, `sadcore`, `melancholic`, `bedroom pop`, `90s`).
  - Optional via `LASTFM_API_KEY` env var (gracefully skipped when unset).
- **Wikipedia Deep Section Extraction (`Themes`, `Legacy`, `Cultural impact`, `In popular culture`, `Artistry`):**
  - Go beyond `exintro: 1` by querying `action=parse&prop=sections` and extracting short raw excerpts from matching sections on artist, album, and notable song pages.
- **MusicBrainz / Wikidata Enrichment (Free, No API Key):**
  - Leverage already-cached `wikidataId` to fetch structured community tags, active years, and soundtrack/scene relationships without fuzzy title matching.
- **Genius Song "About" Blurbs (Opt-In):**
  - Optional `GENIUS_ACCESS_TOKEN` collector for song-level subtext and pop-culture references.
- **Artist & Album-Level `patch` Support:**
  - Extend `spotify-curate patch` beyond tracks so user/LLM cultural notes and scene overrides persist across all playlists containing that artist or album.

---

## 2. Scheduled Fixture & Reference-Data Pipeline (Cron / GitHub Actions)

Cultural context and language statistics change slowly (weeks/months), making them ideal for an offline precomputed fixture pipeline:

- **Pre-baked Cultural Index (`data/culture-fixture.json`):**
  - Weekly scheduled job fetches Wikipedia cultural categories/sections + MusicBrainz/Last.fm folksonomy tags for a seed catalog (user playlists + popular global/Thai artists) so `analyze` stays fast and offline-friendly with zero API keys.
- **Realistic Test & Eval Fixtures (`packages/curate/fixtures/`):**
  - Periodically refresh sanitized `AnalysisPack` fixtures for unit tests and `npm run eval:agent` without flaky live network dependencies.
- **Background Word-Frequency Table (EN + TH Log-Odds):**
  - Static top ~2,000 general English & Thai word frequency table to suppress everyday fillers/verbs statistically in `globalMotifs` without hand-maintaining large verb lists.

---

## 3. CLI Performance & Concurrency Optimizations

Cold-cache `enrich` currently takes ~25–40s on a 21–31 track playlist due to strict `concurrency = 1` per host plus `sleep(rateLimitMs)` stacked on top of network RTT.

- **Paced Per-Host Concurrency Pool (`harness/collector.ts`):**
  - Run `concurrency: 3–4` in-flight requests per host with a minimum launch interval (`rateLimitMs`), overlapping network RTT while still respecting host rate limits (~3–4× faster cold-cache runs).
- **Smart Language Fallback (`collectors/wikipedia.ts`):**
  - Skip the `th.wikipedia.org` fallback on pure-ASCII Western artist/album misses unless explicitly requested (e.g., `--lang th`).
- **Parallel Cache Reads (`Promise.all`):**
  - Batch local `.spotify-reorder/cache/` JSON reads concurrently for 100+ track playlists.
- **Zero-Wrapper Binary Execution:**
  - Prefer direct execution of `dist/app/cli.js` / linked `spotify-curate` bin (~60ms startup) over double-nested `npm run dev:curate` (~1s overhead per call).

---

## 4. Structured Progress Streaming & CLI Ergonomics (Workspace-Ready)

Upgrade `onProgress` from a single end-of-collector string callback into a typed event stream usable by both interactive terminals and external workspace/UI hosts:

- **Typed `CollectorProgressEvent` (`harness/collector.ts`):**
  ```ts
  export interface CollectorProgressEvent<TScope extends string = string> {
    phase: "start" | "item" | "done";
    collector: string;
    scope: TScope;
    completed: number;
    total: number;
    hits: number;
    cached: number;
    errors: number;
    skipped: number;
    currentItem?: string;
    elapsedMs: number;
  }
  ```
- **Multi-Mode `stderr` Progress Renderers (keeping `stdout` pure JSON):**
  - **TTY interactive mode (default for humans):** Live-updating progress bar on `stderr` (respecting `NO_COLOR`), e.g. `Enriching [████████░░░░] 78/124 (63%) · deezer-track 18/21 · 4.2s`.
  - **Workspace / machine mode (`--progress json`):** Newline-delimited JSON (NDJSON) progress events on `stderr` so IDE panes, web apps, or agent harnesses can drive real-time progress bars.
  - **Silent mode (`--progress none` / `--quiet`).**
- **`spotify-curate search "<query>"` Subcommand:**
  - Search Spotify tracks/artists/albums directly from the CLI to get verified track IDs before calling `add-tracks`.
- **One-Shot `analyze --enrich` Flag:**
  - Combine `inspect → enrich → analyze` into a single invocation to eliminate repeated CLI startups and snapshot reads.

---

## 5. Data Quality Edge Cases Spotted in Live Runs

- **LRCLIB Live-Medley Guard (`collectors/lrclib.ts`):**
  - Compare Spotify `durationMs` against LRCLIB's returned `duration` (e.g., within ±15s) to reject mismatched live medley lyrics (observed on Mitski's *I Don't Smoke* returning *Class of 2013*'s closing lines).
- **Mastering Loudness vs. Perceived Heaviness (`gold/intensity.ts`):**
  - Deezer `gain` reflects mastering loudness rather than musical heaviness (older masters like *Head Like A Hole* / *Army Of Me* can classify as `soft` while loud remasters like *Something In The Way (2011)* classify as `loud`). Worth documenting or pairing with a secondary energy heuristic later.
