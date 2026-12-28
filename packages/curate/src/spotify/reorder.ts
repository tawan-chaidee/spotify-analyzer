import { CliError, EXIT_CODES } from "../harness/cli.ts";
import type { PlaylistDocument, PlaylistItem, ReorderPlan } from "../schemas.ts";

export interface RangeMove {
  rangeStart: number;
  insertBefore: number;
  rangeLength: number;
  itemPositions: number[];
}

export interface MovementPlan {
  playlistId: string;
  snapshotId: string;
  desiredOrder: number[];
  moves: RangeMove[];
}

export interface DescribedMove {
  step: number;
  positions: number[];
  rangeLength: number;
  name: string;
  artists: string[];
  from: number;
  to: number;
}

function assertPermutation(items: PlaylistItem[], desiredOrder: number[]): void {
  if (desiredOrder.length !== items.length) {
    throw new Error(
      `Desired order has ${desiredOrder.length} items; playlist has ${items.length}.`,
    );
  }
  const expected = items.map((item) => item.position);
  const actual = [...desiredOrder].sort((left, right) => left - right);
  if (expected.some((position, index) => position !== actual[index])) {
    throw new Error("Desired order must contain every playlist position exactly once.");
  }
}

function longestIncreasingSubsequence(
  positions: number[],
  rankOf: Map<number, number>,
): Set<number> {
  const n = positions.length;
  if (n === 0) return new Set();

  const tails: number[] = [];
  const tailIndices: number[] = [];
  const prev = new Int32Array(n).fill(-1);

  for (let i = 0; i < n; i += 1) {
    const rank = rankOf.get(positions[i]) ?? 0;
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (tails[mid] < rank) lo = mid + 1;
      else hi = mid;
    }
    tails[lo] = rank;
    tailIndices[lo] = i;
    if (lo > 0) prev[i] = tailIndices[lo - 1];
  }

  const stationary = new Set<number>();
  let idx = tailIndices[tails.length - 1];
  while (idx !== undefined && idx >= 0) {
    stationary.add(positions[idx]);
    idx = prev[idx];
  }
  return stationary;
}

export function simulateMovementPlan(
  playlist: PlaylistDocument,
  movementPlan: Pick<MovementPlan, "moves">,
): number[] {
  const working = playlist.items.map((item) => item.position);
  for (const move of movementPlan.moves) {
    const removed = working.splice(move.rangeStart, move.rangeLength);
    const insertionIndex =
      move.rangeStart < move.insertBefore
        ? move.insertBefore - move.rangeLength
        : move.insertBefore;
    working.splice(insertionIndex, 0, ...removed);
  }
  return working;
}

function normalizePlanTrackId(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("spotify:track:")) return trimmed.slice("spotify:track:".length);
  if (trimmed.startsWith("spotify:episode:")) return trimmed.slice("spotify:episode:".length);
  const urlMatch = trimmed.match(/open\.spotify\.com\/(?:track|episode)\/([A-Za-z0-9]+)/);
  return urlMatch?.[1] || trimmed;
}

function resolveDesiredOrder(playlist: PlaylistDocument, reorderPlan: ReorderPlan): number[] {
  if (reorderPlan.desiredOrder) return reorderPlan.desiredOrder;
  const trackIds = (reorderPlan.desiredTrackIds || []).map(normalizePlanTrackId);
  const queues = new Map<string, number[]>();
  for (const item of playlist.items) {
    if (!item.trackId) continue;
    const queue = queues.get(item.trackId) || [];
    queue.push(item.position);
    queues.set(item.trackId, queue);
  }
  const desired: number[] = [];
  const missing: string[] = [];
  const duplicate: string[] = [];
  for (const id of trackIds) {
    const queue = queues.get(id);
    if (!queue) {
      missing.push(id);
      continue;
    }
    const pos = queue.shift();
    if (pos === undefined) {
      duplicate.push(id);
      continue;
    }
    desired.push(pos);
  }
  const unconsumed: string[] = [];
  for (const [id, remaining] of queues.entries()) {
    for (let i = 0; i < remaining.length; i += 1) unconsumed.push(id);
  }
  if (missing.length || duplicate.length || unconsumed.length) {
    const parts: string[] = [];
    if (missing.length) parts.push(`unknown: ${missing.slice(0, 5).join(", ")}`);
    if (duplicate.length) parts.push(`duplicate: ${duplicate.slice(0, 5).join(", ")}`);
    if (unconsumed.length) parts.push(`missing: ${unconsumed.slice(0, 5).join(", ")}`);
    throw new CliError({
      code: "INVALID_REQUEST",
      message: `desiredTrackIds is not a 1:1 permutation (${parts.join("; ")}). Tip: use 0-based desiredOrder indices when tracks lack IDs or repeat.`,
      exitCode: EXIT_CODES.VALIDATION,
      fixCommand: "spotify-curate schema reorder-plan",
    });
  }
  return desired;
}

export function createMovementPlan(
  playlist: PlaylistDocument,
  reorderPlan: ReorderPlan,
): MovementPlan {
  if (playlist.playlist.id !== reorderPlan.playlistId) {
    throw new Error("Reorder plan targets a different playlist.");
  }
  if (reorderPlan.baseSnapshotId && playlist.playlist.snapshotId !== reorderPlan.baseSnapshotId) {
    throw new Error("Playlist changed after the reorder plan was created. Inspect it again.");
  }

  const desired = resolveDesiredOrder(playlist, reorderPlan);
  assertPermutation(playlist.items, desired);

  const working = playlist.items.map((item) => item.position);
  const rankOf = new Map<number, number>();
  desired.forEach((pos, rank) => {
    rankOf.set(pos, rank);
  });

  const stationary = longestIncreasingSubsequence(working, rankOf);
  const moves: RangeMove[] = [];

  let i = 0;
  while (i < desired.length) {
    const pos = desired[i];
    if (stationary.has(pos)) {
      i += 1;
      continue;
    }

    const rangeStart = working.indexOf(pos);
    if (rangeStart === -1) {
      throw new Error(`Unable to locate item position ${pos}.`);
    }

    let len = 1;
    while (
      i + len < desired.length &&
      !stationary.has(desired[i + len]) &&
      rangeStart + len < working.length &&
      working[rangeStart + len] === desired[i + len]
    ) {
      len += 1;
    }

    let anchorAfter: number | undefined;
    for (let k = i + len; k < desired.length; k += 1) {
      if (stationary.has(desired[k])) {
        anchorAfter = desired[k];
        break;
      }
    }

    let insertBefore: number;
    if (anchorAfter !== undefined) {
      insertBefore = working.indexOf(anchorAfter);
    } else {
      const prevPos = desired[i - 1];
      insertBefore = working.indexOf(prevPos) + 1;
    }

    const blockPositions = desired.slice(i, i + len);
    const isNoOp = insertBefore === rangeStart || insertBefore === rangeStart + len;

    if (!isNoOp) {
      moves.push({
        rangeStart,
        insertBefore,
        rangeLength: len,
        itemPositions: blockPositions,
      });
      const removed = working.splice(rangeStart, len);
      const insertionIndex = rangeStart < insertBefore ? insertBefore - len : insertBefore;
      working.splice(insertionIndex, 0, ...removed);
    }

    for (const movedPos of blockPositions) {
      stationary.add(movedPos);
    }
    i += len;
  }

  const simulated = simulateMovementPlan(playlist, { moves });
  if (simulated.some((pos, idx) => pos !== desired[idx])) {
    throw new Error("Internal error: simulated movement plan did not match desired order.");
  }

  return {
    playlistId: playlist.playlist.id,
    snapshotId: playlist.playlist.snapshotId,
    desiredOrder: [...desired],
    moves,
  };
}

export function describeMoves(
  playlist: PlaylistDocument,
  movementPlan: MovementPlan,
): DescribedMove[] {
  const original = new Map(playlist.items.map((item) => [item.position, item]));
  return movementPlan.moves.map((move, index) => {
    const first = original.get(move.itemPositions[0]);
    const label =
      move.rangeLength > 1
        ? `${first?.name || "Item"} (+${move.rangeLength - 1} more)`
        : first?.name || "Unavailable item";
    return {
      step: index + 1,
      positions: move.itemPositions,
      rangeLength: move.rangeLength,
      name: label,
      artists: first?.artists || [],
      from: move.rangeStart,
      to:
        move.rangeStart < move.insertBefore
          ? move.insertBefore - move.rangeLength
          : move.insertBefore,
    };
  });
}

export function buildRestorePlan(
  livePlaylist: PlaylistDocument,
  backupPlaylist: PlaylistDocument,
): ReorderPlan {
  if (livePlaylist.playlist.id !== backupPlaylist.playlist.id) {
    throw new Error("Backup belongs to a different playlist ID.");
  }
  if (livePlaylist.items.length !== backupPlaylist.items.length) {
    throw new Error(
      `Live playlist has ${livePlaylist.items.length} items, but backup has ${backupPlaylist.items.length}. Cannot restore automatically when tracks were added or removed.`,
    );
  }

  const keyOf = (item: PlaylistItem) =>
    item.trackId || item.uri || `${item.name}:${item.artists.join(",")}`;
  const liveQueues = new Map<string, number[]>();
  for (const item of livePlaylist.items) {
    const key = keyOf(item);
    const queue = liveQueues.get(key) || [];
    queue.push(item.position);
    liveQueues.set(key, queue);
  }

  const desiredOrder: number[] = [];
  for (const backupItem of backupPlaylist.items) {
    const key = keyOf(backupItem);
    const queue = liveQueues.get(key);
    const livePos = queue?.shift();
    if (livePos === undefined) {
      throw new Error(
        `Track "${backupItem.name}" from backup is missing in the current live playlist.`,
      );
    }
    desiredOrder.push(livePos);
  }

  return {
    schemaVersion: 1,
    playlistId: livePlaylist.playlist.id,
    baseSnapshotId: livePlaylist.playlist.snapshotId,
    desiredOrder,
  };
}
