import type { AnalyzedTrack, OrderAnalysis } from "../../schemas.ts";
import { cleanAlbumTitleForSearch } from "../ref/taxonomy.ts";

export function analyzePlaylistOrder(items: AnalyzedTrack[]): OrderAnalysis {
  const n = items.length;
  if (n <= 1) {
    return {
      sameArtistTransitions: 0,
      clumpingRatio: 0,
      artistBlocks: [],
      intensityJumps: [],
      bpmJumps: [],
      albumOrderStreaks: [],
    };
  }

  let sameArtistTransitions = 0;
  const artistBlocks: OrderAnalysis["artistBlocks"] = [];
  const intensityJumps: OrderAnalysis["intensityJumps"] = [];
  const bpmJumps: OrderAnalysis["bpmJumps"] = [];
  const albumOrderStreaks: OrderAnalysis["albumOrderStreaks"] = [];

  let blockStart = 0;
  let blockArtist = items[0].artists[0] || "";

  let albumStreakStart = 0;
  let albumStreakKey = items[0].album?.name
    ? `${items[0].artists[0] || ""}::${cleanAlbumTitleForSearch(items[0].album.name).toLowerCase()}`
    : "";
  let albumStreakName = items[0].album?.name || "";
  let albumStreakPrevTrackNum = items[0].album?.trackNumber ?? null;

  for (let i = 1; i < n; i += 1) {
    const prev = items[i - 1];
    const curr = items[i];
    const prevArtist = prev.artists[0] || "";
    const currArtist = curr.artists[0] || "";

    if (currArtist && currArtist === prevArtist) {
      sameArtistTransitions += 1;
    } else {
      if (blockArtist && i - blockStart >= 2) {
        artistBlocks.push({
          artist: blockArtist,
          startPosition: items[blockStart].position,
          endPosition: prev.position,
          length: i - blockStart,
        });
      }
      blockStart = i;
      blockArtist = currArtist;
    }

    const prevInt = prev.audio?.intensity;
    const currInt = curr.audio?.intensity;
    if ((prevInt === "loud" && currInt === "soft") || (prevInt === "soft" && currInt === "loud")) {
      intensityJumps.push({
        fromPosition: prev.position,
        toPosition: curr.position,
        fromTrack: prev.name,
        toTrack: curr.name,
        from: prevInt,
        to: currInt,
      });
    }

    const prevBpm = prev.audio?.bpm;
    const currBpm = curr.audio?.bpm;
    if (typeof prevBpm === "number" && typeof currBpm === "number") {
      const delta = Math.round((currBpm - prevBpm) * 10) / 10;
      if (Math.abs(delta) >= 40) {
        bpmJumps.push({
          fromPosition: prev.position,
          toPosition: curr.position,
          fromTrack: prev.name,
          toTrack: curr.name,
          fromBpm: prevBpm,
          toBpm: currBpm,
          delta,
        });
      }
    }

    const currAlbumKey = curr.album?.name
      ? `${currArtist}::${cleanAlbumTitleForSearch(curr.album.name).toLowerCase()}`
      : "";
    const currTrackNum = curr.album?.trackNumber ?? null;
    const continuesAlbumStreak =
      Boolean(albumStreakKey) &&
      currAlbumKey === albumStreakKey &&
      albumStreakPrevTrackNum !== null &&
      currTrackNum !== null &&
      currTrackNum > albumStreakPrevTrackNum;

    if (continuesAlbumStreak) {
      albumStreakPrevTrackNum = currTrackNum;
    } else {
      if (albumStreakKey && i - albumStreakStart >= 2) {
        albumOrderStreaks.push({
          album: albumStreakName,
          artist: prevArtist,
          startPosition: items[albumStreakStart].position,
          endPosition: prev.position,
          length: i - albumStreakStart,
        });
      }
      albumStreakStart = i;
      albumStreakKey = currAlbumKey;
      albumStreakName = curr.album?.name || "";
      albumStreakPrevTrackNum = currTrackNum;
    }
  }

  if (blockArtist && n - blockStart >= 2) {
    artistBlocks.push({
      artist: blockArtist,
      startPosition: items[blockStart].position,
      endPosition: items[n - 1].position,
      length: n - blockStart,
    });
  }

  if (albumStreakKey && n - albumStreakStart >= 2) {
    albumOrderStreaks.push({
      album: albumStreakName,
      artist: items[n - 1].artists[0] || "",
      startPosition: items[albumStreakStart].position,
      endPosition: items[n - 1].position,
      length: n - albumStreakStart,
    });
  }

  return {
    sameArtistTransitions,
    clumpingRatio: Math.round((sameArtistTransitions / (n - 1)) * 1000) / 1000,
    artistBlocks,
    intensityJumps,
    bpmJumps,
    albumOrderStreaks,
  };
}
