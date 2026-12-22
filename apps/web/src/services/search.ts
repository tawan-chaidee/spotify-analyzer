export interface SearchDocument {
  fields: readonly string[];
  year?: number | null;
}

export interface SearchIndex<T> {
  readonly items: readonly T[];
  readonly yearIndex: ReadonlyMap<number, readonly T[]>;
  search(query: string): T[];
}

interface IndexedEntry<T> {
  item: T;
  haystack: string;
  words: string[];
  year: number | null;
}

type YearMatcher = {
  kind: "year";
  min: number;
  max: number;
};

type TextMatcher = {
  kind: "text";
  token: string;
};

type QueryToken = YearMatcher | TextMatcher;

const EXACT_YEAR_RE = /^(19\d{2}|20\d{2})$/;
const YEAR_RANGE_RE = /^(19\d{2}|20\d{2})(?:-|\.\.)(19\d{2}|20\d{2})$/;
const FOUR_DIGIT_DECADE_RE = /^(19\d|20\d)0s$/i;
const TWO_DIGIT_DECADE_RE = /^(\d)0s$/i;

export function normalizeSearchText(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9\p{L}\p{N}]+/gu, " ")
    .trim();
}

export function parseReleaseYear(releaseDate?: string | null): number | null {
  if (!releaseDate) return null;
  const match = releaseDate.match(/^(\d{4})/);
  if (!match) return null;
  const year = Number(match[1]);
  return year >= 1900 && year <= 2100 ? year : null;
}

function parseQueryToken(raw: string): QueryToken | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const exact = trimmed.match(EXACT_YEAR_RE);
  if (exact) {
    const year = Number(exact[1]);
    return { kind: "year", min: year, max: year };
  }

  const range = trimmed.match(YEAR_RANGE_RE);
  if (range) {
    const a = Number(range[1]);
    const b = Number(range[2]);
    return { kind: "year", min: Math.min(a, b), max: Math.max(a, b) };
  }

  const fourDecade = trimmed.match(FOUR_DIGIT_DECADE_RE);
  if (fourDecade) {
    const start = Number(`${fourDecade[1]}0`);
    return { kind: "year", min: start, max: start + 9 };
  }

  const twoDecade = trimmed.match(TWO_DIGIT_DECADE_RE);
  if (twoDecade) {
    const d = Number(twoDecade[1]);
    const start = d >= 3 ? 1900 + d * 10 : 2000 + d * 10;
    return { kind: "year", min: start, max: start + 9 };
  }

  const normalized = normalizeSearchText(trimmed);
  if (!normalized) return null;
  return { kind: "text", token: normalized };
}

function isWithinEditDistanceOne(a: string, b: string): boolean {
  const lenA = a.length;
  const lenB = b.length;
  if (Math.abs(lenA - lenB) > 1) return false;
  if (a === b) return true;

  let i = 0;
  let j = 0;
  let edits = 0;

  while (i < lenA && j < lenB) {
    if (a[i] === b[j]) {
      i += 1;
      j += 1;
      continue;
    }
    edits += 1;
    if (edits > 1) return false;
    if (
      lenA === lenB &&
      i + 1 < lenA &&
      a[i] === b[j + 1] &&
      a[i + 1] === b[j]
    ) {
      i += 2;
      j += 2;
    } else if (lenA > lenB) {
      i += 1;
    } else if (lenB > lenA) {
      j += 1;
    } else {
      i += 1;
      j += 1;
    }
  }

  if (i < lenA || j < lenB) edits += 1;
  return edits <= 1;
}

function matchesTextToken(
  entry: IndexedEntry<unknown>,
  token: string,
  allowTypo: boolean,
): boolean {
  if (entry.haystack.includes(token)) return true;
  if (!allowTypo || token.length < 4) return false;
  return entry.words.some((word) => isWithinEditDistanceOne(word, token));
}

function matchesYearToken(
  entry: IndexedEntry<unknown>,
  matcher: YearMatcher,
): boolean {
  if (entry.year !== null) {
    return entry.year >= matcher.min && entry.year <= matcher.max;
  }
  if (matcher.min === matcher.max) {
    return entry.haystack.includes(String(matcher.min));
  }
  return false;
}

export function createSearchIndex<T>(
  items: readonly T[],
  extract: (item: T) => SearchDocument,
): SearchIndex<T> {
  const entries: IndexedEntry<T>[] = [];
  const yearMap = new Map<number, T[]>();

  for (const item of items) {
    const doc = extract(item);
    const year = doc.year ?? null;
    const rawParts = year ? [...doc.fields, String(year)] : [...doc.fields];
    const haystack = normalizeSearchText(rawParts.filter(Boolean).join(" "));
    const words = haystack ? haystack.split(" ") : [];

    entries.push({ item, haystack, words, year });
    if (year !== null) {
      const bucket = yearMap.get(year);
      if (bucket) {
        bucket.push(item);
      } else {
        yearMap.set(year, [item]);
      }
    }
  }

  function runMatch(tokens: QueryToken[], allowTypo: boolean): T[] {
    const results: T[] = [];
    for (const entry of entries) {
      let ok = true;
      for (const token of tokens) {
        if (token.kind === "year") {
          if (!matchesYearToken(entry, token)) {
            ok = false;
            break;
          }
        } else if (!matchesTextToken(entry, token.token, allowTypo)) {
          ok = false;
          break;
        }
      }
      if (ok) results.push(entry.item);
    }
    return results;
  }

  return {
    items,
    yearIndex: yearMap,
    search(query: string): T[] {
      const trimmed = query.trim();
      if (!trimmed) return [...items];

      const tokens = trimmed
        .split(/\s+/)
        .map(parseQueryToken)
        .filter((token): token is QueryToken => token !== null);

      if (tokens.length === 0) return [...items];

      if (tokens.length === 1 && tokens[0].kind === "year") {
        const { min, max } = tokens[0];
        if (min === max && yearMap.has(min)) {
          const exactMatches = runMatch(tokens, false);
          return exactMatches;
        }
      }

      const strict = runMatch(tokens, false);
      if (strict.length > 0) return strict;

      const hasLongTextToken = tokens.some(
        (token) => token.kind === "text" && token.token.length >= 4,
      );
      if (!hasLongTextToken) return [];

      return runMatch(tokens, true);
    },
  };
}
