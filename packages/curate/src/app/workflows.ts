import { compilePlaylistAnalysis } from "../analyzer/compile.ts";
import { resolveCollectors } from "../collectors/registry.ts";
import type { AlbumEntity, ArtistEntity } from "../collectors/types.ts";
import {
  type Collector,
  type CollectorRunSummary,
  type CollectorTask,
  runCollectorsParallelByHost,
} from "../harness/collector.ts";
import {
  type AnalysisPack,
  type PlaylistDocument,
  type TrackPatch,
  TrackPatchSchema,
} from "../schemas.ts";
import { login, readSession, type SessionSummary, summarizeSession } from "../spotify/auth.ts";
import {
  addPlaylistTracks,
  createPrivatePlaylist,
  inspectLivePlaylist,
  inspectSpotifyTarget,
  listUserPlaylists,
  removePlaylistTracks,
  reorderPlaylistItems,
  type UserPlaylistSummary,
  updatePlaylistDetails,
} from "../spotify/client.ts";
import { buildRestorePlan, createMovementPlan, describeMoves } from "../spotify/reorder.ts";
import type { CacheScope } from "../storage/paths.ts";
import { createMusicRepository, type MusicRepository } from "../storage/repository.ts";
import {
  loadPlaylistSnapshot,
  loadReorderPlan,
  writeJsonFile,
  writePlaylistBackup,
} from "../storage/snapshots.ts";
import { CliError, EXIT_CODES } from "./errors.ts";

export async function resolveTarget(
  target: string,
  sourcePath?: string,
  limit?: number,
): Promise<PlaylistDocument> {
  if (sourcePath) return loadPlaylistSnapshot(sourcePath);
  if (!target || target === "demo") {
    throw new CliError({
      code: "MISSING_SOURCE",
      message: "Provide a Spotify target (playlist ID, top:4w|6m|1y, liked) or `--source FILE`.",
      exitCode: EXIT_CODES.VALIDATION,
    });
  }
  return inspectSpotifyTarget(target, { limit });
}

export async function workflowAuthStatus(): Promise<SessionSummary> {
  return summarizeSession(await readSession());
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
      `spotify-curate inspect ${firstId} --output .spotify-reorder/snapshots/${firstId}.json`,
      "spotify-curate inspect top:6m --output .spotify-reorder/snapshots/top-6m.json",
    ],
  };
}

export async function workflowAuthLogin(params: {
  clientId: string;
  port?: number;
  onAuthorizationUrl: (url: string) => void;
}): Promise<SessionSummary> {
  return login(params);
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

function extractAlbumEntities(playlist: PlaylistDocument): AlbumEntity[] {
  const map = new Map<string, AlbumEntity>();
  for (const item of playlist.items) {
    if (!item.albumId || map.has(item.albumId)) continue;
    map.set(item.albumId, {
      id: item.albumId,
      name: item.albumName,
      artist: item.artists[0] || "",
      type: item.albumType,
      releaseDate: item.releaseDate,
    });
  }
  return [...map.values()];
}

function extractArtistEntities(playlist: PlaylistDocument): ArtistEntity[] {
  const map = new Map<string, ArtistEntity>();
  for (const item of playlist.items) {
    const count = Math.max(item.artists.length, item.artistIds.length);
    for (let i = 0; i < count; i += 1) {
      const id = item.artistIds[i];
      const name = item.artists[i];
      if (!id || !name) continue;
      const existing = map.get(id) || { id, name, trackCount: 0 };
      existing.trackCount += 1;
      map.set(id, existing);
    }
  }
  return [...map.values()].sort(
    (a, b) => b.trackCount - a.trackCount || a.name.localeCompare(b.name),
  );
}

export async function workflowEnrich(params: {
  target: string;
  sourcePath?: string;
  sourcesSpec?: string;
  limit?: number;
  budget?: number;
  refresh?: boolean;
  repo?: MusicRepository;
  onProgress?: (msg: string) => void;
}): Promise<{
  playlistId: string;
  totalRequests: number;
  runs: CollectorRunSummary<CacheScope>[];
  nextActions: string[];
}> {
  const repo = params.repo ?? createMusicRepository();
  const playlist = await resolveTarget(params.target, params.sourcePath);
  const collectors = resolveCollectors(params.sourcesSpec || "all");
  const limit = params.limit && params.limit > 0 ? params.limit : Infinity;
  const budget = params.budget !== undefined && params.budget >= 0 ? params.budget : Infinity;

  const tracks = playlist.items.filter((i) => Boolean(i.trackId)).slice(0, limit);
  const albums = extractAlbumEntities(playlist).slice(0, limit);
  const artists = extractArtistEntities(playlist).slice(0, limit);

  const tasks: Array<CollectorTask<unknown, unknown, CacheScope>> = collectors.map((collector) => {
    const entities =
      collector.scope === "tracks" ? tracks : collector.scope === "albums" ? albums : artists;
    return {
      collector: collector as Collector<unknown, unknown, CacheScope>,
      entities,
      store: repo.scope(collector.scope),
    };
  });

  const { runs, totalRequests } = await runCollectorsParallelByHost({
    tasks,
    budget,
    refresh: Boolean(params.refresh),
    onProgress: params.onProgress,
  });

  const sourceFlag = params.sourcePath ? ` --source ${params.sourcePath}` : "";
  return {
    playlistId: playlist.playlist.id,
    totalRequests,
    runs,
    nextActions: [`spotify-curate analyze ${playlist.playlist.id}${sourceFlag}`],
  };
}

export async function workflowCacheClear(params: {
  scope?: CacheScope | "all";
  repo?: MusicRepository;
}): Promise<{ clearedFiles: number; scopes: CacheScope[] }> {
  const repo = params.repo ?? createMusicRepository();
  return repo.clear(params.scope || "all");
}

export async function workflowAnalyze(params: {
  target: string;
  sourcePath?: string;
  outputPath?: string;
  repo?: MusicRepository;
}): Promise<{
  analysis: AnalysisPack;
  savedTo?: string;
  nextActions: string[];
}> {
  const repo = params.repo ?? createMusicRepository();
  const playlist = await resolveTarget(params.target, params.sourcePath);
  const trackIds = playlist.items.map((i) => i.trackId).filter(Boolean);
  const albumIds = playlist.items.map((i) => i.albumId).filter(Boolean);
  const artistIds = playlist.items.flatMap((i) => i.artistIds).filter(Boolean);

  const [cachedTracks, cachedAlbums, cachedArtists, patches] = await Promise.all([
    repo.scope("tracks").getMany(trackIds),
    repo.scope("albums").getMany(albumIds),
    repo.scope("artists").getMany(artistIds),
    repo.patches.getAll(),
  ]);

  const analysis = compilePlaylistAnalysis(playlist, {
    cachedTracks,
    cachedAlbums,
    cachedArtists,
    patches,
  });

  const savedTo = params.outputPath ? await writeJsonFile(params.outputPath, analysis) : undefined;

  const nextActions: string[] = [];
  if (analysis.manifest.unresolvedConflicts > 0) {
    nextActions.push("spotify-curate patch <TRACK_ID> --tags <tag1,tag2> --reason <text>");
  }
  nextActions.push(
    "spotify-curate create-playlist --name <NAME> --source <SNAPSHOT> --order <PLAN>",
    `spotify-curate reorder ${playlist.playlist.id} --order <PLAN> --view final`,
  );

  return { analysis, ...(savedTo ? { savedTo } : {}), nextActions };
}

export async function workflowPatch(params: {
  trackId: string;
  tags?: string[];
  year?: number;
  summary?: string;
  reason?: string;
  source?: "user" | "llm";
  repo?: MusicRepository;
}): Promise<{ patch: TrackPatch }> {
  if (!params.trackId) {
    throw new CliError({
      code: "MISSING_TRACK_ID",
      message: "Provide a Spotify track ID to patch.",
      exitCode: EXIT_CODES.VALIDATION,
    });
  }
  const repo = params.repo ?? createMusicRepository();
  const existing = await repo.patches.get(params.trackId);
  const merged = TrackPatchSchema.parse({
    ...existing,
    trackId: params.trackId,
    ...(params.tags?.length ? { tags: params.tags } : {}),
    ...(params.year ? { year: params.year } : {}),
    ...(params.summary ? { summary: params.summary } : {}),
    source: params.source || "user",
    reason: params.reason || existing?.reason || "",
    updatedAt: new Date().toISOString(),
  });
  await repo.patches.save(params.trackId, merged);
  return { patch: merged };
}

export async function workflowCreatePlaylist(params: {
  name: string;
  description?: string;
  sourcePath: string;
  orderPath: string;
  yes: boolean;
}) {
  const playlist = await loadPlaylistSnapshot(params.sourcePath);
  const plan = await loadReorderPlan(params.orderPath);
  const movement = createMovementPlan(playlist, plan);
  const byPos = new Map(playlist.items.map((i) => [i.position, i]));
  const ordered = movement.desiredOrder.map((pos) => byPos.get(pos));
  const uris = ordered.map((item) => item?.uri || "").filter(Boolean);

  if (uris.length !== ordered.length) {
    throw new CliError({
      code: "MISSING_TRACK_URIS",
      message: "Source snapshot is missing track URIs required to create a playlist.",
      exitCode: EXIT_CODES.VALIDATION,
    });
  }

  if (!params.yes) {
    return {
      dryRun: true as const,
      name: params.name,
      totalTracks: uris.length,
      nextActions: [
        `spotify-curate create-playlist --name "${params.name}" --source ${params.sourcePath} --order ${params.orderPath} --yes`,
      ],
    };
  }

  const created = await createPrivatePlaylist({
    name: params.name,
    description: params.description,
    uris,
  });

  return { dryRun: false as const, ...created, nextActions: [] };
}

export async function workflowReorder(params: {
  playlistId: string;
  sourcePath?: string;
  orderPath: string;
  view?: "moves" | "final";
  yes: boolean;
}) {
  const playlist = await resolveTarget(params.playlistId, params.sourcePath);
  const plan = await loadReorderPlan(params.orderPath);
  const movement = createMovementPlan(playlist, plan);
  const byPos = new Map(playlist.items.map((i) => [i.position, i]));
  const finalItems = movement.desiredOrder.map((pos, index) => {
    const item = byPos.get(pos);
    return {
      finalPosition: index,
      originalPosition: pos,
      trackId: item?.trackId || "",
      name: item?.name || "Unavailable item",
      artists: item?.artists || [],
    };
  });

  if (!params.yes) {
    return {
      dryRun: true as const,
      playlist: playlist.playlist,
      moveCount: movement.moves.length,
      moves: describeMoves(playlist, movement),
      finalOrder: finalItems,
      view: params.view || "moves",
      nextActions: params.sourcePath
        ? []
        : [`spotify-curate reorder ${playlist.playlist.id} --order ${params.orderPath} --yes`],
    };
  }

  if (params.sourcePath) {
    throw new CliError({
      code: "FIXTURE_MUTATION_FORBIDDEN",
      message: "Refusing `--yes` when `--source` is provided. Mutate live playlists only.",
      exitCode: EXIT_CODES.VALIDATION,
    });
  }

  if (playlist.playlist.id.startsWith("top:") || playlist.playlist.id === "liked") {
    throw new CliError({
      code: "READONLY_TARGET",
      message: `Cannot reorder read-only Spotify target "${playlist.playlist.id}". Use create-playlist instead.`,
      exitCode: EXIT_CODES.VALIDATION,
    });
  }

  const backupPath = await writePlaylistBackup(playlist);
  let snapshotId = movement.snapshotId;
  let appliedMoves = 0;

  try {
    for (const move of movement.moves) {
      snapshotId = await reorderPlaylistItems({
        playlistId: movement.playlistId,
        rangeStart: move.rangeStart,
        insertBefore: move.insertBefore,
        rangeLength: move.rangeLength,
        snapshotId,
      });
      appliedMoves += 1;
    }
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new CliError({
      code: "PARTIAL_MUTATION",
      message: `Reorder interrupted after ${appliedMoves}/${movement.moves.length} moves: ${reason}`,
      exitCode: EXIT_CODES.UPSTREAM,
      fixCommand: `spotify-curate restore ${movement.playlistId} --backup ${backupPath} --yes`,
      details: {
        appliedMoves,
        totalMoves: movement.moves.length,
        backupPath,
        lastSnapshotId: snapshotId,
      },
    });
  }

  const verifiedLive = await inspectLivePlaylist(movement.playlistId);
  const expectedTrackIds = finalItems.map((i) => i.trackId);
  const actualTrackIds = verifiedLive.items.map((i) => i.trackId);
  const verified =
    expectedTrackIds.length === actualTrackIds.length &&
    expectedTrackIds.every((id, idx) => id === actualTrackIds[idx]);

  return {
    dryRun: false as const,
    playlistId: movement.playlistId,
    previousSnapshotId: movement.snapshotId,
    snapshotId,
    appliedMoves,
    verified,
    backupPath,
    nextActions: verified
      ? []
      : [`spotify-curate restore ${movement.playlistId} --backup ${backupPath}`],
  };
}

export async function workflowRestore(params: {
  playlistId: string;
  sourcePath?: string;
  backupPath: string;
  yes: boolean;
}) {
  const livePlaylist = await resolveTarget(params.playlistId, params.sourcePath);
  const backupPlaylist = await loadPlaylistSnapshot(params.backupPath);
  const restorePlan = buildRestorePlan(livePlaylist, backupPlaylist);
  const movement = createMovementPlan(livePlaylist, restorePlan);

  if (!params.yes) {
    return {
      dryRun: true as const,
      playlist: livePlaylist.playlist,
      moveCount: movement.moves.length,
      moves: describeMoves(livePlaylist, movement),
      nextActions: params.sourcePath
        ? []
        : [
            `spotify-curate restore ${livePlaylist.playlist.id} --backup ${params.backupPath} --yes`,
          ],
    };
  }

  if (params.sourcePath) {
    throw new CliError({
      code: "FIXTURE_MUTATION_FORBIDDEN",
      message: "Refusing `--yes` when `--source` is provided.",
      exitCode: EXIT_CODES.VALIDATION,
    });
  }

  const preRestoreBackup = await writePlaylistBackup(livePlaylist);
  let snapshotId = movement.snapshotId;
  let appliedMoves = 0;

  try {
    for (const move of movement.moves) {
      snapshotId = await reorderPlaylistItems({
        playlistId: movement.playlistId,
        rangeStart: move.rangeStart,
        insertBefore: move.insertBefore,
        rangeLength: move.rangeLength,
        snapshotId,
      });
      appliedMoves += 1;
    }
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new CliError({
      code: "PARTIAL_MUTATION",
      message: `Restore interrupted after ${appliedMoves}/${movement.moves.length} moves: ${reason}`,
      exitCode: EXIT_CODES.UPSTREAM,
      fixCommand: `spotify-curate restore ${movement.playlistId} --backup ${params.backupPath} --yes`,
      details: { appliedMoves, totalMoves: movement.moves.length, preRestoreBackup },
    });
  }

  return {
    dryRun: false as const,
    playlistId: movement.playlistId,
    previousSnapshotId: movement.snapshotId,
    snapshotId,
    appliedMoves,
    backupPath: preRestoreBackup,
    nextActions: [],
  };
}

function normalizeTrackUri(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("spotify:track:") || trimmed.startsWith("spotify:episode:")) {
    return trimmed;
  }
  const urlMatch = trimmed.match(/open\.spotify\.com\/track\/([A-Za-z0-9]+)/);
  if (urlMatch) return `spotify:track:${urlMatch[1]}`;
  return `spotify:track:${trimmed}`;
}

export async function workflowAddTracks(params: {
  playlistId: string;
  tracks: string[];
  position?: number;
  sourcePath?: string;
  yes?: boolean;
}) {
  const uris = params.tracks.map(normalizeTrackUri).filter(Boolean);
  if (uris.length === 0) {
    throw new CliError({
      code: "MISSING_TRACKS",
      message: "Provide at least one track ID or URI via `--tracks`.",
      exitCode: EXIT_CODES.VALIDATION,
    });
  }
  const playlist = params.sourcePath
    ? await loadPlaylistSnapshot(params.sourcePath)
    : await inspectLivePlaylist(params.playlistId);

  if (!params.yes) {
    const posFlag = params.position !== undefined ? ` --position ${params.position}` : "";
    return {
      dryRun: true as const,
      playlistId: playlist.playlist.id,
      playlistName: playlist.playlist.name,
      currentTrackCount: playlist.items.length,
      urisToAdd: uris,
      position: params.position ?? null,
      nextActions: [
        `spotify-curate add-tracks ${playlist.playlist.id} --tracks "${uris.join(",")}"${posFlag} --yes`,
      ],
    };
  }

  const livePlaylist = await inspectLivePlaylist(params.playlistId);
  const backupPath = await writePlaylistBackup(livePlaylist);
  const snapshotId = await addPlaylistTracks({
    playlistId: livePlaylist.playlist.id,
    uris,
    position: params.position,
  });

  return {
    dryRun: false as const,
    playlistId: livePlaylist.playlist.id,
    playlistName: livePlaylist.playlist.name,
    addedCount: uris.length,
    urisAdded: uris,
    snapshotId,
    backupPath,
    undoCommand: `spotify-curate remove-tracks ${livePlaylist.playlist.id} --tracks "${uris.join(",")}" --yes`,
    nextActions: [],
  };
}

export async function workflowRemoveTracks(params: {
  playlistId: string;
  tracks: string[];
  sourcePath?: string;
  yes?: boolean;
}) {
  const requestedUris = [...new Set(params.tracks.map(normalizeTrackUri).filter(Boolean))];
  if (requestedUris.length === 0) {
    throw new CliError({
      code: "MISSING_TRACKS",
      message: "Provide at least one track ID or URI via `--tracks`.",
      exitCode: EXIT_CODES.VALIDATION,
    });
  }

  const playlist =
    params.sourcePath && !params.yes
      ? await loadPlaylistSnapshot(params.sourcePath)
      : await inspectLivePlaylist(params.playlistId);

  const requestedSet = new Set(requestedUris);
  const matched = playlist.items
    .filter(
      (item) => requestedSet.has(item.uri) || requestedSet.has(`spotify:track:${item.trackId}`),
    )
    .map((item) => ({
      position: item.position,
      trackId: item.trackId,
      uri: item.uri,
      name: item.name,
      artists: item.artists,
    }));

  if (matched.length === 0) {
    throw new CliError({
      code: "TRACK_NOT_FOUND",
      message: `None of the requested tracks (${requestedUris.join(", ")}) were found in playlist ${playlist.playlist.id}.`,
      exitCode: EXIT_CODES.NOT_FOUND,
    });
  }

  const urisToRemove = [...new Set(matched.map((m) => m.uri))];

  if (!params.yes) {
    return {
      dryRun: true as const,
      playlistId: playlist.playlist.id,
      playlistName: playlist.playlist.name,
      snapshotId: playlist.playlist.snapshotId,
      tracksToRemove: matched,
      removeCount: matched.length,
      nextActions: [
        `spotify-curate remove-tracks ${playlist.playlist.id} --tracks "${urisToRemove.join(",")}" --yes`,
      ],
    };
  }

  const backupPath = await writePlaylistBackup(playlist);
  const snapshotId = await removePlaylistTracks({
    playlistId: playlist.playlist.id,
    uris: urisToRemove,
    snapshotId: playlist.playlist.snapshotId,
  });

  return {
    dryRun: false as const,
    playlistId: playlist.playlist.id,
    playlistName: playlist.playlist.name,
    removedTracks: matched,
    removedCount: matched.length,
    snapshotId,
    backupPath,
    undoCommand: `spotify-curate add-tracks ${playlist.playlist.id} --tracks "${urisToRemove.join(",")}" --yes`,
    nextActions: [],
  };
}

export async function workflowEditPlaylist(params: {
  playlistId: string;
  name?: string;
  description?: string;
  isPublic?: boolean;
  yes?: boolean;
}) {
  if (
    params.name === undefined &&
    params.description === undefined &&
    params.isPublic === undefined
  ) {
    throw new CliError({
      code: "NO_CHANGES",
      message: "Provide at least one of `--name`, `--description`, or `--public`.",
      exitCode: EXIT_CODES.VALIDATION,
    });
  }

  const livePlaylist = await inspectLivePlaylist(params.playlistId);
  const changes = {
    ...(params.name !== undefined
      ? { name: { from: livePlaylist.playlist.name, to: params.name } }
      : {}),
    ...(params.description !== undefined ? { description: { to: params.description } } : {}),
    ...(params.isPublic !== undefined ? { isPublic: { to: params.isPublic } } : {}),
  };

  if (!params.yes) {
    const flags = [
      params.name !== undefined ? `--name ${JSON.stringify(params.name)}` : "",
      params.description !== undefined ? `--description ${JSON.stringify(params.description)}` : "",
      params.isPublic !== undefined ? `--public ${String(params.isPublic)}` : "",
    ]
      .filter(Boolean)
      .join(" ");
    return {
      dryRun: true as const,
      playlistId: livePlaylist.playlist.id,
      playlistName: livePlaylist.playlist.name,
      changes,
      nextActions: [`spotify-curate edit-playlist ${livePlaylist.playlist.id} ${flags} --yes`],
    };
  }

  await updatePlaylistDetails({
    playlistId: livePlaylist.playlist.id,
    name: params.name,
    description: params.description,
    isPublic: params.isPublic,
  });

  return {
    dryRun: false as const,
    playlistId: livePlaylist.playlist.id,
    changes,
    nextActions: [],
  };
}
