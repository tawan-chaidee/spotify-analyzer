import type {
  AnalysisPack,
  CachedEntity,
  Confidence,
  PlaylistDocument,
  PlaylistItem,
  TrackPatch,
} from "../../schemas.ts";
import { labelFromCopyright, normalizeSceneTag } from "../ref/taxonomy.ts";

export interface BronzeInputs {
  cachedTracks?: Record<string, CachedEntity>;
  cachedAlbums?: Record<string, CachedEntity>;
  cachedArtists?: Record<string, CachedEntity>;
  patches?: Record<string, TrackPatch>;
}

export interface SilverTrack {
  item: PlaylistItem;
  name: string;
  artists: string[];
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
  bpm: number | null;
  gain: number | null;
  plainLyrics: string;
  folksonomy?: string[];
  culturalTags?: string[];
  summary?: string;
  patched: boolean;
}

export interface SilverModel {
  playlist: PlaylistDocument["playlist"];
  primaryCounts: Map<string, number>;
  artists: Record<string, AnalysisPack["artists"][string]>;
  albums: Record<string, AnalysisPack["albums"][string]>;
  tracks: SilverTrack[];
  manualPatchCount: number;
}

export function sanitizeUntrustedText(text: string, maxLen = 240): string {
  // Strip ASCII control characters and collapse whitespace to reduce prompt-injection surface.
  let out = "";
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    out += code < 32 || code === 127 ? " " : text[i];
  }
  const cleaned = out.replaceAll(/\s+/g, " ").trim();
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen - 1)}…` : cleaned;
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

function getStringArrayField(
  entity: CachedEntity | undefined,
  sourceId: string,
  field: string,
  maxItemLen = 60,
): string[] {
  const source = entity?.sources?.[sourceId];
  if (!source || source.confidence === "low") return [];
  const raw = source.data?.[field];
  if (!Array.isArray(raw)) return [];
  return [
    ...new Set(
      raw
        .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
        .map((v) => sanitizeUntrustedText(v, maxItemLen)),
    ),
  ];
}

function extractArtistEnrichment(
  entity: CachedEntity | undefined,
  artistPatch?: TrackPatch,
): {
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
} {
  const wiki = entity?.sources?.wikipedia;
  const usableWiki = wiki && wiki.confidence !== "low" ? wiki : undefined;
  const rawTags = Array.isArray(usableWiki?.data.tags) ? usableWiki.data.tags : [];
  const normalized = rawTags
    .map((tag) => normalizeSceneTag(typeof tag === "string" ? tag : ""))
    .filter((tag): tag is string => Boolean(tag));
  const patchedTags = (artistPatch?.tags || [])
    .map((t) => normalizeSceneTag(t) || t.trim().toLowerCase())
    .filter(Boolean);
  const subgenres = getStringArrayField(entity, "wikipedia", "subgenres", 40);
  const culturalTags = [
    ...new Set([
      ...getStringArrayField(entity, "wikipedia", "culturalTags", 60),
      ...(artistPatch?.culturalTags || []).map((t) => sanitizeUntrustedText(t, 60)),
    ]),
  ];
  const folksonomy = [
    ...new Set([
      ...getStringArrayField(entity, "lastfm-artist", "folksonomy", 40),
      ...getStringArrayField(entity, "musicbrainz-artist", "folksonomy", 40),
    ]),
  ].slice(0, 10);
  const wikiOrigin =
    typeof usableWiki?.data.origin === "string" && usableWiki.data.origin.trim()
      ? sanitizeUntrustedText(usableWiki.data.origin, 80)
      : "";
  const mbOrigin = getStringField(entity, ["musicbrainz-artist"], "origin");
  const origin = wikiOrigin || (mbOrigin ? sanitizeUntrustedText(mbOrigin, 80) : "");
  const description =
    typeof usableWiki?.data.description === "string" && usableWiki.data.description.trim()
      ? sanitizeUntrustedText(usableWiki.data.description, 160)
      : artistPatch?.summary
        ? sanitizeUntrustedText(artistPatch.summary, 160)
        : "";
  const extract =
    typeof usableWiki?.data.extract === "string" && usableWiki.data.extract.trim()
      ? sanitizeUntrustedText(usableWiki.data.extract, 360)
      : "";
  const culturalContext =
    typeof usableWiki?.data.culturalContext === "string" && usableWiki.data.culturalContext.trim()
      ? sanitizeUntrustedText(usableWiki.data.culturalContext, 300)
      : "";
  const wikidataId =
    typeof usableWiki?.data.wikidataId === "string" && usableWiki.data.wikidataId.trim()
      ? usableWiki.data.wikidataId.trim()
      : "";

  return {
    tags: [...new Set([...patchedTags, ...normalized])],
    ...(subgenres.length > 0 ? { subgenres } : {}),
    ...(culturalTags.length > 0 ? { culturalTags } : {}),
    ...(folksonomy.length > 0 ? { folksonomy } : {}),
    ...(origin ? { origin } : {}),
    ...(description ? { description } : {}),
    ...(extract ? { extract } : {}),
    ...(culturalContext ? { culturalContext } : {}),
    ...(wikidataId ? { wikidataId } : {}),
    confidence: wiki?.confidence ?? null,
  };
}

function extractAlbumWikipediaEnrichment(
  entity: CachedEntity | undefined,
  albumPatch?: TrackPatch,
): {
  tags?: string[];
  subgenres?: string[];
  culturalTags?: string[];
  description?: string;
  extract?: string;
  culturalContext?: string;
  wikidataId?: string;
} {
  const wiki = entity?.sources?.["wikipedia-album"];
  const usableWiki = wiki && wiki.confidence !== "low" ? wiki : undefined;
  const rawTags = Array.isArray(usableWiki?.data.tags) ? usableWiki.data.tags : [];
  const normalized = [
    ...new Set([
      ...(albumPatch?.tags || [])
        .map((t) => normalizeSceneTag(t) || t.trim().toLowerCase())
        .filter(Boolean),
      ...rawTags
        .map((tag) => normalizeSceneTag(typeof tag === "string" ? tag : ""))
        .filter((tag): tag is string => Boolean(tag)),
    ]),
  ];
  const subgenres = getStringArrayField(entity, "wikipedia-album", "subgenres", 40);
  const culturalTags = [
    ...new Set([
      ...getStringArrayField(entity, "wikipedia-album", "culturalTags", 60),
      ...(albumPatch?.culturalTags || []).map((t) => sanitizeUntrustedText(t, 60)),
    ]),
  ];
  const description =
    typeof usableWiki?.data.description === "string" && usableWiki.data.description.trim()
      ? sanitizeUntrustedText(usableWiki.data.description, 160)
      : albumPatch?.summary
        ? sanitizeUntrustedText(albumPatch.summary, 160)
        : "";
  const extract =
    typeof usableWiki?.data.extract === "string" && usableWiki.data.extract.trim()
      ? sanitizeUntrustedText(usableWiki.data.extract, 360)
      : "";
  const culturalContext =
    typeof usableWiki?.data.culturalContext === "string" && usableWiki.data.culturalContext.trim()
      ? sanitizeUntrustedText(usableWiki.data.culturalContext, 300)
      : "";
  const wikidataId =
    typeof usableWiki?.data.wikidataId === "string" && usableWiki.data.wikidataId.trim()
      ? usableWiki.data.wikidataId.trim()
      : "";

  return {
    ...(normalized.length > 0 ? { tags: normalized } : {}),
    ...(subgenres.length > 0 ? { subgenres } : {}),
    ...(culturalTags.length > 0 ? { culturalTags } : {}),
    ...(description ? { description } : {}),
    ...(extract ? { extract } : {}),
    ...(culturalContext ? { culturalContext } : {}),
    ...(wikidataId ? { wikidataId } : {}),
  };
}

/**
 * Bronze -> Silver normalization: resolves artists, albums, and tracks with declarative
 * survivorship rules and untrusted-text sanitization before any Gold feature passes run.
 */
export function buildSilverModel(
  playlist: PlaylistDocument,
  inputs: BronzeInputs = {},
): SilverModel {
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
        ...extractArtistEnrichment(cachedArtists[id], patches[`artist:${id}`]),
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
      const wikiAlbum = extractAlbumWikipediaEnrichment(albumCache, patches[`album:${albumId}`]);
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
        ...wikiAlbum,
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

  let manualPatchCount = 0;
  const tracks: SilverTrack[] = playlist.items.map((item) => {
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

    const tags: SilverTrack["tags"] = {};
    if (patchTags.length > 0) tags.patch = [...new Set(patchTags)];
    if (trackTag) tags.track = trackTag;
    if (albumTag && albumTag !== trackTag) tags.album = albumTag;
    if (artistTags.length > 0) tags.artist = artistTags;

    const rawBpm = getNumberField(trackCache, ["deezer-track"], "bpm");
    const bpm = rawBpm && rawBpm > 0 ? rawBpm : null;
    const gain = getNumberField(trackCache, ["deezer-track"], "gain");
    const plainLyrics = getStringField(trackCache, ["lrclib"], "plainLyrics");
    const folksonomy = getStringArrayField(trackCache, "lastfm-track", "folksonomy", 40);
    const culturalTags = (patch?.culturalTags || []).map((t) => sanitizeUntrustedText(t, 60));
    const rawSummary =
      patch?.summary ||
      getStringField(trackCache, ["lrclib", "itunes-track"], "summary") ||
      undefined;

    return {
      item,
      name: sanitizeUntrustedText(item.name, 160),
      artists: names.map((n) => sanitizeUntrustedText(n, 120)),
      year,
      album: albumMeta
        ? {
            id: albumMeta.id,
            name: sanitizeUntrustedText(albumMeta.name, 160),
            type: albumMeta.type,
            trackNumber: item.trackNumber || null,
            ...(albumMeta.label ? { label: sanitizeUntrustedText(albumMeta.label, 120) } : {}),
          }
        : null,
      tags,
      bpm,
      gain,
      plainLyrics,
      ...(folksonomy.length > 0 ? { folksonomy } : {}),
      ...(culturalTags.length > 0 ? { culturalTags } : {}),
      summary: rawSummary ? sanitizeUntrustedText(rawSummary, 240) : undefined,
      patched: Boolean(patch),
    };
  });

  return {
    playlist: {
      ...playlist.playlist,
      name: sanitizeUntrustedText(playlist.playlist.name, 160),
    },
    primaryCounts,
    artists: Object.fromEntries(artistRegistry.entries()),
    albums: Object.fromEntries(albumRegistry.entries()),
    tracks,
    manualPatchCount,
  };
}
