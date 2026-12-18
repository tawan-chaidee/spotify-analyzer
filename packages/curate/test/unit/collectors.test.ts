import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { normalizeDeezerTrackSignals } from "../../src/collectors/deezer.ts";
import { cleanTrackTitle } from "../../src/collectors/lrclib.ts";
import { matchesArtistAndTitle } from "../../src/collectors/match.ts";
import { resolveCollectors } from "../../src/collectors/registry.ts";
import { normalizeWikipediaPage, selectBestWikipediaPage } from "../../src/collectors/wikipedia.ts";
import { spotifyWebUrl } from "../../src/spotify/urls.ts";
import { createMusicRepository } from "../../src/storage/repository.ts";

test("cleans track titles and normalizes Deezer zero BPM to null", () => {
  assert.equal(cleanTrackTitle('ช่างไม่รู้เลย - เพลงประกอบภาพยนตร์ "เพื่อนสนิท"'), "ช่างไม่รู้เลย");
  assert.equal(cleanTrackTitle("มันคือความรัก (feat. Lula)"), "มันคือความรัก");

  const signals = normalizeDeezerTrackSignals({
    id: 123,
    bpm: 0,
    gain: -7.4,
    release_date: "2006-08-25",
    preview: "https://cdns-preview.dzcdn.net/test.mp3",
  });
  assert.equal(signals?.bpm, null);
  assert.equal(signals?.gain, -7.4);
  assert.equal(normalizeDeezerTrackSignals({ error: { message: "not found" } }), null);
});

test("scores musical Wikipedia candidates above novels and rejects non-musical pages", () => {
  const best = selectBestWikipediaPage("Musketeers", [
    {
      title: "The Three Musketeers",
      description: "1844 novel by Alexandre Dumas",
      extract: "A historical adventure novel.",
      categories: ["Category:1844 French novels"],
    },
    {
      title: "Musketeers (band)",
      description: "Thai pop rock band",
      extract: "Musketeers is a Thai band from Chiang Mai.",
      categories: ["Category:Thai rock music groups"],
    },
  ]);
  assert.equal(best?.title, "Musketeers (band)");

  const nonMusical = normalizeWikipediaPage("Demo", {
    title: "Demo",
    description: "Software prototype",
    extract: "A non-musical software demonstration.",
    categories: ["Category:Software"],
  });
  assert.equal(nonMusical?.confidence, "low");
});

test("resolves collector aliases and rejects unknown collectors", () => {
  assert.equal(resolveCollectors("all").length, 6);
  assert.deepEqual(
    resolveCollectors("tracks").map((c) => c.id),
    ["lrclib", "itunes-track", "deezer-track"],
  );
  assert.throws(() => resolveCollectors("nonexistent"), /Unknown collector/);
});

test("matches entities and builds Spotify web URLs", () => {
  assert.equal(spotifyWebUrl("album", "alb-1"), "https://open.spotify.com/album/alb-1");
  assert.equal(
    matchesArtistAndTitle(
      { artist: "Slot Machine", title: "Mutation (Deluxe)" },
      { artist: "Slot Machine", title: "Mutation" },
    ),
    true,
  );
});

test("MusicRepository preserves sibling sources and upgrades legacy cache files", async () => {
  const tempRoot = await mkdtemp(join(tmpdir(), "spotify-curate-test-"));
  const prevDataDir = process.env.SPOTIFY_REORDER_DATA_DIR;
  process.env.SPOTIFY_REORDER_DATA_DIR = tempRoot;

  try {
    const repo = createMusicRepository();
    const trackStore = repo.scope("tracks");
    const now = new Date().toISOString();

    await trackStore.saveSource("track-1", {
      source: "deezer-track",
      fetchedAt: now,
      data: { bpm: 98, gain: -7.8 },
    });
    await trackStore.saveSource("track-1", {
      source: "lrclib",
      fetchedAt: now,
      data: { plainLyrics: "Hello world" },
    });

    const merged = await trackStore.get("track-1");
    assert.equal(merged?.sources["deezer-track"]?.data.bpm, 98);
    assert.equal(merged?.sources.lrclib?.data.plainLyrics, "Hello world");

    // Verify legacy cache upgrade
    const legacyPath = join(tempRoot, "cache", "tracks", "legacy-1.json");
    await writeFile(
      legacyPath,
      JSON.stringify({
        trackId: "legacy-1",
        fetchedAt: now,
        external: {
          provider: "track-context",
          genre: "Rock",
          plainLyrics: "Legacy lyrics",
          bpm: 110,
          gain: -6.5,
        },
      }),
    );
    const upgraded = await trackStore.get("legacy-1");
    assert.equal(upgraded?.sources["itunes-track"]?.data.genre, "Rock");
    assert.equal(upgraded?.sources.lrclib?.data.plainLyrics, "Legacy lyrics");
    assert.equal(upgraded?.sources["deezer-track"]?.data.bpm, 110);
  } finally {
    if (prevDataDir === undefined) delete process.env.SPOTIFY_REORDER_DATA_DIR;
    else process.env.SPOTIFY_REORDER_DATA_DIR = prevDataDir;
    await rm(tempRoot, { recursive: true, force: true });
  }
});
