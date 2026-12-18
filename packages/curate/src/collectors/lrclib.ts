import { defineCollector } from "../harness/collector.ts";
import { createApiClient, type FetchError, waterfallResult } from "../harness/http.ts";
import { err, ok, type Result } from "../harness/result.ts";
import type { PlaylistItem, TrackSignals } from "../schemas.ts";
import type { CacheScope } from "../storage/paths.ts";
import { cleanTrackTitle } from "./match.ts";
import { MUSIC_USER_AGENT } from "./types.ts";

export { cleanTrackTitle } from "./match.ts";

const api = createApiClient("https://lrclib.net/api", {
  envOverrideKey: "LRCLIB_API_URL",
  userAgent: MUSIC_USER_AGENT,
});

export async function lookupLrclibLyrics(
  artistName: string,
  trackName: string,
): Promise<Result<string, FetchError>> {
  if (!artistName || !trackName) {
    return err({ kind: "not_found", message: "Missing artist or track name" });
  }
  const cleaned = cleanTrackTitle(trackName);
  const titles = cleaned && cleaned !== trackName ? [cleaned, trackName] : [trackName];

  const strategies = titles.flatMap((title) => {
    const query = { artist_name: artistName, track_name: title };
    return [
      async (): Promise<Result<string, FetchError>> => {
        const res = await api.get<{ plainLyrics?: string }>("/get", query);
        if (!res.ok) return res;
        return res.value.plainLyrics
          ? ok(res.value.plainLyrics)
          : err({ kind: "not_found", message: "No plainLyrics on exact match" });
      },
      async (): Promise<Result<string, FetchError>> => {
        const res = await api.get<Array<{ plainLyrics?: string }>>("/search", query);
        if (!res.ok) return res;
        const hit = Array.isArray(res.value)
          ? res.value.find((item) => Boolean(item?.plainLyrics))
          : null;
        return hit?.plainLyrics
          ? ok(hit.plainLyrics)
          : err({ kind: "not_found", message: "No plainLyrics in search results" });
      },
    ];
  });

  return waterfallResult(strategies);
}

export const lrclibCollector = defineCollector<PlaylistItem, TrackSignals, CacheScope>({
  id: "lrclib",
  hostKey: "lrclib",
  scope: "tracks",
  provides: ["plainLyrics"],
  rateLimitMs: 100,
  keyOf: (track) => track.trackId,
  async fetch(track) {
    const res = await lookupLrclibLyrics(track.artists[0] || "", track.name);
    if (!res.ok) return res;
    return ok({ confidence: "high", data: { plainLyrics: res.value } });
  },
});
