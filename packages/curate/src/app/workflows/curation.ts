import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { ZodError } from "zod";
import { compilePlaylistAnalysis } from "../../analyzer/compile.ts";
import { resolveCollectors } from "../../collectors/registry.ts";
import type { AlbumEntity, ArtistEntity } from "../../collectors/types.ts";
import {
  type Collector,
  type CollectorProgressEvent,
  type CollectorRunSummary,
  type CollectorTask,
  runCollectorsParallelByHost,
} from "../../harness/collector.ts";
import {
  type AnalysisPack,
  type BatchPatchEntry,
  BatchPatchEntrySchema,
  type PlaylistDocument,
  type TrackPatch,
  TrackPatchSchema,
} from "../../schemas.ts";
import type { CacheScope } from "../../storage/paths.ts";
import { createMusicRepository, type MusicRepository } from "../../storage/repository.ts";
import {
  defaultAnalysisPath,
  defaultSnapshotPath,
  readJsonFile,
  writeJsonFile,
} from "../../storage/snapshots.ts";
import { CliError, EXIT_CODES } from "../errors.ts";
import { resolveTarget } from "./shared.ts";

function extractAlbumEntities(playlist: PlaylistDocument): AlbumEntity[] {
  const map = new Map<string, AlbumEntity>();
  for (const item of playlist.items) {
    if (!item.albumId || map.has(item.albumId)) continue;
    map.set(item.albumId, {
      id: item.albumId,
      name: item.albumName,
      artist: item.artists[0] || "",
      type: item.albumType,
      releaseDate: item.releaseDate,
    });
  }
  return [...map.values()];
}

function extractArtistEntities(playlist: PlaylistDocument): ArtistEntity[] {
  const map = new Map<string, ArtistEntity>();
  for (const item of playlist.items) {
    const count = Math.max(item.artists.length, item.artistIds.length);
    for (let i = 0; i < count; i += 1) {
      const id = item.artistIds[i];
      const name = item.artists[i];
      if (!id || !name) continue;
      const existing = map.get(id) || { id, name, trackCount: 0 };
      existing.trackCount += 1;
      map.set(id, existing);
    }
  }
  return [...map.values()].sort(
    (a, b) => b.trackCount - a.trackCount || a.name.localeCompare(b.name),
  );
}

export async function workflowEnrich(params: {
  target: string;
  sourcePath?: string;
  playlist?: PlaylistDocument;
  sourcesSpec?: string;
  limit?: number;
  budget?: number;
  concurrency?: number;
  refresh?: boolean;
  repo?: MusicRepository;
  onProgress?: (msg: string) => void;
  onProgressEvent?: (event: CollectorProgressEvent<CacheScope>) => void;
}): Promise<{
  playlistId: string;
  totalRequests: number;
  runs: CollectorRunSummary<CacheScope>[];
  nextActions: string[];
}> {
  const repo = params.repo ?? createMusicRepository();
  const playlist = params.playlist ?? (await resolveTarget(params.target, params.sourcePath));
  const collectors = resolveCollectors(params.sourcesSpec || "all");
  const limit = params.limit && params.limit > 0 ? params.limit : Infinity;
  const budget = params.budget !== undefined && params.budget >= 0 ? params.budget : Infinity;

  const seenTracks = new Set<string>();
  const tracks = playlist.items
    .filter((i) => {
      if (!i.trackId || seenTracks.has(i.trackId)) return false;
      seenTracks.add(i.trackId);
      return true;
    })
    .slice(0, limit);
  const albums = extractAlbumEntities(playlist).slice(0, limit);
  const artists = extractArtistEntities(playlist).slice(0, limit);

  const tasks: Array<CollectorTask<unknown, unknown, CacheScope>> = collectors.map((collector) => {
    const entities =
      collector.scope === "tracks" ? tracks : collector.scope === "albums" ? albums : artists;
    return {
      collector: collector as Collector<unknown, unknown, CacheScope>,
      entities,
      store: repo.scope(collector.scope),
    };
  });

  const { runs, totalRequests } = await runCollectorsParallelByHost({
    tasks,
    budget,
    refresh: Boolean(params.refresh),
    concurrency: params.concurrency,
    onProgress: params.onProgress,
    onProgressEvent: params.onProgressEvent,
  });

  const sourceFlag = params.sourcePath ? ` --source ${params.sourcePath}` : "";
  return {
    playlistId: playlist.playlist.id,
    totalRequests,
    runs,
    nextActions: [`spotify-curate analyze ${playlist.playlist.id}${sourceFlag}`],
  };
}

export async function workflowCacheClear(params: {
  scope?: CacheScope | "all";
  repo?: MusicRepository;
}): Promise<{ clearedFiles: number; scopes: CacheScope[] }> {
  const repo = params.repo ?? createMusicRepository();
  return repo.clear(params.scope || "all");
}

export async function workflowAnalyze(params: {
  target: string;
  sourcePath?: string;
  outputPath?: string;
  enrich?: boolean;
  sourcesSpec?: string;
  refresh?: boolean;
  concurrency?: number;
  motifLimit?: number;
  onProgress?: (msg: string) => void;
  onProgressEvent?: (event: CollectorProgressEvent<CacheScope>) => void;
  repo?: MusicRepository;
}): Promise<{
  analysis: AnalysisPack;
  savedTo?: string;
  snapshotPath?: string;
  analysisPath?: string;
  nextActions: string[];
}> {
  const repo = params.repo ?? createMusicRepository();
  const effectiveSourcePath =
    params.sourcePath ||
    (params.target.toLowerCase().endsWith(".json") && existsSync(resolve(params.target))
      ? params.target
      : undefined);
  const playlist = await resolveTarget(params.target, effectiveSourcePath);
  if (params.enrich) {
    await workflowEnrich({
      target: params.target,
      sourcePath: effectiveSourcePath,
      playlist,
      sourcesSpec: params.sourcesSpec,
      refresh: params.refresh,
      concurrency: params.concurrency,
      repo,
      onProgress: params.onProgress,
      onProgressEvent: params.onProgressEvent,
    });
  }
  const trackIds = playlist.items.map((i) => i.trackId).filter(Boolean);
  const albumIds = playlist.items.map((i) => i.albumId).filter(Boolean);
  const artistIds = playlist.items.flatMap((i) => i.artistIds).filter(Boolean);

  const [cachedTracks, cachedAlbums, cachedArtists, patches] = await Promise.all([
    repo.scope("tracks").getMany(trackIds),
    repo.scope("albums").getMany(albumIds),
    repo.scope("artists").getMany(artistIds),
    repo.patches.getAll(),
  ]);

  const analysis = compilePlaylistAnalysis(playlist, {
    cachedTracks,
    cachedAlbums,
    cachedArtists,
    patches,
    motifLimit: params.motifLimit,
  });

  const snapshotPath =
    params.enrich && !effectiveSourcePath
      ? await writeJsonFile(defaultSnapshotPath(playlist.playlist.id), playlist)
      : effectiveSourcePath;
  const analysisPath = params.outputPath
    ? await writeJsonFile(params.outputPath, analysis)
    : params.enrich
      ? await writeJsonFile(defaultAnalysisPath(playlist.playlist.id), analysis)
      : undefined;
  const savedTo = params.outputPath ? analysisPath : undefined;

  const nextActions: string[] = [];
  const unresolvedArtistTags = new Map<string, string>();
  for (const conflict of analysis.conflicts) {
    if (conflict.autoPatched || conflict.kind === "missing-lyrics") continue;
    if (conflict.artistId && !unresolvedArtistTags.has(conflict.artistId)) {
      unresolvedArtistTags.set(conflict.artistId, conflict.artist);
    }
  }
  for (const [artistId, artistName] of [...unresolvedArtistTags.entries()].slice(0, 3)) {
    nextActions.push(
      `spotify-curate patch ${artistId} --scope artist --tags <tag1,tag2> --reason "Resolve tags for ${artistName}"`,
    );
  }
  if (analysis.manifest.unresolvedConflicts > 0 && unresolvedArtistTags.size === 0) {
    const firstConflictId =
      analysis.conflicts.find((c) => !c.autoPatched && c.trackId)?.trackId || "<TRACK_ID>";
    nextActions.push(`spotify-curate patch ${firstConflictId} --tags <tag1,tag2> --reason <text>`);
  }
  const sourceFlag = snapshotPath ? ` --source ${snapshotPath}` : "";
  nextActions.push(
    "spotify-curate schema reorder-plan",
    `spotify-curate reorder ${playlist.playlist.id}${sourceFlag} --order <PLAN>`,
    `spotify-curate create-playlist --name <NAME> --source ${snapshotPath || "<SNAPSHOT>"} --order <PLAN>`,
  );

  return {
    analysis,
    ...(savedTo ? { savedTo } : {}),
    ...(snapshotPath ? { snapshotPath } : {}),
    ...(analysisPath ? { analysisPath } : {}),
    nextActions,
  };
}

export async function workflowPatch(params: {
  trackId: string;
  scope?: "track" | "artist" | "album";
  tags?: string[];
  culturalTags?: string[];
  year?: number;
  summary?: string;
  reason?: string;
  source?: "user" | "llm";
  repo?: MusicRepository;
}): Promise<{ patch: TrackPatch }> {
  if (!params.trackId) {
    throw new CliError({
      code: "MISSING_TRACK_ID",
      message: "Provide a Spotify entity ID to patch.",
      exitCode: EXIT_CODES.VALIDATION,
    });
  }
  const scope = params.scope || "track";
  const storageKey = scope === "track" ? params.trackId : `${scope}:${params.trackId}`;
  const repo = params.repo ?? createMusicRepository();
  const existing = await repo.patches.get(storageKey);
  const merged = TrackPatchSchema.parse({
    ...existing,
    trackId: params.trackId,
    scope,
    ...(params.tags?.length ? { tags: params.tags } : {}),
    ...(params.culturalTags?.length ? { culturalTags: params.culturalTags } : {}),
    ...(params.year ? { year: params.year } : {}),
    ...(params.summary ? { summary: params.summary } : {}),
    source: params.source || "user",
    reason: params.reason || existing?.reason || "",
    updatedAt: new Date().toISOString(),
  });
  await repo.patches.save(storageKey, merged);
  return { patch: merged };
}

async function readPatchBatchInput(fromPath: string): Promise<BatchPatchEntry[]> {
  let rawEntries: unknown[];
  try {
    if (fromPath !== "-") {
      const raw = (await readFile(resolve(fromPath), "utf8")).trim();
      if (!raw) return [];
      rawEntries = raw.startsWith("[")
        ? ((await readJsonFile<unknown[]>(fromPath)) ?? [])
        : raw
            .split(/\r?\n/)
            .map((line) => line.trim())
            .filter(Boolean)
            .map((line) => JSON.parse(line) as unknown);
    } else {
      const chunks: Buffer[] = [];
      for await (const chunk of process.stdin) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      }
      const text = Buffer.concat(chunks).toString("utf8").trim();
      if (!text) return [];
      rawEntries = text.startsWith("[")
        ? (JSON.parse(text) as unknown[])
        : text
            .split(/\r?\n/)
            .map((line) => line.trim())
            .filter(Boolean)
            .map((line) => JSON.parse(line) as unknown);
    }
    return rawEntries.map((item) => BatchPatchEntrySchema.parse(item));
  } catch (error) {
    if (error instanceof ZodError) {
      const detail = error.issues
        .map((issue) => `${issue.path.join(".") || "entry"}: ${issue.message}`)
        .join("; ");
      throw new CliError({
        code: "VALIDATION_ERROR",
        message: detail || "Invalid patch batch entry.",
        exitCode: EXIT_CODES.VALIDATION,
        fixCommand: "spotify-curate schema patch-batch",
      });
    }
    if (error instanceof SyntaxError) {
      throw new CliError({
        code: "VALIDATION_ERROR",
        message: `Invalid JSON in patch batch: ${error.message}`,
        exitCode: EXIT_CODES.VALIDATION,
        fixCommand: "spotify-curate schema patch-batch",
      });
    }
    throw error;
  }
}

export async function workflowPatchBatch(params: {
  fromPath: string;
  defaultScope?: "track" | "artist" | "album";
  defaultSource?: "user" | "llm";
  repo?: MusicRepository;
}): Promise<{ count: number; patches: TrackPatch[] }> {
  const entries = await readPatchBatchInput(params.fromPath);
  const repo = params.repo ?? createMusicRepository();
  const patches: TrackPatch[] = [];
  for (const entry of entries) {
    const entityId = entry.trackId || entry.id || "";
    const { patch } = await workflowPatch({
      trackId: entityId,
      scope: entry.scope || params.defaultScope || "track",
      tags: entry.tags,
      culturalTags: entry.culturalTags,
      year: entry.year,
      summary: entry.summary,
      reason: entry.reason,
      source: entry.source || params.defaultSource || "user",
      repo,
    });
    patches.push(patch);
  }
  return { count: patches.length, patches };
}
