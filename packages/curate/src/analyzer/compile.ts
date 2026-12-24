import type { AnalysisPack, AnalyzedTrack, PlaylistDocument } from "../schemas.ts";
import { detectAndAutoPatchConflicts } from "./gold/conflicts.ts";
import { buildCatalogHierarchy } from "./gold/hierarchy.ts";
import { computeGainCutoffs, deriveIntensity } from "./gold/intensity.ts";
import { extractLyricArc } from "./gold/lyrics.ts";
import { computeGlobalMotifs, computePlaylistMotifs } from "./gold/motifs.ts";
import { analyzePlaylistOrder } from "./gold/order.ts";
import { type BronzeInputs, buildSilverModel, sanitizeUntrustedText } from "./silver/normalize.ts";

export type CompileInputs = BronzeInputs;

function deriveEra(year: number | null): string {
  if (!year) return "unknown";
  if (year < 1990) return "pre-1990s";
  return `${Math.floor(year / 10) * 10}s`;
}

/**
 * Medallion playlist compiler: Bronze (snapshot + cache + patches) -> Silver (normalized
 * canonical entities) -> Gold (independent track features & playlist marts).
 */
export function compilePlaylistAnalysis(
  playlist: PlaylistDocument,
  inputs: CompileInputs = {},
): AnalysisPack {
  // 1. Silver: normalize entities, apply survivorship, sanitize untrusted strings
  const silver = buildSilverModel(playlist, inputs);

  // 2. Gold track-level feature passes
  const gainCutoffs = computeGainCutoffs(
    silver.tracks.map((t) => t.gain).filter((g): g is number => g !== null),
  );
  const lyricInputs = silver.tracks.map((t) => ({
    trackId: t.item.trackId,
    primaryArtist: t.artists[0] || "",
    plainLyrics: t.plainLyrics,
  }));
  const motifsByTrack = computePlaylistMotifs(lyricInputs);

  let lyricsTracks = 0;
  let summarizedTracks = 0;
  let bpmCount = 0;
  let intensityCount = 0;

  const analyzedItems: AnalyzedTrack[] = silver.tracks.map((track) => {
    const intensity = deriveIntensity(track.gain, gainCutoffs);
    if (track.bpm !== null) bpmCount += 1;
    if (intensity !== null) intensityCount += 1;

    const audio: AnalyzedTrack["audio"] = {};
    if (track.bpm !== null) audio.bpm = track.bpm;
    if (intensity !== null) audio.intensity = intensity;

    const rawLyricArc = extractLyricArc(track.plainLyrics, track.artists[0]);
    const lyricArc = rawLyricArc
      ? {
          opening: sanitizeUntrustedText(rawLyricArc.opening, 180),
          chorus: rawLyricArc.chorus ? sanitizeUntrustedText(rawLyricArc.chorus, 180) : null,
          closing: rawLyricArc.closing ? sanitizeUntrustedText(rawLyricArc.closing, 180) : null,
        }
      : null;
    const motifs = (motifsByTrack.get(track.item.trackId) || []).map((m) =>
      sanitizeUntrustedText(m, 40),
    );

    if (lyricArc) lyricsTracks += 1;
    if (track.summary) summarizedTracks += 1;

    return {
      position: track.item.position,
      trackId: track.item.trackId,
      name: track.name,
      artists: track.artists,
      year: track.year,
      album: track.album,
      tags: track.tags,
      ...(Object.keys(audio).length > 0 ? { audio } : {}),
      ...(motifs.length > 0 ? { motifs } : {}),
      ...(track.folksonomy?.length ? { folksonomy: track.folksonomy } : {}),
      ...(track.culturalTags?.length ? { culturalTags: track.culturalTags } : {}),
      lyricArc,
      ...(track.summary ? { summary: track.summary } : {}),
      refs: {
        spotifyUrl: track.item.spotifyUrl || "",
      },
    };
  });

  // 3. Gold quality gate & playlist-level marts
  const { conflicts, autoPatchedCount } = detectAndAutoPatchConflicts(analyzedItems);
  const globalMotifs = computeGlobalMotifs(lyricInputs).map((entry) => ({
    ...entry,
    term: sanitizeUntrustedText(entry.term, 40),
  }));
  const orderAnalysis = analyzePlaylistOrder(analyzedItems);
  const hierarchy = buildCatalogHierarchy(analyzedItems, silver.artists, silver.albums);

  const eras = new Map<string, number>();
  const tagCounts = new Map<string, number>();
  let taggedTracks = 0;

  for (const item of analyzedItems) {
    const era = deriveEra(item.year);
    eras.set(era, (eras.get(era) || 0) + 1);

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
      tagCounts.set(tag, (tagCounts.get(tag) || 0) + 1);
    }
  }

  const artistList = Object.values(silver.artists);
  const albumList = Object.values(silver.albums);
  const unresolvedConflicts = conflicts.filter((c) => !c.autoPatched).length;

  return {
    schemaVersion: 1,
    kind: "playlist-analysis",
    playlist: silver.playlist,
    manifest: {
      totalTracks: playlist.items.length,
      taggedTracks,
      lyricsTracks,
      summarizedTracks,
      patchedTracks: silver.manualPatchCount + autoPatchedCount,
      bpmCount,
      intensityCount,
      totalAlbums: albumList.length,
      labeledAlbums: albumList.filter((a) => Boolean(a.label)).length,
      usableArtists: artistList.filter((a) => a.tags.length > 0).length,
      totalCreditedArtists: artistList.length,
      unresolvedConflicts,
    },
    stats: {
      totalTracks: playlist.items.length,
      uniquePrimaryArtists: silver.primaryCounts.size,
      uniqueCreditedArtists: artistList.length,
      uniqueAlbums: albumList.length,
      topArtistsByCount: [...silver.primaryCounts.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, 12)
        .map(([name, count]) => ({ name, count })),
      eras: Object.fromEntries(eras),
      tags: Object.fromEntries(tagCounts),
    },
    globalMotifs,
    orderAnalysis,
    hierarchy,
    artists: silver.artists,
    albums: silver.albums,
    items: analyzedItems,
    conflicts,
  };
}
