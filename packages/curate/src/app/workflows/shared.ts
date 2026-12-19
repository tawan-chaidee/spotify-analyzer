import type { PlaylistDocument } from "../../schemas.ts";
import { inspectSpotifyTarget, reorderPlaylistItems } from "../../spotify/client.ts";
import type { MovementPlan } from "../../spotify/reorder.ts";
import { loadPlaylistSnapshot } from "../../storage/snapshots.ts";
import { CliError, EXIT_CODES } from "../errors.ts";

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

export function normalizeTrackUri(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("spotify:track:") || trimmed.startsWith("spotify:episode:")) {
    return trimmed;
  }
  const urlMatch = trimmed.match(/open\.spotify\.com\/track\/([A-Za-z0-9]+)/);
  if (urlMatch) return `spotify:track:${urlMatch[1]}`;
  return `spotify:track:${trimmed}`;
}

export async function applyMovesWithRecovery(params: {
  label: "Reorder" | "Restore";
  movement: MovementPlan;
  backupPath: string;
  fixCommand: string;
}): Promise<{ snapshotId: string; appliedMoves: number }> {
  const { label, movement, backupPath, fixCommand } = params;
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
      message: `${label} interrupted after ${appliedMoves}/${movement.moves.length} moves: ${reason}`,
      exitCode: EXIT_CODES.UPSTREAM,
      fixCommand,
      details: {
        appliedMoves,
        totalMoves: movement.moves.length,
        backupPath,
        lastSnapshotId: snapshotId,
      },
    });
  }

  return { snapshotId, appliedMoves };
}
