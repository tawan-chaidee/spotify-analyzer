import { deezerAlbumCollector, deezerTrackCollector } from "./deezer.ts";
import { itunesAlbumCollector, itunesTrackCollector } from "./itunes.ts";
import { lastfmArtistCollector, lastfmTrackCollector } from "./lastfm.ts";
import { lrclibCollector } from "./lrclib.ts";
import { musicbrainzArtistCollector } from "./musicbrainz.ts";
import type { AnyMusicCollector } from "./types.ts";
import { wikipediaAlbumCollector, wikipediaArtistCollector } from "./wikipedia.ts";

export const ALL_COLLECTORS: ReadonlyArray<AnyMusicCollector> = [
  lrclibCollector,
  itunesTrackCollector,
  deezerTrackCollector,
  itunesAlbumCollector,
  deezerAlbumCollector,
  wikipediaAlbumCollector,
  wikipediaArtistCollector,
  lastfmArtistCollector,
  lastfmTrackCollector,
  musicbrainzArtistCollector,
];

const DEFAULT_ALL_IDS = [
  "lrclib",
  "itunes-track",
  "deezer-track",
  "itunes-album",
  "deezer-album",
  "wikipedia-album",
  "wikipedia",
  "lastfm-artist",
  "lastfm-track",
];

const ALIAS_GROUPS: Record<string, string[]> = {
  all: DEFAULT_ALL_IDS,
  tracks: ["lrclib", "itunes-track", "deezer-track"],
  albums: ["itunes-album", "deezer-album", "wikipedia-album"],
  artists: ["wikipedia"],
  itunes: ["itunes-track", "itunes-album"],
  deezer: ["deezer-track", "deezer-album"],
  wikipedia: ["wikipedia", "wikipedia-album"],
  lastfm: ["lastfm-artist", "lastfm-track"],
  musicbrainz: ["musicbrainz-artist"],
  culture: ["wikipedia", "wikipedia-album", "lastfm-artist", "lastfm-track", "musicbrainz-artist"],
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
