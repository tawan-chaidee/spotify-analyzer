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
  type PlaylistDocument,
  type TrackPatch,
  TrackPatchSchema,
} from "../../schemas.ts";
import type { CacheScope } from "../../storage/paths.ts";
import { createMusicRepository, type MusicRepository } from "../../storage/repository.ts";
import { writeJsonFile } from "../../storage/snapshots.ts";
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
  onProgress?: (msg: string) => void;
  onProgressEvent?: (event: CollectorProgressEvent<CacheScope>) => void;
  repo?: MusicRepository;
}): Promise<{
  analysis: AnalysisPack;
  savedTo?: string;
  nextActions: string[];
}> {
  const repo = params.repo ?? createMusicRepository();
  const playlist = await resolveTarget(params.target, params.sourcePath);
  if (params.enrich) {
    await workflowEnrich({
      target: params.target,
      sourcePath: params.sourcePath,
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
  });

  const savedTo = params.outputPath ? await writeJsonFile(params.outputPath, analysis) : undefined;

  const nextActions: string[] = [];
  if (analysis.manifest.unresolvedConflicts > 0) {
    nextActions.push("spotify-curate patch <TRACK_ID> --tags <tag1,tag2> --reason <text>");
  }
  nextActions.push(
    "spotify-curate create-playlist --name <NAME> --source <SNAPSHOT> --order <PLAN>",
    `spotify-curate reorder ${playlist.playlist.id} --order <PLAN> --view final`,
  );

  return { analysis, ...(savedTo ? { savedTo } : {}), nextActions };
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
