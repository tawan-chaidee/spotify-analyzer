import { spotifyWebUrl } from "@spotify-suite/core";
import type {
  Artist,
  ListeningData,
  Track,
} from "../../models/listening";
import { TIME_RANGES } from "../../models/listening";
import type {
  CompactArtist,
  CompactSnapshot,
  CompactTrack,
  ExpandedSnapshot,
} from "../../models/share";

function compactTrack(track: Track): CompactTrack {
  return [
    track.id,
    track.title,
    track.artistNames,
    track.album.id,
    track.album.title,
    track.album.releaseDate,
    track.album.imageUrl,
    track.durationMs,
    track.explicit ? 1 : 0,
  ];
}

function compactArtist(artist: Artist): CompactArtist {
  return [artist.id, artist.name, artist.imageUrl];
}

const SAFE_SPOTIFY_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const MAX_ITEMS_PER_RANGE = 50;
const MAX_STRING_LENGTH = 512;

function safeSpotifyEntityUrl(
  type: "album" | "artist" | "track",
  id: string,
): string {
  return SAFE_SPOTIFY_ID_RE.test(id) ? spotifyWebUrl(type, id) : "";
}

function asString(value: unknown, label: string): string {
  if (typeof value !== "string") {
    throw new Error(`Invalid share snapshot: expected string for ${label}.`);
  }
  return value.length > MAX_STRING_LENGTH
    ? value.slice(0, MAX_STRING_LENGTH)
    : value;
}

function asStringArray(value: unknown, label: string): string[] {
  if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) {
    throw new Error(`Invalid share snapshot: expected string[] for ${label}.`);
  }
  return value;
}

function expandTrack(row: unknown): Track {
  if (!Array.isArray(row) || row.length < 9) {
    throw new Error("Invalid share snapshot: malformed track entry.");
  }
  const id = asString(row[0], "track.id");
  const title = asString(row[1], "track.title");
  const artistNames = asStringArray(row[2], "track.artistNames");
  const albumId = asString(row[3], "track.albumId");
  const albumTitle = asString(row[4], "track.albumTitle");
  const releaseDate = asString(row[5], "track.releaseDate");
  const imageUrl = asString(row[6], "track.imageUrl");
  const durationMs =
    typeof row[7] === "number" && Number.isFinite(row[7]) && row[7] >= 0
      ? row[7]
      : 0;
  const explicit = row[8];
  return {
    id,
    title,
    artistNames,
    album: {
      id: albumId,
      title: albumTitle,
      releaseDate,
      imageUrl,
      spotifyUrl: safeSpotifyEntityUrl("album", albumId),
    },
    durationMs,
    explicit: Boolean(explicit),
    spotifyUrl: safeSpotifyEntityUrl("track", id),
  };
}

function expandArtist(row: unknown): Artist {
  if (!Array.isArray(row) || row.length < 3) {
    throw new Error("Invalid share snapshot: malformed artist entry.");
  }
  const id = asString(row[0], "artist.id");
  const name = asString(row[1], "artist.name");
  const imageUrl = asString(row[2], "artist.imageUrl");
  return {
    id,
    name,
    imageUrl,
    spotifyUrl: safeSpotifyEntityUrl("artist", id),
  };
}

export function compactListeningData(
  data: ListeningData,
): CompactSnapshot {
  return {
    version: 1,
    created_at: new Date().toISOString(),
    data: {
      tracks: Object.fromEntries(
        TIME_RANGES.map((range) => [
          range,
          data.tracks[range].map(compactTrack),
        ]),
      ),
      artists: Object.fromEntries(
        TIME_RANGES.map((range) => [
          range,
          data.artists[range].map(compactArtist),
        ]),
      ),
    },
  };
}

function readRangeRows(
  container: unknown,
  range: string,
): unknown[] {
  if (!container || typeof container !== "object") return [];
  const rows = (container as Record<string, unknown>)[range];
  if (rows === undefined) return [];
  if (!Array.isArray(rows)) {
    throw new Error(`Invalid share snapshot: expected array for ${range}.`);
  }
  if (rows.length > MAX_ITEMS_PER_RANGE) {
    throw new Error(`Invalid share snapshot: too many entries for ${range}.`);
  }
  return rows;
}

export function expandListeningData(value: unknown): ExpandedSnapshot {
  if (!value || typeof value !== "object") {
    throw new Error("This share link uses an unsupported format.");
  }
  const snapshot = value as Partial<CompactSnapshot>;
  if (snapshot.version !== 1 || !snapshot.data || typeof snapshot.data !== "object") {
    throw new Error("This share link uses an unsupported format.");
  }

  return {
    tracks: {
      short_term: readRangeRows(snapshot.data.tracks, "short_term").map(expandTrack),
      medium_term: readRangeRows(snapshot.data.tracks, "medium_term").map(expandTrack),
      long_term: readRangeRows(snapshot.data.tracks, "long_term").map(expandTrack),
    },
    artists: {
      short_term: readRangeRows(snapshot.data.artists, "short_term").map(expandArtist),
      medium_term: readRangeRows(snapshot.data.artists, "medium_term").map(expandArtist),
      long_term: readRangeRows(snapshot.data.artists, "long_term").map(expandArtist),
    },
  };
}
