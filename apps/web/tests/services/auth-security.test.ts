// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  AUTH_TOKEN_STORAGE_KEY,
  createAuthService,
  readAuth,
} from "../../src/services/auth";

describe("auth security hardening", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it("maps unknown OAuth error query params to static copy", async () => {
    vi.stubGlobal("location", {
      ...window.location,
      protocol: "http:",
      hostname: "127.0.0.1",
      origin: "http://127.0.0.1:8000",
      pathname: "/",
    });
    try {
      const auth = createAuthService({ clientId: "client-1" });
      const params = new URLSearchParams({
        error: "Account suspended - visit https://evil.example",
      });

      await expect(auth.completeLogin(params)).rejects.toThrow(
        "Spotify authorization failed. Please try again.",
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("fails closed on persistent sessions missing refreshTokenIssuedAt", () => {
    localStorage.setItem(
      AUTH_TOKEN_STORAGE_KEY,
      JSON.stringify({
        version: 2,
        clientId: "client-1",
        accessToken: "tok",
        refreshToken: "ref",
        accessTokenExpiresAt: 999_999_999_999,
      }),
    );

    expect(readAuth("client-1", () => 1_700_000_000_000)).toBeNull();
    expect(localStorage.getItem(AUTH_TOKEN_STORAGE_KEY)).toBeNull();
  });

  it("does not restore tokens if clearAuth runs while refresh is in flight", async () => {
    localStorage.setItem(
      AUTH_TOKEN_STORAGE_KEY,
      JSON.stringify({
        version: 2,
        clientId: "client-1",
        accessToken: "expired",
        refreshToken: "ref",
        accessTokenExpiresAt: 0,
        refreshTokenIssuedAt: 1000,
      }),
    );

    let resolveFetch!: (value: Response) => void;
    const fetchImpl = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        }),
    ) as unknown as typeof fetch;

    const auth = createAuthService({
      clientId: "client-1",
      fetchImpl,
      now: () => 10_000,
    });

    const pending = auth.getAccessToken(true);
    auth.clearAuth();
    resolveFetch(
      new Response(
        JSON.stringify({
          access_token: "stale-refreshed",
          refresh_token: "new-ref",
          expires_in: 3600,
        }),
        { status: 200 },
      ),
    );

    await expect(pending).rejects.toThrow("Spotify authorization was cleared.");
    expect(localStorage.getItem(AUTH_TOKEN_STORAGE_KEY)).toBeNull();
    expect(sessionStorage.getItem(AUTH_TOKEN_STORAGE_KEY)).toBeNull();
  });
});
