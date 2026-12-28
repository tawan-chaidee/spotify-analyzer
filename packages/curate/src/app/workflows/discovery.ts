import type { PlaylistDocument } from "../../schemas.ts";
import { login, readSession, type SessionSummary, summarizeSession } from "../../spotify/auth.ts";
import {
  listUserPlaylists,
  type SpotifySearchResultItem,
  searchSpotifyCatalog,
  type UserPlaylistSummary,
} from "../../spotify/client.ts";
import { defaultSnapshotPath, writeJsonFile } from "../../storage/snapshots.ts";
import { resolveTarget } from "./shared.ts";

export async function workflowAuthStatus(): Promise<SessionSummary> {
  return summarizeSession(await readSession());
}

export async function workflowAuthLogin(params: {
  clientId: string;
  port?: number;
  onAuthorizationUrl: (url: string) => void;
}): Promise<SessionSummary> {
  return login(params);
}

export async function workflowPlaylists(params: { limit?: number }): Promise<{
  playlists: UserPlaylistSummary[];
  virtualTargets: string[];
  nextActions: string[];
}> {
  const playlists = await listUserPlaylists({ limit: params.limit });
  const firstId = playlists[0]?.id || "<PLAYLIST_ID>";
  return {
    playlists,
    virtualTargets: ["top:4w", "top:6m", "top:1y", "liked"],
    nextActions: [
      `spotify-curate analyze ${firstId} --enrich`,
      `spotify-curate inspect ${firstId} --output ${defaultSnapshotPath(firstId)}`,
      "spotify-curate analyze top:6m --enrich",
    ],
  };
}

export async function workflowInspect(params: {
  target: string;
  sourcePath?: string;
  outputPath?: string;
  limit?: number;
}): Promise<{ playlist: PlaylistDocument; savedTo?: string; nextActions: string[] }> {
  const playlist = await resolveTarget(params.target, params.sourcePath, params.limit);
  const savedTo = params.outputPath ? await writeJsonFile(params.outputPath, playlist) : undefined;
  const sourceFlag = params.outputPath
    ? ` --source ${params.outputPath}`
    : params.sourcePath
      ? ` --source ${params.sourcePath}`
      : "";
  return {
    playlist,
    ...(savedTo ? { savedTo } : {}),
    nextActions: [
      `spotify-curate enrich ${playlist.playlist.id}${sourceFlag}`,
      `spotify-curate analyze ${playlist.playlist.id}${sourceFlag}`,
    ],
  };
}

export async function workflowSearch(params: {
  query: string;
  type?: "track" | "album" | "artist";
  limit?: number;
}): Promise<{
  query: string;
  type: "track" | "album" | "artist";
  results: SpotifySearchResultItem[];
  nextActions: string[];
}> {
  const type = params.type || "track";
  const results = await searchSpotifyCatalog({
    query: params.query,
    type,
    limit: params.limit,
  });
  const firstId = results[0]?.id || "<TRACK_ID>";
  return {
    query: params.query,
    type,
    results,
    nextActions:
      type === "track" ? [`spotify-curate add-tracks <PLAYLIST_ID> --tracks ${firstId}`] : [],
  };
}
