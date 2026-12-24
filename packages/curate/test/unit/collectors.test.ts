import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { normalizeDeezerTrackSignals } from "../../src/collectors/deezer.ts";
import { normalizeLastFmTags } from "../../src/collectors/lastfm.ts";
import { cleanTrackTitle, isDurationCompatible } from "../../src/collectors/lrclib.ts";
import { matchesArtistAndTitle } from "../../src/collectors/match.ts";
import { normalizeMusicBrainzArtist } from "../../src/collectors/musicbrainz.ts";
import { resolveCollectors } from "../../src/collectors/registry.ts";
import {
  cleanAlbumTitleForSearch,
  normalizeWikipediaAlbumPage,
  normalizeWikipediaPage,
  selectBestWikipediaAlbumPage,
  selectBestWikipediaPage,
  stripHtmlToText,
} from "../../src/collectors/wikipedia.ts";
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

test("extracts subgenres, cultural tags, origin, and Wikipedia album pages", () => {
  const artistNorm = normalizeWikipediaPage("girl in red", {
    title: "girl in red",
    description: "Norwegian singer-songwriter and record producer",
    extract: "Marie Ulven Ringheim, known as girl in red, is a Norwegian queer bedroom pop singer.",
    categories: [
      "Category:LGBTQ musicians from Norway",
      "Category:Bedroom pop musicians",
      "Category:Musicians from Horten",
    ],
    pageprops: { wikibase_item: "Q65031161" },
  });
  assert.equal(artistNorm?.confidence, "medium-high");
  assert.ok(artistNorm?.data.subgenres?.includes("bedroom-pop"));
  assert.ok(artistNorm?.data.culturalTags?.includes("LGBTQ musicians from Norway"));
  assert.equal(artistNorm?.data.origin, "Horten");

  assert.equal(cleanAlbumTitleForSearch("OK Computer (2017 Remaster)"), "OK Computer");
  const bestAlbum = selectBestWikipediaAlbumPage("OK Computer", "Radiohead", [
    {
      title: "OK Computer (film)",
      description: "2021 Indian television series",
      extract: "A sci-fi comedy series.",
    },
    {
      title: "OK Computer",
      description: "1997 studio album by Radiohead",
      extract:
        "OK Computer is the third studio album by the English rock band Radiohead, exploring themes of alienation and consumerism.",
      categories: ["Category:Alternative rock albums", "Category:Concept albums"],
    },
  ]);
  assert.equal(bestAlbum?.title, "OK Computer");
  const albumNorm = normalizeWikipediaAlbumPage("OK Computer", "Radiohead", bestAlbum);
  assert.equal(albumNorm?.confidence, "medium-high");
  assert.ok(albumNorm?.data.culturalTags?.includes("Concept"));
  assert.equal(
    stripHtmlToText("<p>Explores <b>alienation</b> &amp; dread<sup class='ref'>[1]</sup>.</p>"),
    "Explores alienation & dread.",
  );
});

test("normalizes Last.fm & MusicBrainz folksonomy tags and guards LRCLIB duration", () => {
  assert.deepEqual(
    normalizeLastFmTags([
      { name: "Seen Live", count: 100 },
      { name: "Queer", count: 80 },
      { name: "bedroom pop", count: 65 },
      { name: "too-low", count: 5 },
    ]),
    ["queer", "bedroom pop"],
  );

  const mb = normalizeMusicBrainzArtist("girl in red", [
    {
      name: "girl in red",
      score: 100,
      "begin-area": { name: "Horten" },
      tags: [
        { name: "bedroom pop", count: 5 },
        { name: "queer", count: 3 },
      ],
    },
  ]);
  assert.equal(mb?.data.origin, "Horten");
  assert.deepEqual(mb?.data.folksonomy, ["bedroom pop", "queer"]);

  assert.equal(isDurationCompatible(120_000, 125), true);
  assert.equal(isDurationCompatible(120_000, 240), false);
  assert.equal(isDurationCompatible(0, 240), true);

  for (const collector of resolveCollectors("all")) {
    assert.ok(collector.id.length > 0);
    if (collector.scope === "tracks") {
      assert.ok(
        collector.labelOf?.({
          position: 0,
          trackId: "t1",
          uri: "",
          type: "track",
          name: "Track Name",
          durationMs: 0,
          explicit: false,
          discNumber: 0,
          trackNumber: 0,
          artistIds: [],
          artists: ["Artist"],
          albumId: "",
          albumName: "",
          albumType: "",
          albumImageUrl: "",
          albumUrl: "",
          releaseDate: "",
          releaseDatePrecision: "",
          addedAt: "",
          addedBy: "",
          isrc: "",
          isPlayable: null,
          isLocal: false,
          spotifyUrl: "",
          availableMarketCount: 0,
        }),
      );
    } else if (collector.scope === "albums") {
      assert.ok(
        collector.labelOf?.({
          id: "a1",
          name: "Album Name",
          artist: "Artist",
          type: "album",
          releaseDate: "",
        }),
      );
    } else {
      assert.ok(collector.labelOf?.({ id: "ar1", name: "Artist Name", trackCount: 1 }));
    }
  }
});

test("resolves collector aliases and rejects unknown collectors", () => {
  assert.equal(resolveCollectors("all").length, 8);
  assert.ok(!resolveCollectors("all").some((c) => c.id === "itunes-album"));
  assert.deepEqual(
    resolveCollectors("tracks").map((c) => c.id),
    ["lrclib", "itunes-track", "deezer-track"],
  );
  assert.deepEqual(
    resolveCollectors("albums").map((c) => c.id),
    ["itunes-album", "deezer-album", "wikipedia-album"],
  );
  assert.ok(resolveCollectors("culture").some((c) => c.id === "musicbrainz-artist"));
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
