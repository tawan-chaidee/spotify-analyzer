#!/usr/bin/env node

import { createHash } from "node:crypto";
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const curateDir = resolve(scriptDir, "..");
const repoRoot = resolve(curateDir, "../..");

export const skillBundlePath = resolve(
  repoRoot,
  "skills/spotify-curate/scripts/spotify-curate.mjs",
);

export async function buildSkillBundle({ write = true } = {}) {
  const pkgRaw = await readFile(resolve(curateDir, "package.json"), "utf8");
  const pkg = JSON.parse(pkgRaw);
  const version = String(pkg.version || "0.2.0");

  const result = await build({
    absWorkingDir: curateDir,
    entryPoints: ["src/app/cli.ts"],
    outfile: "spotify-curate.mjs",
    bundle: true,
    platform: "node",
    target: "node22",
    format: "esm",
    minify: false,
    legalComments: "none",
    write: false,
    logLevel: "silent",
    alias: {
      "@spotify-suite/core": resolve(curateDir, "../core/src/index.ts"),
    },
    define: {
      __CURATE_VERSION__: JSON.stringify(version),
    },
  });

  const output = result.outputFiles?.[0];
  if (!output) {
    throw new Error("esbuild produced no output for spotify-curate.mjs");
  }

  const normalized = output.text.replace(/\r\n/g, "\n");
  const sha256 = createHash("sha256").update(normalized, "utf8").digest("hex");

  if (write) {
    await mkdir(dirname(skillBundlePath), { recursive: true });
    await writeFile(skillBundlePath, normalized, "utf8");
    await chmod(skillBundlePath, 0o755);
  }

  return { code: normalized, sha256, outPath: skillBundlePath };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { sha256, outPath, code } = await buildSkillBundle({ write: true });
  const sizeKb = (Buffer.byteLength(code, "utf8") / 1024).toFixed(1);
  process.stdout.write(`Built ${outPath} (${sizeKb} KB, sha256=${sha256})\n`);
}