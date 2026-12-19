import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { dirname } from "node:path";
import {
  buildSpotifyAuthorizeUrl,
  computePkceChallenge,
  createPkceVerifier,
  exchangeSpotifyAuthCode,
  refreshSpotifyAccessToken,
} from "@spotify-suite/core";
import { z } from "zod";
import { sessionFilePath } from "../storage/paths.ts";
import { spotifyAuthorizeUrl, spotifyTokenUrl } from "./urls.ts";

const SCOPES = [
  "user-top-read",
  "user-library-read",
  "playlist-read-private",
  "playlist-read-collaborative",
  "playlist-modify-private",
  "playlist-modify-public",
];
const DEFAULT_PORT = 43821;
const TOKEN_TIMEOUT_MS = 15_000;

const StoredSessionSchema = z.object({
  version: z.literal(1),
  clientId: z.string().min(1),
  accessToken: z.string().min(1),
  refreshToken: z.string(),
  expiresAt: z.number().finite(),
  scope: z.string(),
});

export interface StoredSession {
  version: 1;
  clientId: string;
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  scope: string;
}

export interface SessionSummary {
  connected: boolean;
  clientId?: string;
  scopes?: string[];
  expiresAt?: string;
  configPath: string;
}

let inFlightRefresh: Promise<string> | null = null;

export async function readSession(): Promise<StoredSession | null> {
  try {
    const raw = JSON.parse(await readFile(sessionFilePath(), "utf8"));
    const parsed = StoredSessionSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error("Saved Spotify session is malformed.");
    }
    return parsed.data;
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === "ENOENT") return null;
    if (error instanceof Error && error.message.includes("malformed")) throw error;
    throw new Error("Unable to read the saved Spotify session.");
  }
}

async function writeSession(session: StoredSession): Promise<void> {
  const file = sessionFilePath();
  await mkdir(dirname(file), { recursive: true, mode: 0o700 });
  const temporary = `${file}.${process.pid}.tmp`;
  await writeFile(temporary, `${JSON.stringify(session, null, 2)}\n`, {
    mode: 0o600,
  });
  await rename(temporary, file);
  await chmod(file, 0o600);
}

function normalizeClientId(clientId: string): string {
  const value = String(clientId || "").trim();
  if (!/^[a-f0-9]{32}$/i.test(value)) {
    throw new Error("A valid 32-character Spotify Client ID is required.");
  }
  return value;
}

function redirectUri(port: number): string {
  return `http://127.0.0.1:${port}/callback`;
}

async function exchangeCode(params: {
  clientId: string;
  code: string;
  verifier: string;
  port: number;
}): Promise<StoredSession> {
  const payload = await exchangeSpotifyAuthCode({
    clientId: params.clientId,
    code: params.code,
    redirectUri: redirectUri(params.port),
    codeVerifier: params.verifier,
    tokenUrl: spotifyTokenUrl(),
    timeoutMs: TOKEN_TIMEOUT_MS,
  });
  if (!payload.refresh_token || !payload.access_token) {
    throw new Error("Spotify did not return valid OAuth tokens.");
  }
  return {
    version: 1,
    clientId: params.clientId,
    accessToken: payload.access_token,
    refreshToken: payload.refresh_token,
    expiresAt: Date.now() + payload.expires_in * 1000,
    scope: payload.scope || "",
  };
}

export async function login(params: {
  clientId: string;
  port?: number;
  onAuthorizationUrl: (url: string) => void;
}): Promise<SessionSummary> {
  const port = params.port ?? DEFAULT_PORT;
  const normalizedClientId = normalizeClientId(params.clientId);
  const verifier = createPkceVerifier(64);
  const challenge = await computePkceChallenge(verifier);
  const state = createPkceVerifier(32);
  const callback = redirectUri(port);
  const authorizationUrl = buildSpotifyAuthorizeUrl({
    clientId: normalizedClientId,
    redirectUri: callback,
    scope: SCOPES.join(" "),
    state,
    codeChallenge: challenge,
    authorizeUrl: spotifyAuthorizeUrl(),
  });

  const result = await new Promise<StoredSession>((resolve, reject) => {
    const closeServer = () => {
      clearTimeout(timeout);
      server.close();
      server.closeAllConnections?.();
    };

    const timeout = setTimeout(
      () => {
        closeServer();
        reject(new Error("Spotify authorization timed out."));
      },
      5 * 60 * 1000,
    );

    let handled = false;
    const server = createServer(async (request, response) => {
      if (!request.url) return;
      try {
        const url = new URL(request.url, `http://127.0.0.1:${port}`);
        if (url.pathname !== "/callback") {
          response.writeHead(404).end("Not found");
          return;
        }
        if (url.searchParams.get("state") !== state) {
          response
            .writeHead(400, { "content-type": "text/plain; charset=utf-8" })
            .end("Spotify authorization state did not match.");
          return;
        }
        const error = url.searchParams.get("error");
        if (error) {
          throw new Error(`Spotify authorization failed: ${error}`);
        }
        const code = url.searchParams.get("code");
        if (!code) {
          response
            .writeHead(400, { "content-type": "text/plain; charset=utf-8" })
            .end("Spotify did not return an authorization code.");
          return;
        }
        if (handled) {
          response
            .writeHead(409, { "content-type": "text/plain; charset=utf-8" })
            .end("Authorization already processed.");
          return;
        }
        handled = true;
        const session = await exchangeCode({
          clientId: normalizedClientId,
          code,
          verifier,
          port,
        });
        await writeSession(session);
        response
          .writeHead(200, { "content-type": "text/html; charset=utf-8" })
          .end("<h1>Spotify Curate connected</h1><p>You can close this tab.</p>");
        closeServer();
        resolve(session);
      } catch (err) {
        response
          .writeHead(400, { "content-type": "text/plain; charset=utf-8" })
          .end(err instanceof Error ? err.message : "Authorization failed.");
        closeServer();
        reject(err);
      }
    });

    server.once("error", (error: NodeJS.ErrnoException) => {
      clearTimeout(timeout);
      if (error.code === "EADDRINUSE") {
        reject(
          new Error(
            `Port ${port} is already in use. Close the other login process or pass --port.`,
          ),
        );
        return;
      }
      reject(error);
    });

    server.listen(port, "127.0.0.1", () => {
      params.onAuthorizationUrl(authorizationUrl);
    });
  });

  return summarizeSession(result);
}

async function refreshSession(session: StoredSession): Promise<string> {
  let payload: Awaited<ReturnType<typeof refreshSpotifyAccessToken>>;
  try {
    payload = await refreshSpotifyAccessToken({
      clientId: session.clientId,
      refreshToken: session.refreshToken,
      tokenUrl: spotifyTokenUrl(),
      timeoutMs: TOKEN_TIMEOUT_MS,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes("invalid_grant")) {
      throw new Error("Spotify session expired or was revoked. Run `spotify-curate auth login`.");
    }
    throw error;
  }

  const updated: StoredSession = {
    ...session,
    accessToken: payload.access_token,
    refreshToken: payload.refresh_token || session.refreshToken,
    expiresAt: Date.now() + payload.expires_in * 1000,
    scope: payload.scope || session.scope || "",
  };
  await writeSession(updated);
  return updated.accessToken;
}

export async function getAccessToken(forceRefresh = false): Promise<string> {
  const session = await readSession();
  if (!session) {
    throw new Error("Spotify is not connected. Run `spotify-curate auth login`.");
  }
  if (!forceRefresh && session.expiresAt > Date.now() + 60_000) {
    return session.accessToken;
  }

  if (!inFlightRefresh) {
    inFlightRefresh = refreshSession(session).finally(() => {
      inFlightRefresh = null;
    });
  }
  return inFlightRefresh;
}

export function summarizeSession(session: StoredSession | null): SessionSummary {
  if (!session) {
    return {
      connected: false,
      configPath: sessionFilePath(),
    };
  }
  return {
    connected: true,
    clientId: session.clientId,
    scopes: String(session.scope || "")
      .split(" ")
      .filter(Boolean),
    expiresAt: Number.isFinite(session.expiresAt)
      ? new Date(session.expiresAt).toISOString()
      : undefined,
    configPath: sessionFilePath(),
  };
}
