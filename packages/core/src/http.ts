import { DEFAULT_SPOTIFY_API_URL } from "./urls.ts";

export class SpotifyApiError extends Error {
  readonly status: number;
  readonly retryAfter?: string;
  readonly payload?: unknown;

  constructor(message: string, status: number, retryAfter?: string, payload?: unknown) {
    super(message);
    this.name = "SpotifyApiError";
    this.status = status;
    this.retryAfter = retryAfter;
    this.payload = payload;
  }
}

export interface SpotifyHttpRequestOptions {
  method?: string;
  body?: unknown;
}

export interface SpotifyHttpOptions {
  getAccessToken: (forceRefresh?: boolean) => Promise<string>;
  baseUrl?: string | (() => string);
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  maxRateLimitRetries?: number;
}

export interface SpotifyHttpClient {
  request<T>(endpoint: string, options?: SpotifyHttpRequestOptions): Promise<T>;
}

function parseRetryAfterSeconds(header: string | undefined): number {
  if (!header) return 1;
  const numeric = Number(header);
  if (Number.isFinite(numeric)) {
    return Math.min(Math.max(numeric, 1), 30);
  }
  const targetMs = Date.parse(header);
  if (Number.isFinite(targetMs)) {
    const deltaSec = Math.ceil((targetMs - Date.now()) / 1000);
    return Math.min(Math.max(deltaSec, 1), 30);
  }
  return 1;
}

/**
 * Runtime-agnostic Spotify Web API HTTP transport shared by Browser and Node clients.
 * Handles host pinning, single 401 token-refresh retry, optional 429 retry-after backoff,
 * and structured SpotifyApiError classification.
 */
export function createSpotifyHttp(config: SpotifyHttpOptions): SpotifyHttpClient {
  const fetchFn = config.fetchImpl ?? globalThis.fetch;
  const maxRateLimitRetries = config.maxRateLimitRetries ?? 0;

  async function request<T>(
    endpoint: string,
    options: SpotifyHttpRequestOptions = {},
    attempt = 0,
    refreshed = false,
  ): Promise<T> {
    const rawBase =
      typeof config.baseUrl === "function"
        ? config.baseUrl()
        : config.baseUrl || DEFAULT_SPOTIFY_API_URL;
    const apiBase = rawBase.replace(/\/$/, "");
    const expectedUrl = new URL(apiBase);
    const isLoopback =
      expectedUrl.hostname === "127.0.0.1" ||
      expectedUrl.hostname === "localhost" ||
      expectedUrl.hostname === "[::1]";
    if (!isLoopback && expectedUrl.protocol !== "https:") {
      throw new Error("Refusing to send Spotify credentials over insecure HTTP.");
    }
    const target = /^https?:\/\//.test(endpoint)
      ? new URL(endpoint)
      : new URL(`${apiBase}${endpoint.startsWith("/") ? endpoint : `/${endpoint}`}`);

    if (target.origin !== expectedUrl.origin) {
      throw new Error("Refusing to send Spotify credentials to another origin.");
    }

    const token = await config.getAccessToken(refreshed);
    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
    };
    if (options.body !== undefined) {
      headers["Content-Type"] = "application/json";
    }

    const response = await fetchFn(target.toString(), {
      method: options.method || "GET",
      headers,
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
      ...(config.timeoutMs ? { signal: AbortSignal.timeout(config.timeoutMs) } : {}),
    });

    if (response.status === 401 && !refreshed) {
      return request<T>(endpoint, options, attempt, true);
    }

    if (response.status === 429) {
      const retryAfterHeader = response.headers.get("Retry-After") || undefined;
      if (attempt < maxRateLimitRetries) {
        const retryAfterSec = parseRetryAfterSeconds(retryAfterHeader);
        await new Promise((resolve) => setTimeout(resolve, retryAfterSec * 1000));
        return request<T>(endpoint, options, attempt + 1, refreshed);
      }
      const retryLabel = retryAfterHeader || "a moment";
      throw new SpotifyApiError(
        `Spotify rate limit reached. Try again in ${retryLabel} seconds.`,
        429,
        retryLabel,
      );
    }

    if (response.status === 204) {
      return null as T;
    }

    if (!response.ok) {
      const payload = (await response.json().catch(() => ({}))) as {
        error?: { message?: string };
      };
      throw new SpotifyApiError(
        payload?.error?.message || `Spotify request failed (${response.status}).`,
        response.status,
        undefined,
        payload,
      );
    }

    const rawBody = await response.text();
    if (!rawBody) {
      return null as T;
    }
    return JSON.parse(rawBody) as T;
  }

  return {
    request: <T>(endpoint: string, options?: SpotifyHttpRequestOptions) =>
      request<T>(endpoint, options),
  };
}
