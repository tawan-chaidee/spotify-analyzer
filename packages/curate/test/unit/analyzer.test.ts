import assert from "node:assert/strict";
import test from "node:test";
import { compilePlaylistAnalysis } from "../../src/analyzer/compile.ts";
import { buildCatalogHierarchy } from "../../src/analyzer/gold/hierarchy.ts";
import { extractLyricArc } from "../../src/analyzer/gold/lyrics.ts";
import { computeGlobalMotifs, computePlaylistMotifs } from "../../src/analyzer/gold/motifs.ts";
import { analyzePlaylistOrder } from "../../src/analyzer/gold/order.ts";
import { ALL_STOPWORD_LISTS, MOTIF_STOPWORDS } from "../../src/analyzer/ref/stopwords.ts";
import {
  extractSubgenres,
  LABEL_SCENE_HINTS,
  SCENE_RULES,
  SUBGENRE_RULES,
} from "../../src/analyzer/ref/taxonomy.ts";
import {
  formatAnalyzeHuman,
  formatCompactAnalyzeHuman,
  formatEnrichHuman,
  formatHierarchyHuman,
  formatInspectHuman,
  formatOrderDiffHuman,
  formatPlaylistsHuman,
  formatRemoveTracksDryRunHuman,
  formatReorderAppliedHuman,
  formatReorderDryRunHuman,
} from "../../src/app/format.ts";
import { createProgressReporter } from "../../src/app/progress.ts";
import {
  assertConfirmToken,
  computeConfirmToken,
  isReadOnlyTarget,
  normalizePlaylistTarget,
  normalizeTrackUri,
  shellQuote,
} from "../../src/app/workflows/shared.ts";
import { PlaylistDocumentSchema } from "../../src/schemas.ts";

test("extracts opening, chorus, and closing lyric arcs while stripping fillers", () => {
  const arc = extractLyricArc(
    [
      "เพลง: เคลิ้ม",
      "ศิลปิน: Slot Machine",
      "(จัด-จา-ดี-ดา-ดี-ดา)",
      "Slot Machine",
      "Line 1",
      "Line 2",
      "Chorus A",
      "Chorus B",
      "Verse 2",
      "Chorus A",
      "Chorus B",
      "Ending 1",
      "Ending 2",
      "Ooh, oh, yeah",
    ].join("\n"),
    "Slot Machine",
  );

  assert.deepEqual(arc, {
    opening: "Line 1 / Line 2",
    chorus: "Chorus A / Chorus B",
    closing: "Ending 1 / Ending 2",
  });
  assert.equal(extractLyricArc(""), null);
});

test("extracts playlist-distinctive motif keywords via TF-IDF", () => {
  const motifs = computePlaylistMotifs([
    { trackId: "t-1", plainLyrics: "รัก เธอ ฉัน ร่มสีเทา ฝนตก ร่มสีเทา" },
    { trackId: "t-2", plainLyrics: "รัก เธอ ฉัน พระจันทร์ goodbye พระจันทร์" },
    { trackId: "t-3", plainLyrics: "รัก เธอ ฉัน fire ร้อน fire อันตราย" },
  ]);

  assert.ok(motifs.get("t-1")?.includes("ร่ม"));
  assert.ok(motifs.get("t-2")?.includes("goodbye"));
  assert.ok(motifs.get("t-3")?.includes("fire"));
  assert.ok(!motifs.get("t-1")?.includes("เธอ"));
});

test("extracts global motifs weighted by artist spread while filtering contractions and light verbs", () => {
  const global = computeGlobalMotifs([
    {
      trackId: "t-1",
      primaryArtist: "Nine Inch Nails",
      plainLyrics: "I'd going got serve bridge bridge pain pain",
    },
    {
      trackId: "t-2",
      primaryArtist: "Nirvana",
      plainLyrics: "You'd going serve bridge bridge away",
    },
    {
      trackId: "t-3",
      primaryArtist: "Mazzy Star",
      plainLyrics: "It's going down bridge goodbye",
    },
    {
      trackId: "t-4",
      primaryArtist: "Radiohead",
      plainLyrics: "What's going paranoid paranoid paranoid paranoid",
    },
  ]);

  assert.equal(global[0]?.term, "bridge");
  assert.equal(global[0]?.artistCount, 3);
  assert.equal(global[0]?.trackCount, 3);
  assert.ok(global.some((m) => m.term === "serve" && m.artistCount === 2));
  // Contractions and light verbs filtered out
  assert.ok(
    !global.some((m) => ["going", "got", "i'd", "you'd", "it's", "what's"].includes(m.term)),
  );
});

test("reference tables satisfy invariants and avoid false-positive traps", () => {
  // 1. Stopwords: lowercase, trimmed, non-empty, no intra-list duplicates, no emotional verbs stripped
  for (const [listName, words] of Object.entries(ALL_STOPWORD_LISTS)) {
    const seen = new Set<string>();
    for (const word of words) {
      assert.equal(
        word,
        word.trim().toLowerCase(),
        `${listName} contains non-normalized "${word}"`,
      );
      assert.ok(word.length > 0, `${listName} contains empty string`);
      assert.equal(seen.has(word), false, `${listName} contains duplicate "${word}"`);
      seen.add(word);
    }
  }
  for (const imageryVerb of ["falling", "screaming", "serve", "sleep", "dream", "burn", "drown"]) {
    assert.equal(
      MOTIF_STOPWORDS.has(imageryVerb),
      false,
      `Imagery verb "${imageryVerb}" should not be in MOTIF_STOPWORDS`,
    );
  }

  // 2. Pattern rules: no stateful /g flag on any regex
  for (const ruleTable of [SCENE_RULES, LABEL_SCENE_HINTS, SUBGENRE_RULES]) {
    for (const [pattern, label] of ruleTable) {
      assert.equal(pattern.global, false, `Rule "${label}" must not use stateful /g flag`);
      assert.ok(label.length > 0);
    }
  }

  // 3. False-positive guard: "emotional" must not match "emo"
  assert.deepEqual(extractSubgenres([], "An emotional pop ballad"), []);
});

test("compiles AnalysisPack with survivorship rules, conflict detection, auto-patching, and manual patches", () => {
  const playlist = PlaylistDocumentSchema.parse({
    schemaVersion: 1,
    playlist: { id: "pl-1", name: "Test Mix", snapshotId: "snap-1" },
    items: [
      {
        position: 0,
        trackId: "t-1",
        name: "ผ่าน",
        artistIds: ["a-1"],
        artistNames: ["Slot Machine"],
        albumId: "alb-1",
        albumName: "Mutation",
        albumType: "compilation",
        releaseDate: "2018-01-01",
      },
      {
        position: 1,
        trackId: "t-2",
        name: "สวรรค์ชั้น 7",
        artistIds: ["a-2"],
        artistNames: ["J Jetrin"],
        albumId: "alb-2",
        albumName: "7th Heaven",
        albumType: "album",
        releaseDate: "2007-05-01",
      },
      {
        position: 2,
        trackId: "t-3",
        name: "รักไม่ได้",
        artistIds: ["a-3"],
        artistNames: ["Groove Riders"],
        albumId: "alb-3",
        albumName: "The Lift",
        albumType: "album",
        releaseDate: "2007-08-01",
      },
    ],
  });

  const now = "2026-12-18T00:00:00.000Z";
  const analysis = compilePlaylistAnalysis(playlist, {
    cachedArtists: {
      "a-1": {
        id: "a-1",
        sources: {
          wikipedia: {
            source: "wikipedia",
            fetchedAt: now,
            confidence: "medium-high",
            data: { tags: ["Thai alternative rock", "Thai rock"] },
          },
        },
      },
    },
    cachedAlbums: {
      "alb-1": {
        id: "alb-1",
        sources: {
          "itunes-album": {
            source: "itunes-album",
            fetchedAt: now,
            data: { genre: "Rock", totalTracks: 13 },
          },
          "deezer-album": {
            source: "deezer-album",
            fetchedAt: now,
            data: { label: "Sony Music Entertainment Thailand", recordType: "album" },
          },
        },
      },
      "alb-2": {
        id: "alb-2",
        sources: {
          "itunes-album": {
            source: "itunes-album",
            fetchedAt: now,
            data: { genre: "Rock" },
          },
        },
      },
      "alb-3": {
        id: "alb-3",
        sources: {
          "deezer-album": {
            source: "deezer-album",
            fetchedAt: now,
            data: { label: "Spicy Disc" },
          },
        },
      },
    },
    cachedTracks: {
      "t-1": {
        id: "t-1",
        sources: {
          "deezer-track": {
            source: "deezer-track",
            fetchedAt: now,
            data: { bpm: 98, gain: -6.0, releaseDate: "2006-08-25" },
          },
          lrclib: {
            source: "lrclib",
            fetchedAt: now,
            data: { plainLyrics: "ไม่ว่าเจอสิ่งใด\nเนิ่นนานไปก็แปรเปลี่ยน\nยังมีเรื่องราวที่ดี" },
          },
        },
      },
      "t-2": {
        id: "t-2",
        sources: {
          "itunes-track": {
            source: "itunes-track",
            fetchedAt: now,
            data: { genre: "Electronic" },
          },
          "deezer-track": {
            source: "deezer-track",
            fetchedAt: now,
            data: { gain: -8.0 },
          },
          lrclib: {
            source: "lrclib",
            fetchedAt: now,
            data: { plainLyrics: "สวรรค์ชั้นเจ็ด\nผมเป็นคนชอบเจ็ด\nสวรรค์ชั้นเจ็ด" },
          },
        },
      },
      "t-3": {
        id: "t-3",
        sources: {
          "deezer-track": {
            source: "deezer-track",
            fetchedAt: now,
            data: { gain: -10.5 },
          },
          lrclib: {
            source: "lrclib",
            fetchedAt: now,
            data: { plainLyrics: "รักเขาไม่ได้\nเขาดียังไง\nห้ามใจไว้" },
          },
        },
      },
    },
  });

  // t-1 compilation date fixed to 2006, loud intensity, artist + album tags
  assert.equal(analysis.items[0].year, 2006);
  assert.equal(analysis.items[0].audio?.bpm, 98);
  assert.equal(analysis.items[0].audio?.intensity, "loud");
  assert.deepEqual(analysis.items[0].tags.artist, ["thai-alt-rock", "thai-rock"]);

  // t-2 has incompatible track (electronic) vs album (rock) conflict flagged
  const t2Conflict = analysis.conflicts.find(
    (c) => c.trackId === "t-2" && c.kind === "tag-conflict",
  );
  assert.ok(t2Conflict);

  // t-3 had no collector tags, so it was deterministically auto-patched from label "Spicy Disc" -> "thai-pop"
  assert.deepEqual(analysis.items[2].tags.patch, ["thai-pop"]);
  assert.equal(analysis.items[2].audio?.intensity, "soft");

  // Verify new hierarchy, orderAnalysis, globalMotifs, and artist/album cultural enrichment fields
  assert.equal(analysis.hierarchy.length, 3);
  assert.equal(analysis.orderAnalysis.clumpingRatio, 0);
  assert.equal(analysis.orderAnalysis.artistBlocks.length, 0);
  assert.equal(analysis.orderAnalysis.intensityJumps.length, 0);
  assert.ok(Array.isArray(analysis.globalMotifs));

  // Applying a manual/LLM patch on t-2 resolves the tag conflict
  const patchedAnalysis = compilePlaylistAnalysis(playlist, {
    cachedAlbums: {
      "alb-2": {
        id: "alb-2",
        sources: {
          "itunes-album": { source: "itunes-album", fetchedAt: now, data: { genre: "Rock" } },
        },
      },
    },
    cachedTracks: {
      "t-2": {
        id: "t-2",
        sources: {
          "itunes-track": {
            source: "itunes-track",
            fetchedAt: now,
            data: { genre: "Electronic" },
          },
        },
      },
    },
    patches: {
      "t-2": {
        trackId: "t-2",
        tags: ["electronic", "thai-pop"],
        source: "llm",
        reason: "Dance pop track",
        updatedAt: now,
      },
    },
  });
  assert.equal(
    patchedAnalysis.conflicts.some((c) => c.trackId === "t-2" && c.kind === "tag-conflict"),
    false,
  );
});

test("streams NDJSON progress events in json mode and applies artist-scoped cultural patches", () => {
  const chunks: string[] = [];
  const reporter = createProgressReporter("json", { write: (c) => chunks.push(c) });
  reporter.onEvent({
    phase: "item",
    collector: "lrclib",
    scope: "tracks",
    completed: 1,
    total: 2,
    hits: 1,
    cached: 0,
    errors: 0,
    skipped: 0,
    currentItem: "Song A",
    elapsedMs: 42,
  });
  reporter.finish();
  assert.equal(chunks.length, 1);
  const parsed = JSON.parse(chunks[0]);
  assert.equal(parsed.type, "progress");
  assert.equal(parsed.collector, "lrclib");
  assert.equal(parsed.completed, 1);

  const playlist = PlaylistDocumentSchema.parse({
    schemaVersion: 1,
    playlist: { id: "pl-c", name: "Culture Test", snapshotId: "snap-c" },
    items: [
      {
        position: 0,
        trackId: "t-1",
        name: "we fell in love in october",
        artistIds: ["art-gir"],
        artistNames: ["girl in red"],
        albumId: "alb-1",
        albumName: "chapter 1",
        releaseDate: "2018-11-21",
      },
    ],
  });

  const analysis = compilePlaylistAnalysis(playlist, {
    patches: {
      "artist:art-gir": {
        trackId: "art-gir",
        scope: "artist",
        tags: ["indie", "pop"],
        culturalTags: ["queer-anthem"],
        summary: "Bedroom pop sapphic staple",
        source: "user",
        reason: "Cultural context",
        updatedAt: "2026-12-23T00:00:00.000Z",
      },
    },
  });
  assert.deepEqual(analysis.artists["art-gir"]?.culturalTags, ["queer-anthem"]);
  assert.equal(analysis.artists["art-gir"]?.description, "Bedroom pop sapphic staple");

  const barChunks: string[] = [];
  const barReporter = createProgressReporter("bar", {
    isTTY: true,
    noColor: true,
    write: (c) => barChunks.push(c),
  });
  barReporter.onEvent({
    phase: "start",
    collector: "lrclib",
    scope: "tracks",
    completed: 0,
    total: 2,
    hits: 0,
    cached: 0,
    errors: 0,
    skipped: 0,
    elapsedMs: 10,
  });
  barReporter.onEvent({
    phase: "done",
    collector: "lrclib",
    scope: "tracks",
    completed: 2,
    total: 2,
    hits: 2,
    cached: 0,
    errors: 0,
    skipped: 0,
    elapsedMs: 1200,
  });
  barReporter.onSummaryLine("ignored");
  barReporter.finish();
  assert.ok(barChunks.some((c) => c.includes("[####################]") && c.includes("1.2s")));

  const noneChunks: string[] = [];
  const noneReporter = createProgressReporter("none", { write: (c) => noneChunks.push(c) });
  noneReporter.onEvent({
    phase: "done",
    collector: "lrclib",
    scope: "tracks",
    completed: 1,
    total: 1,
    hits: 1,
    cached: 0,
    errors: 0,
    skipped: 0,
    elapsedMs: 5,
  });
  noneReporter.onSummaryLine("ignored");
  noneReporter.finish();
  assert.equal(noneChunks.length, 0);
});

test("analyzePlaylistOrder detects artist blocks, jumps, and album streaks while hierarchy merges editions", () => {
  const items = [
    {
      position: 0,
      trackId: "t1",
      name: "A",
      artists: ["Band"],
      year: 1997,
      album: { id: "a1", name: "Album", type: "album", trackNumber: 1, label: "Label" },
      tags: {},
      audio: { bpm: 160, intensity: "loud" as const },
      lyricArc: null,
      refs: { spotifyUrl: "" },
    },
    {
      position: 1,
      trackId: "t2",
      name: "B",
      artists: ["Band"],
      year: 1997,
      album: { id: "a2", name: "Album (Deluxe)", type: "album", trackNumber: 2 },
      tags: {},
      audio: { bpm: 100, intensity: "soft" as const },
      lyricArc: null,
      refs: { spotifyUrl: "" },
    },
  ];
  const order = analyzePlaylistOrder(items);
  assert.equal(order.sameArtistTransitions, 1);
  assert.equal(order.artistBlocks.length, 1);
  assert.equal(order.intensityJumps.length, 1);
  assert.equal(order.bpmJumps.length, 1);
  assert.equal(order.albumOrderStreaks.length, 1);

  const tree = buildCatalogHierarchy(
    items,
    { "art-1": { id: "art-1", name: "Band", trackCount: 2, tags: ["rock"], confidence: "high" } },
    {
      a1: {
        id: "a1",
        name: "Album",
        artist: "Band",
        type: "album",
        releaseDate: "1997-01-01",
        totalTracks: 10,
        label: "Label",
        genre: "Rock",
        trackCount: 1,
        refs: { spotifyUrl: "", appleMusicUrl: "", deezerUrl: "" },
      },
      a2: {
        id: "a2",
        name: "Album (Deluxe)",
        artist: "Band",
        type: "album",
        releaseDate: "1997-01-01",
        totalTracks: 12,
        label: "",
        genre: "",
        subgenres: ["art-rock"],
        culturalTags: ["Concept"],
        description: "Deluxe edition",
        extract: "Longer extract",
        trackCount: 1,
        refs: { spotifyUrl: "", appleMusicUrl: "", deezerUrl: "" },
      },
    },
  );
  assert.equal(tree.length, 1);
  assert.equal(tree[0]?.albums.length, 1);
  assert.deepEqual(tree[0]?.albums[0]?.albumIds, ["a1", "a2"]);
  assert.deepEqual(tree[0]?.albums[0]?.subgenres, ["art-rock"]);

  assert.equal(
    normalizePlaylistTarget("https://open.spotify.com/playlist/4IQUrTDRNMzikvzbbhsw0X?si=abc"),
    "4IQUrTDRNMzikvzbbhsw0X",
  );
  assert.equal(
    normalizePlaylistTarget("spotify:playlist:4IQUrTDRNMzikvzbbhsw0X"),
    "4IQUrTDRNMzikvzbbhsw0X",
  );
  const samplePack = compilePlaylistAnalysis(
    PlaylistDocumentSchema.parse({
      schemaVersion: 1,
      playlist: { id: "pl-h", name: "Human View", snapshotId: "snap-h" },
      items: [
        {
          position: 0,
          trackId: "t1",
          name: "Song",
          artistIds: ["a1"],
          artistNames: ["Band"],
          albumId: "alb1",
          albumName: "LP",
          releaseDate: "1997-01-01",
        },
      ],
    }),
  );
  assert.ok(formatAnalyzeHuman(samplePack).includes("Playlist: Human View"));
  assert.ok(
    formatCompactAnalyzeHuman(samplePack, {
      snapshotPath: "/tmp/s.json",
      nextActions: ["spotify-curate reorder pl-h"],
    }).includes("Tracks (pos | id"),
  );
  assert.ok(
    formatOrderDiffHuman(samplePack.orderAnalysis, samplePack.orderAnalysis).includes(
      "Order diff:",
    ),
  );
  assert.ok(formatHierarchyHuman(samplePack).includes("Band (1t)"));
  assert.ok(
    formatPlaylistsHuman([
      {
        id: "pl-1",
        name: "Mix",
        owner: "u",
        isPublic: true,
        collaborative: false,
        totalTracks: 3,
        spotifyUrl: "",
      },
    ]).includes("Mix"),
  );
  assert.ok(
    formatEnrichHuman(
      [
        {
          collector: "lrclib",
          scope: "tracks",
          selected: 1,
          requests: 1,
          hits: 1,
          cached: 0,
          transientErrors: 0,
          skipped: 0,
        },
      ],
      1,
    ).includes("Total requests: 1"),
  );
  assert.ok(
    formatInspectHuman(
      PlaylistDocumentSchema.parse({
        schemaVersion: 1,
        playlist: { id: "pl-h", name: "Human View", snapshotId: "snap-h" },
        items: [{ position: 0, trackId: "t1", name: "Song", artistNames: ["Band"] }],
      }),
    ).includes("Song"),
  );
  assert.ok(
    formatReorderDryRunHuman({
      playlistName: "Human View",
      playlistId: "pl-h",
      snapshotId: "snap-h",
      moveCount: 1,
      view: "final",
      moves: [{ step: 1, name: "Song", rangeLength: 1, from: 2, to: 1 }],
      finalOrder: [{ finalPosition: 0, originalPosition: 1, name: "Song", artists: ["Band"] }],
    }).includes("Song"),
  );
  assert.ok(
    formatReorderDryRunHuman({
      playlistName: "Human View",
      playlistId: "pl-h",
      snapshotId: "snap-h",
      moveCount: 1,
      view: "moves",
      moves: [{ step: 1, name: "Song", rangeLength: 1, from: 2, to: 1 }],
      finalOrder: [],
    }).includes("Move Song"),
  );
  assert.ok(
    formatReorderAppliedHuman({
      appliedMoves: 1,
      playlistId: "pl-h",
      previousSnapshotId: "s1",
      snapshotId: "s2",
      verified: true,
      backupPath: "/tmp/b.json",
    }).includes("Applied 1 moves"),
  );
  assert.ok(
    formatRemoveTracksDryRunHuman({
      playlistName: "Human View",
      playlistId: "pl-h",
      removeCount: 1,
      tracksToRemove: [{ position: 0, trackId: "t1", name: "Song", artists: ["Band"] }],
    }).includes("Song"),
  );
  assert.equal(shellQuote("a'b"), "'a'\\''b'");
  assert.equal(isReadOnlyTarget("top:6m"), true);
  assert.equal(
    normalizeTrackUri("https://open.spotify.com/track/10nyNJ6zNy2YVYLrcwLccB"),
    "spotify:track:10nyNJ6zNy2YVYLrcwLccB",
  );
  const token = computeConfirmToken("reorder", "pl-h", "snap-h", [0, 1]);
  assert.equal(token.length, 12);
  assert.doesNotThrow(() =>
    assertConfirmToken({ expected: token, provided: token, dryRunCommand: "dry" }),
  );
  assert.throws(
    () => assertConfirmToken({ expected: token, dryRunCommand: "dry" }),
    /Missing `--confirm/,
  );
  assert.throws(
    () => assertConfirmToken({ expected: token, provided: "wrong", dryRunCommand: "dry" }),
    /does not match/,
  );
});
