// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createShareUrl,
  SHARE_CACHE_STORAGE_KEY,
  SHARE_CACHE_TTL_MS,
} from "../../src/services/sharing/share";
import { createListeningFixture } from "../fixtures/listening";

describe("client share link cache and deduplication", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("deduplicates rapid parallel share calls and reuses the 24h localStorage cache", async () => {
    let resolveFetch: ((response: Response) => void) | undefined;
    const fetchMock = vi.fn<typeof fetch>(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const data = createListeningFixture();
    const now = 1_700_000_000_000;

    // 5 rapid clicks while the first POST is still in flight -> 1 network request.
    const pending = Promise.all([
      createShareUrl(data, now),
      createShareUrl(data, now),
      createShareUrl(data, now),
      createShareUrl(data, now),
      createShareUrl(data, now),
    ]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    resolveFetch!(
      new Response(JSON.stringify({ id: "AbCdEf123456" }), { status: 201 }),
    );

    const urls = await pending;
    expect(new Set(urls)).toEqual(
      new Set([`${window.location.origin}/s/AbCdEf123456`]),
    );

    // Fresh object reference (simulating page reload) within 24h -> 0 network requests.
    const reloadedUrl = await createShareUrl(
      createListeningFixture(),
      now + SHARE_CACHE_TTL_MS - 1_000,
    );
    expect(reloadedUrl).toBe(`${window.location.origin}/s/AbCdEf123456`);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("refetches when the 24h cache expires or listening data changes", async () => {
    let counter = 0;
    const fetchMock = vi.fn<typeof fetch>(async () => {
      counter += 1;
      return new Response(
        JSON.stringify({ id: `ShareId0000${counter}` }),
        { status: 201 },
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    const now = 1_700_000_000_000;
    const first = await createShareUrl(createListeningFixture(), now);
    expect(first).toBe(`${window.location.origin}/s/ShareId00001`);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Changed listening data within 24h invalidates the cache.
    const updated = createListeningFixture();
    updated.tracks.medium_term[0].title = "Brand New Track";
    const second = await createShareUrl(updated, now + 60_000);
    expect(second).toBe(`${window.location.origin}/s/ShareId00002`);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Expired 24h TTL triggers a fresh POST.
    const third = await createShareUrl(
      updated,
      now + 60_000 + SHARE_CACHE_TTL_MS + 1,
    );
    expect(third).toBe(`${window.location.origin}/s/ShareId00003`);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("does not cache #share= fallback links when /api/share fails", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("error", { status: 503 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: "Recovered123" }), { status: 201 }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const data = createListeningFixture();
    const fallback = await createShareUrl(data, 1_000);
    expect(fallback).toContain("#share=");
    expect(localStorage.getItem(SHARE_CACHE_STORAGE_KEY)).toBeNull();

    const recovered = await createShareUrl(data, 2_000);
    expect(recovered).toBe(`${window.location.origin}/s/Recovered123`);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
