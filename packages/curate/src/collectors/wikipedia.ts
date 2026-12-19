import { type CollectorPayload, defineCollector } from "../harness/collector.ts";
import { createApiClient, type FetchError, waterfallResult } from "../harness/http.ts";
import { err, ok, type Result } from "../harness/result.ts";
import type { ArtistSignals, Confidence } from "../schemas.ts";
import type { CacheScope } from "../storage/paths.ts";
import { type ArtistEntity, MUSIC_USER_AGENT } from "./types.ts";

export interface WikipediaPage {
  title: string;
  description?: string;
  extract?: string;
  categories?: Array<string | { title?: string }>;
  pageprops?: { wikibase_item?: string };
}

function firstSentences(value: string | undefined, maxCharacters = 300): string {
  const text = String(value || "")
    .trim()
    .replace(/\s+/g, " ");
  if (text.length <= maxCharacters) return text;
  const sentences = text.match(/[^.!?]+[.!?]+/g) || [text];
  let result = "";
  for (const sentence of sentences) {
    if ((result + sentence).length > maxCharacters) break;
    result += sentence;
  }
  if (result) return result.trim();
  const slice = text.slice(0, maxCharacters);
  return `${slice.slice(0, slice.lastIndexOf(" "))}…`;
}

function extractMusicTags(categories: WikipediaPage["categories"] = []): string[] {
  return categories
    .map((cat) => (typeof cat === "string" ? cat : cat?.title || ""))
    .map((cat) => cat.replace(/^Category:/, ""))
    .filter(
      (cat) =>
        /\b(rock|pop|punk|metal|hip hop|rap|folk|jazz|electronic|indie|alternative|dream|art pop|bedroom|musical groups?|singers?|musicians?|r&b|soul|funk|disco)\b/i.test(
          cat,
        ) ||
        /^from /i.test(cat) ||
        /^(?:Musical groups|Musicians|Singers|Guitarists) from /i.test(cat),
    )
    .filter(
      (cat) =>
        !/articles|pages using|unclear|notability|stub|CS1|webarchive|short description|^use .*dates|commons category|biography with signature|awards?|winners/i.test(
          cat,
        ),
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

const MUSICAL_TEXT_RE =
  /\b(band|musician|singer|songwriter|rapper|composer|producer|music group|rock|pop|hip hop|indie|alternative|metal|jazz|electronic|วงดนตรี|นักร้อง|นักดนตรี)\b/i;

const NON_MUSICAL_TITLE_RE = /\((TV series|film|season|novel|book|video game|comics?|character)\)/i;

function scoreCandidate(artistName: string, page: WikipediaPage): number {
  const nameLower = artistName.toLowerCase();
  const titleLower = String(page.title || "").toLowerCase();
  const tags = extractMusicTags(page.categories);
  const text = `${page.description || ""} ${page.extract || ""}`;

  let score = 0;
  if (titleLower === nameLower) score += 4;
  else if (
    titleLower.startsWith(`${nameLower} (`) &&
    /\((band|musician|singer|group|rapper|duo|thai band)\)/i.test(titleLower)
  ) {
    score += 6;
  } else if (titleLower.startsWith(`${nameLower} (`)) {
    score += 2;
  }

  score += Math.min(tags.length, 4) * 2;
  if (MUSICAL_TEXT_RE.test(text)) score += 3;
  if (NON_MUSICAL_TITLE_RE.test(page.title || "")) score -= 6;
  if (/^list of /i.test(titleLower)) score -= 5;
  return score;
}

export function selectBestWikipediaPage(
  artistName: string,
  pages: WikipediaPage[],
): WikipediaPage | null {
  if (!Array.isArray(pages) || pages.length === 0) return null;
  return [...pages].sort(
    (left, right) => scoreCandidate(artistName, right) - scoreCandidate(artistName, left),
  )[0];
}

export function normalizeWikipediaPage(
  artistName: string,
  page: WikipediaPage | null,
  lang = "en",
): CollectorPayload<ArtistSignals> | null {
  if (!page) return null;
  const titleMatches =
    page.title.toLowerCase() === artistName.toLowerCase() ||
    page.title.toLowerCase().startsWith(`${artistName.toLowerCase()} (`);
  const tags = extractMusicTags(page.categories);
  const hasMusicalText = MUSICAL_TEXT_RE.test(`${page.description || ""} ${page.extract || ""}`);
  const isNonMusical = NON_MUSICAL_TITLE_RE.test(page.title || "");
  const confidence: Confidence =
    titleMatches && !isNonMusical
      ? tags.length > 0 || (lang !== "en" && hasMusicalText)
        ? "medium-high"
        : "low"
      : "low";

  return {
    confidence,
    data: {
      lang,
      title: page.title,
      wikidataId: page.pageprops?.wikibase_item || "",
      description: firstSentences(page.description, 160),
      extract: firstSentences(page.extract, 300),
      tags,
    },
  };
}

async function queryLang(
  artistName: string,
  lang: string,
): Promise<Result<CollectorPayload<ArtistSignals>, FetchError>> {
  const api = createApiClient(`https://${lang}.wikipedia.org/w/api.php`, {
    envOverrideKey: "WIKIPEDIA_API_URL",
    userAgent: MUSIC_USER_AGENT,
  });
  const query = lang === "en" ? `intitle:"${artistName}" music` : `intitle:"${artistName}"`;
  const res = await api.get<{ query?: { pages?: Record<string, WikipediaPage> } }>("", {
    action: "query",
    generator: "search",
    gsrsearch: query,
    gsrlimit: 5,
    prop: "extracts|categories|description|pageprops",
    exintro: 1,
    explaintext: 1,
    cllimit: "max",
    format: "json",
  });
  if (!res.ok) return res;
  const pages = Object.values(res.value.query?.pages || {});
  const best = selectBestWikipediaPage(artistName, pages);
  const normalized = normalizeWikipediaPage(artistName, best, lang);
  return normalized
    ? ok(normalized)
    : err({ kind: "not_found", message: `No Wikipedia page (${lang})` });
}

export const wikipediaArtistCollector = defineCollector<ArtistEntity, ArtistSignals, CacheScope>({
  id: "wikipedia",
  hostKey: "wikipedia",
  scope: "artists",
  provides: ["tags", "description", "extract", "wikidataId"],
  rateLimitMs: 150,
  keyOf: (artist) => artist.id,
  fetch(artist) {
    const rawFallback = (process.env.SPOTIFY_CURATE_FALLBACK_LANG ?? "th").trim();
    const fallbackLang = /^[a-z]{2,3}(-[a-z0-9]+)?$/i.test(rawFallback) ? rawFallback : "";
    const strategies = [() => queryLang(artist.name, "en")];
    if (fallbackLang && fallbackLang !== "en") {
      strategies.push(() => queryLang(artist.name, fallbackLang));
    }
    return waterfallResult(strategies, (res) => res.confidence === "medium-high");
  },
});
