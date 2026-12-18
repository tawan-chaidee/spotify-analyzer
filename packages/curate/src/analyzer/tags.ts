const SCENE_RULES: ReadonlyArray<[RegExp, string]> = [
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

const LABEL_SCENE_HINTS: ReadonlyArray<[RegExp, string]> = [
  [/smallroom/i, "indie"],
  [/bakery music/i, "indie"],
  [/spicy\s*disc/i, "thai-pop"],
  [/believe records/i, "indie"],
  [/thaitanium/i, "hip-hop"],
  [/genie records/i, "thai-rock"],
  [/loveis/i, "thai-pop"],
  [/what the duck/i, "indie"],
];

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
