# Architecture

Spotify Reorder is a local, deterministic tool for LLM-assisted playlist
operations. The LLM proposes an ordering plan; it does not receive Spotify
credentials or issue arbitrary API requests.

```text
LLM
  → bounded playlist projection
  → declarative reorder plan
  → deterministic validation
  → movement preview
  → explicit approval
  → Spotify mutation
```

## Responsibilities

| Layer | Responsibility |
| --- | --- |
| Authentication | PKCE login, token refresh, owner-only local session |
| Spotify client | API requests, pagination, normalization |
| Field projector | Selects LLM-visible fields and omits noisy data |
| Playlist domain | Stable positional item references and snapshot IDs |
| Plan validator | Rejects missing, duplicate, stale, or invalid positions |
| Movement planner | Converts desired order into Spotify range moves |
| Executor | Applies moves sequentially with updated snapshot IDs |
| Backup store | Preserves the playlist before real mutation |

## Why a projection layer

Spotify returns more data than an ordering model needs. Sending every field to
an LLM wastes context and makes plans noisier.

The default `lite` projection contains only:

```text
position
name
artistNames
```

Workflows can request additional fields such as `releaseDate`, `durationMs`,
or `artistIds`. Projection occurs after one paginated playlist read; it does
not create one request per field.

## Positional identity

Spotify track IDs are not unique inside a playlist because the same track can
appear more than once. Plans therefore refer to the original zero-based item
position.

The CLI validates that the requested order forms an exact permutation of those
positions.

## Snapshot safety

Every plan includes the `snapshotId` from inspection. The playlist is rejected
if it changed before application. Each successful Spotify move returns a new
snapshot ID used by the next move.

## Extension path

Future operations should reuse the same pipeline:

```text
read → project → plan → validate → preview → apply
```

Possible plans include `add`, `remove`, and `replace`, but each must define its
own validation and approval rules.
