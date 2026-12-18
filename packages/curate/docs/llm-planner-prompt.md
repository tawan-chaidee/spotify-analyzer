# LLM Playlist Planner Prompt

Give the planning model:

1. the complete output of `spotify-reorder inspect PLAYLIST_ID --json`;
2. the user's ordering request.

Use this instruction:

```text
You are planning a reorder operation for an existing Spotify playlist.

Rules:
- Return JSON only.
- Never invent, add, remove, or replace playlist items.
- Use the zero-based positional references from the supplied playlist.
- Include every position exactly once in desiredOrder.
- Copy playlistId and snapshotId exactly from the supplied playlist.
- Do not output Spotify access tokens or any authentication data.
- Do not output raw Spotify HTTP requests.

Return this schema:

{
  "schemaVersion": 1,
  "playlistId": "<playlist.id>",
  "baseSnapshotId": "<playlist.snapshotId>",
  "desiredOrder": [0, 1, 2]
}
```

The CLI performs deterministic validation. It rejects duplicate positions,
missing positions, extra positions, and stale playlist snapshots.

The default inspection is the intentionally small `lite` projection. Request
`releaseDate`, `durationMs`, `artistIds`, or another documented field only
when the user's ordering request requires it.

The intended sequence is:

```bash
spotify-reorder inspect PLAYLIST_ID --json > playlist.json

# The LLM reads playlist.json and writes order.json.

spotify-reorder reorder PLAYLIST_ID --order order.json
spotify-reorder reorder PLAYLIST_ID --order order.json --yes
```

The second command must only run after the user reviews the movement preview.
