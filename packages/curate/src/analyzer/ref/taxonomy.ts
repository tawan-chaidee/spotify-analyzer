export type PatternRule = readonly [RegExp, string];

export const SCENE_RULES: readonly PatternRule[] = [
  [/thai alternative rock/i, "thai-alt-rock"],
  [/thai rock/i, "thai-rock"],
  [/thai pop/i, "thai-pop"],
  [/pop punk/i, "pop-punk"],
  [/alternative rock|alt-rock/i, "alt-rock"],
  [/indie/i, "indie"],
  [/hip hop|rap/i, "hip-hop"],
  [/metal/i, "metal"],
  [/punk/i, "punk"],
  [/electronic|edm|dance/i, "electronic"],
  [/jazz/i, "jazz"],
  [/folk/i, "folk"],
  [/r&b|soul|funk/i, "rnb-soul"],
  [/soundtrack|ost/i, "soundtrack"],
  [/rock/i, "rock"],
  [/pop/i, "pop"],
];

export const LABEL_SCENE_HINTS: readonly PatternRule[] = [
  [/smallroom/i, "indie"],
  [/bakery music/i, "indie"],
  [/spicy\s*disc/i, "thai-pop"],
  [/believe records/i, "indie"],
  [/thaitanium/i, "hip-hop"],
  [/genie records/i, "thai-rock"],
  [/loveis/i, "thai-pop"],
  [/what the duck/i, "indie"],
];

export const SUBGENRE_RULES: readonly PatternRule[] = [
  [/\bindustrial\s+rock\b/i, "industrial-rock"],
  [/\bindustrial\s+metal\b/i, "industrial-metal"],
  [/\bnu\s+metal\b/i, "nu-metal"],
  [/\balternative\s+metal\b/i, "alt-metal"],
  [/\brap\s+(?:rock|metal)\b/i, "rap-metal"],
  [/\bgrunge\b/i, "grunge"],
  [/\bpost-grunge\b/i, "post-grunge"],
  [/\bpost-punk\b/i, "post-punk"],
  [/\bshoegaze\b/i, "shoegaze"],
  [/\bdream\s+pop\b/i, "dream-pop"],
  [/\bbedroom\s+pop\b/i, "bedroom-pop"],
  [/\bchamber\s+pop\b/i, "chamber-pop"],
  [/\bart\s+(?:pop|rock)\b/i, "art-rock"],
  [/\bglam\s+rock\b/i, "glam-rock"],
  [/\bpsychedelic\s+(?:rock|pop|folk)\b/i, "psychedelic"],
  [/\bindie\s+folk\b/i, "indie-folk"],
  [/\bindie\s+rock\b/i, "indie-rock"],
  [/\bindie\s+pop\b/i, "indie-pop"],
  [/\bjazz\s+pop\b|\btraditional\s+pop\b|\bvocal\s+jazz\b/i, "jazz-pop"],
  [/\btrip\s+hop\b/i, "trip-hop"],
  [/\bsynth-pop\b|\bsynthpop\b/i, "synth-pop"],
  [/\bnew\s+wave\b/i, "new-wave"],
  [/\bslowcore\b|\bsadcore\b/i, "slowcore"],
  [/\bemo\b/i, "emo"],
  [/\bmath\s+rock\b/i, "math-rock"],
  [/\bnoise\s+rock\b/i, "noise-rock"],
  [/\bfolk\s+rock\b/i, "folk-rock"],
  [/\bsinger-songwriters?\b/i, "singer-songwriter"],
];

export const NOISE_CATEGORY_RE =
  /articles|pages using|unclear|notability|stub|CS1|webarchive|short description|^use .*dates|commons category|biography with signature|awards?|winners|living people|births|deaths|alumni|people from/i;

export const CULTURAL_CATEGORY_RE =
  /\b(lgbtq?|lesbian|gay|bisexual|queer|transgender|non-binary|feminist|riot\s+grrrl|protest|anti-war|political|concept\s+albums?|gothic|avant-garde|experimental|psychedelic|counterculture|internet\s+memes?|viral|soundtracks?|songs?\s+about\s+|albums?\s+about\s+|mental\s+health|depression|alienation|suicide|cult\s+|lo-fi|diy\b)/i;

export type RawWikiCategory = string | { title?: string };

export function normalizeSceneTag(rawTag: string | undefined): string | null {
  const tag = String(rawTag || "").trim();
  if (!tag) return null;
  for (const [pattern, normalized] of SCENE_RULES) {
    if (pattern.test(tag)) return normalized;
  }
  return null;
}

export function inferTagFromLabel(label: string | undefined): string | null {
  const text = String(label || "").trim();
  if (!text) return null;
  for (const [pattern, tag] of LABEL_SCENE_HINTS) {
    if (pattern.test(text)) return tag;
  }
  return null;
}

export function labelFromCopyright(copyright: string | undefined): string {
  const text = String(copyright || "").trim();
  if (!text) return "";
  return text
    .replace(/^[℗©\s]+\d{4}\s*/u, "")
    .replace(/\s*,?\s*under exclusive license.*$/i, "")
    .trim();
}

export function normalizeCategoryNames(categories: RawWikiCategory[] = []): string[] {
  return categories
    .map((cat) => (typeof cat === "string" ? cat : cat?.title || ""))
    .map((cat) => cat.replace(/^Category:/, "").trim())
    .filter((cat) => cat && !NOISE_CATEGORY_RE.test(cat));
}

export function extractMusicTags(categories: RawWikiCategory[] = []): string[] {
  return normalizeCategoryNames(categories)
    .filter(
      (cat) =>
        /\b(rock|pop|punk|metal|hip hop|rap|folk|jazz|electronic|indie|alternative|dream|art pop|bedroom|musical groups?|singers?|musicians?|r&b|soul|funk|disco)\b/i.test(
          cat,
        ) ||
        /^from /i.test(cat) ||
        /^(?:Musical groups|Musicians|Singers|Guitarists) from /i.test(cat),
    )
    .map((cat) =>
      cat
        .replace(/^Musical groups established in \d+\s*$/i, "group")
        .replace(/^(?:Musical groups|Musicians|Singers|Guitarists) from /i, "from ")
        .replace(/^Thai rock music groups$/i, "Thai rock")
        .replace(/^Thai alternative rock groups$/i, "Thai alternative rock")
        .replace(/^Pop punk groups$/i, "pop punk"),
    )
    .filter((tag) => tag !== "group")
    .filter((tag, index, values) => values.indexOf(tag) === index);
}

export function extractSubgenres(categories: RawWikiCategory[] = [], text = ""): string[] {
  const haystack = [...normalizeCategoryNames(categories), text].join(" | ");
  const found: string[] = [];
  for (const [pattern, label] of SUBGENRE_RULES) {
    if (pattern.test(haystack)) found.push(label);
  }
  return [...new Set(found)];
}

export function extractCulturalTags(categories: RawWikiCategory[] = []): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const cat of normalizeCategoryNames(categories)) {
    if (!CULTURAL_CATEGORY_RE.test(cat)) continue;
    const cleaned = cat
      .replace(/\s+(musicians|singers|singer-songwriters|bands|groups|albums|songs)$/i, "")
      .replace(/^\d+(?:st|nd|rd|th)-century\s+/i, "")
      .replace(/^American |^British |^English |^Icelandic |^Japanese |^Thai /i, "")
      .trim();
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
    if (out.length >= 10) break;
  }
  return out;
}

export function extractOrigin(categories: RawWikiCategory[] = []): string {
  for (const cat of normalizeCategoryNames(categories)) {
    const match = cat.match(
      /^(?:Musical groups|Musicians|Singers|Guitarists|Bands|Rock music groups)\s+from\s+(.+)$/i,
    );
    if (match?.[1]) return match[1].trim();
  }
  return "";
}

export function cleanAlbumTitleForSearch(albumName: string): string {
  return String(albumName || "")
    .replace(
      /\s*\([^)]*(remaster|deluxe|bonus|anniversary|edition|expanded|version|explicit)[^)]*\)/gi,
      "",
    )
    .replace(
      /\s*\[[^\]]*(remaster|deluxe|bonus|anniversary|edition|expanded|version)[^\]]*\]/gi,
      "",
    )
    .replace(/\s+-\s+(EP|Single|Remaster(?:ed)?|Deluxe.*)$/i, "")
    .replace(/\s+EP$/i, "")
    .trim();
}
