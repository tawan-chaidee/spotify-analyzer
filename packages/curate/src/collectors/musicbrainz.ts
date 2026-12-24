import { type CollectorPayload, defineCollector } from "../harness/collector.ts";
import { createApiClient, type FetchError } from "../harness/http.ts";
import { err, ok, type Result } from "../harness/result.ts";
import type { ArtistSignals } from "../schemas.ts";
import type { CacheScope } from "../storage/paths.ts";
import { type ArtistEntity, MUSIC_USER_AGENT } from "./types.ts";

interface MusicBrainzArtist {
  name?: string;
  score?: number;
  area?: { name?: string };
  "begin-area"?: { name?: string };
  tags?: Array<{ name?: string; count?: number }>;
}

export function normalizeMusicBrainzArtist(
  artistName: string,
  artists: MusicBrainzArtist[] | undefined,
): CollectorPayload<ArtistSignals> | null {
  if (!Array.isArray(artists) || artists.length === 0) return null;
  const target = artistName.trim().toLowerCase();
  const match =
    artists.find((a) => (a.name || "").trim().toLowerCase() === target) ||
    artists.find((a) => (a.score ?? 0) >= 90);
  if (!match) return null;

  const folksonomy = [...(match.tags || [])]
    .filter((t) => Boolean(t?.name) && (t.count ?? 0) > 0)
    .sort((a, b) => (b.count ?? 0) - (a.count ?? 0))
    .map((t) => String(t.name).trim().toLowerCase())
    .filter((tag, idx, arr) => tag.length >= 2 && arr.indexOf(tag) === idx)
    .slice(0, 8);

  const origin = match["begin-area"]?.name || match.area?.name || "";
  if (folksonomy.length === 0 && !origin) return null;

  return {
    confidence: "medium-high",
    data: {
      ...(folksonomy.length > 0 ? { folksonomy } : {}),
      ...(origin ? { origin } : {}),
    },
  };
}

const api = createApiClient("https://musicbrainz.org/ws/2", {
  envOverrideKey: "MUSICBRAINZ_API_URL",
  userAgent: MUSIC_USER_AGENT,
});

export const musicbrainzArtistCollector = defineCollector<ArtistEntity, ArtistSignals, CacheScope>({
  id: "musicbrainz-artist",
  hostKey: "musicbrainz",
  scope: "artists",
  provides: ["folksonomy", "origin"],
  rateLimitMs: 1100,
  concurrency: 1,
  keyOf: (artist) => artist.id,
  labelOf: (artist) => artist.name,
  async fetch(artist): Promise<Result<CollectorPayload<ArtistSignals>, FetchError>> {
    const res = await api.get<{ artists?: MusicBrainzArtist[] }>("/artist", {
      query: `artist:"${artist.name}"`,
      limit: 3,
      fmt: "json",
    });
    if (!res.ok) return res;
    const normalized = normalizeMusicBrainzArtist(artist.name, res.value.artists);
    return normalized
      ? ok(normalized)
      : err({ kind: "not_found", message: "No MusicBrainz artist match" });
  },
});
