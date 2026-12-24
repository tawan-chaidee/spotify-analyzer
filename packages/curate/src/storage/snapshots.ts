import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import {
  type PlaylistDocument,
  PlaylistDocumentSchema,
  type ReorderPlan,
  ReorderPlanSchema,
} from "../schemas.ts";
import { analysisDir, backupsDir, safeFileId, snapshotsDir } from "./paths.ts";

export async function readJsonFile<T = unknown>(filePath: string): Promise<T> {
  const content = filePath === "-" ? await readStdin() : await readFile(resolve(filePath), "utf8");
  return JSON.parse(content) as T;
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
  }
  return Buffer.concat(chunks).toString("utf8");
}

export async function writeJsonFile(filePath: string, value: unknown): Promise<string> {
  const resolved = resolve(filePath);
  await mkdir(dirname(resolved), { recursive: true });
  await writeFile(resolved, `${JSON.stringify(value, null, 2)}\n`);
  return resolved;
}

export function defaultSnapshotPath(playlistId: string): string {
  return join(snapshotsDir(), `${safeFileId(playlistId)}.json`);
}

export function defaultAnalysisPath(playlistId: string): string {
  return join(analysisDir(), `${safeFileId(playlistId)}.json`);
}

export async function loadPlaylistSnapshot(filePath: string): Promise<PlaylistDocument> {
  const raw = await readJsonFile<Record<string, unknown>>(filePath);
  if (raw && typeof raw === "object" && raw.kind === "playlist-analysis") {
    const playlist = raw.playlist as { id?: string } | undefined;
    if (playlist?.id) {
      const fallback = defaultSnapshotPath(playlist.id);
      const snapshotRaw = await readJsonFile(fallback);
      return PlaylistDocumentSchema.parse(snapshotRaw);
    }
  }
  return PlaylistDocumentSchema.parse(raw);
}

export async function loadReorderPlan(filePath: string): Promise<ReorderPlan> {
  const raw = await readJsonFile(filePath);
  return ReorderPlanSchema.parse(raw);
}

export async function writePlaylistBackup(playlist: PlaylistDocument): Promise<string> {
  const dir = backupsDir();
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const stamp = new Date().toISOString().replaceAll(/[:.]/g, "-");
  const filename = `${safeFileId(playlist.playlist.id)}-${stamp}.json`;
  const target = join(dir, filename);
  await writeFile(target, `${JSON.stringify(playlist, null, 2)}\n`, {
    mode: 0o600,
  });
  return target;
}
