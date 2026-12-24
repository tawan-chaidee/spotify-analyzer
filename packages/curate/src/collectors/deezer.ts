import { type CollectorPayload, defineCollector } from "../harness/collector.ts";
import { createApiClient, type FetchError, waterfallResult } from "../harness/http.ts";
import { err, ok, type Result } from "../harness/result.ts";
import type { AlbumSignals, PlaylistItem, TrackSignals } from "../schemas.ts";
import type { CacheScope } from "../storage/paths.ts";
import { finiteNumber, matchesArtistAndTitle, positiveNumber } from "./match.ts";
import { type AlbumEntity, MUSIC_USER_AGENT } from "./types.ts";

interface DeezerTrackPayload {
  id?: number;
  error?: { message?: string };
  bpm?: number;
  gain?: number;
  release_date?: string;
  preview?: string;
}

interface DeezerAlbumPayload {
  id?: number;
  title?: string;
  label?: string;
  record_type?: string;
  nb_tracks?: number;
  release_date?: string;
  link?: string;
  artist?: { name?: string };
}

const api = createApiClient("https://api.deezer.com", {
  envOverrideKey: "DEEZER_API_URL",
  userAgent: MUSIC_USER_AGENT,
});

export function normalizeDeezerTrackSignals(
  payload: DeezerTrackPayload | null,
): Partial<TrackSignals> | null {
  if (!payload || payload.error || !payload.id) return null;
  return {
    bpm: positiveNumber(payload.bpm),
    gain: finiteNumber(payload.gain),
    releaseDate: payload.release_date || "",
    previewUrl: typeof payload.preview === "string" ? payload.preview : "",
  };
}

export const deezerTrackCollector = defineCollector<PlaylistItem, TrackSignals, CacheScope>({
  id: "deezer-track",
  hostKey: "deezer",
  scope: "tracks",
  provides: ["bpm", "gain", "releaseDate", "previewUrl"],
  rateLimitMs: 120,
  keyOf: (track) => track.trackId,
  labelOf: (track) => track.name,
  async fetch(track) {
    const artist = track.artists[0] || "";
    return waterfallResult<CollectorPayload<TrackSignals>>(
      [
        async (): Promise<Result<CollectorPayload<TrackSignals>, FetchError>> => {
          if (!track.isrc) return err({ kind: "not_found", message: "No ISRC" });
          const res = await api.get<DeezerTrackPayload>(
            `/track/isrc:${encodeURIComponent(track.isrc)}`,
          );
          if (!res.ok) return res;
          const data = normalizeDeezerTrackSignals(res.value);
          return data
            ? ok({ confidence: "high", data })
            : err({ kind: "not_found", message: "Deezer ISRC not found" });
        },
        async (): Promise<Result<CollectorPayload<TrackSignals>, FetchError>> => {
          if (!artist || !track.name) {
            return err({ kind: "not_found", message: "Missing artist or title" });
          }
          const search = await api.get<{ data?: Array<{ id?: number }> }>("/search", {
            q: `artist:"${artist}" track:"${track.name}"`,
            limit: 3,
          });
          if (!search.ok) return search;
          const id = search.value.data?.[0]?.id;
          if (!id) return err({ kind: "not_found", message: "No Deezer search hit" });
          const detail = await api.get<DeezerTrackPayload>(`/track/${encodeURIComponent(id)}`);
          if (!detail.ok) return detail;
          const data = normalizeDeezerTrackSignals(detail.value);
          return data
            ? ok({ confidence: "medium-high", data })
            : err({ kind: "not_found", message: "Invalid Deezer track payload" });
        },
      ],
      (res) => Boolean(res.data.bpm),
    );
  },
});

export const deezerAlbumCollector = defineCollector<AlbumEntity, AlbumSignals, CacheScope>({
  id: "deezer-album",
  hostKey: "deezer",
  scope: "albums",
  provides: ["label", "recordType", "totalTracks", "deezerUrl"],
  rateLimitMs: 120,
  keyOf: (album) => album.id,
  labelOf: (album) => album.name,
  async fetch(album) {
    const query = `${album.artist || ""} ${album.name || ""}`.trim();
    if (!query) return err({ kind: "not_found", message: "Empty album query" });

    const search = await api.get<{ data?: DeezerAlbumPayload[] }>("/search/album", {
      q: query,
      limit: 3,
    });
    if (!search.ok) return search;
    const hit = (search.value.data || []).find((item) =>
      matchesArtistAndTitle(
        { artist: item.artist?.name, title: item.title },
        { artist: album.artist, title: album.name },
      ),
    );
    if (!hit?.id) return err({ kind: "not_found", message: "No matching Deezer album" });

    const detail = await api.get<DeezerAlbumPayload>(`/album/${encodeURIComponent(hit.id)}`);
    if (!detail.ok) return detail;

    return ok({
      confidence: "medium-high",
      data: {
        label: detail.value.label || "",
        recordType: detail.value.record_type || "",
        totalTracks: Number(detail.value.nb_tracks) || null,
        releaseDate: detail.value.release_date || "",
        deezerUrl: detail.value.link || "",
      },
    });
  },
});
