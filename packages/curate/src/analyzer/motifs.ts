import { FILLER_WORDS } from "./lyrics.ts";

const STOPWORDS = new Set([
  ...FILLER_WORDS,
  "บ้าง",
  "อะไร",
  "แม้ว่า",
  "เข้าไป",
  "ออกมา",
  "แต่ว่า",
  "เพราะว่า",
  "อย่าง",
  "อย่างไร",
  "ซึ่ง",
  "นั้น",
  "นี้",
  "โน้น",
  "นี่",
  "นั่น",
  "หรือ",
  "และ",
  "กับ",
  "จาก",
  "ถึง",
  "เพื่อ",
  "ด้วย",
  "โดย",
  "ของ",
  "ให้",
  "ได้",
  "เป็น",
  "อยู่",
  "คือ",
  "ว่า",
  "แล้ว",
  "ยัง",
  "เคย",
  "อาจ",
  "ต้อง",
  "คง",
  "the",
  "and",
  "that",
  "this",
  "with",
  "from",
  "for",
  "you",
  "your",
  "are",
  "was",
  "were",
  "have",
  "has",
  "not",
  "but",
  "just",
  "like",
  "don",
  "cant",
  "wont",
  "know",
  "say",
  "all",
  "out",
  "one",
  "his",
  "her",
  "him",
  "she",
  "they",
  "them",
  "their",
  "been",
  "into",
  "about",
  "what",
  "when",
  "where",
  "will",
  "would",
  "could",
  "should",
  "there",
  "here",
  "more",
  "some",
  "than",
  "then",
  "very",
  "well",
  "we'll",
  "i'm",
  "i've",
  "don't",
  "can't",
  "won't",
  "you're",
]);

const WORD_SEGMENTER = new Intl.Segmenter("th", { granularity: "word" });

function tokenizeLyrics(plainLyrics: string): string[] {
  const cleaned = String(plainLyrics || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !/^(เพลง|ศิลปิน|คำร้อง|ทำนอง|เรียบเรียง)\s*:/i.test(line))
    .join(" ")
    .toLowerCase();

  const tokens: string[] = [];
  for (const part of WORD_SEGMENTER.segment(cleaned)) {
    if (!part.isWordLike) continue;
    const word = part.segment.trim();
    if (word.length < 3) continue;
    if (STOPWORDS.has(word)) continue;
    tokens.push(word);
  }
  return tokens;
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
