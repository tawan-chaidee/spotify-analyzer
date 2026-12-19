import assert from "node:assert/strict";
import test from "node:test";
import {
  buildSpotifyAuthorizeUrl,
  computePkceChallenge,
  createPkceVerifier,
  createSpotifyHttp,
  exchangeSpotifyAuthCode,
  refreshSpotifyAccessToken,
  SpotifyApiError,
  spotifyWebUrl,
} from "../src/index.ts";

test("PKCE verifier, S256 challenge, and authorize URL work with Web Crypto", async () => {
  const verifier = createPkceVerifier(64);
  assert.equal(verifier.length, 64);
  const challenge = await computePkceChallenge(verifier);
  assert.ok(challenge.length >= 40 && !challenge.includes("="));

  const url = new URL(
    buildSpotifyAuthorizeUrl({
      clientId: "abc123",
      redirectUri: "http://127.0.0.1:43821/callback",
      scope: "playlist-read-private",
      state: "st-1",
      codeChallenge: challenge,
    }),
  );
  assert.equal(url.searchParams.get("client_id"), "abc123");
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.equal(spotifyWebUrl("track", "trk-1"), "https://open.spotify.com/track/trk-1");
});

test("createSpotifyHttp retries once on 401, surfaces 429 SpotifyApiError, and blocks cross-host leaks", async () => {
  let calls = 0;
  const http = createSpotifyHttp({
    getAccessToken: async (forceRefresh) => (forceRefresh ? "fresh-token" : "stale-token"),
    fetchImpl: (async (_url, init) => {
      calls += 1;
      const auth = (init?.headers as Record<string, string>)?.Authorization;
      if (auth === "Bearer stale-token") {
        return new Response(JSON.stringify({ error: { message: "expired" } }), { status: 401 });
      }
      return new Response(JSON.stringify({ id: "me-1" }), { status: 200 });
    }) as typeof fetch,
  });

  const me = await http.request<{ id: string }>("/me");
  assert.equal(me.id, "me-1");
  assert.equal(calls, 2);

  await assert.rejects(
    () => http.request("https://evil.example/steal"),
    /Refusing to send Spotify credentials/,
  );

  await assert.rejects(
    () => http.request("http://api.spotify.com/v1/me"),
    /Refusing to send Spotify credentials/,
  );

  await assert.rejects(
    () => http.request("https://api.spotify.com:8443/v1/me"),
    /Refusing to send Spotify credentials/,
  );

  const badJsonClient = createSpotifyHttp({
    getAccessToken: async () => "tok",
    fetchImpl: (async () => new Response("<html>bad gateway</html>", { status: 200 })) as typeof fetch,
  });
  await assert.rejects(() => badJsonClient.request("/me"), SyntaxError);

  const rateLimited = createSpotifyHttp({
    getAccessToken: async () => "tok",
    maxRateLimitRetries: 0,
    fetchImpl: (async () =>
      new Response("", { status: 429, headers: { "Retry-After": "12" } })) as typeof fetch,
  });
  await assert.rejects(
    () => rateLimited.request("/me"),
    (err: unknown) => err instanceof SpotifyApiError && err.status === 429 && err.retryAfter === "12",
  );
});

test("exchangeSpotifyAuthCode and refreshSpotifyAccessToken handle form posts and errors", async () => {
  const received: Array<{ url: string; body: string }> = [];
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    const body = init?.body ? String(init.body) : "";
    received.push({ url: String(url), body });
    if (body.includes("code=bad")) {
      return new Response(
        JSON.stringify({ error: "invalid_grant", error_description: "Code expired." }),
        { status: 400 },
      );
    }
    if (body.includes("code=no-token")) {
      return new Response(JSON.stringify({ expires_in: 3600 }), { status: 200 });
    }
    return new Response(
      JSON.stringify({
        access_token: "acc-123",
        refresh_token: "ref-456",
        expires_in: 3600,
        scope: "user-top-read",
      }),
      { status: 200 },
    );
  }) as typeof fetch;

  const exchanged = await exchangeSpotifyAuthCode({
    clientId: "cid",
    code: "good",
    redirectUri: "http://127.0.0.1:43821/callback",
    codeVerifier: "ver",
    fetchImpl,
  });
  assert.equal(exchanged.access_token, "acc-123");
  assert.equal(exchanged.refresh_token, "ref-456");
  assert.ok(received[0].body.includes("grant_type=authorization_code"));

  const refreshed = await refreshSpotifyAccessToken({
    clientId: "cid",
    refreshToken: "ref-456",
    fetchImpl,
  });
  assert.equal(refreshed.access_token, "acc-123");
  assert.ok(received[1].body.includes("grant_type=refresh_token"));

  await assert.rejects(
    () =>
      exchangeSpotifyAuthCode({
        clientId: "cid",
        code: "bad",
        redirectUri: "http://127.0.0.1:43821/callback",
        codeVerifier: "ver",
        fetchImpl,
      }),
    /Code expired\./,
  );

  await assert.rejects(
    () =>
      exchangeSpotifyAuthCode({
        clientId: "cid",
        code: "no-token",
        redirectUri: "http://127.0.0.1:43821/callback",
        codeVerifier: "ver",
        fetchImpl,
      }),
    /Spotify token request failed/,
  );
});

test("createSpotifyHttp retries 429 once, handles 204, and rejects insecure non-loopback baseUrl", async () => {
  const insecure = createSpotifyHttp({
    getAccessToken: async () => "tok",
    baseUrl: "http://api.spotify.com/v1",
  });
  await assert.rejects(() => insecure.request("/me"), /insecure HTTP/);

  let attempts = 0;
  const retryClient = createSpotifyHttp({
    getAccessToken: async () => "tok",
    maxRateLimitRetries: 1,
    fetchImpl: (async () => {
      attempts += 1;
      if (attempts === 1) {
        return new Response("", {
          status: 429,
          headers: { "Retry-After": "not-a-date" },
        });
      }
      return new Response(null, { status: 204 });
    }) as typeof fetch,
  });
  const res = await retryClient.request<null>("/playlists/p1", {
    method: "PUT",
    body: { name: "x" },
  });
  assert.equal(res, null);
  assert.equal(attempts, 2);
});
