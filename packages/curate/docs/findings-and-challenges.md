# Findings and Challenges

Status: research notes for the proof of concept

This document records what was attempted, what was learned, what failed, and
where uncertainty remains. It intentionally does not prescribe solutions.

## 1. Project premise

The project began as a CLI for safely reordering Spotify playlists. It expanded
into a broader question:

> Can an LLM receive enough verified music context to reason about ordering,
> stories, scenes, and taste while a deterministic tool prevents destructive
> mistakes?

Several assumptions were tested. Many did not survive contact with real data.

## 2. Spotify data findings

### Top listening

Spotify's Top endpoints were captured for:

- Approximately 4 weeks
- Approximately 6 months
- Approximately 1 year

Observed result:

```text
Ranges captured: 3
Maximum tracks per range: 50
Maximum artists per range: 50
Unique tracks across ranges: 102
Unique Top Artists: 81
Credited artists after track expansion: 89
Artists present in all ranges: 22
Tracks present in all ranges: 15
```

Observation:

- A true “Top 100” for one Spotify range was not available through the Top API.
- The practical PoC definition became a deduplicated union of three Top-50
  ranges.
- This union is useful but is not the same product concept as a true Top 100.

### Top artist fields

In the tested responses, Spotify did not return:

- Genres
- Followers
- Popularity

The artist objects did contain identity, image, URL, and rank information.

### Audio features

Spotify's audio-features endpoint returned:

```text
HTTP 403
```

No reliable Spotify source was available in this app for:

- Tempo
- Energy
- Valence
- Key
- Danceability
- Acousticness

### Playlist item data

For each playlist item, Spotify returned enough data to normalize:

- Position
- Track ID and URI
- Track name
- Duration
- Explicit status
- Disc and track numbers
- Artist IDs and names
- Album ID, name, type, and image
- Release date and precision
- Playlist `addedAt`
- User who added the item
- ISRC
- Playability, local status, and market count

The response did not include popularity, preview URLs, lyrics, or narrative
meaning.

### Playlist pagination and snapshots

Observed behavior:

- Playlist items were paginated at 100 items per request.
- A 104-item playlist required two requests.
- Every playlist mutation returned a new `snapshot_id`.
- Spotify's playlist metadata endpoint appeared momentarily stale after writes,
  even while the item endpoint already returned the new order.
- Exact post-write verification required comparing track IDs rather than relying
  immediately on the metadata snapshot value.

### Reorder behavior

The first reorder workflow worked, including:

- Full positional validation
- Snapshot checks
- Movement generation
- Automatic backup
- Successful live writes
- Post-write sequence verification

One playlist changed from 104 to 103 tracks between planning sessions because a
track was removed outside this tool. This made stale plans invalid and
highlighted the need to treat snapshots as authoritative.

## 3. External source findings

### MusicBrainz

Observed:

- MusicBrainz records require a meaningful User-Agent.
- The documented request rate is approximately one request per second per IP.
- Some calls returned HTTP 503 while the service was busy.
- ISRC lookup for `ผ่าน` by Slot Machine returned zero recordings.
- Artist-level search found Slot Machine and provided country `TH`, type `Group`,
  and a Thai alias.

Interpretation:

- MusicBrainz was useful for artist identity and aliases.
- Recording coverage was not sufficient for the first Thai track tested.

### ListenBrainz

The similar-artist endpoint returned an empty result for Slot Machine.

Interpretation:

- ListenBrainz behavior may be valuable where data exists.
- Empty results provided no behavioural adjacency for this Thai artist.

### Deezer

ISRC lookup worked exceptionally well:

```text
Reference playlist tracks: 20
Exact ISRC matches: 20
BPM populated: 17
Gain populated: 20
Preview available: 19
```

The earlier Thai playlist sample had much weaker BPM coverage:

```text
Sample size: 10
BPM populated: 3
Gain populated: 10
```

Observed problems:

- `bpm: 0` meant unavailable, not zero tempo.
- Multiple editions of the same ISRC could expose different metadata.
- Some editions reported BPM while another edition of the same track reported 0.
- Raw BPM can be doubled or halved perceptually.
- Release dates sometimes referred to compilations or remasters rather than the
  original recording.

### Wikipedia and Wikidata

For the manually ordered reference playlist:

```text
Track pages found: 20/20
Correct title matches: 18/20
Descriptions available: 20/20
Extracts available: 20/20
```

Wrong matches included:

- `Milk It` matched `Heart-Shaped Box`
- `Moist Vagina` matched `All Apologies`

This showed that famous Western songs often have useful semantic summaries, but
title matching cannot be trusted without rejection rules.

For the Thai playlist:

```text
Artists enriched from English Wikipedia: 60
Usable medium/high-confidence matches: 11
Low-confidence matches: 21
No useful match: 28
```

English Wikipedia was especially weak for Thai artist names, aliases, and
Latin-script spellings.

Thai Wikipedia fallback also had poor coverage when searched using the
Latin-script names available from Spotify.

Wikidata and Wikipedia could provide useful descriptions where correctly
matched, but coverage was inconsistent.

### Apple iTunes catalog

Using the Thai storefront and exact artist-name matching:

```text
Credited artists checked: 60
Genre matches: 43
Matches marked ambiguous: 22
```

Observed primary genres:

```text
Pop: 23
Rock: 12
Hip-Hop/Rap: 4
Dance: 2
Alternative: 1
Country: 1
```

Problems:

- Many artists share names with unrelated international artists.
- The first relevance result was often correct but not guaranteed.
- Multiple exact-name records could produce conflicting genres.
- `primaryGenreName` is broad and does not describe subgenre, era, or track-level
  mood.

### TheAudioDB

TheAudioDB returned “Not found” for both Bodyslam and Slot Machine in the tested
public endpoint.

## 4. Playlist classification findings

The Thai playlist eventually contained 103 tracks and 53 primary artists.

A first hand-written grouping was too simplistic. It classified artists using
static sets such as “rock” without checking each artist independently.

That caused errors and questionable placements, including:

- Flure being treated as pure rock
- Groove Riders being treated as pure rock
- Old material being bundled by age
- Getsunova being temporarily treated as low preference
- The earliest additions being treated as mandatory opening material

A second classification pass produced:

```text
Rock artists: 17
Rock tracks: 43

Pop / Rock / Indie artists: 31
Pop / Rock / Indie tracks: 53

Hip-hop / Urban artists: 5
Hip-hop / Urban tracks: 7

High-confidence classifications: 21
Medium-confidence classifications: 17
Low-confidence classifications: 15
```

The key finding is that artist-level genre is not the same as track-level genre.
Artists evolve:

- Big Ass moved from pop rock toward hardcore punk.
- Bodyslam spans rock and pop-punk descriptions.
- Slot Machine has alternative-rock and broader rock classifications.
- Flure and Groove Riders straddle pop and rock.

The current classification is documented in:

```text
.spotify-reorder/enrichment/artist-classification.json
.spotify-reorder/enrichment/artist-classification.md
```

## 5. Manual reference playlist findings

The reference playlist is named `Grunge & AltMetal` and contains 20 tracks by
eight artists.

Observed artist distribution:

```text
Nirvana: 6 tracks
Deftones: 5
Rage Against The Machine: 2
Slipknot: 2
Korn: 2
Metallica: 1
Limp Bizkit: 1
Nine Inch Nails: 1
```

The manual order is not chronological and is not a simple set of contiguous
artist blocks. It uses:

- One- or two-song artist waves
- Recurring artists as motifs
- Familiar tracks near the beginning
- Deeper and darker material later
- A strong atmospheric closer

The apparent sequence is closer to:

```text
recognizable grunge
→ political/high-energy metal
→ nu-metal aggression
→ deeper, darker cuts
→ industrial close
```

This was an important reference because it demonstrated a human sequencing
style that metadata ranking alone would not reproduce.

## 6. Story and meaning findings

Track metadata does not reveal what a song is about.

Reliable semantic evidence existed for many famous Western tracks through
Wikipedia song pages. Examples included descriptions of:

- A child's nightmares in `Enter Sandman`
- The US arms industry in `Bulls on Parade`
- Police brutality, racism, and anti-capitalism in `Killing in the Name`

That evidence was sufficient for a song-level theme approximation.

However:

- Song-title keywords alone are not trustworthy.
- Lyrics were not available through the current harness.
- Wikipedia coverage drops sharply for obscure or local-language tracks.
- The meaning the user attaches to a track is not available from any source
  examined.

Therefore:

- Feel-based ordering can be evidence-backed.
- Story-based ordering can be evidence-backed only when semantic coverage is
  sufficient.
- Personal narrative ordering requires user-provided meaning or anchors.

## 7. Ordering experiment findings

Many ordering strategies were attempted or discussed:

- Original added-at order
- Minimal repeated-artist cleanup
- Artist grouping
- Artist A–Z
- Artist round-robin
- Album grouping
- Release-date sorting
- Duration sorting
- Duration wave
- Reverse order
- Genre blocks
- Scene + release-date blocks
- Two-song artist waves
- Contiguous artist blocks
- Memory → Attachment → Fracture → Release → Acceptance story blocks

Observed:

- Metrics such as move count and same-artist adjacency are objective.
- Those metrics do not determine whether an arrangement feels good.
- Visibly sorted output requires an understandable primary key.
- `addedAt` ordering makes years appear random.
- Release-date ordering makes artist and scene transitions repeat mechanically.
- Pure artist blocks are readable but can feel static.
- One- or two-song artist waves feel more like a curated mixtape.
- Story blocks can split one artist across incompatible emotional roles.
- Hidden heuristics produce results that appear arbitrary to the user.

## 8. LLM and tooling findings

Several categories were incorrectly mixed:

1. Facts
2. User requirements
3. Generic ordering heuristics
4. LLM interpretation

Examples of false assumptions:

- “Earliest added” was treated as preference.
- The first three tracks were treated as an intentional opening.
- “Too old” was turned into a hard demotion rule.
- Getsunova was temporarily treated as low priority.
- A hand-written artist set was treated as classification evidence.
- Structural metrics were treated as proxies for musical quality.

Clarified boundary:

- The LLM owns interpretation and user intent.
- The CLI validates structural safety only.
- User requirements are not inferred from metadata.

## 9. Write safety findings

Playlist writes are destructive and difficult to reason about after the fact.

Observed risks:

- Multiple rewrites changed the live order substantially.
- One write was performed without explicit approval of the concrete plan.
- The live playlist changed externally from 104 to 103 tracks.
- An order generated from an old backup cannot safely be applied to a newer
  playlist.

Mitigations already present:

- Snapshot validation
- Complete permutation validation
- Pre-write local backups
- Expensive `--yes` gate
- Post-write track-ID verification

These safeguards do not resolve intent, taste, or narrative correctness.

## 10. Current unresolved challenges

- How to classify each artist accurately without relying on static hand-written
  sets.
- How to represent conflicting or multi-era artist genres.
- How to distinguish artist-level genre from track-level mood.
- How to obtain reliable lyrics or song meanings legally and consistently.
- How to handle low-confidence classification without presenting it as fact.
- How to reconcile user-specific intent with generic ordering heuristics.
- How to evaluate whether a sequence feels right to one person.
- How to preserve artistic motifs without mechanically alternating artists.
- How to avoid splitting an artist across incompatible story roles.
- How to define “too old,” “favorite,” or “like” without inventing requirements.
- How to prevent stale or ambiguous external metadata from polluting context.
- How to handle `addedAt` as evidence without treating it as preference.
- How to represent uncertainty and missing data in a useful LLM context.

## 11. Why this project is interesting

The project is interesting because a playlist ordering tool sits at the
intersection of several hard problems:

- Identity resolution across music providers
- Sparse and contradictory metadata
- Local-language catalog coverage
- Semantic interpretation of songs
- Personal taste and memory
- Human-created narrative structure
- LLM reasoning versus deterministic validation
- Data provenance and confidence
- Destructive actions with weak reversibility

It is not merely a sorting exercise. A useful system must answer:

- What is this track?
- What does the system actually know about it?
- How confident is that knowledge?
- What did the user ask for?
- What is the LLM inferring?
- Which parts are generic heuristics?
- Which parts are personal requirements?
- What will be changed before anything is written?

The failures observed so far are as informative as the successful writes:

- External sources disagree.
- Artist names are ambiguous.
- Genres change over time.
- Track meaning is not metadata.
- A mathematically valid sequence can still be artistically wrong.
- User intent cannot be recovered safely from a few inferred signals.

The current state is therefore a proof of concept with working context,
enrichment, planning, validation, write, backup, and verification paths—but
without a defensible answer yet to the hardest question:

> What makes one playlist order feel meaningful to its owner?
