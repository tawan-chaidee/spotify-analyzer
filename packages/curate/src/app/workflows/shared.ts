import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import type { PlaylistDocument } from "../../schemas.ts";
import { inspectSpotifyTarget, reorderPlaylistItems } from "../../spotify/client.ts";
import type { MovementPlan } from "../../spotify/reorder.ts";
import { loadPlaylistSnapshot } from "../../storage/snapshots.ts";
import { CliError, EXIT_CODES } from "../errors.ts";

export function computeConfirmToken(
  op: string,
  playlistId: string,
  snapshotId: string,
  payload: unknown,
): string {
  return createHash("sha256")
    .update(JSON.stringify({ op, playlistId, snapshotId, payload }))
    .digest("hex")
    .slice(0, 12);
}

export function assertConfirmToken(params: {
  expected: string;
  provided?: string;
  dryRunCommand: string;
}): void {
  if (!params.provided) {
    throw new CliError({
      code: "CONFIRM_TOKEN_REQUIRED",
      message:
        "Missing `--confirm <token>`. Run the dry-run first and pass its confirmation token with `--yes`.",
      exitCode: EXIT_CODES.VALIDATION,
      fixCommand: params.dryRunCommand,
      details: { expectedToken: params.expected },
    });
  }
  if (params.provided !== params.expected) {
    throw new CliError({
      code: "CONFIRM_TOKEN_MISMATCH",
      message: "Confirmation token does not match the current playlist state and operation.",
      exitCode: EXIT_CODES.CONFLICT,
      fixCommand: params.dryRunCommand,
      details: { providedToken: params.provided, expectedToken: params.expected },
    });
  }
}

export function shellQuote(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

export function normalizePlaylistTarget(raw: string): string {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("spotify:playlist:")) {
    return trimmed.slice("spotify:playlist:".length).split(":")[0] || "";
  }
  const urlMatch = trimmed.match(/open\.spotify\.com\/playlist\/([A-Za-z0-9]+)/);
  if (urlMatch?.[1]) return urlMatch[1];
  return trimmed;
}

export function isReadOnlyTarget(target: string): boolean {
  const normalized = normalizePlaylistTarget(target);
  return normalized.startsWith("top:") || normalized === "liked" || normalized === "demo";
}

export function assertMutableLiveTarget(params: {
  playlistId: string;
  sourcePath?: string;
  yes?: boolean;
  action: string;
}): void {
  if (params.yes && params.sourcePath) {
    throw new CliError({
      code: "FIXTURE_MUTATION_FORBIDDEN",
      message: "Refusing `--yes` when `--source` is provided. Mutate live playlists only.",
      exitCode: EXIT_CODES.VALIDATION,
    });
  }
  if (isReadOnlyTarget(params.playlistId) && (!params.sourcePath || params.yes)) {
    throw new CliError({
      code: "READONLY_TARGET",
      message: `Cannot ${params.action} read-only Spotify target "${params.playlistId}".`,
      exitCode: EXIT_CODES.VALIDATION,
    });
  }
}

export async function resolveTarget(
  target: string,
  sourcePath?: string,
  limit?: number,
): Promise<PlaylistDocument> {
  if (sourcePath) return loadPlaylistSnapshot(sourcePath);
  const trimmedTarget = String(target || "").trim();
  if (trimmedTarget.toLowerCase().endsWith(".json") && existsSync(resolve(trimmedTarget))) {
    return loadPlaylistSnapshot(trimmedTarget);
  }
  const normalized = normalizePlaylistTarget(trimmedTarget);
  if (!normalized || normalized === "demo") {
    throw new CliError({
      code: "MISSING_SOURCE",
      message:
        "Provide a Spotify target (playlist ID/URL, top:4w|6m|1y, liked) or `--source FILE`.",
      exitCode: EXIT_CODES.VALIDATION,
    });
  }
  return inspectSpotifyTarget(normalized, { limit });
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
