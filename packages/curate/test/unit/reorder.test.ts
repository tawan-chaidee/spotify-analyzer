import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { classifyError, EXIT_CODES } from "../../src/app/errors.ts";
import { PlaylistDocumentSchema, ReorderPlanSchema } from "../../src/schemas.ts";
import {
  buildRestorePlan,
  createMovementPlan,
  simulateMovementPlan,
} from "../../src/spotify/reorder.ts";
import { loadPlaylistSnapshot, loadReorderPlan } from "../../src/storage/snapshots.ts";

async function loadFixtures() {
  const rawPlaylist = JSON.parse(
    await readFile(new URL("../../fixtures/demo-playlist.json", import.meta.url), "utf8"),
  );
  const rawPlan = JSON.parse(
    await readFile(new URL("../../fixtures/demo-order.json", import.meta.url), "utf8"),
  );
  return {
    playlist: PlaylistDocumentSchema.parse(rawPlaylist),
    plan: ReorderPlanSchema.parse(rawPlan),
  };
}

test("creates a LIS + block movement plan that reaches the requested order", async () => {
  const { playlist, plan } = await loadFixtures();
  const movement = createMovementPlan(playlist, plan);
  assert.deepEqual(simulateMovementPlan(playlist, movement), plan.desiredOrder);
});

test("coalesces contiguous block moves with rangeLength > 1", () => {
  const playlist = PlaylistDocumentSchema.parse({
    schemaVersion: 1,
    playlist: { id: "pl-1", name: "Block Test", snapshotId: "snap-1" },
    items: [0, 1, 2, 3, 4, 5].map((position) => ({
      position,
      trackId: `t-${position}`,
      name: `Track ${position}`,
      artists: ["Artist"],
    })),
  });
  // Move contiguous pair [4, 5] to the front in a single rangeLength=2 move
  const plan = ReorderPlanSchema.parse({
    schemaVersion: 1,
    playlistId: "pl-1",
    baseSnapshotId: "snap-1",
    desiredOrder: [4, 5, 0, 1, 2, 3],
  });

  const movement = createMovementPlan(playlist, plan);
  assert.equal(movement.moves.length, 1);
  assert.equal(movement.moves[0].rangeLength, 2);
  assert.deepEqual(simulateMovementPlan(playlist, movement), [4, 5, 0, 1, 2, 3]);
});

test("handles duplicate tracks safely via original positions and builds restore plan", async () => {
  const { playlist } = await loadFixtures();
  const desiredOrder = [4, 0, 3, 1, 2];
  const movement = createMovementPlan(playlist, {
    schemaVersion: 1,
    playlistId: playlist.playlist.id,
    baseSnapshotId: playlist.playlist.snapshotId,
    desiredOrder,
  });
  assert.deepEqual(simulateMovementPlan(playlist, movement), desiredOrder);

  // Build simulated reordered live playlist and restore back to original backup
  const byPos = new Map(playlist.items.map((i) => [i.position, i]));
  const reorderedLive = PlaylistDocumentSchema.parse({
    schemaVersion: 1,
    playlist: { ...playlist.playlist, snapshotId: "snap-after" },
    items: desiredOrder.map((origPos, idx) => ({
      ...byPos.get(origPos),
      position: idx,
    })),
  });

  const restorePlan = buildRestorePlan(reorderedLive, playlist);
  const restoreMoves = createMovementPlan(reorderedLive, restorePlan);
  const restoredPositions = simulateMovementPlan(reorderedLive, restoreMoves);
  const restoredTrackIds = restoredPositions.map((pos) => reorderedLive.items[pos].trackId);
  assert.deepEqual(
    restoredTrackIds,
    playlist.items.map((i) => i.trackId),
  );
});

test("rejects incomplete permutations, stale snapshots, and non-contiguous positions", async () => {
  const { playlist } = await loadFixtures();

  assert.throws(
    () =>
      createMovementPlan(playlist, {
        schemaVersion: 1,
        playlistId: playlist.playlist.id,
        baseSnapshotId: playlist.playlist.snapshotId,
        desiredOrder: [0, 1, 2, 3],
      }),
    /playlist has 5/,
  );

  assert.throws(
    () =>
      createMovementPlan(playlist, {
        schemaVersion: 1,
        playlistId: playlist.playlist.id,
        baseSnapshotId: "stale-snapshot",
        desiredOrder: [0, 1, 2, 3, 4],
      }),
    /Playlist changed/,
  );

  assert.throws(
    () =>
      PlaylistDocumentSchema.parse({
        schemaVersion: 1,
        playlist: { id: "demo", snapshotId: "s1" },
        items: [
          { position: 0, name: "A" },
          { position: 2, name: "B" },
        ],
      }),
    /contiguous from zero/,
  );
});

test("classifies errors with semantic exit codes and fixCommand", () => {
  const stale = classifyError(
    new Error("Playlist changed after the reorder plan was created. Inspect it again."),
    "pl-123",
  );
  assert.equal(stale.code, "SNAPSHOT_STALE");
  assert.equal(stale.exitCode, EXIT_CODES.CONFLICT);
  assert.match(stale.fixCommand || "", /inspect pl-123/);

  const auth = classifyError(new Error("Spotify is not connected."));
  assert.equal(auth.exitCode, EXIT_CODES.AUTH);
});

test("supports desiredTrackIds and rejects invalid permutations", () => {
  const playlist = PlaylistDocumentSchema.parse({
    schemaVersion: 1,
    playlist: { id: "pl-ids", name: "Track IDs", snapshotId: "snap-1" },
    items: ["a", "b", "c"].map((id, position) => ({
      position,
      trackId: id,
      name: id,
      artists: ["Artist"],
    })),
  });
  const plan = ReorderPlanSchema.parse({
    schemaVersion: 1,
    playlistId: "pl-ids",
    desiredTrackIds: ["c", "a", "b"],
  });
  const movement = createMovementPlan(playlist, plan);
  assert.deepEqual(movement.desiredOrder, [2, 0, 1]);
  assert.deepEqual(simulateMovementPlan(playlist, movement), [2, 0, 1]);

  assert.throws(
    () =>
      createMovementPlan(playlist, {
        schemaVersion: 1,
        playlistId: "pl-ids",
        baseSnapshotId: "snap-1",
        desiredTrackIds: ["a", "a", "x"],
      }),
    /not a 1:1 permutation/,
  );
});

test("loads snapshots and reorder plans with self-healing schema fixCommand on invalid JSON shape", async () => {
  const dir = await mkdtemp(join(tmpdir(), "curate-snap-unit-"));
  try {
    const snap = await loadPlaylistSnapshot("fixtures/demo-playlist.json");
    assert.equal(snap.playlist.id, "demo-playlist");
    assert.equal(snap.items[0]?.trackId, "demo-a");

    const plan = await loadReorderPlan("fixtures/demo-order.json");
    assert.equal(plan.playlistId, "demo-playlist");

    const badPlan = join(dir, "bad.json");
    await writeFile(badPlan, JSON.stringify({ desiredOrder: [0] }));
    await assert.rejects(
      () => loadReorderPlan(badPlan),
      (err: { code?: string; fixCommand?: string }) =>
        err.code === "VALIDATION_ERROR" && err.fixCommand === "spotify-curate schema reorder-plan",
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
