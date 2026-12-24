# Data Sources, Taxonomy & Enrichment Methodology

`spotify-curate` enriches playlists for subjective curation **without baking subjective opinions into deterministic code**. To keep metadata auditable and trustworthy, every signal is classified into one of four **Source-of-Truth (SoT) tiers**, stored with explicit provenance, and merged using deterministic survivorship rules.

---

## 1. The 4-Tier Source-of-Truth Matrix

| Tier | Category | Authoritative Sources | Fields Produced | Epistemic Role |
|---|---|---|---|---|
| **Tier 1** | **Catalog & Acoustic Identity** | **Spotify Web API**, **Deezer**, **iTunes**, **LRCLIB** | Track/album/artist IDs, ISRC, duration, release date, BPM, ReplayGain (`gain`), label, record type, storefront genre, plain lyrics | First-party catalog & deterministic audio/text facts |
| **Tier 2** | **Structured Ontology & Editorial Consensus** | **Wikipedia** (categories, intro, named sections), **MusicBrainz** (official genres, areas), **Wikidata** (`P136` genre, `P495`/`P740` origin — *planned*) | `tags`, `subgenres`, `origin`, `wikidataId`, `description`, `extract`, `culturalTags` (categories only), `culturalContext` (verbatim section excerpts) | Cited encyclopedic & community-governed taxonomy |
| **Tier 3** | **Quantified Crowd Folksonomy** | **Last.fm** (`artist.getTopTags`, `track.getTopTags`), **MusicBrainz** (community tags) | `folksonomy[]` | Statistically aggregated listener perception (mood, scene, cultural reception) |
| **Tier 4** | **Explicit Local Override** | Local `patch` store (`--scope track\|artist\|album`) | `tags.patch`, `culturalTags`, `year`, `summary`, `source`, `reason`, `updatedAt` | Explicit human or LLM judgment with audit trail |

---

## 2. Core Principles

### A. Strict Provenance Separation (Never Blend Tiers)
Different tiers answer different questions and must never be collapsed into a single undifferentiated tag bag:
- **`tags` (`patch`, `track`, `album`, `artist`):** Broad normalized scene buckets (`rock`, `alt-rock`, `indie`, `pop`, `jazz`, `metal`, `electronic`, `folk`, `hip-hop`, `rnb-soul`, `punk`, `thai-*`) used for high-level distribution and conflict detection.
- **`subgenres`:** Fine-grained musical subgenres (e.g., `grunge`, `nu-metal`, `industrial-rock`, `shoegaze`, `dream-pop`, `bedroom-pop`, `art-rock`).
- **`culturalTags`:** Strictly **objective Wikipedia categories** (cleaned of century/nationality prefixes and deduplicated case-insensitively) plus explicit Tier 4 `patch --cultural-tags`. **No regex keyword-to-stereotype mapping on prose.**
- **`culturalContext`:** Raw verbatim excerpts (≤300 chars, HTML stripped) from explicitly named Wikipedia sections (`Themes`, `Legacy`, `Cultural impact`, `In popular culture`, `Artistry`, `Musical style`, `Lyrical themes`). Interpretation is left to the LLM.
- **`folksonomy`:** Quantified Tier 3 crowdsourced listener tags kept separate from official genres so reception signals (e.g., `queer`, `sadcore`, `doomer`, `90s`) never corrupt genre conflict rules.

### B. Mechanical-Only Noise Filtering
Deterministic filters in `src/analyzer/ref/taxonomy.ts` and `src/collectors/lastfm.ts` strip only **non-musical housekeeping noise**:
- **Wikipedia maintenance categories:** `CS1`, `Stub`, `Articles with...`, `Living people`, `Short description`, `Commons category`, `Awards`, `Births`/`Deaths`.
- **Last.fm housekeeping tags:** `seen live`, `favorites`, `favourite`, `my music`, `spotify`, `awesome`, `albums i own`, `under 2000 listeners`, and tags below weight threshold `count < 15`.
- **Lyrics & motifs (`src/analyzer/ref/stopwords.ts`):** Strips English contraction suffixes, function words, conversational fillers, and generic light/auxiliary verbs (`going`, `got`, `said`, `think`, `feel`, etc.) while intentionally preserving imagery and emotional verbs (`falling`, `screaming`, `serve`, `sleep`, `burn`, `drown`). All reference tables are guarded by unit invariant tests (`analyzer.test.ts`).

### C. Duration & Match Verification Guards
- **LRCLIB Duration Guard (`collectors/lrclib.ts`):** When both Spotify `durationMs` and LRCLIB `duration` are present, candidates differing by more than `±20s` are rejected to prevent live-medley or remix lyric mismatches.
- **Edition Normalization (`ref/taxonomy.ts`):** `cleanAlbumTitleForSearch()` strips edition/remaster/deluxe/bonus suffixes for both Wikipedia album lookups and `gold/hierarchy.ts` edition deduplication.
- **Language Fallback Guard (`collectors/wikipedia.ts`):** Secondary-language Wikipedia lookups (`SPOTIFY_CURATE_FALLBACK_LANG`, default `th`) run only when the artist/album name contains non-ASCII characters (unless `SPOTIFY_CURATE_FORCE_FALLBACK_LANG=1`).

---

## 3. Survivorship & Conflict Policy (Bronze → Silver → Gold)

| Field | Survivorship Order (Highest → Lowest) | Notes |
|---|---|---|
| **Track Year** | `patch.year` > `min(spotify, external)` (for compilations) > `spotify` > `deezer-track` > `itunes-track` | Compilations use the earliest known release year |
| **Album Label** | `deezer-album.label` > `labelFromCopyright(itunes-album.copyright)` | Copyright prefixes (`℗ 2020 ...`) stripped mechanically |
| **Album Storefront Genre** | `itunes-album.genre` only | Deezer's coarse album genre is intentionally ignored |
| **Artist Origin** | `wikipedia.origin` > `musicbrainz-artist.origin` | Extracted from structured location categories / MB `begin-area` |
| **Artist / Album Description** | `wikipedia.description` > `patch.summary` | Sanitized against ASCII control characters |
| **Track Summary** | `patch.summary` > `lrclib.summary` > `itunes-track.summary` | Capped at 240 chars |
| **Folksonomy** | Union of `lastfm-*` + `musicbrainz-artist` (capped at 10) | Deduplicated lowercase; never auto-promoted to `tags` |

### Conflict Resolution & Auto-Patching (`gold/conflicts.ts`)
1. **`missing-tags`:** If a track has zero tags across all tiers, the analyzer checks deterministic `LABEL_SCENE_HINTS` (e.g., `Spicy Disc → thai-pop`, `Smallroom → indie`) and sibling tracks by the same primary artist. If inferred, it records an `autoPatched: true` conflict; otherwise it surfaces an unresolved conflict for user/LLM `patch`.
2. **`tag-conflict`:** Flagged when `tags.track` and `tags.album` fall into incompatible pairs (e.g., `electronic` vs. `rock`, `hip-hop` vs. `rock`) and no manual `patch` exists.
3. **`missing-lyrics`:** Flagged when neither `lyricArc` nor `summary` is present.

---

## 4. Reference Benchmarks & Future Ontology Upgrades

- **Wikidata `P136` (genre) & MusicBrainz Official Genre List (CC0):** Long-term replacement for the hand-curated `SUBGENRE_RULES` table in `src/analyzer/ref/taxonomy.ts`, leveraging the `wikidataId` already cached by `wikipediaArtistCollector` and `wikipediaAlbumCollector`.
- **RateYourMusic (RYM):** Useful conceptual reference for separating **Primary Genres**, **Secondary Genres**, and **Mood/Theme Descriptors**, though not used as a live collector (no public API).
- **Mastering Loudness vs. Perceived Heaviness (`gold/intensity.ts`):** Deezer `gain` reflects ReplayGain mastering loudness (tertiles across the playlist), not musical distortion or perceived heaviness; older masters can classify as `soft` relative to louder modern remasters.
