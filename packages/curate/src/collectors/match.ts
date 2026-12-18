export function cleanTrackTitle(title: string): string {
  return String(title || "")
    .replace(/\s*\([^)]*\)\s*/g, " ")
    .replace(/\s*\[[^\]]*\]\s*/g, " ")
    .replace(/\s*-\s*(Remaster(ed)?|Live|Acoustic|Version|เพลงประกอบ.*|OST.*)$/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function textMatches(left: string | undefined, right: string | undefined): boolean {
  const a = String(left || "")
    .toLowerCase()
    .trim();
  const b = String(right || "")
    .toLowerCase()
    .trim();
  if (!a || !b) return false;
  return a.includes(b) || b.includes(a);
}

export function matchesArtistAndTitle(
  candidate: { artist?: string; title?: string },
  target: { artist?: string; title?: string },
): boolean {
  return (
    (!target.artist || textMatches(candidate.artist, target.artist)) &&
    textMatches(candidate.title, target.title)
  );
}

export function positiveNumber(value: unknown): number | null {
  const num = Number(value);
  return Number.isFinite(num) && num > 0 ? num : null;
}

export function finiteNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}
