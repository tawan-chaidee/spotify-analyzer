import { homedir } from "node:os";
import { join, resolve } from "node:path";

export type CacheScope = "tracks" | "albums" | "artists";

export function sessionFilePath(): string {
  const base =
    process.env.SPOTIFY_REORDER_CONFIG_DIR ||
    join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "spotify-reorder");
  return join(base, "session.json");
}

export function dataRootDir(): string {
  if (process.env.SPOTIFY_REORDER_DATA_DIR) {
    return resolve(process.env.SPOTIFY_REORDER_DATA_DIR);
  }
  const base = process.env.XDG_DATA_HOME || join(homedir(), ".local", "share");
  return join(base, "spotify-curate");
}

export function cacheScopeDir(scope: CacheScope): string {
  if (scope === "artists" && process.env.SPOTIFY_REORDER_CACHE_DIR) {
    return resolve(process.env.SPOTIFY_REORDER_CACHE_DIR);
  }
  if (scope === "tracks" && process.env.SPOTIFY_REORDER_TRACK_CACHE_DIR) {
    return resolve(process.env.SPOTIFY_REORDER_TRACK_CACHE_DIR);
  }
  if (scope === "albums" && process.env.SPOTIFY_REORDER_ALBUM_CACHE_DIR) {
    return resolve(process.env.SPOTIFY_REORDER_ALBUM_CACHE_DIR);
  }
  return join(dataRootDir(), "cache", scope);
}

export function backupsDir(): string {
  return join(dataRootDir(), "backups");
}

export function patchesDir(): string {
  return join(dataRootDir(), "patches");
}

export function snapshotsDir(): string {
  return join(dataRootDir(), "snapshots");
}

export function analysisDir(): string {
  return join(dataRootDir(), "analysis");
}

export function safeFileId(id: string): string {
  return id.replaceAll(/[^a-zA-Z0-9_-]/g, "_");
}
