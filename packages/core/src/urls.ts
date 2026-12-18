export const DEFAULT_SPOTIFY_API_URL = "https://api.spotify.com/v1";
export const DEFAULT_SPOTIFY_AUTHORIZE_URL = "https://accounts.spotify.com/authorize";
export const DEFAULT_SPOTIFY_TOKEN_URL = "https://accounts.spotify.com/api/token";
export const DEFAULT_SPOTIFY_WEB_URL = "https://open.spotify.com";

export function spotifyWebUrl(
  kind: "playlist" | "album" | "track" | "artist",
  id: string,
  baseUrl = DEFAULT_SPOTIFY_WEB_URL,
): string {
  if (!id) return "";
  const cleanBase = baseUrl.replace(/\/$/, "");
  return `${cleanBase}/${kind}/${encodeURIComponent(id)}`;
}
