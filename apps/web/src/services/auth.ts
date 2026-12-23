import {
  buildSpotifyAuthorizeUrl,
  computePkceChallenge,
  createPkceVerifier,
  exchangeSpotifyAuthCode,
  refreshSpotifyAccessToken,
  type SpotifyTokenResponse,
} from "@spotify-suite/core";
import type {
  StoredSpotifyAuth,
  StoredSpotifyAuthWithPersistence,
} from "../models/auth";

const TOKEN_KEY = "spotify-top-explorer-token";
export const AUTH_TOKEN_STORAGE_KEY = TOKEN_KEY;
const VERIFIER_KEY = "spotify-top-explorer-verifier";
const STATE_KEY = "spotify-top-explorer-state";
const PERSIST_KEY = "spotify-top-explorer-persist";
const CALLBACK_CLIENT_ID_KEY =
  "spotify-top-explorer-callback-client-id";
const LOCAL_CALLBACK_PATH = "/callback";
const SHORT_SHARE_SUFFIX_RE = /\/s\/[A-Za-z0-9_-]{8,16}\/?$/;
const EXPIRY_BUFFER_MS = 60_000;
const TOKEN_TIMEOUT_MS = 15_000;
const MAX_PERSISTENT_SESSION_MS = 30 * 24 * 60 * 60 * 1000;

const OAUTH_ERROR_MESSAGES: Record<string, string> = {
  access_denied: "Spotify authorization was cancelled.",
  invalid_request: "Spotify rejected the authorization request.",
  unauthorized_client: "This Spotify app is not authorized for this request.",
  unsupported_response_type: "Spotify authorization configuration is invalid.",
  invalid_scope: "Requested Spotify permissions are invalid.",
  server_error: "Spotify encountered a server error. Please try again.",
  temporarily_unavailable:
    "Spotify authorization is temporarily unavailable. Please try again.",
};
const SPOTIFY_SCOPES = [
  "user-top-read",
  "playlist-read-private",
  "playlist-read-collaborative",
  "user-read-private",
].join(" ");

interface AuthDependencies {
  clientId: string;
  fetchImpl?: typeof fetch;
  navigate?: (url: string) => void;
  now?: () => number;
}

export type LoginStart = "redirecting" | "authenticated";

export interface AuthService {
  readAuth(): StoredSpotifyAuthWithPersistence | null;
  clearAuth(): void;
  getAccessToken(forceRefresh?: boolean): Promise<string>;
  beginLogin(remember: boolean): Promise<LoginStart>;
  completeLogin(params: URLSearchParams): Promise<void>;
}

const randomString = createPkceVerifier;
const codeChallenge = computePkceChallenge;

export function appPathFor(pathname: string): string {
  if (
    pathname === LOCAL_CALLBACK_PATH ||
    pathname.endsWith(LOCAL_CALLBACK_PATH)
  ) {
    const base = pathname.slice(0, -LOCAL_CALLBACK_PATH.length);
    return base ? `${base}/` : "/";
  }
  const shortMatch = pathname.match(SHORT_SHARE_SUFFIX_RE);
  if (shortMatch && shortMatch.index !== undefined) {
    const base = pathname.slice(0, shortMatch.index);
    return base ? `${base}/` : "/";
  }
  return pathname || "/";
}

export function appPath(): string {
  return appPathFor(window.location.pathname);
}

interface RedirectLocation {
  protocol: string;
  hostname: string;
  origin: string;
  pathname: string;
}

export function redirectUriFor(location: RedirectLocation): string {
  if (!["http:", "https:"].includes(location.protocol)) {
    return "";
  }

  if (
    location.hostname === "localhost" ||
    location.hostname.endsWith(".localhost")
  ) {
    return "";
  }

  if (location.hostname === "127.0.0.1") {
    return `${location.origin}${LOCAL_CALLBACK_PATH}`;
  }

  if (location.protocol !== "https:") {
    return "";
  }

  return `${location.origin}${appPathFor(location.pathname)}`;
}

export function redirectUri(): string {
  return redirectUriFor(window.location);
}

export function readAuth(
  clientId: string,
  now?: () => number,
): StoredSpotifyAuthWithPersistence | null {
  for (const [storage, persistent] of [
    [localStorage, true],
    [sessionStorage, false],
  ] as const) {
    const raw = storage.getItem(TOKEN_KEY);
    if (!raw) continue;

    try {
      const parsed = JSON.parse(raw) as StoredSpotifyAuth;
      if (
        parsed.version === 2 &&
        parsed.clientId === clientId &&
        typeof parsed.accessToken === "string" &&
        typeof parsed.accessTokenExpiresAt === "number" &&
        (!persistent ||
          !now ||
          (typeof parsed.refreshTokenIssuedAt === "number" &&
            Number.isFinite(parsed.refreshTokenIssuedAt) &&
            now() - parsed.refreshTokenIssuedAt <= MAX_PERSISTENT_SESSION_MS))
      ) {
        return { ...parsed, persistent };
      }
    } catch {
      // Invalid storage is cleared below.
    }

    storage.removeItem(TOKEN_KEY);
  }

  return null;
}

function saveAuth(
  clientId: string,
  auth: Omit<StoredSpotifyAuth, "version" | "clientId">,
  persistent: boolean,
): StoredSpotifyAuthWithPersistence {
  const value: StoredSpotifyAuth = {
    version: 2,
    clientId,
    ...auth,
  };
  localStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(TOKEN_KEY);
  (persistent ? localStorage : sessionStorage).setItem(
    TOKEN_KEY,
    JSON.stringify(value),
  );
  return { ...value, persistent };
}

export function clearAuth(): void {
  localStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(VERIFIER_KEY);
  sessionStorage.removeItem(STATE_KEY);
  sessionStorage.removeItem(PERSIST_KEY);
  sessionStorage.removeItem(CALLBACK_CLIENT_ID_KEY);
}

export function createAuthService({
  clientId,
  fetchImpl = fetch,
  navigate = (url) => window.location.assign(url),
  now = Date.now,
}: AuthDependencies): AuthService {
  let refreshPromise: Promise<StoredSpotifyAuthWithPersistence> | null = null;
  let authGeneration = 0;

  function clearServiceAuth(): void {
    authGeneration += 1;
    refreshPromise = null;
    clearAuth();
  }
  function tokenFromResponse(
    token: SpotifyTokenResponse,
    previous?: StoredSpotifyAuthWithPersistence,
  ): StoredSpotifyAuthWithPersistence {
    const accessToken = token.access_token;
    if (!accessToken) {
      throw new Error("Spotify token response did not include an access token.");
    }
    const grantedRefreshToken = token.refresh_token || "";
    const refreshToken = grantedRefreshToken || previous?.refreshToken || "";
    const issuedAt =
      grantedRefreshToken || !previous ? now() : previous.refreshTokenIssuedAt;

    return saveAuth(
      clientId,
      {
        accessToken,
        refreshToken,
        accessTokenExpiresAt:
          now() + (Number(token.expires_in) || 3600) * 1000,
        refreshTokenIssuedAt: issuedAt,
      },
      previous?.persistent ?? sessionStorage.getItem(PERSIST_KEY) === "1",
    );
  }

  async function refresh(
    current: StoredSpotifyAuthWithPersistence,
  ): Promise<StoredSpotifyAuthWithPersistence> {
    if (!current.refreshToken) {
      throw new Error("Spotify authorization has expired.");
    }

    const generation = authGeneration;
    try {
      const response = await refreshSpotifyAccessToken({
        clientId,
        refreshToken: current.refreshToken,
        fetchImpl,
        timeoutMs: TOKEN_TIMEOUT_MS,
      });
      if (generation !== authGeneration) {
        throw new Error("Spotify authorization was cleared.");
      }
      return tokenFromResponse(response, current);
    } catch (error) {
      if (generation === authGeneration) {
        clearServiceAuth();
      }
      throw error;
    }
  }

  async function getAccessToken(forceRefresh = false): Promise<string> {
    const current = readAuth(clientId, now);
    if (!current) {
      throw new Error("Spotify authorization has expired.");
    }

    if (
      !forceRefresh &&
      current.accessTokenExpiresAt > now() + EXPIRY_BUFFER_MS
    ) {
      return current.accessToken;
    }

    refreshPromise ??= refresh(current).finally(() => {
      refreshPromise = null;
    });
    return (await refreshPromise).accessToken;
  }

  return {
    readAuth: () => readAuth(clientId, now),
    clearAuth: clearServiceAuth,
    getAccessToken,

    async beginLogin(remember: boolean): Promise<LoginStart> {
      if (!clientId) {
        throw new Error(
          "Choose a Spotify app before starting authorization.",
        );
      }

      const callback = redirectUri();
      if (!callback) {
        throw new Error(
          "Spotify login requires an HTTP or HTTPS page at 127.0.0.1 or a deployed domain.",
        );
      }

      const verifier = randomString(64);
      const state = randomString(32);
      const challenge = await codeChallenge(verifier);
      sessionStorage.setItem(VERIFIER_KEY, verifier);
      sessionStorage.setItem(STATE_KEY, state);
      sessionStorage.setItem(PERSIST_KEY, remember ? "1" : "0");
      sessionStorage.setItem(CALLBACK_CLIENT_ID_KEY, clientId);

      navigate(
        buildSpotifyAuthorizeUrl({
          clientId,
          redirectUri: callback,
          scope: SPOTIFY_SCOPES,
          state,
          codeChallenge: challenge,
        }),
      );
      return "redirecting";
    },

    async completeLogin(params: URLSearchParams): Promise<void> {
      const callback = redirectUri();
      if (!callback) {
        throw new Error(
          "Spotify authorization must run from an HTTP or HTTPS page.",
        );
      }

      const error = params.get("error");
      if (error) {
        clearServiceAuth();
        throw new Error(
          OAUTH_ERROR_MESSAGES[error] ??
            "Spotify authorization failed. Please try again.",
        );
      }
      const expectedState = sessionStorage.getItem(STATE_KEY);
      const actualState = params.get("state");
      if (!expectedState || !actualState || actualState !== expectedState) {
        clearServiceAuth();
        throw new Error("Spotify authorization state did not match.");
      }

      const verifier = sessionStorage.getItem(VERIFIER_KEY);
      const code = params.get("code");
      const callbackClientId = sessionStorage.getItem(
        CALLBACK_CLIENT_ID_KEY,
      );
      if (!verifier || !code || callbackClientId !== clientId) {
        clearServiceAuth();
        throw new Error("Spotify did not return a valid authorization code.");
      }

      try {
        const token = await exchangeSpotifyAuthCode({
          clientId,
          code,
          redirectUri: callback,
          codeVerifier: verifier,
          fetchImpl,
          timeoutMs: TOKEN_TIMEOUT_MS,
        });
        tokenFromResponse(token);
      } finally {
        sessionStorage.removeItem(VERIFIER_KEY);
        sessionStorage.removeItem(STATE_KEY);
        sessionStorage.removeItem(PERSIST_KEY);
        sessionStorage.removeItem(CALLBACK_CLIENT_ID_KEY);
      }
    },
  };
}

export function createMockAuthService({
  clientId,
  now = Date.now,
}: Pick<AuthDependencies, "clientId" | "now">): AuthService {
  return {
    readAuth: () => readAuth(clientId, now),
    clearAuth,

    async getAccessToken(): Promise<string> {
      const current = readAuth(clientId, now);
      if (!current) {
        throw new Error("Mock Spotify authorization has expired.");
      }
      return current.accessToken;
    },

    async beginLogin(remember: boolean): Promise<LoginStart> {
      if (!clientId) {
        throw new Error(
          "Choose a Spotify app before starting mock authorization.",
        );
      }
      saveAuth(
        clientId,
        {
          accessToken: "mock-access-token",
          refreshToken: "mock-refresh-token",
          accessTokenExpiresAt: now() + 60 * 60 * 1000,
          refreshTokenIssuedAt: now(),
        },
        remember,
      );
      return "authenticated";
    },

    async completeLogin(): Promise<void> {
      return;
    },
  };
}
