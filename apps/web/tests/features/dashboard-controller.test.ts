import { describe, expect, it, vi } from "vitest";
import type { SpotifyClient } from "../../src/api/spotify/client";
import { DashboardController } from "../../src/features/dashboard/dashboard.svelte";
import type { PlaylistSummary, PlaylistTrack } from "../../src/models/playlist";

function makePlaylist(id: string): PlaylistSummary {
  return {
    id,
    name: `Playlist ${id}`,
    description: "",
    ownerId: "user-1",
    ownerName: "Me",
    trackCount: 1,
    imageUrl: "",
    spotifyUrl: `https://open.spotify.com/playlist/${id}`,
    isOwned: true,
    isPublic: false,
    isCollaborative: false,
  };
}

function makeTrack(id: string): PlaylistTrack {
  return {
    id,
    title: `Track ${id}`,
    artistNames: ["Artist"],
    album: {
      id: `alb-${id}`,
      title: "Album",
      releaseDate: "2026-01-01",
      imageUrl: "",
      spotifyUrl: `https://open.spotify.com/album/alb-${id}`,
    },
    durationMs: 180_000,
    explicit: false,
    addedAt: "2026-01-01T00:00:00Z",
    spotifyUrl: `https://open.spotify.com/track/${id}`,
  };
}

describe("DashboardController", () => {
  it("keeps the latest playlist selection when fetches resolve out of order", async () => {
    const resolvers = new Map<string, (tracks: PlaylistTrack[]) => void>();
    const client = {
      getPlaylists: vi.fn(async () => [makePlaylist("a"), makePlaylist("b")]),
      getPlaylistTracks: vi.fn(
        (id: string) =>
          new Promise<PlaylistTrack[]>((resolve) => {
            resolvers.set(id, resolve);
          }),
      ),
    } as unknown as SpotifyClient;

    const controller = new DashboardController();
    // Set client via reset-safe test hook
    (controller as unknown as { client: SpotifyClient }).client = client;

    const loadA = controller.selectPlaylist("a");
    const loadB = controller.selectPlaylist("b");
    expect(controller.selectedPlaylistId).toBe("b");

    resolvers.get("b")?.([makeTrack("t-b")]);
    await loadB;
    resolvers.get("a")?.([makeTrack("t-a")]);
    await loadA;

    expect(controller.playlistTracks.b?.[0].id).toBe("t-b");
    expect(controller.playlistTracks.a).toBeUndefined();
    expect(controller.playlistTracksLoading).toBe(false);
  });

  it("ignores in-flight playlist results after reset()", async () => {
    let resolveTracks!: (tracks: PlaylistTrack[]) => void;
    const client = {
      getPlaylistTracks: vi.fn(
        () =>
          new Promise<PlaylistTrack[]>((resolve) => {
            resolveTracks = resolve;
          }),
      ),
    } as unknown as SpotifyClient;

    const controller = new DashboardController();
    (controller as unknown as { client: SpotifyClient }).client = client;

    const pending = controller.loadPlaylistTracks("a");
    controller.reset();
    resolveTracks([makeTrack("t-stale")]);
    await pending;

    expect(controller.playlistTracks).toEqual({});
    expect(controller.playlistTracksLoading).toBe(false);
  });
});
