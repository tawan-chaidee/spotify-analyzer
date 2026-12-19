import { describe, expect, it } from "vitest";
import {
  decodeShareHash,
  encodeShareValue,
  shareHashPrefix,
} from "../../src/services/sharing/codec";
import {
  compactListeningData,
  expandListeningData,
} from "../../src/services/sharing/snapshot";
import { createListeningFixture } from "../fixtures/listening";

describe("sharing", () => {
  it("round-trips compact listening data", async () => {
    const snapshot = compactListeningData(createListeningFixture());
    const encoded = await encodeShareValue(snapshot);
    const decoded = await decodeShareHash(
      `${shareHashPrefix()}${encoded}`,
    );
    const expanded = expandListeningData(decoded);

    expect(expanded.tracks.medium_term[0].title).toBe('Alpha, "One"');
    expect(expanded.artists.medium_term[1].name).toBe("Artist B");
  });

  it("supports the legacy duplicated gzip marker", async () => {
    const snapshot = compactListeningData(createListeningFixture());
    const encoded = await encodeShareValue(snapshot);
    const decoded = await decodeShareHash(
      `${shareHashPrefix()}gz.${encoded}`,
    );
    expect(decoded).toHaveProperty("version", 1);
  });

  it("rejects damaged payloads", async () => {
    await expect(
      decodeShareHash(`${shareHashPrefix()}gz.invalid`),
    ).rejects.toThrow();
  });

  it("validates snapshot shapes and strips unsafe Spotify IDs", () => {
    expect(() =>
      expandListeningData({
        version: 1,
        created_at: "2026-01-01T00:00:00Z",
        data: { tracks: { medium_term: [["bad"]] }, artists: {} },
      }),
    ).toThrow(/malformed track entry/);

    const expanded = expandListeningData({
      version: 1,
      created_at: "2026-01-01T00:00:00Z",
      data: {
        tracks: {
          medium_term: [
            ["../user/attacker", "Evil", ["A"], "../alb", "Alb", "2026", "", 1000, 0],
          ],
        },
        artists: {
          medium_term: [["../artist/bad", "EvilArtist", ""]],
        },
      },
    });
    expect(expanded.tracks.medium_term[0].spotifyUrl).toBe("");
    expect(expanded.tracks.medium_term[0].album.spotifyUrl).toBe("");
    expect(expanded.artists.medium_term[0].spotifyUrl).toBe("");

    // Rejects >50 entries per range (DOM DoS guard)
    const tooMany = Array.from({ length: 51 }, (_, i) => [
      `trk${i}`,
      "T",
      ["A"],
      `alb${i}`,
      "Alb",
      "2026",
      "",
      -500,
      0,
    ]);
    expect(() =>
      expandListeningData({
        version: 1,
        created_at: "2026-01-01T00:00:00Z",
        data: { tracks: { medium_term: tooMany }, artists: {} },
      }),
    ).toThrow(/too many entries/);

    // Clamps negative durationMs to 0
    const clamped = expandListeningData({
      version: 1,
      created_at: "2026-01-01T00:00:00Z",
      data: {
        tracks: { medium_term: [tooMany[0]] },
        artists: {},
      },
    });
    expect(clamped.tracks.medium_term[0].durationMs).toBe(0);
  });
});
