import assert from "node:assert/strict";
import test from "node:test";
import { compilePlaylistAnalysis } from "../../src/analyzer/compile.ts";
import { extractLyricArc } from "../../src/analyzer/gold/lyrics.ts";
import { computeGlobalMotifs, computePlaylistMotifs } from "../../src/analyzer/gold/motifs.ts";
import { ALL_STOPWORD_LISTS, MOTIF_STOPWORDS } from "../../src/analyzer/ref/stopwords.ts";
import {
  extractSubgenres,
  LABEL_SCENE_HINTS,
  SCENE_RULES,
  SUBGENRE_RULES,
} from "../../src/analyzer/ref/taxonomy.ts";
import { createProgressReporter } from "../../src/app/progress.ts";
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
});
