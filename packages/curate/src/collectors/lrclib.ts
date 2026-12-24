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

const DURATION_TOLERANCE_SEC = 20;

interface LrclibCandidate {
  plainLyrics?: string;
  duration?: number;
}

export function isDurationCompatible(
  expectedDurationMs: number | undefined,
  candidateDurationSec: number | undefined,
): boolean {
  if (!expectedDurationMs || expectedDurationMs <= 0) return true;
  if (typeof candidateDurationSec !== "number" || !Number.isFinite(candidateDurationSec)) {
    return true;
  }
  const expectedSec = expectedDurationMs / 1000;
  return Math.abs(expectedSec - candidateDurationSec) <= DURATION_TOLERANCE_SEC;
}

export async function lookupLrclibLyrics(
  artistName: string,
  trackName: string,
  durationMs?: number,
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
        const res = await api.get<LrclibCandidate>("/get", query);
        if (!res.ok) return res;
        if (!res.value.plainLyrics) {
          return err({ kind: "not_found", message: "No plainLyrics on exact match" });
        }
        if (!isDurationCompatible(durationMs, res.value.duration)) {
          return err({ kind: "not_found", message: "LRCLIB duration mismatch (possible medley)" });
        }
        return ok(res.value.plainLyrics);
      },
      async (): Promise<Result<string, FetchError>> => {
        const res = await api.get<LrclibCandidate[]>("/search", query);
        if (!res.ok) return res;
        const candidates = Array.isArray(res.value)
          ? res.value.filter((item) => Boolean(item?.plainLyrics))
          : [];
        const hit =
          candidates.find((item) => isDurationCompatible(durationMs, item.duration)) ||
          (!durationMs ? candidates[0] : null);
        return hit?.plainLyrics
          ? ok(hit.plainLyrics)
          : err({ kind: "not_found", message: "No compatible plainLyrics in search results" });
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
  labelOf: (track) => track.name,
  async fetch(track) {
    const res = await lookupLrclibLyrics(track.artists[0] || "", track.name, track.durationMs);
    if (!res.ok) return res;
    return ok({ confidence: "high", data: { plainLyrics: res.value } });
  },
});
