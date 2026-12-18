import type { AnalyzedTrack, Conflict } from "../schemas.ts";
import { inferTagFromLabel } from "./tags.ts";

function hasAnyTag(track: AnalyzedTrack): boolean {
  return Boolean(
    track.tags.patch?.length || track.tags.track || track.tags.album || track.tags.artist?.length,
  );
}

const INCOMPATIBLE_PAIRS: ReadonlyArray<[string, string]> = [
  ["hip-hop", "rock"],
  ["hip-hop", "thai-rock"],
  ["electronic", "rock"],
  ["rnb-soul", "rock"],
];

function areIncompatible(a: string | undefined, b: string | undefined): boolean {
  if (!a || !b || a === b) return false;
  return INCOMPATIBLE_PAIRS.some(
    ([left, right]) => (a === left && b === right) || (a === right && b === left),
  );
}

export function detectAndAutoPatchConflicts(items: AnalyzedTrack[]): {
  conflicts: Conflict[];
  autoPatchedCount: number;
} {
  const conflicts: Conflict[] = [];
  let autoPatchedCount = 0;

  // Build artist -> known tags map from sibling tracks in the same playlist
  const artistSiblingTags = new Map<string, Map<string, number>>();
  for (const item of items) {
    const artist = item.artists[0];
    if (!artist) continue;
    const known = [
      ...(item.tags.patch || []),
      ...(item.tags.track ? [item.tags.track] : []),
      ...(item.tags.album ? [item.tags.album] : []),
      ...(item.tags.artist || []),
    ];
    if (known.length === 0) continue;
    const counts = artistSiblingTags.get(artist) || new Map<string, number>();
    for (const tag of known) {
      counts.set(tag, (counts.get(tag) || 0) + 1);
    }
    artistSiblingTags.set(artist, counts);
  }

  for (const item of items) {
    const primaryArtist = item.artists[0] || "Unknown artist";

    // 1. Missing tags -> try deterministic auto-patch from label or sibling tracks
    if (!hasAnyTag(item)) {
      const labelHint = inferTagFromLabel(item.album?.label);
      const siblingCounts = artistSiblingTags.get(primaryArtist);
      const topSibling = siblingCounts
        ? [...siblingCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
        : null;
      const inferred = labelHint || topSibling;

      if (inferred) {
        item.tags.patch = [inferred];
        autoPatchedCount += 1;
        conflicts.push({
          trackId: item.trackId,
          position: item.position,
          trackName: item.name,
          artist: primaryArtist,
          kind: "missing-tags",
          detail: `Auto-inferred "${inferred}" from ${labelHint ? `label (${item.album?.label})` : "sibling tracks"}.`,
          autoPatched: true,
        });
      } else {
        conflicts.push({
          trackId: item.trackId,
          position: item.position,
          trackName: item.name,
          artist: primaryArtist,
          kind: "missing-tags",
          detail: "No genre/scene tags found from collectors or label.",
          autoPatched: false,
        });
      }
    } else if (!item.tags.patch?.length && areIncompatible(item.tags.track, item.tags.album)) {
      // 2. Conflicting track vs album tags
      conflicts.push({
        trackId: item.trackId,
        position: item.position,
        trackName: item.name,
        artist: primaryArtist,
        kind: "tag-conflict",
        detail: `Track tag "${item.tags.track}" conflicts with album tag "${item.tags.album}".`,
        autoPatched: false,
      });
    }

    // 3. Missing lyrics
    if (!item.lyricArc && !item.summary) {
      conflicts.push({
        trackId: item.trackId,
        position: item.position,
        trackName: item.name,
        artist: primaryArtist,
        kind: "missing-lyrics",
        detail: "No lyrics or summary available.",
        autoPatched: false,
      });
    }
  }

  return { conflicts, autoPatchedCount };
}
