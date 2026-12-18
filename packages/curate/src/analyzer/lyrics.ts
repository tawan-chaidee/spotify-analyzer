import type { LyricArc } from "../schemas.ts";

export const FILLER_WORDS = new Set([
  "oh",
  "ooh",
  "oooh",
  "ah",
  "aah",
  "yeah",
  "yea",
  "na",
  "la",
  "da",
  "ha",
  "hey",
  "ho",
  "hoo",
  "woah",
  "whoa",
  "uh",
  "hmm",
  "mmm",
  "ฮู",
  "โอ้",
  "โว้",
  "โว๊ะ",
  "เย้",
  "อา",
  "ปับปา",
  "ดีดับ",
  "ปับปับปา",
  "จัด",
  "จา",
  "ดี",
  "ดา",
]);

function isFillerLine(line: string, artistLower: string): boolean {
  if (/^(เพลง|ศิลปิน|คำร้อง|ทำนอง|เรียบเรียง)\s*:/i.test(line)) return true;
  if (/^\([^)]+\)$/.test(line)) return true;
  if (/(?:[ก-๙a-z]+-){3,}/i.test(line)) return true;
  const lower = line.toLowerCase().trim();
  if (artistLower && lower === artistLower) return true;
  const words = lower
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return true;
  if (words.every((word) => FILLER_WORDS.has(word))) return true;
  const unique = new Set(words);
  if (words.length >= 4 && unique.size / words.length <= 0.35) return true;
  return false;
}

function findChorusPair(lines: string[]): string | null {
  if (lines.length < 6) return null;
  const counts = new Map<string, number>();
  for (let i = 0; i < lines.length - 1; i += 1) {
    const pair = `${lines[i]} / ${lines[i + 1]}`;
    counts.set(pair, (counts.get(pair) || 0) + 1);
  }
  let best: string | null = null;
  let bestCount = 1;
  for (const [pair, count] of counts.entries()) {
    if (count > bestCount) {
      bestCount = count;
      best = pair;
    }
  }
  return best;
}

export function extractLyricArc(plainLyrics: string | undefined, artistName = ""): LyricArc | null {
  const artistLower = String(artistName || "")
    .toLowerCase()
    .trim();
  const rawLines = String(plainLyrics || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .filter((line) => !isFillerLine(line, artistLower));

  const lines: string[] = [];
  for (const line of rawLines) {
    if (lines[lines.length - 1] !== line) {
      lines.push(line);
    }
  }

  if (lines.length === 0) return null;
  if (lines.length <= 6) {
    return {
      opening: lines.slice(0, 2).join(" / "),
      chorus: null,
      closing: lines.length > 2 ? lines.slice(-2).join(" / ") : null,
    };
  }
  const mid = Math.floor(lines.length / 2);
  const chorus = findChorusPair(lines) || lines.slice(mid - 1, mid + 1).join(" / ");
  return {
    opening: lines.slice(0, 2).join(" / "),
    chorus,
    closing: lines.slice(-2).join(" / "),
  };
}
