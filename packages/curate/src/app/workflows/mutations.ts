import {
  addPlaylistTracks,
  createPrivatePlaylist,
  inspectLivePlaylist,
  removePlaylistTracks,
  updatePlaylistDetails,
} from "../../spotify/client.ts";
import { buildRestorePlan, createMovementPlan, describeMoves } from "../../spotify/reorder.ts";
import {
  loadPlaylistSnapshot,
  loadReorderPlan,
  writePlaylistBackup,
} from "../../storage/snapshots.ts";
import { CliError, EXIT_CODES } from "../errors.ts";
import { applyMovesWithRecovery, normalizeTrackUri, resolveTarget } from "./shared.ts";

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
  const { snapshotId, appliedMoves } = await applyMovesWithRecovery({
    label: "Reorder",
    movement,
    backupPath,
    fixCommand: `spotify-curate restore ${movement.playlistId} --backup ${backupPath} --yes`,
  });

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
  const { snapshotId, appliedMoves } = await applyMovesWithRecovery({
    label: "Restore",
    movement,
    backupPath: preRestoreBackup,
    fixCommand: `spotify-curate restore ${movement.playlistId} --backup ${params.backupPath} --yes`,
  });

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
