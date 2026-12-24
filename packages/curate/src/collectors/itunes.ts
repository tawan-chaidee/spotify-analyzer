import { defineCollector } from "../harness/collector.ts";
import { createApiClient, type FetchError } from "../harness/http.ts";
import { err, ok, type Result } from "../harness/result.ts";
import type { AlbumSignals, PlaylistItem, TrackSignals } from "../schemas.ts";
import type { CacheScope } from "../storage/paths.ts";
import { cleanTrackTitle, matchesArtistAndTitle, textMatches } from "./match.ts";
import { type AlbumEntity, MUSIC_USER_AGENT } from "./types.ts";

interface ItunesSongHit {
  artistName?: string;
  primaryGenreName?: string;
  releaseDate?: string;
}

interface ItunesAlbumHit {
  artistName?: string;
  collectionName?: string;
  trackCount?: number;
  primaryGenreName?: string;
  copyright?: string;
  releaseDate?: string;
  collectionViewUrl?: string;
}

const api = createApiClient("https://itunes.apple.com", {
  envOverrideKey: "ITUNES_API_URL",
  userAgent: MUSIC_USER_AGENT,
});

function targetCountry(): string {
  return process.env.SPOTIFY_CURATE_COUNTRY || "TH";
}

async function searchAndPick<THit>(
  term: string,
  entity: "song" | "album",
  predicate: (hit: THit) => boolean,
): Promise<Result<THit, FetchError>> {
  if (!term) return err({ kind: "not_found", message: "Empty search term" });
  const res = await api.get<{ results?: THit[] }>("/search", {
    term,
    country: targetCountry(),
    entity,
    limit: 5,
  });
  if (!res.ok) return res;
  const match = (res.value.results || []).find(predicate);
  return match ? ok(match) : err({ kind: "not_found", message: "No matching iTunes record" });
}

export const itunesTrackCollector = defineCollector<PlaylistItem, TrackSignals, CacheScope>({
  id: "itunes-track",
  hostKey: "itunes",
  scope: "tracks",
  provides: ["genre", "releaseDate"],
  rateLimitMs: 250,
  concurrency: 1,
  keyOf: (track) => track.trackId,
  labelOf: (track) => track.name,
  async fetch(track) {
    const artist = track.artists[0] || "";
    if (!artist || !track.name) {
      return err({ kind: "not_found", message: "Missing artist or track name" });
    }
    const res = await searchAndPick<ItunesSongHit>(
      `${artist} ${cleanTrackTitle(track.name) || track.name}`,
      "song",
      (hit) => textMatches(hit.artistName, artist) && Boolean(hit.primaryGenreName),
    );
    if (!res.ok) return res;
    return ok({
      confidence: "medium-high",
      data: {
        genre: res.value.primaryGenreName || "",
        releaseDate: res.value.releaseDate ? String(res.value.releaseDate).slice(0, 10) : "",
      },
    });
  },
});

export const itunesAlbumCollector = defineCollector<AlbumEntity, AlbumSignals, CacheScope>({
  id: "itunes-album",
  hostKey: "itunes",
  scope: "albums",
  provides: ["genre", "totalTracks", "copyright", "releaseDate", "appleMusicUrl"],
  rateLimitMs: 250,
  concurrency: 1,
  keyOf: (album) => album.id,
  labelOf: (album) => album.name,
  async fetch(album) {
    const res = await searchAndPick<ItunesAlbumHit>(
      `${album.artist || ""} ${album.name || ""}`.trim(),
      "album",
      (hit) =>
        matchesArtistAndTitle(
          { artist: hit.artistName, title: hit.collectionName },
          { artist: album.artist, title: album.name },
        ),
    );
    if (!res.ok) return res;
    return ok({
      confidence: "medium-high",
      data: {
        genre: res.value.primaryGenreName || "",
        totalTracks: Number(res.value.trackCount) || null,
        copyright: res.value.copyright || "",
        releaseDate: res.value.releaseDate ? String(res.value.releaseDate).slice(0, 10) : "",
        appleMusicUrl: res.value.collectionViewUrl || "",
      },
    });
  },
});
