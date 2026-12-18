import {
  spotifyWebUrl as coreSpotifyWebUrl,
  DEFAULT_SPOTIFY_API_URL,
  DEFAULT_SPOTIFY_AUTHORIZE_URL,
  DEFAULT_SPOTIFY_TOKEN_URL,
  DEFAULT_SPOTIFY_WEB_URL,
} from "@spotify-suite/core";

export function spotifyApiBase(): string {
  return process.env.SPOTIFY_API_URL || DEFAULT_SPOTIFY_API_URL;
}

export function spotifyAuthorizeUrl(): string {
  return process.env.SPOTIFY_AUTHORIZE_URL || DEFAULT_SPOTIFY_AUTHORIZE_URL;
}

export function spotifyTokenUrl(): string {
  return process.env.SPOTIFY_TOKEN_URL || DEFAULT_SPOTIFY_TOKEN_URL;
}

export function spotifyWebUrl(kind: "playlist" | "album" | "track", id: string): string {
  return coreSpotifyWebUrl(kind, id, process.env.SPOTIFY_WEB_URL || DEFAULT_SPOTIFY_WEB_URL);
}
