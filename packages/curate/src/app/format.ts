import type { CollectorRunSummary } from "../harness/collector.ts";
import type { AnalysisPack, OrderAnalysis, PlaylistDocument } from "../schemas.ts";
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
  const { manifest, stats, globalMotifs, orderAnalysis, hierarchy } = analysis;
  const topMotifs = globalMotifs
    .slice(0, 12)
    .map((m) => `${m.term}(${m.artistCount}a/${m.trackCount}t)`)
    .join(", ");
  const subgenreCounts = new Map<string, number>();
  for (const artist of hierarchy) {
    for (const sub of artist.subgenres || []) {
      subgenreCounts.set(sub, (subgenreCounts.get(sub) || 0) + artist.trackCount);
    }
  }
  const topSubgenres = [...subgenreCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 8)
    .map(([s, c]) => `${s}=${c}`)
    .join(", ");
  const blockSummary = orderAnalysis.artistBlocks
    .slice(0, 5)
    .map((b) => `${b.artist}(#${b.startPosition + 1}-#${b.endPosition + 1})`)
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
    ...(topSubgenres ? [`Subgenres: ${topSubgenres}`] : []),
    `Lyrics: ${manifest.lyricsTracks}/${manifest.totalTracks} tracks (summaries: ${manifest.summarizedTracks}/${manifest.totalTracks})`,
    ...(topMotifs ? [`Global motifs: ${topMotifs}`] : []),
    `Order: ${Math.round(orderAnalysis.clumpingRatio * 100)}% same-artist transitions (${orderAnalysis.artistBlocks.length} artist blocks, ${orderAnalysis.intensityJumps.length} intensity jumps, ${orderAnalysis.bpmJumps.length} BPM jumps, ${orderAnalysis.albumOrderStreaks.length} album streaks)`,
    ...(blockSummary ? [`Artist blocks: ${blockSummary}`] : []),
    `Audio: BPM ${manifest.bpmCount}/${manifest.totalTracks}, intensity ${manifest.intensityCount}/${manifest.totalTracks}`,
    `Conflicts: ${manifest.unresolvedConflicts} unresolved (${analysis.conflicts.length - manifest.unresolvedConflicts} auto-patched)`,
  ];
  if (savedTo) lines.push(`Wrote ${savedTo}`);
  return lines.join("\n");
}

export function formatHierarchyHuman(analysis: AnalysisPack, savedTo?: string): string {
  const lines: string[] = [
    `Playlist: ${analysis.playlist.name} (${analysis.manifest.totalTracks} tracks · ${analysis.hierarchy.length} artists)`,
    "",
  ];
  for (const artist of analysis.hierarchy) {
    const meta = [
      artist.origin ? artist.origin : "",
      artist.subgenres?.length ? artist.subgenres.join(", ") : "",
    ]
      .filter(Boolean)
      .join(" · ");
    lines.push(`${artist.name} (${artist.trackCount}t)${meta ? ` — ${meta}` : ""}`);
    for (const album of artist.albums) {
      const year = album.year ? ` (${album.year})` : "";
      lines.push(`  • ${album.name}${year} [${album.trackCount}t]`);
      for (const track of album.tracks) {
        const bpm = track.audio?.bpm ? `, ${Math.round(track.audio.bpm)} BPM` : "";
        const intensity = track.audio?.intensity ? `, ${track.audio.intensity}` : "";
        lines.push(`      #${track.position + 1} ${track.name}${bpm}${intensity}`);
      }
    }
  }
  if (savedTo) lines.push("", `Wrote ${savedTo}`);
  return lines.join("\n");
}

export function formatCompactAnalyzeHuman(
  analysis: AnalysisPack,
  meta?: { savedTo?: string; snapshotPath?: string; analysisPath?: string; nextActions?: string[] },
): string {
  const header = formatAnalyzeHuman(analysis, meta?.savedTo);
  const tracks = analysis.items.map((item) => {
    const tags = [
      ...(item.tags.patch || []),
      ...(item.tags.track ? [item.tags.track] : []),
      ...(item.tags.album ? [item.tags.album] : []),
      ...(item.tags.artist || []),
    ];
    const uniqueTags = [...new Set(tags)].slice(0, 3).join(",");
    const motifs = (item.motifs || []).slice(0, 3).join(",");
    const bpm = item.audio?.bpm ? `${Math.round(item.audio.bpm)}bpm` : "-";
    const intensity = item.audio?.intensity || "-";
    const year = item.year || "-";
    return `${String(item.position + 1).padStart(2, "0")} | ${item.trackId} | ${item.artists[0] || "?"} — ${item.name} | ${year} | ${bpm} | ${intensity} | ${uniqueTags || "-"} | ${motifs || "-"}`;
  });
  const lines = [
    header,
    "",
    "Tracks (pos | id | artist — title | year | bpm | energy | tags | motifs):",
    ...tracks,
  ];
  if (meta?.snapshotPath) lines.push("", `Snapshot: ${meta.snapshotPath}`);
  if (meta?.analysisPath && meta.analysisPath !== meta.savedTo) {
    lines.push(`Analysis: ${meta.analysisPath}`);
  }
  if (meta?.nextActions?.length) {
    lines.push("", "Next:", ...meta.nextActions.map((cmd) => `  ${cmd}`));
  }
  return lines.join("\n");
}

export function formatOrderDiffHuman(before: OrderAnalysis, after: OrderAnalysis): string {
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  return [
    `Order diff:`,
    `  clumping: ${pct(before.clumpingRatio)} -> ${pct(after.clumpingRatio)}`,
    `  artist blocks: ${before.artistBlocks.length} -> ${after.artistBlocks.length}`,
    `  intensity jumps: ${before.intensityJumps.length} -> ${after.intensityJumps.length}`,
    `  BPM jumps: ${before.bpmJumps.length} -> ${after.bpmJumps.length}`,
    `  album streaks: ${before.albumOrderStreaks.length} -> ${after.albumOrderStreaks.length}`,
  ].join("\n");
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
  orderDiff?: { before: OrderAnalysis; after: OrderAnalysis };
  confirmToken?: string;
}): string {
  const header = [
    `Dry run for ${params.playlistName} (${params.playlistId})`,
    `Snapshot: ${params.snapshotId}`,
    `Planned block/item moves: ${params.moveCount}`,
    ...(params.orderDiff
      ? [formatOrderDiffHuman(params.orderDiff.before, params.orderDiff.after)]
      : []),
    ...(params.confirmToken
      ? [
          `Confirm token: ${params.confirmToken} (pass --yes --confirm ${params.confirmToken} to apply)`,
        ]
      : []),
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
  confirmToken?: string;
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
    res.confirmToken
      ? `Pass --yes --confirm ${res.confirmToken} to delete.`
      : "Pass --yes to delete.",
  ].join("\n");
}
