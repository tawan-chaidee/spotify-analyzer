import type {
  AnalysisPack,
  AnalyzedTrack,
  CachedEntity,
  Confidence,
  PlaylistDocument,
  TrackPatch,
} from "../schemas.ts";
import { detectAndAutoPatchConflicts } from "./conflicts.ts";
import { computeGainCutoffs, deriveIntensity } from "./intensity.ts";
import { extractLyricArc } from "./lyrics.ts";
import { computePlaylistMotifs } from "./motifs.ts";
import { labelFromCopyright, normalizeSceneTag } from "./tags.ts";

function deriveEra(year: number | null): string {
  if (!year) return "unknown";
  if (year < 1990) return "pre-1990s";
  return `${Math.floor(year / 10) * 10}s`;
}

function getStringField(
  entity: CachedEntity | undefined,
  sources: string[],
  field: string,
): string {
  if (!entity) return "";
  for (const sourceId of sources) {
    const val = entity.sources[sourceId]?.data?.[field];
    if (typeof val === "string" && val.trim()) return val.trim();
  }
  return "";
}

function getNumberField(
  entity: CachedEntity | undefined,
  sources: string[],
  field: string,
): number | null {
  if (!entity) return null;
  for (const sourceId of sources) {
    const val = entity.sources[sourceId]?.data?.[field];
    if (typeof val === "number" && Number.isFinite(val)) return val;
  }
  return null;
}

function extractArtistTags(entity: CachedEntity | undefined): {
  tags: string[];
  confidence: Confidence | null;
} {
  const wiki = entity?.sources?.wikipedia;
  if (!wiki || wiki.confidence === "low") {
    return { tags: [], confidence: wiki?.confidence ?? null };
  }
  const rawTags = Array.isArray(wiki.data.tags) ? wiki.data.tags : [];
  const normalized = rawTags
    .map((tag) => normalizeSceneTag(typeof tag === "string" ? tag : ""))
    .filter((tag): tag is string => Boolean(tag));
  return {
    tags: [...new Set(normalized)],
    confidence: wiki.confidence ?? null,
  };
}

export interface CompileInputs {
  cachedTracks?: Record<string, CachedEntity>;
  cachedAlbums?: Record<string, CachedEntity>;
  cachedArtists?: Record<string, CachedEntity>;
  patches?: Record<string, TrackPatch>;
}

export function compilePlaylistAnalysis(
  playlist: PlaylistDocument,
  inputs: CompileInputs = {},
): AnalysisPack {
  const cachedTracks = inputs.cachedTracks || {};
  const cachedAlbums = inputs.cachedAlbums || {};
  const cachedArtists = inputs.cachedArtists || {};
  const patches = inputs.patches || {};

  const primaryCounts = new Map<string, number>();
  const artistRegistry = new Map<string, AnalysisPack["artists"][string]>();
  const albumRegistry = new Map<string, AnalysisPack["albums"][string]>();

  for (const item of playlist.items) {
    const names = item.artists;
    const ids = item.artistIds;
    if (names[0]) {
      primaryCounts.set(names[0], (primaryCounts.get(names[0]) || 0) + 1);
    }

    const count = Math.max(names.length, ids.length);
    for (let i = 0; i < count; i += 1) {
      const name = names[i] || "Unknown artist";
      const id = ids[i] || `name:${name}`;
      const existing = artistRegistry.get(id) || {
        id,
        name,
        trackCount: 0,
        ...extractArtistTags(cachedArtists[id]),
      };
      existing.trackCount += 1;
      artistRegistry.set(id, existing);
    }

    if (item.albumId || item.albumName) {
      const albumId = item.albumId || `name:${item.albumName}`;
      const albumCache = cachedAlbums[albumId];
      const deezerLabel = getStringField(albumCache, ["deezer-album"], "label");
      const copyrightLabel = labelFromCopyright(
        getStringField(albumCache, ["itunes-album"], "copyright"),
      );
      const existingAlbum = albumRegistry.get(albumId) || {
        id: albumId,
        name: item.albumName || "Unknown album",
        artist: names[0] || "Unknown artist",
        type: getStringField(albumCache, ["deezer-album"], "recordType") || item.albumType || "",
        releaseDate:
          getStringField(albumCache, ["itunes-album", "deezer-album"], "releaseDate") ||
          item.releaseDate ||
          "",
        totalTracks: getNumberField(albumCache, ["itunes-album", "deezer-album"], "totalTracks"),
        label: deezerLabel || copyrightLabel,
        // Declarative survivorship: prefer iTunes album genre, ignore Deezer generic album genre
        genre: getStringField(albumCache, ["itunes-album"], "genre"),
        trackCount: 0,
        refs: {
          spotifyUrl: item.albumUrl || "",
          appleMusicUrl: getStringField(albumCache, ["itunes-album"], "appleMusicUrl"),
          deezerUrl: getStringField(albumCache, ["deezer-album"], "deezerUrl"),
        },
      };
      existingAlbum.trackCount += 1;
      albumRegistry.set(albumId, existingAlbum);
    }
  }

  const allGains = playlist.items
    .map((item) => getNumberField(cachedTracks[item.trackId], ["deezer-track"], "gain"))
    .filter((gain): gain is number => gain !== null);
  const gainCutoffs = computeGainCutoffs(allGains);

  const motifsByTrack = computePlaylistMotifs(
    playlist.items.map((item) => ({
      trackId: item.trackId,
      plainLyrics: getStringField(cachedTracks[item.trackId], ["lrclib"], "plainLyrics"),
    })),
  );

  let lyricsTracks = 0;
  let summarizedTracks = 0;
  let bpmCount = 0;
  let intensityCount = 0;
  let manualPatchCount = 0;

  const analyzedItems: AnalyzedTrack[] = playlist.items.map((item) => {
    const names = item.artists;
    const ids = item.artistIds;
    const trackCache = cachedTracks[item.trackId];
    const patch = patches[item.trackId];
    if (patch) manualPatchCount += 1;

    const albumId = item.albumId || (item.albumName ? `name:${item.albumName}` : "");
    const albumMeta = albumId ? albumRegistry.get(albumId) || null : null;

    const spotifyYear = Number((item.releaseDate || "").slice(0, 4)) || null;
    const extDate = getStringField(trackCache, ["deezer-track", "itunes-track"], "releaseDate");
    const extYear = Number(extDate.slice(0, 4)) || null;
    const computedYear =
      item.albumType === "compilation" && extYear && spotifyYear
        ? Math.min(spotifyYear, extYear)
        : spotifyYear || extYear;
    const year = patch?.year ?? computedYear;

    const artistTags = [...new Set(ids.flatMap((id) => artistRegistry.get(id)?.tags || []))];
    const trackTag = normalizeSceneTag(getStringField(trackCache, ["itunes-track"], "genre"));
    const albumTag = albumMeta?.genre ? normalizeSceneTag(albumMeta.genre) : null;
    const patchTags = (patch?.tags || [])
      .map((t) => normalizeSceneTag(t) || t.trim().toLowerCase())
      .filter(Boolean);

    const tags: AnalyzedTrack["tags"] = {};
    if (patchTags.length > 0) tags.patch = [...new Set(patchTags)];
    if (trackTag) tags.track = trackTag;
    if (albumTag && albumTag !== trackTag) tags.album = albumTag;
    if (artistTags.length > 0) tags.artist = artistTags;

    const rawBpm = getNumberField(trackCache, ["deezer-track"], "bpm");
    const bpm = rawBpm && rawBpm > 0 ? rawBpm : null;
    const gain = getNumberField(trackCache, ["deezer-track"], "gain");
    const intensity = deriveIntensity(gain, gainCutoffs);

    if (bpm !== null) bpmCount += 1;
    if (intensity !== null) intensityCount += 1;

    const audio: AnalyzedTrack["audio"] = {};
    if (bpm !== null) audio.bpm = bpm;
    if (intensity !== null) audio.intensity = intensity;

    const plainLyrics = getStringField(trackCache, ["lrclib"], "plainLyrics");
    const lyricArc = extractLyricArc(plainLyrics, names[0]);
    const motifs = motifsByTrack.get(item.trackId) || [];
    const summary =
      patch?.summary ||
      getStringField(trackCache, ["lrclib", "itunes-track"], "summary") ||
      undefined;

    if (lyricArc) lyricsTracks += 1;
    if (summary) summarizedTracks += 1;

    return {
      position: item.position,
      trackId: item.trackId,
      name: item.name,
      artists: names,
      year,
      album: albumMeta
        ? {
            id: albumMeta.id,
            name: albumMeta.name,
            type: albumMeta.type,
            trackNumber: item.trackNumber || null,
            ...(albumMeta.label ? { label: albumMeta.label } : {}),
          }
        : null,
      tags,
      ...(Object.keys(audio).length > 0 ? { audio } : {}),
      ...(motifs.length > 0 ? { motifs } : {}),
      lyricArc,
      ...(summary ? { summary } : {}),
      refs: {
        spotifyUrl: item.spotifyUrl || "",
      },
    };
  });

  const { conflicts, autoPatchedCount } = detectAndAutoPatchConflicts(analyzedItems);

  const eras: Record<string, number> = {};
  const tagCounts: Record<string, number> = {};
  let taggedTracks = 0;

  for (const item of analyzedItems) {
    const era = deriveEra(item.year);
    eras[era] = (eras[era] || 0) + 1;

    const uniqueTags = [
      ...new Set([
        ...(item.tags.patch || []),
        ...(item.tags.track ? [item.tags.track] : []),
        ...(item.tags.album ? [item.tags.album] : []),
        ...(item.tags.artist || []),
      ]),
    ];
    if (uniqueTags.length > 0) taggedTracks += 1;
    for (const tag of uniqueTags) {
      tagCounts[tag] = (tagCounts[tag] || 0) + 1;
    }
  }

  const unresolvedConflicts = conflicts.filter((c) => !c.autoPatched).length;

  return {
    schemaVersion: 1,
    kind: "playlist-analysis",
    playlist: playlist.playlist,
    manifest: {
      totalTracks: playlist.items.length,
      taggedTracks,
      lyricsTracks,
      summarizedTracks,
      patchedTracks: manualPatchCount + autoPatchedCount,
      bpmCount,
      intensityCount,
      totalAlbums: albumRegistry.size,
      labeledAlbums: [...albumRegistry.values()].filter((a) => Boolean(a.label)).length,
      usableArtists: [...artistRegistry.values()].filter((a) => a.tags.length > 0).length,
      totalCreditedArtists: artistRegistry.size,
      unresolvedConflicts,
    },
    stats: {
      totalTracks: playlist.items.length,
      uniquePrimaryArtists: primaryCounts.size,
      uniqueCreditedArtists: artistRegistry.size,
      uniqueAlbums: albumRegistry.size,
      topArtistsByCount: [...primaryCounts.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, 12)
        .map(([name, count]) => ({ name, count })),
      eras,
      tags: tagCounts,
    },
    artists: Object.fromEntries(artistRegistry.entries()),
    albums: Object.fromEntries(albumRegistry.entries()),
    items: analyzedItems,
    conflicts,
  };
}
