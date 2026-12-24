import type { CollectorRunSummary } from "../harness/collector.ts";
import type { AnalysisPack, PlaylistDocument } from "../schemas.ts";
import type { UserPlaylistSummary } from "../spotify/client.ts";
import type { DescribedMove } from "../spotify/reorder.ts";
import type { CacheScope } from "../storage/paths.ts";

export function formatPlaylistsHuman(playlists: UserPlaylistSummary[]): string {
  if (playlists.length === 0) {
    return "No playlists found. You can still inspect virtual targets: top:4w, top:6m, top:1y, liked.";
  }
  return [
    `Playlists (${playlists.length}):`,
    ...playlists.map(
      (p, idx) =>
        `${String(idx + 1).padStart(2, " ")}. ${p.name} (${p.totalTracks} tracks, ${p.isPublic ? "public" : "private"}) — ${p.id}`,
    ),
    "",
    "Virtual targets: top:4w, top:6m, top:1y, liked",
  ].join("\n");
}

export function formatInspectHuman(playlist: PlaylistDocument, savedTo?: string): string {
  const lines = [
    `${playlist.playlist.name} (${playlist.items.length} tracks)`,
    `Target: ${playlist.playlist.id}`,
    `Snapshot: ${playlist.playlist.snapshotId}`,
    "",
    ...playlist.items.map(
      (i) => `${String(i.position + 1).padStart(3, "0")}  ${i.name} — ${i.artists.join(", ")}`,
    ),
  ];
  if (savedTo) lines.push("", `Wrote ${savedTo}`);
  return lines.join("\n");
}

export function formatEnrichHuman(
  runs: CollectorRunSummary<CacheScope>[],
  totalRequests: number,
): string {
  const lines = runs.map(
    (r) =>
      `${r.collector} (${r.scope}): ${r.hits} hits / ${r.requests} reqs (${r.cached} cached, ${r.transientErrors} errors, ${r.skipped} skipped)`,
  );
  lines.push(`Total requests: ${totalRequests}`);
  return lines.join("\n");
}

export function formatAnalyzeHuman(analysis: AnalysisPack, savedTo?: string): string {
  const { manifest, stats, globalMotifs, orderAnalysis } = analysis;
  const topMotifs = globalMotifs
    .slice(0, 12)
    .map((m) => `${m.term}(${m.artistCount}a/${m.trackCount}t)`)
    .join(", ");
  const lines = [
    `Playlist: ${analysis.playlist.name} (${manifest.totalTracks} tracks)`,
    `Artists: ${stats.uniquePrimaryArtists} primary, ${stats.uniqueCreditedArtists} credited`,
    `Albums: ${manifest.totalAlbums} unique (${manifest.labeledAlbums} with label)`,
    `Eras: ${Object.entries(stats.eras)
      .map(([e, c]) => `${e}=${c}`)
      .join(", ")}`,
    `Tags: ${
      Object.entries(stats.tags)
        .map(([t, c]) => `${t}=${c}`)
        .join(", ") || "none"
    } (${manifest.taggedTracks}/${manifest.totalTracks} tracks, ${manifest.patchedTracks} patched)`,
    `Lyrics: ${manifest.lyricsTracks}/${manifest.totalTracks} tracks (summaries: ${manifest.summarizedTracks}/${manifest.totalTracks})`,
    ...(topMotifs ? [`Global motifs: ${topMotifs}`] : []),
    `Order: ${Math.round(orderAnalysis.clumpingRatio * 100)}% same-artist transitions (${orderAnalysis.artistBlocks.length} artist blocks, ${orderAnalysis.intensityJumps.length} intensity jumps, ${orderAnalysis.albumOrderStreaks.length} album streaks)`,
    `Audio: BPM ${manifest.bpmCount}/${manifest.totalTracks}, intensity ${manifest.intensityCount}/${manifest.totalTracks}`,
    `Conflicts: ${manifest.unresolvedConflicts} unresolved (${analysis.conflicts.length - manifest.unresolvedConflicts} auto-patched)`,
  ];
  if (savedTo) lines.push(`Wrote ${savedTo}`);
  return lines.join("\n");
}

export function formatReorderDryRunHuman(params: {
  playlistName: string;
  playlistId: string;
  snapshotId: string;
  moveCount: number;
  view: "moves" | "final";
  moves: DescribedMove[];
  finalOrder: Array<{
    finalPosition: number;
    originalPosition: number;
    name: string;
    artists: string[];
  }>;
}): string {
  const header = [
    `Dry run for ${params.playlistName} (${params.playlistId})`,
    `Snapshot: ${params.snapshotId}`,
    `Planned block/item moves: ${params.moveCount}`,
    "",
  ];
  if (params.view === "final") {
    return [
      ...header,
      ...params.finalOrder.map(
        (item) =>
          `${String(item.finalPosition + 1).padStart(3, "0")}  ${item.name} — ${item.artists.join(", ")} (from #${item.originalPosition})`,
      ),
    ].join("\n");
  }
  return [
    ...header,
    ...(params.moves.length
      ? params.moves.map(
          (m) =>
            `${String(m.step).padStart(2, "0")}. Move ${m.name} (${m.rangeLength} item${m.rangeLength > 1 ? "s" : ""}) ${m.from} -> ${m.to}`,
        )
      : ["Playlist is already in the desired order."]),
  ].join("\n");
}

export function formatReorderAppliedHuman(res: {
  appliedMoves: number;
  playlistId: string;
  previousSnapshotId: string;
  snapshotId: string;
  verified: boolean;
  backupPath: string;
}): string {
  return [
    `Applied ${res.appliedMoves} moves to ${res.playlistId}.`,
    `Previous snapshot: ${res.previousSnapshotId}`,
    `Current snapshot: ${res.snapshotId}`,
    `Live track-ID sequence verified: ${res.verified ? "yes" : "NO (mismatch!)"}`,
    `Backup: ${res.backupPath}`,
  ].join("\n");
}

export function formatRemoveTracksDryRunHuman(res: {
  playlistName: string;
  playlistId: string;
  removeCount: number;
  tracksToRemove: Array<{
    position: number;
    trackId: string;
    name: string;
    artists: string[];
  }>;
}): string {
  return [
    `Dry run: would remove ${res.removeCount} track(s) from ${res.playlistName} (${res.playlistId}):`,
    ...res.tracksToRemove.map(
      (t) => `  #${t.position + 1} ${t.name} — ${t.artists.join(", ")} (${t.trackId})`,
    ),
    "Pass --yes to delete.",
  ].join("\n");
}
