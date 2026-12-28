import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFile, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { buildSkillBundle, skillBundlePath } from "../../scripts/build-skill.mjs";

const testDir = dirname(fileURLToPath(import.meta.url));
const fixturePath = resolve(testDir, "../../fixtures/demo-playlist.json");

function runIsolatedNode(
  scriptPath: string,
  args: string[],
  cwd: string,
  env: Record<string, string>,
): Promise<{ status: number; stdout: string; stderr: string }> {
  return new Promise((resolveRun) => {
    execFile(
      process.execPath,
      [scriptPath, ...args],
      { cwd, encoding: "utf8", env: { ...process.env, ...env } },
      (error, stdout, stderr) => {
        const status =
          error && typeof (error as { code?: unknown }).code === "number"
            ? Number((error as { code: number }).code)
            : error
              ? 1
              : 0;
        resolveRun({ status, stdout, stderr });
      },
    );
  });
}

test("committed spotify-curate.mjs matches fresh SHA-256 bundle hash", async () => {
  const expected = await buildSkillBundle({ write: false });
  let committedRaw: string;
  try {
    committedRaw = await readFile(skillBundlePath, "utf8");
  } catch {
    assert.fail(`Missing ${skillBundlePath}. Run "npm run build:skill" and commit the bundle.`);
  }
  const actualNormalized = committedRaw.replace(/\r\n/g, "\n");
  const actualHash = createHash("sha256").update(actualNormalized, "utf8").digest("hex");

  assert.equal(
    actualHash,
    expected.sha256,
    `Bundle hash mismatch (${actualHash} !== ${expected.sha256}). Run "npm run build:skill".`,
  );
});

test("spotify-curate.mjs runs standalone with zero node_modules", async () => {
  const sandbox = await mkdtemp(join(tmpdir(), "spotify-skill-isolated-"));
  try {
    const isolatedScript = join(sandbox, "spotify-curate.mjs");
    const isolatedData = join(sandbox, "data");
    await copyFile(skillBundlePath, isolatedScript);

    const env = { SPOTIFY_REORDER_DATA_DIR: isolatedData };

    const helpRes = await runIsolatedNode(isolatedScript, ["--help"], sandbox, env);
    assert.equal(helpRes.status, 0, helpRes.stderr);
    assert.match(helpRes.stdout, /spotify-curate/);

    const inspectRes = await runIsolatedNode(
      isolatedScript,
      ["inspect", "demo", "--source", fixturePath],
      sandbox,
      env,
    );
    assert.equal(inspectRes.status, 0, inspectRes.stderr);
    const inspected = JSON.parse(inspectRes.stdout);
    assert.equal(inspected.ok, true);
    assert.equal(inspected.playlist.playlist.id, "demo-playlist");

    const analyzeRes = await runIsolatedNode(
      isolatedScript,
      ["analyze", "demo", "--source", fixturePath],
      sandbox,
      env,
    );
    assert.equal(analyzeRes.status, 0, analyzeRes.stderr);
    const analyzed = JSON.parse(analyzeRes.stdout);
    assert.equal(analyzed.ok, true);
  } finally {
    await rm(sandbox, { recursive: true, force: true });
  }
});
