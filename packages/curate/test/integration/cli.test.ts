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
