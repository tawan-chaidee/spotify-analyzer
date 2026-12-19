import {
  addPlaylistTracks,
  createPrivatePlaylist,
  getPlaylistDetails,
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
import {
  applyMovesWithRecovery,
  assertMutableLiveTarget,
  normalizeTrackUri,
  resolveTarget,
  shellQuote,
} from "./shared.ts";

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
        `spotify-curate create-playlist --name ${shellQuote(params.name)} --source ${shellQuote(params.sourcePath)} --order ${shellQuote(params.orderPath)} --yes`,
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
      trackKey: item?.trackId || item?.uri || item?.name || "",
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
        : [
            `spotify-curate reorder ${shellQuote(playlist.playlist.id)} --order ${shellQuote(params.orderPath)} --yes`,
          ],
    };
  }

  assertMutableLiveTarget({
    playlistId: playlist.playlist.id,
    sourcePath: params.sourcePath,
    yes: params.yes,
    action: "reorder",
  });

  const backupPath = await writePlaylistBackup(playlist);
  const { snapshotId, appliedMoves } = await applyMovesWithRecovery({
    label: "Reorder",
    movement,
    backupPath,
    fixCommand: `spotify-curate restore ${shellQuote(movement.playlistId)} --backup ${shellQuote(backupPath)} --yes`,
  });

  const verifiedLive = await inspectLivePlaylist(movement.playlistId);
  const expectedKeys = finalItems.map((i) => i.trackKey);
  const actualKeys = verifiedLive.items.map((i) => i.trackId || i.uri || i.name);
  const verified =
    expectedKeys.length === actualKeys.length &&
    expectedKeys.every((key, idx) => key === actualKeys[idx]);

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
      : [
          `spotify-curate restore ${shellQuote(movement.playlistId)} --backup ${shellQuote(backupPath)}`,
        ],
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
            `spotify-curate restore ${shellQuote(livePlaylist.playlist.id)} --backup ${shellQuote(params.backupPath)} --yes`,
          ],
    };
  }

  assertMutableLiveTarget({
    playlistId: livePlaylist.playlist.id,
    sourcePath: params.sourcePath,
    yes: params.yes,
    action: "restore",
  });

  const preRestoreBackup = await writePlaylistBackup(livePlaylist);
  const { snapshotId, appliedMoves } = await applyMovesWithRecovery({
    label: "Restore",
    movement,
    backupPath: preRestoreBackup,
    fixCommand: `spotify-curate restore ${shellQuote(movement.playlistId)} --backup ${shellQuote(params.backupPath)} --yes`,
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
  assertMutableLiveTarget({
    playlistId: params.playlistId,
    sourcePath: params.sourcePath,
    yes: params.yes,
    action: "add tracks to",
  });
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
        `spotify-curate add-tracks ${shellQuote(playlist.playlist.id)} --tracks ${shellQuote(uris.join(","))} ${posFlag} --yes`.replace(
          "  --yes",
          " --yes",
        ),
      ],
    };
  }

  const backupPath = await writePlaylistBackup(playlist);
  let snapshotId: string;
  try {
    snapshotId = await addPlaylistTracks({
      playlistId: playlist.playlist.id,
      uris,
      position: params.position,
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new CliError({
      code: "PARTIAL_MUTATION",
      message: `Add tracks failed: ${reason}`,
      exitCode: EXIT_CODES.UPSTREAM,
      fixCommand: `spotify-curate restore ${shellQuote(playlist.playlist.id)} --backup ${shellQuote(backupPath)} --yes`,
      details: { backupPath },
    });
  }

  return {
    dryRun: false as const,
    playlistId: playlist.playlist.id,
    playlistName: playlist.playlist.name,
    addedCount: uris.length,
    urisAdded: uris,
    snapshotId,
    backupPath,
    undoCommand: `spotify-curate remove-tracks ${shellQuote(playlist.playlist.id)} --tracks ${shellQuote(uris.join(","))} --yes`,
    nextActions: [],
  };
}

export async function workflowRemoveTracks(params: {
  playlistId: string;
  tracks: string[];
  sourcePath?: string;
  yes?: boolean;
}) {
  assertMutableLiveTarget({
    playlistId: params.playlistId,
    sourcePath: params.sourcePath,
    yes: params.yes,
    action: "remove tracks from",
  });
  const requestedUris = [...new Set(params.tracks.map(normalizeTrackUri).filter(Boolean))];
  if (requestedUris.length === 0) {
    throw new CliError({
      code: "MISSING_TRACKS",
      message: "Provide at least one track ID or URI via `--tracks`.",
      exitCode: EXIT_CODES.VALIDATION,
    });
  }

  const playlist = params.sourcePath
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
        `spotify-curate remove-tracks ${shellQuote(playlist.playlist.id)} --tracks ${shellQuote(urisToRemove.join(","))} --yes`,
      ],
    };
  }

  const backupPath = await writePlaylistBackup(playlist);
  let snapshotId: string;
  try {
    snapshotId = await removePlaylistTracks({
      playlistId: playlist.playlist.id,
      uris: urisToRemove,
      snapshotId: playlist.playlist.snapshotId,
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new CliError({
      code: "PARTIAL_MUTATION",
      message: `Remove tracks failed: ${reason}`,
      exitCode: EXIT_CODES.UPSTREAM,
      fixCommand: `spotify-curate restore ${shellQuote(playlist.playlist.id)} --backup ${shellQuote(backupPath)} --yes`,
      details: { backupPath },
    });
  }

  return {
    dryRun: false as const,
    playlistId: playlist.playlist.id,
    playlistName: playlist.playlist.name,
    removedTracks: matched,
    removedCount: matched.length,
    snapshotId,
    backupPath,
    undoCommand: `spotify-curate add-tracks ${shellQuote(playlist.playlist.id)} --tracks ${shellQuote(urisToRemove.join(","))} --yes`,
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
  assertMutableLiveTarget({
    playlistId: params.playlistId,
    yes: params.yes,
    action: "edit",
  });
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

  const details = await getPlaylistDetails(params.playlistId);
  const changes = {
    ...(params.name !== undefined ? { name: { from: details.name, to: params.name } } : {}),
    ...(params.description !== undefined
      ? { description: { from: details.description, to: params.description } }
      : {}),
    ...(params.isPublic !== undefined
      ? { isPublic: { from: details.isPublic, to: params.isPublic } }
      : {}),
  };

  if (!params.yes) {
    const flags = [
      params.name !== undefined ? `--name ${shellQuote(params.name)}` : "",
      params.description !== undefined ? `--description ${shellQuote(params.description)}` : "",
      params.isPublic !== undefined ? `--public ${String(params.isPublic)}` : "",
    ]
      .filter(Boolean)
      .join(" ");
    return {
      dryRun: true as const,
      playlistId: details.id,
      playlistName: details.name,
      changes,
      nextActions: [`spotify-curate edit-playlist ${shellQuote(details.id)} ${flags} --yes`],
    };
  }

  await updatePlaylistDetails({
    playlistId: details.id,
    name: params.name,
    description: params.description,
    isPublic: params.isPublic,
  });

  const undoFlags = [
    params.name !== undefined ? `--name ${shellQuote(details.name)}` : "",
    params.description !== undefined ? `--description ${shellQuote(details.description)}` : "",
    params.isPublic !== undefined ? `--public ${String(details.isPublic)}` : "",
  ]
    .filter(Boolean)
    .join(" ");

  return {
    dryRun: false as const,
    playlistId: details.id,
    changes,
    undoCommand: `spotify-curate edit-playlist ${shellQuote(details.id)} ${undoFlags} --yes`,
    nextActions: [],
  };
}
