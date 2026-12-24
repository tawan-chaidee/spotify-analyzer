import type { GlobalMotif } from "../../schemas.ts";
import { MOTIF_STOPWORDS } from "../ref/stopwords.ts";

const WORD_SEGMENTER = new Intl.Segmenter("th", { granularity: "word" });
const CONTRACTION_SUFFIX_RE = /(?:'|’)(?:m|re|ve|ll|d|s)$|n(?:'|’)t$/i;

function normalizeToken(raw: string): string {
  let word = raw.trim().toLowerCase();
  if (!word) return "";
  if (CONTRACTION_SUFFIX_RE.test(word)) {
    word = word.replace(CONTRACTION_SUFFIX_RE, "");
  }
  word = word.replace(/^['’]+|['’]+$/g, "");
  return word;
}

export function tokenizeLyrics(plainLyrics: string): string[] {
  const cleaned = String(plainLyrics || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !/^(เพลง|ศิลปิน|คำร้อง|ทำนอง|เรียบเรียง)\s*:/i.test(line))
    .join(" ")
    .toLowerCase();

  const tokens: string[] = [];
  for (const part of WORD_SEGMENTER.segment(cleaned)) {
    if (!part.isWordLike) continue;
    const word = normalizeToken(part.segment);
    if (word.length < 3) continue;
    if (MOTIF_STOPWORDS.has(word)) continue;
    tokens.push(word);
  }
  return tokens;
}

export function computeGlobalMotifs(
  tracksWithLyrics: Array<{ trackId: string; primaryArtist: string; plainLyrics: string }>,
  limit = 40,
): GlobalMotif[] {
  const termStats = new Map<string, { tracks: Set<string>; artists: Set<string>; count: number }>();

  for (const track of tracksWithLyrics) {
    const tokens = tokenizeLyrics(track.plainLyrics);
    if (tokens.length === 0) continue;
    const seenInTrack = new Set<string>();
    for (const token of tokens) {
      let entry = termStats.get(token);
      if (!entry) {
        entry = { tracks: new Set(), artists: new Set(), count: 0 };
        termStats.set(token, entry);
      }
      entry.count += 1;
      if (!seenInTrack.has(token)) {
        seenInTrack.add(token);
        entry.tracks.add(track.trackId);
        if (track.primaryArtist) entry.artists.add(track.primaryArtist);
      }
    }
  }

  const totalDocs = tracksWithLyrics.filter((t) => t.plainLyrics.trim().length > 0).length;
  const minTrackCount = totalDocs >= 4 ? 2 : 1;

  const candidates: GlobalMotif[] = [];
  for (const [term, stat] of termStats.entries()) {
    const trackCount = stat.tracks.size;
    const artistCount = stat.artists.size;
    if (trackCount < minTrackCount) continue;
    const rawScore = (artistCount * 2 + trackCount) * Math.log(1 + stat.count);
    candidates.push({
      term,
      trackCount,
      artistCount,
      count: stat.count,
      score: Math.round(rawScore * 100) / 100,
    });
  }

  return candidates
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.artistCount - a.artistCount ||
        b.trackCount - a.trackCount ||
        a.term.localeCompare(b.term),
    )
    .slice(0, limit);
}

export function computePlaylistMotifs(
  tracksWithLyrics: Array<{ trackId: string; plainLyrics: string }>,
  limit = 10,
): Map<string, string[]> {
  const docs = tracksWithLyrics.map(({ trackId, plainLyrics }) => {
    const tokens = tokenizeLyrics(plainLyrics);
    const tf = new Map<string, number>();
    for (const token of tokens) {
      tf.set(token, (tf.get(token) || 0) + 1);
    }
    return { trackId, tf, total: tokens.length };
  });

  const nonEmpty = docs.filter((doc) => doc.total > 0);
  const df = new Map<string, number>();
  for (const doc of nonEmpty) {
    for (const term of doc.tf.keys()) {
      df.set(term, (df.get(term) || 0) + 1);
    }
  }

  const docCount = nonEmpty.length;
  const result = new Map<string, string[]>();

  for (const doc of docs) {
    if (doc.total === 0 || docCount === 0) {
      result.set(doc.trackId, []);
      continue;
    }
    const minCount = doc.total >= 20 ? 2 : 1;
    const scored = [...doc.tf.entries()]
      .filter(([, count]) => count >= minCount)
      .map(([term, count]) => ({
        term,
        score: (count / doc.total) * Math.log((docCount + 1) / ((df.get(term) || 1) + 1)),
      }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score || a.term.localeCompare(b.term))
      .slice(0, limit)
      .map((entry) => entry.term);
    result.set(doc.trackId, scored);
  }

  return result;
}
