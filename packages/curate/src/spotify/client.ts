import { createSpotifyHttp, SpotifyApiError } from "@spotify-suite/core";
import { type PlaylistDocument, PlaylistDocumentSchema, type PlaylistItem } from "../schemas.ts";
import { getAccessToken } from "./auth.ts";
import { spotifyApiBase, spotifyWebUrl } from "./urls.ts";

const REQUEST_TIMEOUT_MS = 15_000;
const MAX_RATE_LIMIT_RETRIES = 3;

export { SpotifyApiError };

const http = createSpotifyHttp({
  getAccessToken,
  baseUrl: spotifyApiBase,
  timeoutMs: REQUEST_TIMEOUT_MS,
  maxRateLimitRetries: MAX_RATE_LIMIT_RETRIES,
});

function request<T>(
  endpoint: string,
  options: { method?: string; body?: unknown } = {},
): Promise<T> {
  return http.request<T>(endpoint, options);
}

function mapPlaylistItem(raw: Record<string, unknown>, position: number): PlaylistItem {
  const value = (raw.item || raw.track || {}) as Record<string, unknown>;
  const rawArtists = Array.isArray(value.artists) ? value.artists : [];
  const artists = rawArtists
    .filter((a): a is Record<string, unknown> => Boolean(a && typeof a === "object"))
    .map((a) => ({
      id: typeof a.id === "string" ? a.id : "",
      name: typeof a.name === "string" ? a.name : "",
    }))
    .filter((a) => Boolean(a.name));

  const album =
    value.album && typeof value.album === "object"
      ? (value.album as Record<string, unknown>)
      : null;
  const images = Array.isArray(album?.images) ? album.images : [];
  const firstImage = images[0] as Record<string, unknown> | undefined;
  const externalIds = (value.external_ids || {}) as Record<string, unknown>;
  const externalUrls = (value.external_urls || {}) as Record<string, unknown>;
  const addedBy = (raw.added_by || {}) as Record<string, unknown>;

  const albumUrls = (album?.external_urls || {}) as Record<string, unknown>;
  const albumId = typeof album?.id === "string" ? album.id : "";

  return {
    position,
    trackId: typeof value.id === "string" ? value.id : "",
    uri: typeof value.uri === "string" ? value.uri : "",
    type: typeof value.type === "string" ? value.type : "track",
    name: typeof value.name === "string" ? value.name : "Unavailable item",
    durationMs: Number(value.duration_ms) || 0,
    explicit: Boolean(value.explicit),
    discNumber: Number(value.disc_number) || 0,
    trackNumber: Number(value.track_number) || 0,
    artistIds: artists.map((a) => a.id).filter(Boolean),
    artists: artists.map((a) => a.name),
    albumId,
    albumName: typeof album?.name === "string" ? album.name : "",
    albumType: typeof album?.album_type === "string" ? album.album_type : "",
    albumImageUrl: typeof firstImage?.url === "string" ? firstImage.url : "",
    albumUrl:
      typeof albumUrls.spotify === "string" ? albumUrls.spotify : spotifyWebUrl("album", albumId),
    releaseDate: typeof album?.release_date === "string" ? album.release_date : "",
    releaseDatePrecision:
      typeof album?.release_date_precision === "string" ? album.release_date_precision : "",
    addedAt: typeof raw.added_at === "string" ? raw.added_at : "",
    addedBy: typeof addedBy.id === "string" ? addedBy.id : "",
    isrc: typeof externalIds.isrc === "string" ? externalIds.isrc : "",
    isPlayable: typeof value.is_playable === "boolean" ? value.is_playable : null,
    isLocal: Boolean(raw.is_local),
    spotifyUrl: typeof externalUrls.spotify === "string" ? externalUrls.spotify : "",
    availableMarketCount: Array.isArray(value.available_markets)
      ? value.available_markets.length
      : 0,
  };
}

export async function inspectLivePlaylist(playlistId: string): Promise<PlaylistDocument> {
  const id = encodeURIComponent(playlistId);
  const metadata = await request<{
    id: string;
    name: string;
    snapshot_id: string;
    owner?: { id?: string };
  }>(`/playlists/${id}?fields=id,name,snapshot_id,owner(id)`);

  const items: PlaylistItem[] = [];
  let next = `/playlists/${id}/items?limit=100&offset=0`;

  while (next) {
    const page = await request<{
      items?: Array<Record<string, unknown>>;
      next?: string | null;
    }>(next);
    for (const item of page.items || []) {
      items.push(mapPlaylistItem(item, items.length));
    }
    next = page.next || "";
  }

  return PlaylistDocumentSchema.parse({
    schemaVersion: 1,
    playlist: {
      id: metadata.id,
      name: metadata.name,
      ownerId: metadata.owner?.id || "",
      snapshotId: metadata.snapshot_id,
    },
    items,
  });
}

const TOP_RANGE_ALIASES: Record<string, { apiRange: string; label: string }> = {
  "top:4w": { apiRange: "short_term", label: "Top 50 (4 weeks)" },
  "top:short": { apiRange: "short_term", label: "Top 50 (4 weeks)" },
  "top:6m": { apiRange: "medium_term", label: "Top 50 (6 months)" },
  "top:medium": { apiRange: "medium_term", label: "Top 50 (6 months)" },
  "top:1y": { apiRange: "long_term", label: "Top 50 (1 year)" },
  "top:long": { apiRange: "long_term", label: "Top 50 (1 year)" },
};

export async function inspectSpotifyTarget(
  target: string,
  options: { limit?: number } = {},
): Promise<PlaylistDocument> {
  const normalized = target.trim();

  const topSpec = TOP_RANGE_ALIASES[normalized.toLowerCase()];
  if (topSpec) {
    const limit = Math.min(Math.max(options.limit ?? 50, 1), 50);
    const payload = await request<{ items?: Array<Record<string, unknown>> }>(
      `/me/top/tracks?time_range=${topSpec.apiRange}&limit=${limit}`,
    );
    const items = (payload.items || []).map((track, idx) => mapPlaylistItem({ track }, idx));
    return PlaylistDocumentSchema.parse({
      schemaVersion: 1,
      playlist: {
        id: `top:${topSpec.apiRange}`,
        name: topSpec.label,
        ownerId: "me",
        snapshotId: `top-${topSpec.apiRange}-${new Date().toISOString().slice(0, 10)}`,
      },
      items,
    });
  }

  if (normalized.toLowerCase() === "liked" || normalized.toLowerCase() === "saved") {
    const maxItems = Math.max(options.limit ?? 100, 1);
    const items: PlaylistItem[] = [];
    let next = `/me/tracks?limit=${Math.min(50, maxItems)}&offset=0`;
    while (next && items.length < maxItems) {
      const page = await request<{
        items?: Array<Record<string, unknown>>;
        next?: string | null;
      }>(next);
      for (const item of page.items || []) {
        if (items.length >= maxItems) break;
        items.push(mapPlaylistItem(item, items.length));
      }
      next = page.next || "";
    }
    return PlaylistDocumentSchema.parse({
      schemaVersion: 1,
      playlist: {
        id: "liked",
        name: "Liked Songs",
        ownerId: "me",
        snapshotId: `liked-${new Date().toISOString().slice(0, 10)}`,
      },
      items,
    });
  }

  const playlistId = normalized.startsWith("playlist:")
    ? normalized.slice("playlist:".length)
    : normalized;
  return inspectLivePlaylist(playlistId);
}

export async function reorderPlaylistItems(params: {
  playlistId: string;
  rangeStart: number;
  insertBefore: number;
  rangeLength: number;
  snapshotId: string;
}): Promise<string> {
  const payload = await request<{ snapshot_id?: string }>(
    `/playlists/${encodeURIComponent(params.playlistId)}/items`,
    {
      method: "PUT",
      body: {
        range_start: params.rangeStart,
        insert_before: params.insertBefore,
        range_length: params.rangeLength,
        snapshot_id: params.snapshotId,
      },
    },
  );
  if (!payload?.snapshot_id) {
    throw new Error("Spotify did not return an updated playlist snapshot.");
  }
  return payload.snapshot_id;
}

export interface UserPlaylistSummary {
  id: string;
  name: string;
  ownerId: string;
  totalTracks: number;
  isPublic: boolean;
  collaborative: boolean;
  url: string;
}

export async function listUserPlaylists(
  options: { limit?: number } = {},
): Promise<UserPlaylistSummary[]> {
  const maxItems = Math.min(Math.max(options.limit ?? 50, 1), 200);
  const playlists: UserPlaylistSummary[] = [];
  let next = `/me/playlists?limit=${Math.min(50, maxItems)}&offset=0`;

  while (next && playlists.length < maxItems) {
    const page = await request<{
      items?: Array<Record<string, unknown>>;
      next?: string | null;
    }>(next);
    for (const raw of page.items || []) {
      if (playlists.length >= maxItems) break;
      const id = typeof raw.id === "string" ? raw.id : "";
      if (!id) continue;
      const owner = (raw.owner || {}) as Record<string, unknown>;
      const tracks = (raw.tracks || raw.items || {}) as Record<string, unknown>;
      const urls = (raw.external_urls || {}) as Record<string, unknown>;
      playlists.push({
        id,
        name: typeof raw.name === "string" ? raw.name : "(Untitled)",
        ownerId: typeof owner.id === "string" ? owner.id : "",
        totalTracks: Number(tracks.total) || 0,
        isPublic: Boolean(raw.public),
        collaborative: Boolean(raw.collaborative),
        url: typeof urls.spotify === "string" ? urls.spotify : spotifyWebUrl("playlist", id),
      });
    }
    next = page.next || "";
  }

  return playlists;
}

export interface CreatedPlaylist {
  id: string;
  name: string;
  url: string;
  totalTracks: number;
}

export async function createPrivatePlaylist(params: {
  name: string;
  description?: string;
  uris: string[];
}): Promise<CreatedPlaylist> {
  const created = await request<{
    id?: string;
    name?: string;
    external_urls?: { spotify?: string };
  }>("/me/playlists", {
    method: "POST",
    body: {
      name: params.name,
      description: params.description || "",
      public: false,
    },
  });
  if (!created?.id) {
    throw new Error("Spotify did not return a created playlist ID.");
  }

  const playlistUrl = created.external_urls?.spotify || spotifyWebUrl("playlist", created.id);
  for (let offset = 0; offset < params.uris.length; offset += 100) {
    const batch = params.uris.slice(offset, offset + 100);
    try {
      await request(`/playlists/${encodeURIComponent(created.id)}/items`, {
        method: "POST",
        body: { uris: batch },
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(
        `Created playlist ${created.id} (${playlistUrl}), but failed adding tracks after ${offset}/${params.uris.length}: ${reason}`,
      );
    }
  }

  return {
    id: created.id,
    name: created.name || params.name,
    url: playlistUrl,
    totalTracks: params.uris.length,
  };
}

export async function addPlaylistTracks(params: {
  playlistId: string;
  uris: string[];
  position?: number;
}): Promise<string> {
  let snapshotId = "";
  let currentPosition = params.position;
  for (let offset = 0; offset < params.uris.length; offset += 100) {
    const batch = params.uris.slice(offset, offset + 100);
    const body: Record<string, unknown> = { uris: batch };
    if (currentPosition !== undefined) {
      body.position = currentPosition;
      currentPosition += batch.length;
    }
    try {
      const payload = await request<{ snapshot_id?: string }>(
        `/playlists/${encodeURIComponent(params.playlistId)}/items`,
        { method: "POST", body },
      );
      if (payload?.snapshot_id) snapshotId = payload.snapshot_id;
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(`Added ${offset}/${params.uris.length} tracks before failure: ${reason}`);
    }
  }
  return snapshotId;
}

export async function removePlaylistTracks(params: {
  playlistId: string;
  uris: string[];
  snapshotId?: string;
}): Promise<string> {
  let snapshotId = params.snapshotId || "";
  for (let offset = 0; offset < params.uris.length; offset += 100) {
    const batch = params.uris.slice(offset, offset + 100);
    const body: Record<string, unknown> = {
      items: batch.map((uri) => ({ uri })),
    };
    if (snapshotId) body.snapshot_id = snapshotId;
    try {
      const payload = await request<{ snapshot_id?: string }>(
        `/playlists/${encodeURIComponent(params.playlistId)}/items`,
        { method: "DELETE", body },
      );
      if (payload?.snapshot_id) snapshotId = payload.snapshot_id;
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(
        `Removed ${offset}/${params.uris.length} track URIs before failure: ${reason}`,
      );
    }
  }
  return snapshotId;
}

export async function getPlaylistDetails(playlistId: string): Promise<{
  id: string;
  name: string;
  description: string;
  isPublic: boolean;
  snapshotId: string;
}> {
  const raw = await request<{
    id?: string;
    name?: string;
    description?: string;
    public?: boolean;
    snapshot_id?: string;
  }>(`/playlists/${encodeURIComponent(playlistId)}?fields=id,name,description,public,snapshot_id`);
  return {
    id: raw?.id || playlistId,
    name: raw?.name || playlistId,
    description: raw?.description || "",
    isPublic: raw?.public === true,
    snapshotId: raw?.snapshot_id || "",
  };
}

export async function updatePlaylistDetails(params: {
  playlistId: string;
  name?: string;
  description?: string;
  isPublic?: boolean;
}): Promise<void> {
  const body: Record<string, unknown> = {};
  if (params.name !== undefined) body.name = params.name;
  if (params.description !== undefined) body.description = params.description;
  if (params.isPublic !== undefined) body.public = params.isPublic;
  await request<null>(`/playlists/${encodeURIComponent(params.playlistId)}`, {
    method: "PUT",
    body,
  });
}

export interface SpotifySearchResultItem {
  id: string;
  uri: string;
  type: "track" | "album" | "artist";
  name: string;
  artists?: string[];
  album?: string;
  releaseDate?: string;
  durationMs?: number;
  spotifyUrl: string;
}

export async function searchSpotifyCatalog(params: {
  query: string;
  type?: "track" | "album" | "artist";
  limit?: number;
}): Promise<SpotifySearchResultItem[]> {
  const type = params.type || "track";
  const limit = Math.max(1, Math.min(params.limit ?? 5, 25));
  const raw = await request<{
    tracks?: {
      items?: Array<{
        id?: string;
        uri?: string;
        name?: string;
        duration_ms?: number;
        artists?: Array<{ name?: string }>;
        album?: { name?: string; release_date?: string };
        external_urls?: { spotify?: string };
      }>;
    };
    albums?: {
      items?: Array<{
        id?: string;
        uri?: string;
        name?: string;
        release_date?: string;
        artists?: Array<{ name?: string }>;
        external_urls?: { spotify?: string };
      }>;
    };
    artists?: {
      items?: Array<{
        id?: string;
        uri?: string;
        name?: string;
        external_urls?: { spotify?: string };
      }>;
    };
  }>(
    `/search?type=${encodeURIComponent(type)}&limit=${limit}&q=${encodeURIComponent(params.query)}`,
  );

  if (type === "album") {
    return (raw?.albums?.items || [])
      .filter((a) => Boolean(a?.id))
      .map((a) => ({
        id: a.id || "",
        uri: a.uri || `spotify:album:${a.id}`,
        type: "album" as const,
        name: a.name || "",
        artists: (a.artists || []).map((ar) => ar.name || "").filter(Boolean),
        releaseDate: a.release_date || "",
        spotifyUrl: a.external_urls?.spotify || spotifyWebUrl("album", a.id || ""),
      }));
  }
  if (type === "artist") {
    return (raw?.artists?.items || [])
      .filter((a) => Boolean(a?.id))
      .map((a) => ({
        id: a.id || "",
        uri: a.uri || `spotify:artist:${a.id}`,
        type: "artist" as const,
        name: a.name || "",
        spotifyUrl:
          a.external_urls?.spotify ||
          `${(process.env.SPOTIFY_WEB_URL || "https://open.spotify.com").replace(/\/+$/, "")}/artist/${encodeURIComponent(a.id || "")}`,
      }));
  }
  return (raw?.tracks?.items || [])
    .filter((t) => Boolean(t?.id))
    .map((t) => ({
      id: t.id || "",
      uri: t.uri || `spotify:track:${t.id}`,
      type: "track" as const,
      name: t.name || "",
      artists: (t.artists || []).map((ar) => ar.name || "").filter(Boolean),
      album: t.album?.name || "",
      releaseDate: t.album?.release_date || "",
      durationMs: t.duration_ms ?? 0,
      spotifyUrl: t.external_urls?.spotify || spotifyWebUrl("track", t.id || ""),
    }));
}
