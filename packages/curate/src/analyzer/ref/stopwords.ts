import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const stopword = require("stopword") as Record<string, readonly string[]>;

export const LYRIC_FILLER_WORDS: readonly string[] = [
  "oh",
  "ooh",
  "oooh",
  "ohh",
  "ooo",
  "ah",
  "aah",
  "yeah",
  "yea",
  "yep",
  "nope",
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
  "mhm",
  "mmm",
  "phew",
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
];

export const FILLER_WORDS = new Set(LYRIC_FILLER_WORDS);

export const LYRIC_COLLOQUIAL_FILLERS: readonly string[] = [
  "don",
  "cant",
  "wont",
  "gonna",
  "wanna",
  "gotta",
  "going",
  "cause",
  "cos",
  "cuz",
  "bout",
  "anyway",
  "anyways",
  // High-DF function words & generic verbs omitted by `stopword`'s 108-word English list
  "just",
  "when",
  "not",
  "will",
  "one",
  "back",
  "off",
  "every",
  "everything",
  "something",
  "little",
  "want",
  "know",
  "see",
  "tell",
  "told",
  "feel",
  "say",
  "look",
  "made",
  "let",
  "she",
  "need",
  "around",
  "why",
];

export const DEFAULT_STOPWORD_LANGS = [
  "eng",
  "tha",
  "jpn",
  "kor",
  "zho",
  "rus",
  "ara",
  "hin",
] as const;

export const ALL_STOPWORD_LISTS = {
  LYRIC_FILLER_WORDS,
  LYRIC_COLLOQUIAL_FILLERS,
} as const;

/**
 * English + non-Latin-script ISO-639-3 stopword lists from `stopword` (MIT, zero deps).
 * Non-Latin scripts (Thai, Japanese, Korean, Chinese, Russian, Arabic, Hindi) cannot collide
 * with English lyric words (unlike e.g. German "die"/"war" or French "pain").
 */
export const MOTIF_STOPWORDS = new Set<string>([
  ...LYRIC_FILLER_WORDS,
  ...LYRIC_COLLOQUIAL_FILLERS,
  ...DEFAULT_STOPWORD_LANGS.flatMap((lang) => stopword[lang] || []),
]);
