import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { runCli } from "../helpers/cli-runner.ts";
import { createHermeticWorkspace, startMockCollectorServer } from "../helpers/mock-collectors.ts";

test("E2E: full hermetic CLI pipeline against mock Spotify + mock collectors", async () => {
  const mock = await startMockCollectorServer();
  const sandbox = await createHermeticWorkspace(mock.env);
  const { hits } = mock;

  try {
    const snapshotPath = join(sandbox.dataDir, "snapshots", "pl-demo.json");
    const planPath = join(sandbox.dataDir, "plan.json");

    // 0. Discover user playlists via `playlists`
    const listed = await runCli(["playlists"], sandbox.env);
    assert.equal(listed.status, 0);
    const listedJson = JSON.parse(listed.stdout);
    assert.equal(listedJson.ok, true);
    assert.equal(listedJson.playlists[0].id, "pl-demo");
    assert.equal(listedJson.playlists[0].name, "Weekend Rotation");

    // 1. Live inspect against mock Spotify API (no --source needed!)
    const inspected = await runCli(["inspect", "pl-demo", "--output", snapshotPath], sandbox.env);
    assert.equal(inspected.status, 0);
    assert.equal(JSON.parse(inspected.stdout).playlist.items.length, 3);
    assert.ok(hits.spotify > 0);

    // 2. Enrich against local mock server (all 4 hosts in parallel)
    const enriched = await runCli(
      ["enrich", "pl-demo", "--source", snapshotPath, "--sources", "all"],
      sandbox.env,
    );
    assert.equal(enriched.status, 0);
    assert.equal(JSON.parse(enriched.stdout).ok, true);
    assert.ok(hits.lrclib > 0 && hits.itunes > 0 && hits.deezer > 0 && hits.wikipedia > 0);

    // 3. Analyze (default compact view + full view) -> trk-opening enriched, trk-mystery has conflicts
    const analyzedCompact = await runCli(
      ["analyze", "pl-demo", "--source", snapshotPath],
      sandbox.env,
    );
    assert.equal(analyzedCompact.status, 0);
    const compactJson = JSON.parse(analyzedCompact.stdout);
    assert.ok(Array.isArray(compactJson.tracks));
    assert.equal(compactJson.tracks.length, 3);
    assert.ok(compactJson.conflicts.length >= 1);

    const analyzed1 = await runCli(
      ["analyze", "pl-demo", "--source", snapshotPath, "--view", "full"],
      sandbox.env,
    );
    assert.equal(analyzed1.status, 0);
    const pack1 = JSON.parse(analyzed1.stdout).analysis;
    const opening1 = pack1.items.find((i: { trackId: string }) => i.trackId === "trk-opening");
    assert.equal(opening1.audio.bpm, 118);
    assert.equal(opening1.album.label, "Indie Label Records");
    assert.equal(opening1.lyricArc.chorus, "Chorus lights up / Chorus shines bright");
    assert.ok(pack1.manifest.unresolvedConflicts >= 1);

    // 4. Patch trk-mystery via LLM override -> re-analyze clears conflicts to 0
    const patched = await runCli(
      [
        "patch",
        "trk-mystery",
        "--tags",
        "indie,pop",
        "--summary",
        "Dreamy synth closer",
        "--by",
        "llm",
        "--reason",
        "E2E conflict resolution",
      ],
      sandbox.env,
    );
    assert.equal(patched.status, 0);

    const analyzed2 = await runCli(
      ["analyze", "pl-demo", "--source", snapshotPath, "--view", "full"],
      sandbox.env,
    );
    assert.equal(analyzed2.status, 0);
    const pack2 = JSON.parse(analyzed2.stdout).analysis;
    assert.equal(pack2.manifest.unresolvedConflicts, 0);
    const mystery2 = pack2.items.find((i: { trackId: string }) => i.trackId === "trk-mystery");
    assert.deepEqual(mystery2.tags.patch, ["indie", "pop"]);

    // 5. Create plan using desiredTrackIds, verify --yes without --confirm fails, then dry-run -> apply
    await writeFile(
      planPath,
      JSON.stringify({
        schemaVersion: 1,
        playlistId: "pl-demo",
        baseSnapshotId: "snap-mock-1",
        desiredTrackIds: ["trk-opening", "trk-middle", "trk-mystery"],
      }),
    );

    const createBlocked = await runCli(
      [
        "create-playlist",
        "--name",
        "E2E Preview",
        "--source",
        snapshotPath,
        "--order",
        planPath,
        "--yes",
      ],
      sandbox.env,
    );
    assert.equal(createBlocked.status, 1);
    assert.equal(JSON.parse(createBlocked.stdout).error.code, "CONFIRM_TOKEN_REQUIRED");

    const createDry = await runCli(
      ["create-playlist", "--name", "E2E Preview", "--source", snapshotPath, "--order", planPath],
      sandbox.env,
    );
    assert.equal(createDry.status, 0);
    const createToken = JSON.parse(createDry.stdout).confirmToken;

    const created = await runCli(
      [
        "create-playlist",
        "--name",
        "E2E Preview",
        "--source",
        snapshotPath,
        "--order",
        planPath,
        "--yes",
        "--confirm",
        createToken,
      ],
      sandbox.env,
    );
    assert.equal(created.status, 0);
    assert.equal(mock.spotify.createdPlaylists.length, 1);
    assert.equal(mock.spotify.createdPlaylists[0].name, "E2E Preview");
    assert.deepEqual(mock.spotify.createdPlaylists[0].uris, [
      "spotify:track:trk-opening",
      "spotify:track:trk-middle",
      "spotify:track:trk-mystery",
    ]);

    const cloneDry = await runCli(
      ["create-playlist", "--name", "Exact Clone", "--source", snapshotPath],
      sandbox.env,
    );
    assert.equal(cloneDry.status, 0);
    assert.equal(JSON.parse(cloneDry.stdout).totalTracks, 3);

    const scratchDry = await runCli(
      ["create-playlist", "--name", "From Scratch", "--tracks", "trk-opening,trk-middle"],
      sandbox.env,
    );
    assert.equal(scratchDry.status, 0);
    assert.equal(JSON.parse(scratchDry.stdout).totalTracks, 2);

    const reorderDry = await runCli(["reorder", "pl-demo", "--order", planPath], sandbox.env);
    assert.equal(reorderDry.status, 0);
    const reorderDryJson = JSON.parse(reorderDry.stdout);
    assert.ok(reorderDryJson.orderDiff);
    const reordered = await runCli(
      [
        "reorder",
        "pl-demo",
        "--order",
        planPath,
        "--yes",
        "--confirm",
        reorderDryJson.confirmToken,
      ],
      sandbox.env,
    );
    assert.equal(reordered.status, 0);
    assert.equal(mock.spotify.reorders.length, 2);
    assert.deepEqual(
      mock.spotify.tracks.map((t) => t.id),
      ["trk-opening", "trk-middle", "trk-mystery"],
    );

    // 6. Dry-run & apply remove-tracks, add-tracks, and edit-playlist
    const removeDry = await runCli(
      ["remove-tracks", "pl-demo", "--tracks", "trk-mystery"],
      sandbox.env,
    );
    assert.equal(removeDry.status, 0);
    const removeDryJson = JSON.parse(removeDry.stdout);
    assert.equal(removeDryJson.dryRun, true);
    assert.equal(mock.spotify.removedUris.length, 0);

    const removeApply = await runCli(
      [
        "remove-tracks",
        "pl-demo",
        "--tracks",
        "trk-mystery",
        "--yes",
        "--confirm",
        removeDryJson.confirmToken,
      ],
      sandbox.env,
    );
    assert.equal(removeApply.status, 0);
    assert.deepEqual(mock.spotify.removedUris, ["spotify:track:trk-mystery"]);
    assert.deepEqual(
      mock.spotify.tracks.map((t) => t.id),
      ["trk-opening", "trk-middle"],
    );

    const addDry = await runCli(["add-tracks", "pl-demo", "--tracks", "trk-new-1"], sandbox.env);
    assert.equal(addDry.status, 0);
    const addApply = await runCli(
      [
        "add-tracks",
        "pl-demo",
        "--tracks",
        "trk-new-1",
        "--yes",
        "--confirm",
        JSON.parse(addDry.stdout).confirmToken,
      ],
      sandbox.env,
    );
    assert.equal(addApply.status, 0);
    assert.deepEqual(mock.spotify.addedUris, ["spotify:track:trk-new-1"]);
    assert.equal(mock.spotify.tracks.length, 3);

    const editDry = await runCli(
      ["edit-playlist", "pl-demo", "--name", "Renamed Mix"],
      sandbox.env,
    );
    assert.equal(editDry.status, 0);
    const editApply = await runCli(
      [
        "edit-playlist",
        "pl-demo",
        "--name",
        "Renamed Mix",
        "--yes",
        "--confirm",
        JSON.parse(editDry.stdout).confirmToken,
      ],
      sandbox.env,
    );
    assert.equal(editApply.status, 0);
    assert.equal(mock.spotify.playlistName, "Renamed Mix");

    // 7. Cache clear preserves patches while clearing cached files
    const cleared = await runCli(["cache", "clear", "--scope", "all"], sandbox.env);
    assert.equal(cleared.status, 0);
    assert.ok(JSON.parse(cleared.stdout).clearedFiles > 0);
  } finally {
    await sandbox.cleanup();
    await mock.close();
  }
});
