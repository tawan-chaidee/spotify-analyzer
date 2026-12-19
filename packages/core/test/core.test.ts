import assert from "node:assert/strict";
import test from "node:test";
import {
  buildSpotifyAuthorizeUrl,
  computePkceChallenge,
  createPkceVerifier,
  createSpotifyHttp,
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
