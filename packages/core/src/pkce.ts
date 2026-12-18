import { DEFAULT_SPOTIFY_AUTHORIZE_URL, DEFAULT_SPOTIFY_TOKEN_URL } from "./urls.ts";

const PKCE_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

/**
 * Generates a cryptographically random PKCE verifier or OAuth state string
 * using Web Crypto (works identically in Browser and Node 22+).
 */
export function createPkceVerifier(length = 64): string {
  const values = globalThis.crypto.getRandomValues(new Uint8Array(length));
  return Array.from(values, (v) => PKCE_ALPHABET[v % PKCE_ALPHABET.length]).join("");
}

/**
 * Computes the S256 PKCE code challenge for a verifier using Web Crypto.
 */
export async function computePkceChallenge(verifier: string): Promise<string> {
  const bytes = new TextEncoder().encode(verifier);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return bytesToBase64Url(new Uint8Array(digest));
}

export function buildSpotifyAuthorizeUrl(params: {
  clientId: string;
  redirectUri: string;
  scope: string;
  state: string;
  codeChallenge: string;
  authorizeUrl?: string;
}): string {
  const url = new URL(params.authorizeUrl || DEFAULT_SPOTIFY_AUTHORIZE_URL);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", params.clientId);
  url.searchParams.set("scope", params.scope);
  url.searchParams.set("redirect_uri", params.redirectUri);
  url.searchParams.set("state", params.state);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("code_challenge", params.codeChallenge);
  return url.toString();
}

export interface SpotifyTokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  scope?: string;
  token_type?: string;
}

async function postTokenForm(params: {
  body: URLSearchParams;
  tokenUrl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): Promise<SpotifyTokenResponse> {
  const fetchFn = params.fetchImpl ?? globalThis.fetch;
  const response = await fetchFn(params.tokenUrl || DEFAULT_SPOTIFY_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: params.body,
    ...(params.timeoutMs ? { signal: AbortSignal.timeout(params.timeoutMs) } : {}),
  });
  const payload = (await response.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
    token_type?: string;
    error_description?: string;
    error?: string;
  };
  if (!response.ok || !payload.access_token) {
    throw new Error(
      payload.error_description ||
        payload.error ||
        `Spotify token request failed (${response.status}).`,
    );
  }
  return {
    access_token: payload.access_token,
    refresh_token: payload.refresh_token,
    expires_in: Number(payload.expires_in) || 3600,
    scope: payload.scope,
    token_type: payload.token_type,
  };
}

export function exchangeSpotifyAuthCode(params: {
  clientId: string;
  code: string;
  redirectUri: string;
  codeVerifier: string;
  tokenUrl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): Promise<SpotifyTokenResponse> {
  const body = new URLSearchParams({
    client_id: params.clientId,
    grant_type: "authorization_code",
    code: params.code,
    redirect_uri: params.redirectUri,
    code_verifier: params.codeVerifier,
  });
  return postTokenForm({
    body,
    tokenUrl: params.tokenUrl,
    fetchImpl: params.fetchImpl,
    timeoutMs: params.timeoutMs,
  });
}

export function refreshSpotifyAccessToken(params: {
  clientId: string;
  refreshToken: string;
  tokenUrl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): Promise<SpotifyTokenResponse> {
  const body = new URLSearchParams({
    client_id: params.clientId,
    grant_type: "refresh_token",
    refresh_token: params.refreshToken,
  });
  return postTokenForm({
    body,
    tokenUrl: params.tokenUrl,
    fetchImpl: params.fetchImpl,
    timeoutMs: params.timeoutMs,
  });
}
