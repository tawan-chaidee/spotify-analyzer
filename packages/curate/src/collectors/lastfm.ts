import { type CollectorPayload, defineCollector } from "../harness/collector.ts";
import { createApiClient, type FetchError } from "../harness/http.ts";
import { err, ok, type Result } from "../harness/result.ts";
import type { ArtistSignals, PlaylistItem, TrackSignals } from "../schemas.ts";
import type { CacheScope } from "../storage/paths.ts";
import { cleanTrackTitle } from "./match.ts";
import { type ArtistEntity, MUSIC_USER_AGENT } from "./types.ts";

const LASTFM_NOISE_TAGS = new Set([
  "seen live",
  "favorites",
  "favourite",
  "favourites",
  "favorite",
  "my music",
  "spotify",
  "awesome",
  "love",
  "albums i own",
  "under 2000 listeners",
]);

interface LastFmTag {
  name?: string;
  count?: number | string;
}

export function normalizeLastFmTags(rawTags: LastFmTag[] | undefined, limit = 8): string[] {
  if (!Array.isArray(rawTags)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of rawTags) {
    const name = String(entry?.name || "")
      .trim()
      .toLowerCase();
    const count = Number(entry?.count ?? 0);
    if (!name || name.length < 2 || count < 15) continue;
    if (LASTFM_NOISE_TAGS.has(name) || seen.has(name)) continue;
    seen.add(name);
    out.push(name);
    if (out.length >= limit) break;
  }
  return out;
}

const api = createApiClient("https://ws.audioscrobbler.com/2.0/", {
  envOverrideKey: "LASTFM_API_URL",
  userAgent: MUSIC_USER_AGENT,
});

function getLastFmKey(): string {
  return (process.env.LASTFM_API_KEY || "").trim();
}

export const lastfmArtistCollector = defineCollector<ArtistEntity, ArtistSignals, CacheScope>({
  id: "lastfm-artist",
  hostKey: "lastfm",
  scope: "artists",
  provides: ["folksonomy"],
  rateLimitMs: 200,
  isEnabled: () => Boolean(getLastFmKey()),
  keyOf: (artist) => artist.id,
  labelOf: (artist) => artist.name,
  async fetch(artist): Promise<Result<CollectorPayload<ArtistSignals>, FetchError>> {
    const apiKey = getLastFmKey();
    if (!apiKey) return err({ kind: "not_found", message: "LASTFM_API_KEY not set" });
    const res = await api.get<{ toptags?: { tag?: LastFmTag[] } }>("", {
      method: "artist.gettoptags",
      artist: artist.name,
      api_key: apiKey,
      format: "json",
    });
    if (!res.ok) return res;
    const folksonomy = normalizeLastFmTags(res.value.toptags?.tag);
    if (folksonomy.length === 0) {
      return err({ kind: "not_found", message: "No Last.fm artist tags" });
    }
    return ok({ confidence: "medium-high", data: { folksonomy } });
  },
});

export const lastfmTrackCollector = defineCollector<PlaylistItem, TrackSignals, CacheScope>({
  id: "lastfm-track",
  hostKey: "lastfm",
  scope: "tracks",
  provides: ["folksonomy"],
  rateLimitMs: 200,
  isEnabled: () => Boolean(getLastFmKey()),
  keyOf: (track) => track.trackId,
  labelOf: (track) => track.name,
  async fetch(track): Promise<Result<CollectorPayload<TrackSignals>, FetchError>> {
    const apiKey = getLastFmKey();
    if (!apiKey) return err({ kind: "not_found", message: "LASTFM_API_KEY not set" });
    const artist = track.artists[0] || "";
    const title = cleanTrackTitle(track.name) || track.name;
    if (!artist || !title) {
      return err({ kind: "not_found", message: "Missing artist or title" });
    }
    const res = await api.get<{ toptags?: { tag?: LastFmTag[] } }>("", {
      method: "track.gettoptags",
      artist,
      track: title,
      api_key: apiKey,
      format: "json",
    });
    if (!res.ok) return res;
    const folksonomy = normalizeLastFmTags(res.value.toptags?.tag);
    if (folksonomy.length === 0) {
      return err({ kind: "not_found", message: "No Last.fm track tags" });
    }
    return ok({ confidence: "medium-high", data: { folksonomy } });
  },
});
