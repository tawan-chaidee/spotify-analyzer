import {
  SpotifyApiError,
  type SpotifyClient,
} from "../../api/spotify/client";
import type { DashboardSelection } from "../../models/dashboard";
import {
  type ListeningData,
  type RankingType,
  type TimeRange,
} from "../../models/listening";
import type {
  DashboardView,
  PlaylistFilter,
  PlaylistSort,
  PlaylistSummary,
  PlaylistTrack,
} from "../../models/playlist";
import { createDashboardModel } from "../../services/dashboard";
import { loadAllRankings } from "../../services/rankings";
import { CONTENT } from "../../services/content";
import { toUserErrorMessage } from "../../services/errors";

const EMPTY_DATA: ListeningData = {
  tracks: {
    short_term: [],
    medium_term: [],
    long_term: [],
  },
  artists: {
    short_term: [],
    medium_term: [],
    long_term: [],
  },
};

export class DashboardController {
  data = $state.raw<ListeningData>(EMPTY_DATA);
  selection = $state<DashboardSelection>({
    type: "tracks",
    range: "medium_term",
  });
  loading = $state(false);
  error = $state<string | null>(null);
  view = $state<DashboardView>("listening");
  playlists = $state.raw<PlaylistSummary[]>([]);
  selectedPlaylistId = $state<string | null>(null);
  playlistTracks = $state.raw<Record<string, PlaylistTrack[]>>({});
  playlistsLoading = $state(false);
  playlistTracksLoading = $state(false);
  playlistsError = $state("");
  playlistTracksError = $state("");
  private playlistsRequestId = 0;
  private playlistTracksRequestId = 0;
  playlistsNeedPermission = $state(false);
  playlistQuery = $state("");
  playlistFilter = $state<PlaylistFilter>("all");
  playlistSort = $state<PlaylistSort>("spotify");
  private client: SpotifyClient | null = null;
  private playlistsLoaded = false;

  model = $derived(createDashboardModel(this.data, this.selection));

  setType(type: RankingType): void {
    this.selection = { ...this.selection, type };
  }

  setRange(range: TimeRange): void {
    this.selection = { ...this.selection, range };
  }

  setView(view: DashboardView): void {
    this.view = view;
    if (view === "playlists" && !this.playlistsLoaded) {
      void this.loadPlaylists();
    }
  }

  setPlaylistQuery(query: string): void {
    this.playlistQuery = query;
  }

  setPlaylistFilter(filter: PlaylistFilter): void {
    this.playlistFilter = filter;
  }

  setPlaylistSort(sort: PlaylistSort): void {
    this.playlistSort = sort;
  }

  async loadPlaylists(): Promise<void> {
    if (!this.client || this.playlistsLoading) return;

    const requestId = ++this.playlistsRequestId;
    this.playlistsLoading = true;
    this.playlistsError = "";
    this.playlistsNeedPermission = false;
    try {
      const playlists = await this.client.getPlaylists();
      if (requestId !== this.playlistsRequestId) return;
      this.playlists = playlists;
      this.playlistsLoaded = true;
      this.playlistsNeedPermission = false;
      this.playlistTracksError = "";
      if (
        this.playlists.length > 0 &&
        !this.playlists.some(
          (playlist) => playlist.id === this.selectedPlaylistId,
        )
      ) {
        const firstId = this.playlists[0].id;
        this.selectedPlaylistId = firstId;
        void this.loadPlaylistTracks(firstId);
      }
    } catch (error) {
      if (requestId === this.playlistsRequestId) {
        this.handlePlaylistError(error, CONTENT.playlists.error);
      }
    } finally {
      if (requestId === this.playlistsRequestId) {
        this.playlistsLoading = false;
      }
    }
  }

  async selectPlaylist(playlistId: string): Promise<void> {
    this.selectedPlaylistId = playlistId;
    this.playlistTracksError = "";
    const playlist = this.playlists.find((item) => item.id === playlistId);
    if (playlist && !playlist.isOwned && !playlist.isCollaborative) {
      this.playlistsNeedPermission = false;
      this.playlistTracksError =
        CONTENT.playlists.followedTracksUnavailable;
      return;
    }
    if (!this.playlistTracks[playlistId]) {
      await this.loadPlaylistTracks(playlistId);
    }
  }

  async loadPlaylistTracks(playlistId: string): Promise<void> {
    if (!this.client) return;

    const requestId = ++this.playlistTracksRequestId;
    this.playlistTracksLoading = true;
    this.playlistTracksError = "";
    try {
      const tracks = await this.client.getPlaylistTracks(playlistId);
      if (requestId !== this.playlistTracksRequestId) return;
      this.playlistTracks = {
        ...this.playlistTracks,
        [playlistId]: tracks,
      };
      this.playlistsNeedPermission = false;
      this.playlistTracksError = "";
    } catch (error) {
      if (
        requestId === this.playlistTracksRequestId &&
        this.selectedPlaylistId === playlistId
      ) {
        this.handlePlaylistError(
          error,
          CONTENT.playlists.tracksError,
          true,
        );
      }
    } finally {
      if (requestId === this.playlistTracksRequestId) {
        this.playlistTracksLoading = false;
      }
    }
  }

  private handlePlaylistError(
    error: unknown,
    fallback: string,
    tracks = false,
  ): void {
    const forbidden =
      error instanceof SpotifyApiError && error.status === 403;
    const message = toUserErrorMessage(error, fallback);
    this.playlistsNeedPermission = forbidden;
    if (tracks) {
      this.playlistTracksError = forbidden
        ? CONTENT.playlists.permission
        : message;
    } else {
      this.playlistsError = forbidden
        ? CONTENT.playlists.permission
        : message;
    }
  }

  setSharedData(data: ListeningData): void {
    this.data = data;
    this.error = null;
    this.view = "listening";
  }

  reset(): void {
    this.playlistsRequestId += 1;
    this.playlistTracksRequestId += 1;
    this.data = EMPTY_DATA;
    this.loading = false;
    this.error = null;
    this.view = "listening";
    this.playlists = [];
    this.selectedPlaylistId = null;
    this.playlistTracks = {};
    this.playlistsLoading = false;
    this.playlistTracksLoading = false;
    this.playlistsError = "";
    this.playlistTracksError = "";
    this.playlistsNeedPermission = false;
    this.playlistQuery = "";
    this.playlistFilter = "all";
    this.playlistSort = "spotify";
    this.playlistsLoaded = false;
    this.client = null;
  }

  async load(
    client: SpotifyClient,
    forbiddenMessage: string,
  ): Promise<boolean> {
    this.loading = true;
    this.error = null;
    this.client = client;
    try {
      this.data = await loadAllRankings(client);
      this.playlists = [];
      this.selectedPlaylistId = null;
      this.playlistTracks = {};
      this.playlistsLoaded = false;
      return true;
    } catch (error) {
      this.error =
        error instanceof SpotifyApiError && error.status === 403
          ? forbiddenMessage
          : toUserErrorMessage(error, "Unable to load rankings.");
      return false;
    } finally {
      this.loading = false;
    }
  }
}
