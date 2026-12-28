import { z } from "zod";

export const RawPlaylistItemSchema = z
  .object({
    position: z.number().int().nonnegative(),
    trackId: z.string().optional().default(""),
    uri: z.string().optional().default(""),
    type: z.string().optional().default("track"),
    name: z.string().optional().default("Unavailable item"),
    durationMs: z.coerce.number().optional().default(0),
    explicit: z.boolean().optional().default(false),
    discNumber: z.coerce.number().optional().default(0),
    trackNumber: z.coerce.number().optional().default(0),
    artistIds: z.array(z.string()).optional().default([]),
    artists: z.array(z.string()).optional(),
    artistNames: z.array(z.string()).optional(),
    albumId: z.string().optional().default(""),
    albumName: z.string().optional().default(""),
    albumType: z.string().optional().default(""),
    albumImageUrl: z.string().optional().default(""),
    albumUrl: z.string().optional().default(""),
    releaseDate: z.string().optional().default(""),
    releaseDatePrecision: z.string().optional().default(""),
    addedAt: z.string().optional().default(""),
    addedBy: z.string().optional().default(""),
    isrc: z.string().optional().default(""),
    isPlayable: z.boolean().nullable().optional().default(null),
    isLocal: z.boolean().optional().default(false),
    spotifyUrl: z.string().optional().default(""),
    availableMarketCount: z.coerce.number().optional().default(0),
  })
  .transform((item) => {
    const resolvedArtists = item.artistNames?.length ? item.artistNames : (item.artists ?? []);
    const inferredTrackId =
      item.trackId ||
      (item.uri.startsWith("spotify:track:")
        ? item.uri.slice("spotify:track:".length)
        : item.uri.startsWith("spotify:episode:")
          ? item.uri.slice("spotify:episode:".length)
          : "");
    return {
      position: item.position,
      trackId: inferredTrackId,
      uri: item.uri,
      type: item.type,
      name: item.name,
      durationMs: Number.isFinite(item.durationMs) ? item.durationMs : 0,
      explicit: Boolean(item.explicit),
      discNumber: Number.isFinite(item.discNumber) ? item.discNumber : 0,
      trackNumber: Number.isFinite(item.trackNumber) ? item.trackNumber : 0,
      artistIds: item.artistIds,
      artists: resolvedArtists,
      albumId: item.albumId,
      albumName: item.albumName,
      albumType: item.albumType,
      albumImageUrl: item.albumImageUrl,
      albumUrl: item.albumUrl,
      releaseDate: item.releaseDate,
      releaseDatePrecision: item.releaseDatePrecision,
      addedAt: item.addedAt,
      addedBy: item.addedBy,
      isrc: item.isrc,
      isPlayable: item.isPlayable,
      isLocal: Boolean(item.isLocal),
      spotifyUrl: item.spotifyUrl,
      availableMarketCount: Number.isFinite(item.availableMarketCount)
        ? item.availableMarketCount
        : 0,
    };
  });

export type PlaylistItem = z.output<typeof RawPlaylistItemSchema>;

export const PlaylistMetadataSchema = z.object({
  id: z.string().min(1),
  name: z.string().optional().default("Untitled playlist"),
  ownerId: z.string().optional().default(""),
  snapshotId: z.string().min(1),
});

export type PlaylistMetadata = z.output<typeof PlaylistMetadataSchema>;

export const PlaylistDocumentSchema = z
  .object({
    schemaVersion: z.literal(1),
    playlist: PlaylistMetadataSchema,
    items: z.array(RawPlaylistItemSchema),
  })
  .superRefine((doc, ctx) => {
    const seen = new Set<number>();
    for (const item of doc.items) {
      if (seen.has(item.position)) {
        ctx.addIssue({
          code: "custom",
          message: `Duplicate item position ${item.position}.`,
        });
        return;
      }
      seen.add(item.position);
    }
    const sorted = [...doc.items].sort((a, b) => a.position - b.position);
    for (let i = 0; i < sorted.length; i += 1) {
      if (sorted[i].position !== i) {
        ctx.addIssue({
          code: "custom",
          message: "Playlist positions must be contiguous from zero.",
        });
        return;
      }
    }
  })
  .transform((doc) => ({
    ...doc,
    items: [...doc.items].sort((a, b) => a.position - b.position),
  }));

export type PlaylistDocument = z.output<typeof PlaylistDocumentSchema>;

export const ReorderPlanSchema = z
  .object({
    schemaVersion: z.literal(1).describe("Must be literal integer 1."),
    playlistId: z
      .string()
      .min(1)
      .describe("Target playlist.id matching the inspected/analyzed playlist."),
    baseSnapshotId: z
      .string()
      .min(1)
      .optional()
      .describe("Optional playlist.snapshotId optimistic concurrency lock."),
    desiredOrder: z
      .array(z.number().int().nonnegative())
      .optional()
      .describe(
        "1:1 permutation of 0-based original track positions (e.g. [1, 0, 2]). Handles duplicate tracks.",
      ),
    desiredTrackIds: z
      .array(z.string().min(1))
      .optional()
      .describe("1:1 permutation of trackId values (or spotify:track:<id> URIs)."),
  })
  .superRefine((plan, ctx) => {
    if (!plan.desiredOrder && !plan.desiredTrackIds) {
      ctx.addIssue({
        code: "custom",
        message: "Reorder plan must provide either desiredOrder or desiredTrackIds.",
      });
    }
  });

export type ReorderPlan = z.output<typeof ReorderPlanSchema>;

export const BatchPatchEntrySchema = z
  .object({
    trackId: z.string().min(1).optional().describe("Target track, artist, or album ID."),
    id: z.string().min(1).optional().describe("Alias for trackId when patching artists or albums."),
    scope: z
      .enum(["track", "artist", "album"])
      .optional()
      .describe("Entity scope (defaults to --scope flag or 'track')."),
    tags: z.array(z.string()).optional().describe("Override genre/scene tags."),
    culturalTags: z.array(z.string()).optional().describe("Cultural or scene tags."),
    year: z.number().int().min(1900).max(2100).optional().describe("Override release year (YYYY)."),
    summary: z.string().optional().describe("1-2 sentence vibe or cultural summary."),
    reason: z.string().optional().describe("Reason for applying this override."),
    source: z.enum(["user", "llm"]).optional().describe("Author of the override."),
  })
  .superRefine((entry, ctx) => {
    if (!entry.trackId && !entry.id) {
      ctx.addIssue({
        code: "custom",
        message: "Each patch entry must include trackId (or id).",
      });
    }
  });

export type BatchPatchEntry = z.output<typeof BatchPatchEntrySchema>;

export const ConfidenceSchema = z.enum(["high", "medium-high", "medium", "low"]);
export type Confidence = z.output<typeof ConfidenceSchema>;

export const TrackSignalsSchema = z.object({
  plainLyrics: z.string().optional(),
  genre: z.string().optional(),
  releaseDate: z.string().optional(),
  bpm: z.number().positive().nullable().optional(),
  gain: z.number().nullable().optional(),
  previewUrl: z.string().optional(),
  summary: z.string().nullable().optional(),
  folksonomy: z.array(z.string()).optional(),
});
export type TrackSignals = z.output<typeof TrackSignalsSchema>;

export const AlbumSignalsSchema = z.object({
  label: z.string().optional(),
  recordType: z.string().optional(),
  totalTracks: z.number().int().positive().nullable().optional(),
  genre: z.string().optional(),
  copyright: z.string().optional(),
  releaseDate: z.string().optional(),
  appleMusicUrl: z.string().optional(),
  deezerUrl: z.string().optional(),
  tags: z.array(z.string()).optional(),
  subgenres: z.array(z.string()).optional(),
  culturalTags: z.array(z.string()).optional(),
  description: z.string().optional(),
  extract: z.string().optional(),
  culturalContext: z.string().optional(),
  wikidataId: z.string().optional(),
  title: z.string().optional(),
  lang: z.string().optional(),
});
export type AlbumSignals = z.output<typeof AlbumSignalsSchema>;

export const ArtistSignalsSchema = z.object({
  tags: z.array(z.string()).optional(),
  subgenres: z.array(z.string()).optional(),
  culturalTags: z.array(z.string()).optional(),
  folksonomy: z.array(z.string()).optional(),
  origin: z.string().optional(),
  description: z.string().optional(),
  extract: z.string().optional(),
  culturalContext: z.string().optional(),
  wikidataId: z.string().optional(),
  title: z.string().optional(),
  lang: z.string().optional(),
});
export type ArtistSignals = z.output<typeof ArtistSignalsSchema>;

export const SourceRecordSchema = z.object({
  source: z.string().min(1),
  fetchedAt: z.string(),
  confidence: ConfidenceSchema.optional(),
  data: z.record(z.string(), z.unknown()),
});
export type SourceRecord = z.output<typeof SourceRecordSchema>;

export const CachedEntitySchema = z.object({
  id: z.string().min(1),
  sources: z.record(z.string(), SourceRecordSchema),
});
export type CachedEntity = z.output<typeof CachedEntitySchema>;

export const TrackPatchSchema = z.object({
  trackId: z.string().min(1),
  scope: z.enum(["track", "artist", "album"]).optional().default("track"),
  tags: z.array(z.string()).optional(),
  culturalTags: z.array(z.string()).optional(),
  year: z.number().int().positive().optional(),
  summary: z.string().optional(),
  source: z.enum(["user", "llm", "auto"]).default("user"),
  reason: z.string().optional().default(""),
  updatedAt: z.string(),
});
export type TrackPatch = z.output<typeof TrackPatchSchema>;

export const ConflictSchema = z.object({
  trackId: z.string(),
  position: z.number().int().nonnegative(),
  trackName: z.string(),
  artist: z.string(),
  artistId: z.string().optional(),
  albumId: z.string().optional(),
  kind: z.enum(["tag-conflict", "missing-tags", "missing-lyrics"]),
  detail: z.string(),
  autoPatched: z.boolean().default(false),
});
export type Conflict = z.output<typeof ConflictSchema>;

export const LyricArcSchema = z.object({
  opening: z.string(),
  chorus: z.string().nullable(),
  closing: z.string().nullable(),
});
export type LyricArc = z.output<typeof LyricArcSchema>;

export interface AnalyzedTrack {
  position: number;
  trackId: string;
  name: string;
  artists: string[];
  artistIds?: string[];
  year: number | null;
  album: {
    id: string;
    name: string;
    type: string;
    trackNumber: number | null;
    label?: string;
  } | null;
  tags: {
    patch?: string[];
    track?: string;
    album?: string;
    artist?: string[];
  };
  audio?: {
    bpm?: number;
    intensity?: "soft" | "mid" | "loud";
  };
  motifs?: string[];
  folksonomy?: string[];
  culturalTags?: string[];
  lyricArc: LyricArc | null;
  summary?: string;
  refs: {
    spotifyUrl: string;
  };
}

export interface GlobalMotif {
  term: string;
  trackCount: number;
  artistCount: number;
  count: number;
  score: number;
}

export interface OrderAnalysis {
  sameArtistTransitions: number;
  clumpingRatio: number;
  artistBlocks: Array<{
    artist: string;
    startPosition: number;
    endPosition: number;
    length: number;
  }>;
  intensityJumps: Array<{
    fromPosition: number;
    toPosition: number;
    fromTrack: string;
    toTrack: string;
    from: "soft" | "loud";
    to: "soft" | "loud";
  }>;
  bpmJumps: Array<{
    fromPosition: number;
    toPosition: number;
    fromTrack: string;
    toTrack: string;
    fromBpm: number;
    toBpm: number;
    delta: number;
  }>;
  albumOrderStreaks: Array<{
    album: string;
    artist: string;
    startPosition: number;
    endPosition: number;
    length: number;
  }>;
}

export interface CatalogArtistNode {
  id: string;
  name: string;
  trackCount: number;
  positions: number[];
  tags: string[];
  subgenres?: string[];
  culturalTags?: string[];
  origin?: string;
  description?: string;
  extract?: string;
  albums: Array<{
    albumIds: string[];
    name: string;
    year: number | null;
    label?: string;
    genre?: string;
    subgenres?: string[];
    culturalTags?: string[];
    description?: string;
    extract?: string;
    trackCount: number;
    tracks: Array<{
      position: number;
      trackId: string;
      name: string;
      year: number | null;
      trackNumber: number | null;
      audio?: {
        bpm?: number;
        intensity?: "soft" | "mid" | "loud";
      };
    }>;
  }>;
}

export interface AnalysisPack {
  schemaVersion: 1;
  kind: "playlist-analysis";
  playlist: PlaylistMetadata;
  manifest: {
    totalTracks: number;
    taggedTracks: number;
    lyricsTracks: number;
    summarizedTracks: number;
    patchedTracks: number;
    bpmCount: number;
    intensityCount: number;
    totalAlbums: number;
    labeledAlbums: number;
    usableArtists: number;
    totalCreditedArtists: number;
    unresolvedConflicts: number;
  };
  stats: {
    totalTracks: number;
    uniquePrimaryArtists: number;
    uniqueCreditedArtists: number;
    uniqueAlbums: number;
    topArtistsByCount: Array<{ name: string; count: number }>;
    eras: Record<string, number>;
    tags: Record<string, number>;
  };
  globalMotifs: GlobalMotif[];
  orderAnalysis: OrderAnalysis;
  hierarchy: CatalogArtistNode[];
  artists: Record<
    string,
    {
      id: string;
      name: string;
      trackCount: number;
      tags: string[];
      subgenres?: string[];
      culturalTags?: string[];
      folksonomy?: string[];
      origin?: string;
      description?: string;
      extract?: string;
      culturalContext?: string;
      wikidataId?: string;
      confidence: Confidence | null;
    }
  >;
  albums: Record<
    string,
    {
      id: string;
      name: string;
      artist: string;
      type: string;
      releaseDate: string;
      totalTracks: number | null;
      label: string;
      genre: string;
      tags?: string[];
      subgenres?: string[];
      culturalTags?: string[];
      description?: string;
      extract?: string;
      culturalContext?: string;
      wikidataId?: string;
      trackCount: number;
      refs: {
        spotifyUrl: string;
        appleMusicUrl: string;
        deezerUrl: string;
      };
    }
  >;
  items: AnalyzedTrack[];
  conflicts: Conflict[];
}
