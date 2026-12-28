import { computeGainCutoffs, deriveIntensity } from "../../analyzer/gold/intensity.ts";
import { analyzePlaylistOrder } from "../../analyzer/gold/order.ts";
import type { AnalyzedTrack, CachedEntity, PlaylistDocument } from "../../schemas.ts";
import {
  addPlaylistTracks,
  createPrivatePlaylist,
  getPlaylistDetails,
  inspectLivePlaylist,
  removePlaylistTracks,
  updatePlaylistDetails,
} from "../../spotify/client.ts";
import { buildRestorePlan, createMovementPlan, describeMoves } from "../../spotify/reorder.ts";
import { createMusicRepository } from "../../storage/repository.ts";
import {
  loadPlaylistSnapshot,
  loadReorderPlan,
  writePlaylistBackup,
} from "../../storage/snapshots.ts";
import { CliError, EXIT_CODES } from "../errors.ts";
import {
  applyMovesWithRecovery,
  assertConfirmToken,
  assertMutableLiveTarget,
  computeConfirmToken,
  normalizeTrackUri,
  resolveTarget,
  shellQuote,
} from "./shared.ts";

function snapshotOrderMetrics(
  playlist: PlaylistDocument,
  orderPositions: number[],
  cachedTracks: Record<string, CachedEntity | null> = {},
) {
  const byPos = new Map(playlist.items.map((i) => [i.position, i]));
  const gains: number[] = [];
  const audioByTrack = new Map<string, { bpm?: number; gain?: number }>();
  for (const item of playlist.items) {
    const deezer = cachedTracks[item.trackId]?.sources?.["deezer-track"]?.data as
      | { bpm?: unknown; gain?: unknown }
      | undefined;
    const bpm = typeof deezer?.bpm === "number" && deezer.bpm > 0 ? deezer.bpm : undefined;
    const gain = typeof deezer?.gain === "number" ? deezer.gain : undefined;
    if (gain !== undefined) gains.push(gain);
    if (bpm !== undefined || gain !== undefined) {
      audioByTrack.set(item.trackId, { bpm, gain });
    }
  }
  const cutoffs = computeGainCutoffs(gains);

  const items: AnalyzedTrack[] = orderPositions.map((pos, index) => {
    const item = byPos.get(pos);
    const rawAudio = item?.trackId ? audioByTrack.get(item.trackId) : undefined;
    const intensity = rawAudio?.gain !== undefined ? deriveIntensity(rawAudio.gain, cutoffs) : null;
    const audio: AnalyzedTrack["audio"] = {};
    if (rawAudio?.bpm !== undefined) audio.bpm = rawAudio.bpm;
    if (intensity !== null) audio.intensity = intensity;
    return {
      position: index,
      trackId: item?.trackId || "",
      name: item?.name || "Unavailable item",
      artists: item?.artists || [],
      year: item?.releaseDate ? Number(item.releaseDate.slice(0, 4)) || null : null,
      album: item?.albumId
        ? {
            id: item.albumId,
            name: item.albumName,
            type: item.albumType,
            trackNumber: item.trackNumber || null,
          }
        : null,
      tags: {},
      ...(Object.keys(audio).length > 0 ? { audio } : {}),
      lyricArc: null,
      refs: { spotifyUrl: item?.spotifyUrl || "" },
    };
  });
  return analyzePlaylistOrder(items);
}

export async function workflowCreatePlaylist(params: {
  name: string;
  description?: string;
  sourcePath?: string;
  orderPath?: string;
  tracks?: string[];
  yes: boolean;
  confirm?: string;
}) {
  if (!params.sourcePath && !params.tracks?.length) {
    throw new CliError({
      code: "MISSING_SOURCE",
      message:
        "Provide either `--source <SNAPSHOT>` (optional `--order <PLAN>`) or `--tracks <IDS>`.",
      exitCode: EXIT_CODES.VALIDATION,
    });
  }

  let uris: string[];
  let scopeId = "tracks";
  let snapshotId = "custom";
  let sourceFlags: string;

  if (params.tracks?.length) {
    uris = params.tracks.map(normalizeTrackUri).filter(Boolean);
    sourceFlags = `--tracks ${shellQuote(uris.join(","))}`;
  } else {
    const playlist = await loadPlaylistSnapshot(String(params.sourcePath));
    scopeId = playlist.playlist.id;
    snapshotId = playlist.playlist.snapshotId;
    if (params.orderPath) {
      const plan = await loadReorderPlan(params.orderPath);
      const movement = createMovementPlan(playlist, plan);
      const byPos = new Map(playlist.items.map((i) => [i.position, i]));
      const ordered = movement.desiredOrder.map((pos) => byPos.get(pos));
      uris = ordered.map((item) => item?.uri || "").filter(Boolean);
      if (uris.length !== ordered.length) {
        throw new CliError({
          code: "MISSING_TRACK_URIS",
          message: "Source snapshot is missing track URIs required to create a playlist.",
          exitCode: EXIT_CODES.VALIDATION,
        });
      }
      sourceFlags = `--source ${shellQuote(String(params.sourcePath))} --order ${shellQuote(params.orderPath)}`;
    } else {
      uris = playlist.items.map((item) => item.uri).filter(Boolean);
      if (uris.length !== playlist.items.length) {
        throw new CliError({
          code: "MISSING_TRACK_URIS",
          message: "Source snapshot is missing track URIs required to create a playlist.",
          exitCode: EXIT_CODES.VALIDATION,
        });
      }
      sourceFlags = `--source ${shellQuote(String(params.sourcePath))}`;
    }
  }

  const confirmToken = computeConfirmToken("create-playlist", scopeId, snapshotId, {
    name: params.name,
    description: params.description || "",
    uris,
  });
  const dryRunCommand = `spotify-curate create-playlist --name ${shellQuote(params.name)} ${sourceFlags}`;

  if (!params.yes) {
    return {
      dryRun: true as const,
      name: params.name,
      totalTracks: uris.length,
      confirmToken,
      nextActions: [`${dryRunCommand} --yes --confirm ${confirmToken}`],
    };
  }

  assertConfirmToken({ expected: confirmToken, provided: params.confirm, dryRunCommand });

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
  confirm?: string;
}) {
  assertMutableLiveTarget({
    playlistId: params.playlistId,
    sourcePath: params.sourcePath,
    yes: params.yes,
    action: "reorder",
  });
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
  const confirmToken = computeConfirmToken(
    "reorder",
    playlist.playlist.id,
    playlist.playlist.snapshotId,
    movement.desiredOrder,
  );
  const dryRunCommand = `spotify-curate reorder ${shellQuote(playlist.playlist.id)} --order ${shellQuote(params.orderPath)}`;

  if (!params.yes) {
    const repo = createMusicRepository();
    const cachedTracks = await repo
      .scope("tracks")
      .getMany(playlist.items.map((i) => i.trackId).filter(Boolean));
    const orderDiff = {
      before: snapshotOrderMetrics(
        playlist,
        playlist.items.map((i) => i.position),
        cachedTracks,
      ),
      after: snapshotOrderMetrics(playlist, movement.desiredOrder, cachedTracks),
    };
    const nextActions = params.sourcePath
      ? [
          `spotify-curate create-playlist --name ${shellQuote(`${playlist.playlist.name} (Curated)`)} --source ${shellQuote(params.sourcePath)} --order ${shellQuote(params.orderPath)}`,
          `${dryRunCommand} --yes --confirm ${confirmToken}`,
        ]
      : [`${dryRunCommand} --yes --confirm ${confirmToken}`];
    return {
      dryRun: true as const,
      playlist: playlist.playlist,
      moveCount: movement.moves.length,
      moves: describeMoves(playlist, movement),
      finalOrder: finalItems,
      orderDiff,
      confirmToken,
      view: params.view || "moves",
      nextActions,
    };
  }

  assertConfirmToken({ expected: confirmToken, provided: params.confirm, dryRunCommand });

  const backupPath = await writePlaylistBackup(playlist);
  const { snapshotId, appliedMoves } = await applyMovesWithRecovery({
    label: "Reorder",
    movement,
    backupPath,
    fixCommand: `spotify-curate restore ${shellQuote(movement.playlistId)} --backup ${shellQuote(backupPath)}`,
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
  confirm?: string;
}) {
  assertMutableLiveTarget({
    playlistId: params.playlistId,
    sourcePath: params.sourcePath,
    yes: params.yes,
    action: "restore",
  });
  const livePlaylist = await resolveTarget(params.playlistId, params.sourcePath);
  const backupPlaylist = await loadPlaylistSnapshot(params.backupPath);
  const restorePlan = buildRestorePlan(livePlaylist, backupPlaylist);
  const movement = createMovementPlan(livePlaylist, restorePlan);
  const confirmToken = computeConfirmToken(
    "restore",
    livePlaylist.playlist.id,
    livePlaylist.playlist.snapshotId,
    movement.desiredOrder,
  );
  const dryRunCommand = `spotify-curate restore ${shellQuote(livePlaylist.playlist.id)} --backup ${shellQuote(params.backupPath)}`;

  if (!params.yes) {
    return {
      dryRun: true as const,
      playlist: livePlaylist.playlist,
      moveCount: movement.moves.length,
      moves: describeMoves(livePlaylist, movement),
      confirmToken,
      nextActions: params.sourcePath ? [] : [`${dryRunCommand} --yes --confirm ${confirmToken}`],
    };
  }

  assertConfirmToken({ expected: confirmToken, provided: params.confirm, dryRunCommand });

  const preRestoreBackup = await writePlaylistBackup(livePlaylist);
  const { snapshotId, appliedMoves } = await applyMovesWithRecovery({
    label: "Restore",
    movement,
    backupPath: preRestoreBackup,
    fixCommand: `spotify-curate restore ${shellQuote(movement.playlistId)} --backup ${shellQuote(params.backupPath)}`,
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
  confirm?: string;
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
  const confirmToken = computeConfirmToken(
    "add-tracks",
    playlist.playlist.id,
    playlist.playlist.snapshotId,
    { uris, position: params.position ?? null },
  );
  const posFlag = params.position !== undefined ? ` --position ${params.position}` : "";
  const dryRunCommand = `spotify-curate add-tracks ${shellQuote(playlist.playlist.id)} --tracks ${shellQuote(uris.join(","))}${posFlag}`;

  if (!params.yes) {
    return {
      dryRun: true as const,
      playlistId: playlist.playlist.id,
      playlistName: playlist.playlist.name,
      currentTrackCount: playlist.items.length,
      urisToAdd: uris,
      position: params.position ?? null,
      confirmToken,
      nextActions: [`${dryRunCommand} --yes --confirm ${confirmToken}`],
    };
  }

  assertConfirmToken({ expected: confirmToken, provided: params.confirm, dryRunCommand });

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
      fixCommand: `spotify-curate restore ${shellQuote(playlist.playlist.id)} --backup ${shellQuote(backupPath)}`,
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
    undoCommand: `spotify-curate remove-tracks ${shellQuote(playlist.playlist.id)} --tracks ${shellQuote(uris.join(","))}`,
    nextActions: [],
  };
}

export async function workflowRemoveTracks(params: {
  playlistId: string;
  tracks: string[];
  sourcePath?: string;
  yes?: boolean;
  confirm?: string;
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
  const confirmToken = computeConfirmToken(
    "remove-tracks",
    playlist.playlist.id,
    playlist.playlist.snapshotId,
    urisToRemove,
  );
  const dryRunCommand = `spotify-curate remove-tracks ${shellQuote(playlist.playlist.id)} --tracks ${shellQuote(urisToRemove.join(","))}`;

  if (!params.yes) {
    return {
      dryRun: true as const,
      playlistId: playlist.playlist.id,
      playlistName: playlist.playlist.name,
      snapshotId: playlist.playlist.snapshotId,
      tracksToRemove: matched,
      removeCount: matched.length,
      confirmToken,
      nextActions: [`${dryRunCommand} --yes --confirm ${confirmToken}`],
    };
  }

  assertConfirmToken({ expected: confirmToken, provided: params.confirm, dryRunCommand });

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
      fixCommand: `spotify-curate restore ${shellQuote(playlist.playlist.id)} --backup ${shellQuote(backupPath)}`,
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
    undoCommand: `spotify-curate add-tracks ${shellQuote(playlist.playlist.id)} --tracks ${shellQuote(urisToRemove.join(","))}`,
    nextActions: [],
  };
}

export async function workflowEditPlaylist(params: {
  playlistId: string;
  name?: string;
  description?: string;
  isPublic?: boolean;
  yes?: boolean;
  confirm?: string;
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
  const flags = [
    params.name !== undefined ? `--name ${shellQuote(params.name)}` : "",
    params.description !== undefined ? `--description ${shellQuote(params.description)}` : "",
    params.isPublic !== undefined ? `--public ${String(params.isPublic)}` : "",
  ]
    .filter(Boolean)
    .join(" ");
  const confirmToken = computeConfirmToken("edit-playlist", details.id, "details", changes);
  const dryRunCommand = `spotify-curate edit-playlist ${shellQuote(details.id)} ${flags}`;

  if (!params.yes) {
    return {
      dryRun: true as const,
      playlistId: details.id,
      playlistName: details.name,
      changes,
      confirmToken,
      nextActions: [`${dryRunCommand} --yes --confirm ${confirmToken}`],
    };
  }

  assertConfirmToken({ expected: confirmToken, provided: params.confirm, dryRunCommand });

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
    undoCommand: `spotify-curate edit-playlist ${shellQuote(details.id)} ${undoFlags}`,
    nextActions: [],
  };
}
