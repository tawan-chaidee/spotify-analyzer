// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SpotifySession } from "../../src/features/spotify/session.svelte";
import { AUTH_TOKEN_STORAGE_KEY } from "../../src/services/auth";

const OWNER_ID = "0123456789abcdef0123456789abcdef";
const OWN_ID = "fedcba9876543210fedcba9876543210";

describe("SpotifySession", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it("uses mock auth and clears tokens on disconnect and changeApp", async () => {
    const session = new SpotifySession({
      appMode: "mock-auth",
      authSource: "mock",
      ownerClientId: OWNER_ID,
      mockOwnClientId: OWN_ID,
    });

    const connected = await session.connectWithOwnerApp();
    expect(connected).toBe(true);
    expect(session.readAuth()).toBe(true);
    expect(session.forbiddenMessage()).toContain("Owner");

    session.disconnect();
    expect(session.readAuth()).toBe(false);
    expect(localStorage.getItem(AUTH_TOKEN_STORAGE_KEY)).toBeNull();
    expect(sessionStorage.getItem(AUTH_TOKEN_STORAGE_KEY)).toBeNull();

    await session.connectWithOwnApp(OWN_ID);
    expect(session.selectedApp?.clientId).toBe(OWN_ID);
    expect(session.forbiddenMessage()).not.toContain("Owner Access");

    session.changeApp();
    expect(session.selectedApp).toBeNull();
    expect(session.readAuth()).toBe(false);
  });

  it("cancels in-flight refresh when disconnect() is called", async () => {
    localStorage.setItem(
      AUTH_TOKEN_STORAGE_KEY,
      JSON.stringify({
        version: 2,
        clientId: OWNER_ID,
        accessToken: "expired",
        refreshToken: "ref",
        accessTokenExpiresAt: 0,
        refreshTokenIssuedAt: Date.now(),
      }),
    );

    const session = new SpotifySession({
      appMode: "live",
      authSource: "real",
      ownerClientId: OWNER_ID,
      mockOwnClientId: OWN_ID,
    });
    const clearSpy = vi.spyOn(session.auth, "clearAuth");
    session.disconnect();
    expect(clearSpy).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(AUTH_TOKEN_STORAGE_KEY)).toBeNull();
  });
});
