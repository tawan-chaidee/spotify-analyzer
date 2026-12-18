import { deezerAlbumCollector, deezerTrackCollector } from "./deezer.ts";
import { itunesAlbumCollector, itunesTrackCollector } from "./itunes.ts";
import { lrclibCollector } from "./lrclib.ts";
import type { AnyMusicCollector } from "./types.ts";
import { wikipediaArtistCollector } from "./wikipedia.ts";

export const ALL_COLLECTORS: ReadonlyArray<AnyMusicCollector> = [
  lrclibCollector,
  itunesTrackCollector,
  deezerTrackCollector,
  itunesAlbumCollector,
  deezerAlbumCollector,
  wikipediaArtistCollector,
];

const ALIAS_GROUPS: Record<string, string[]> = {
  all: ALL_COLLECTORS.map((c) => c.id),
  tracks: ["lrclib", "itunes-track", "deezer-track"],
  albums: ["itunes-album", "deezer-album"],
  artists: ["wikipedia"],
  itunes: ["itunes-track", "itunes-album"],
  deezer: ["deezer-track", "deezer-album"],
};

export function resolveCollectors(spec = "all"): AnyMusicCollector[] {
  const tokens = spec
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const requestedIds = new Set<string>();

  for (const token of tokens.length ? tokens : ["all"]) {
    const group = ALIAS_GROUPS[token];
    if (group) {
      for (const id of group) requestedIds.add(id);
    } else {
      requestedIds.add(token);
    }
  }

  const resolved = ALL_COLLECTORS.filter((collector) => requestedIds.has(collector.id));
  const knownIds = new Set(ALL_COLLECTORS.map((c) => c.id));
  const unknown = [...requestedIds].filter((id) => !knownIds.has(id));
  if (unknown.length > 0) {
    throw new Error(
      `Unknown collector(s): ${unknown.join(", ")}. Available: ${[...knownIds].join(", ")}.`,
    );
  }
  return resolved;
}
