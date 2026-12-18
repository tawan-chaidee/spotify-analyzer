import type { Collector } from "../harness/collector.ts";
import type { AlbumSignals, ArtistSignals, PlaylistItem, TrackSignals } from "../schemas.ts";
import type { CacheScope } from "../storage/paths.ts";

export const MUSIC_USER_AGENT =
  "SpotifyCurate/0.2 (https://github.com/tawan-chaidee/spotify-analyzer)";

export interface AlbumEntity {
  id: string;
  name: string;
  artist: string;
  type: string;
  releaseDate: string;
}

export interface ArtistEntity {
  id: string;
  name: string;
  trackCount: number;
}

export type AnyMusicCollector =
  | Collector<PlaylistItem, TrackSignals, CacheScope>
  | Collector<AlbumEntity, AlbumSignals, CacheScope>
  | Collector<ArtistEntity, ArtistSignals, CacheScope>;
