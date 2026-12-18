# Playlist Context Harness POC

Status: proof of concept

## Purpose

This project explores a narrow idea:

> Give an LLM compact, provenance-aware music context and a safe way to turn an
> approved ordering proposal into a Spotify playlist mutation.

It is not a general Spotify administration platform.

## Product boundaries

The POC supports:

- Spotify PKCE authentication
- Top tracks and artists across all three Spotify ranges
- Playlist inspection with stable item positions
- Field projection for LLM context
- Budgeted artist enrichment with local caching
- LLM-generated ordering plans
- Structural plan validation
- Readable order previews
- Safe playlist reordering with snapshots and backups

The POC does not support:

- Playlist creation
- Adding or removing tracks
- Playback control
- Generic Spotify endpoint access
- MCP integration
- ML training or recommendation models
- Automatic interpretation of musical taste

## Data flow

```text
Spotify
  → normalized tracks, artists, albums, and ranks
  → optional external artist enrichment
  → bounded context projection
  → LLM interpretation and ordering proposal
  → user discussion and approval
  → structural validation
  → readable final-order preview
  → Spotify reorder
  → post-write track-ID verification
```

## Context types

### Listening snapshot

Captures:

- Up to 50 tracks and 50 artists per time range
- Rank and range appearances
- Deduplicated track and artist unions
- Album, release date, duration, explicit status, and ISRC

Because Spotify limits each Top request to 50 items, a “Top 100” view is
represented honestly as a deduplicated multi-range snapshot.

### Playlist context

Captures:

- Stable, zero-based item positions
- Track and artist IDs
- Album and release metadata
- Playlist `addedAt` and snapshot ID
- A shared artist registry
- Field coverage and provenance

### Artist enrichment

Artist context is selected by playlist frequency or Top ranking and cached
under `.spotify-reorder/cache/artists/`.

The Wikipedia provider stores only:

- Short description
- Short extract
- Relevant music tags
- Wikidata ID
- Confidence and match status

Ambiguous title matches and pages without musical evidence are excluded from
LLM context.

## Commands

```bash
# Authentication
spotify-reorder auth login --client-id CLIENT_ID
spotify-reorder auth status --json

# Top listening snapshot
spotify-reorder capture top --output top-snapshot.json

# Playlist snapshot and context
spotify-reorder inspect PLAYLIST_ID --preset full --output playlist.json
spotify-reorder context PLAYLIST_ID \
  --source playlist.json \
  --include artist-context \
  --output playlist-context.json

# Top context
spotify-reorder context top \
  --source top-snapshot.json \
  --include artist-context \
  --output top-context.json

# Budgeted enrichment
spotify-reorder enrich PLAYLIST_ID \
  --source playlist.json \
  --min-tracks 2 \
  --limit 10 \
  --budget 10

spotify-reorder enrich top \
  --source top-snapshot.json \
  --min-ranges 1 \
  --limit 10 \
  --budget 10

# Reorder preview and application
spotify-reorder reorder PLAYLIST_ID --order plan.json --view final
spotify-reorder reorder PLAYLIST_ID --order plan.json --yes --json
```

## Planning workflow

### 1. Separate facts from intent

The context document contains facts and evidence. User requirements are
discussed separately in the LLM conversation.

The LLM owns:

- Understanding the user's desired experience
- Choosing scene or narrative boundaries
- Deciding whether favourites, age, or repetition matter
- Proposing the ordering principle

### 2. Suggest a block structure

Describe the intended structure before generating a final track sequence.
Blocks can use:

- Favorites
- Rock or pop scenes
- Release eras
- Artist round-robin
- Narrative sections

### 3. Wait for feedback

Show the block tree and explain the reasoning. Revise it based on user
feedback.

### 4. Generate the track-level plan

The plan must contain every original playlist position exactly once.

Example block:

```text
Favorite Rock — Wave 1
  Slot Machine ×2
  Silly Fools ×2
  Paradox ×2
  Bodyslam ×2
  Repeat two-song rounds
```

### 5. Preview

Produce a readable final-order file and discuss the result. Do not write to
Spotify at this stage.

### 6. Require explicit confirmation

Requests to inspect, analyze, recommend, or sort do not authorize mutation.
The concrete plan must be explicitly approved.

### 7. Apply and verify

The CLI validates:

- Complete positional permutation
- No missing or duplicated positions
- Current playlist snapshot

Before writing, it saves a local playlist backup. After writing, inspect the
live playlist and compare track IDs against the expected sequence.

## Safety model

The CLI validates only universal invariants:

- Every original position appears once
- No tracks are added or removed
- The snapshot has not changed
- Spotify returns a new snapshot after each move

The CLI does not validate subjective requirements such as favourite artists,
genre boundaries, or emotional flow. Those belong to the LLM's proposal and
the user's approval.

## Local artifacts

```text
.spotify-reorder/
  backups/      Pre-write playlist snapshots
  cache/        Cached artist context
  contexts/     LLM-facing context envelopes
  plans/        JSON plans and readable Markdown previews
  snapshots/    Spotify playlist and Top-list snapshots
```

All runtime artifacts are ignored by Git.

## Known limitations

- Spotify Top endpoints return at most 50 items per range.
- Spotify did not return genres or popularity in the tested Top Artist calls.
- Wikipedia matching can be ambiguous and requires conservative rejection.
- Technical audio coverage is incomplete.
- Artist-level genre is not equivalent to track-level mood.
- Playlist ordering remains subjective and requires discussion.
- Restore is currently performed by generating a plan from a saved snapshot;
  a dedicated restore command is future work.

## Success criteria

The POC is successful if it:

- Produces compact context useful for real LLM analysis
- Avoids redundant and ambiguous enrichment
- Preserves all playlist items
- Prevents stale or invalid writes
- Makes every proposed arrangement reviewable before application
- Supports rollback through saved snapshots

Detailed research evidence, failed assumptions, unresolved questions, and notes
on why the project is technically interesting are recorded in
[`findings-and-challenges.md`](findings-and-challenges.md).
