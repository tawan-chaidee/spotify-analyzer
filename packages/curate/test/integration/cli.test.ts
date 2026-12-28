import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { runCli } from "../helpers/cli-runner.ts";

test("CLI emits structured JSON automatically when piped (non-TTY)", async () => {
  const res = await runCli(["inspect", "demo", "--source", "fixtures/demo-playlist.json"]);
  assert.equal(res.status, 0);
  const parsed = JSON.parse(res.stdout);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.playlist.playlist.id, "demo-playlist");
  assert.ok(Array.isArray(parsed.nextActions));
});

test("CLI returns structured JSON error with semantic exit code 4 on stale snapshot and 3 on missing file", async () => {
  const tempDir = await mkdtemp(join(tmpdir(), "spotify-cli-test-"));
  try {
    const staleOrderPath = join(tempDir, "stale-order.json");
    await writeFile(
      staleOrderPath,
      JSON.stringify({
        schemaVersion: 1,
        playlistId: "demo-playlist",
        baseSnapshotId: "stale-snapshot-999",
        desiredOrder: [4, 0, 2, 1, 3],
      }),
    );

    const stale = await runCli([
      "reorder",
      "demo",
      "--source",
      "fixtures/demo-playlist.json",
      "--order",
      staleOrderPath,
      "--json",
    ]);
    assert.equal(stale.status, 4);
    const stalePayload = JSON.parse(stale.stdout);
    assert.equal(stalePayload.ok, false);
    assert.equal(stalePayload.error.code, "SNAPSHOT_STALE");

    const missing = await runCli(["inspect", "demo", "--source", "fixtures/does-not-exist.json"]);
    assert.equal(missing.status, 3);
    const errPayload = JSON.parse(missing.stdout);
    assert.equal(errPayload.ok, false);
    assert.equal(errPayload.error.code, "FILE_NOT_FOUND");

    const readonly = await runCli(["reorder", "top:6m", "--order", "fixtures/demo-order.json"]);
    assert.equal(readonly.status, 1);
    assert.equal(JSON.parse(readonly.stdout).error.code, "READONLY_TARGET");
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
});

test("CLI exposes live Zod schemas, optional --source target inference, and self-healing validation hints", async () => {
  const tempDir = await mkdtemp(join(tmpdir(), "spotify-cli-schema-test-"));
  try {
    // 1. schema index and schema reorder-plan
    const schemaList = await runCli(["schema"]);
    assert.equal(schemaList.status, 0);
    const listJson = JSON.parse(schemaList.stdout);
    assert.equal(listJson.ok, true);
    assert.ok(listJson.schemas.some((s: { name: string }) => s.name === "reorder-plan"));

    const reorderSchema = await runCli(["schema", "reorder-plan"]);
    assert.equal(reorderSchema.status, 0);
    const schemaJson = JSON.parse(reorderSchema.stdout);
    assert.equal(schemaJson.ok, true);
    assert.equal(schemaJson.jsonSchema.type, "object");
    assert.ok(schemaJson.examples.byPosition);

    // 2. auth status always includes nextActions
    const authRes = await runCli(["auth", "status"], {
      SPOTIFY_REORDER_CONFIG_DIR: join(tempDir, "empty-cfg"),
    });
    assert.equal(authRes.status, 0);
    const authJson = JSON.parse(authRes.stdout);
    assert.equal(authJson.session.connected, false);
    assert.ok(Array.isArray(authJson.nextActions) && authJson.nextActions.length > 0);

    // 3. analyze & reorder work without positional target when --source is given, and infer trackId from spotify:track: URI
    const analyzed = await runCli(["analyze", "--source", "fixtures/demo-playlist.json"], {
      SPOTIFY_REORDER_DATA_DIR: join(tempDir, "data"),
    });
    assert.equal(analyzed.status, 0, analyzed.stderr);
    const analyzedJson = JSON.parse(analyzed.stdout);
    assert.equal(analyzedJson.playlist.id, "demo-playlist");
    assert.equal(analyzedJson.tracks[0].trackId, "demo-a");

    // 4. invalid reorder plan returns self-healing fixCommand + expectedExample
    const badPlanPath = join(tempDir, "bad-plan.json");
    await writeFile(badPlanPath, JSON.stringify({ desiredOrder: [1, 0] }));
    const badReorder = await runCli([
      "reorder",
      "--source",
      "fixtures/demo-playlist.json",
      "--order",
      badPlanPath,
    ]);
    assert.equal(badReorder.status, 1);
    const badErr = JSON.parse(badReorder.stdout).error;
    assert.equal(badErr.code, "VALIDATION_ERROR");
    assert.equal(badErr.fixCommand, "spotify-curate schema reorder-plan");
    assert.ok(badErr.details.expectedExample);

    // 5. desiredTrackIds works on demo-playlist (including duplicate demo-b and URI normalization) and emits nextActions
    const goodPlanPath = join(tempDir, "good-plan.json");
    await writeFile(
      goodPlanPath,
      JSON.stringify({
        schemaVersion: 1,
        playlistId: "demo-playlist",
        desiredTrackIds: ["spotify:track:demo-b", "demo-a", "demo-c", "demo-b", "demo-d"],
      }),
    );
    const goodReorder = await runCli(
      ["reorder", "--source", "fixtures/demo-playlist.json", "--order", goodPlanPath],
      { SPOTIFY_REORDER_DATA_DIR: join(tempDir, "data") },
    );
    assert.equal(goodReorder.status, 0, goodReorder.stderr);
    const goodJson = JSON.parse(goodReorder.stdout);
    assert.equal(goodJson.moveCount, 1);
    assert.ok(goodJson.confirmToken);
    assert.ok(Array.isArray(goodJson.nextActions) && goodJson.nextActions.length > 0);
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
});
