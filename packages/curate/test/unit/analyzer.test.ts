import assert from "node:assert/strict";
import test from "node:test";
import { compilePlaylistAnalysis } from "../../src/analyzer/compile.ts";
import { extractLyricArc } from "../../src/analyzer/lyrics.ts";
import { computePlaylistMotifs } from "../../src/analyzer/motifs.ts";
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
