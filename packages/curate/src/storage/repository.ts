import {
  type CachedEntity,
  createJsonEvidenceRepository,
  type EvidenceRepository,
  type SourceRecord,
} from "../harness/store.ts";
import {
  CachedEntitySchema,
  type Confidence,
  type TrackPatch,
  TrackPatchSchema,
} from "../schemas.ts";
import { type CacheScope, cacheScopeDir, patchesDir } from "./paths.ts";

export type MusicRepository = EvidenceRepository<CacheScope, TrackPatch>;

function upgradeLegacyEntity(id: string, raw: Record<string, unknown>): CachedEntity | null {
  const parsed = CachedEntitySchema.safeParse(raw);
  if (parsed.success) return parsed.data;

  const fetchedAt = typeof raw.fetchedAt === "string" ? raw.fetchedAt : new Date(0).toISOString();
  const ext =
    raw.external && typeof raw.external === "object"
      ? (raw.external as Record<string, unknown>)
      : null;
  if (!ext) return { id, sources: {} };

  const sources: Record<string, SourceRecord> = {};
  const confidence =
    ext.confidence === "high" ||
    ext.confidence === "medium-high" ||
    ext.confidence === "medium" ||
    ext.confidence === "low"
      ? (ext.confidence as Confidence)
      : undefined;

  if (ext.provider === "wikipedia") {
    sources.wikipedia = {
      source: "wikipedia",
      fetchedAt,
      confidence,
      data: {
        tags: Array.isArray(ext.tags) ? ext.tags : [],
        description: typeof ext.description === "string" ? ext.description : "",
        extract: typeof ext.extract === "string" ? ext.extract : "",
        wikidataId: typeof ext.wikidataId === "string" ? ext.wikidataId : "",
        title: typeof ext.title === "string" ? ext.title : "",
      },
    };
  } else if (ext.provider === "album-context") {
    const refs =
      ext.refs && typeof ext.refs === "object" ? (ext.refs as Record<string, unknown>) : {};
    if (ext.genre || ext.totalTracks || refs.appleMusicUrl || ext.copyright) {
      sources["itunes-album"] = {
        source: "itunes-album",
        fetchedAt,
        data: {
          genre: typeof ext.genre === "string" ? ext.genre : "",
          totalTracks: typeof ext.totalTracks === "number" ? ext.totalTracks : null,
          copyright: typeof ext.copyright === "string" ? ext.copyright : "",
          releaseDate: typeof ext.releaseDate === "string" ? ext.releaseDate : "",
          appleMusicUrl: typeof refs.appleMusicUrl === "string" ? refs.appleMusicUrl : "",
        },
      };
    }
    if (ext.label || ext.recordType || refs.deezerUrl) {
      sources["deezer-album"] = {
        source: "deezer-album",
        fetchedAt,
        data: {
          label: typeof ext.label === "string" ? ext.label : "",
          recordType: typeof ext.recordType === "string" ? ext.recordType : "",
          totalTracks: typeof ext.totalTracks === "number" ? ext.totalTracks : null,
          deezerUrl: typeof refs.deezerUrl === "string" ? refs.deezerUrl : "",
        },
      };
    }
  } else {
    if (typeof ext.plainLyrics === "string" && ext.plainLyrics) {
      sources.lrclib = { source: "lrclib", fetchedAt, data: { plainLyrics: ext.plainLyrics } };
    }
    if (typeof ext.genre === "string" && ext.genre) {
      sources["itunes-track"] = {
        source: "itunes-track",
        fetchedAt,
        data: {
          genre: ext.genre,
          releaseDate: typeof ext.releaseDate === "string" ? ext.releaseDate : "",
        },
      };
    }
    if (ext.bpm !== undefined || ext.gain !== undefined || ext.previewUrl) {
      sources["deezer-track"] = {
        source: "deezer-track",
        fetchedAt,
        data: {
          bpm: typeof ext.bpm === "number" && ext.bpm > 0 ? ext.bpm : null,
          gain: typeof ext.gain === "number" ? ext.gain : null,
          releaseDate: typeof ext.releaseDate === "string" ? ext.releaseDate : "",
          previewUrl: typeof ext.previewUrl === "string" ? ext.previewUrl : "",
        },
      };
    }
  }

  return { id, sources };
}

export function createMusicRepository(): MusicRepository {
  return createJsonEvidenceRepository<CacheScope, TrackPatch>({
    scopes: ["tracks", "albums", "artists"],
    resolveScopeDir: cacheScopeDir,
    patchesDir,
    parseEntity: upgradeLegacyEntity,
    parsePatch: (raw) => {
      const parsed = TrackPatchSchema.safeParse(raw);
      return parsed.success ? parsed.data : null;
    },
    getPatchKey: (patch) =>
      patch.scope && patch.scope !== "track" ? `${patch.scope}:${patch.trackId}` : patch.trackId,
  });
}
