import { createSpotifyHttp, SpotifyApiError } from "@spotify-suite/core";
import type {
  Artist,
  ListeningType,
  TimeRange,
  Track,
} from "../../models/listening";
import type {
  PlaylistSummary,
  PlaylistTrack,
} from "../../models/playlist";
import {
  mapSpotifyArtist,
  mapSpotifyPlaylist,
  mapSpotifyPlaylistTrack,
  mapSpotifyTrack,
} from "./mappers";
import type {
  SpotifyArtistDto,
  SpotifyPlaylistDto,
  SpotifyPlaylistTracksResponse,
  SpotifyPlaylistsResponse,
  SpotifyTopItemsResponse,
  SpotifyTrackDto,
  SpotifyUserDto,
} from "./types";

export { SpotifyApiError };

export interface SpotifyClient {
  getTopTracks(range: TimeRange, limit: number): Promise<Track[]>;
  getTopArtists(range: TimeRange, limit: number): Promise<Artist[]>;
  getCurrentUserId(): Promise<string>;
  getPlaylists(): Promise<PlaylistSummary[]>;
  getPlaylistTracks(playlistId: string): Promise<PlaylistTrack[]>;
}

interface SpotifyClientDependencies {
  getAccessToken: (forceRefresh?: boolean) => Promise<string>;
  fetchImpl?: typeof fetch;
}

export function createSpotifyClient({
  getAccessToken,
  fetchImpl = fetch,
}: SpotifyClientDependencies): SpotifyClient {
  const http = createSpotifyHttp({
    getAccessToken,
    fetchImpl,
    maxRateLimitRetries: 0,
  });

  function request<T>(path: string): Promise<T> {
    return http.request<T>(path);
  }

  async function getTop(
    type: ListeningType,
    range: TimeRange,
    limit: number,
  ) {
    return request<SpotifyTopItemsResponse<SpotifyTrackDto | SpotifyArtistDto>>(
      `/me/top/${type}?time_range=${range}&limit=${limit}`,
    );
  }

  async function getAllPages<T>(
    path: string,
    selectItems: (page: unknown) => T[],
  ): Promise<T[]> {
    const items: T[] = [];
    let offset = 0;

    while (offset < 1_000) {
      const separator = path.includes("?") ? "&" : "?";
      const page = await request<unknown>(
        `${path}${separator}limit=50&offset=${offset}`,
      );
      const pageItems = selectItems(page);
      items.push(...pageItems);
      if (pageItems.length < 50) break;
      offset += pageItems.length;
    }

    return items;
  }

  async function getCurrentUserId(): Promise<string> {
    const user = await request<SpotifyUserDto>("/me");
    return user.id;
  }

  return {
    async getTopTracks(range, limit) {
      const response = await getTop("tracks", range, limit);
      return (response.items as SpotifyTrackDto[]).map(mapSpotifyTrack);
    },

    async getTopArtists(range, limit) {
      const response = await getTop("artists", range, limit);
      return (response.items as SpotifyArtistDto[]).map(mapSpotifyArtist);
    },

    getCurrentUserId,

    async getPlaylists() {
      const [currentUserId, playlists] = await Promise.all([
        getCurrentUserId(),
        getAllPages<SpotifyPlaylistDto>(
          "/me/playlists",
          (page) => (page as SpotifyPlaylistsResponse).items || [],
        ),
      ]);

      return playlists.map((playlist) =>
        mapSpotifyPlaylist(playlist, currentUserId),
      );
    },

    async getPlaylistTracks(playlistId) {
      const items = await getAllPages<SpotifyPlaylistTracksResponse["items"][number]>(
        `/playlists/${encodeURIComponent(playlistId)}/items`,
        (page) => (page as SpotifyPlaylistTracksResponse).items || [],
      );
      return items
        .map(mapSpotifyPlaylistTrack)
        .filter((track): track is PlaylistTrack => Boolean(track));
    },
  };
}
