import {
  cleanAlbumTitleForSearch,
  extractCulturalTags,
  extractMusicTags,
  extractOrigin,
  extractSubgenres,
  type RawWikiCategory,
} from "../analyzer/ref/taxonomy.ts";
import { type CollectorPayload, defineCollector } from "../harness/collector.ts";
import { createApiClient, type FetchError, waterfallResult } from "../harness/http.ts";
import { err, ok, type Result } from "../harness/result.ts";
import type { AlbumSignals, ArtistSignals, Confidence } from "../schemas.ts";
import type { CacheScope } from "../storage/paths.ts";
import { type AlbumEntity, type ArtistEntity, MUSIC_USER_AGENT } from "./types.ts";

export { cleanAlbumTitleForSearch };

export interface WikipediaPage {
  title: string;
  description?: string;
  extract?: string;
  categories?: RawWikiCategory[];
  pageprops?: { wikibase_item?: string };
}

const MUSICAL_TEXT_RE =
  /\b(band|musician|singer|songwriter|rapper|composer|producer|music group|rock|pop|hip hop|indie|alternative|metal|jazz|electronic|วงดนตรี|นักร้อง|นักดนตรี)\b/i;

const ALBUM_TEXT_RE =
  /\b(studio album|debut album|extended play|\bEP\b|compilation album|live album|soundtrack album|record by|released on|recorded by)\b/i;

const NON_MUSICAL_TITLE_RE = /\((TV series|film|season|novel|book|video game|comics?|character)\)/i;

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
  const combinedText = `${page.description || ""} ${page.extract || ""}`;
  const subgenres = extractSubgenres(page.categories, combinedText);
  const culturalTags = extractCulturalTags(page.categories);
  const origin = extractOrigin(page.categories);
  const hasMusicalText = MUSICAL_TEXT_RE.test(combinedText);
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
      extract: firstSentences(page.extract, 360),
      tags,
      ...(subgenres.length > 0 ? { subgenres } : {}),
      ...(culturalTags.length > 0 ? { culturalTags } : {}),
      ...(origin ? { origin } : {}),
    },
  };
}

function scoreAlbumCandidate(albumTitle: string, artistName: string, page: WikipediaPage): number {
  const cleanTitle = albumTitle.toLowerCase();
  const titleLower = String(page.title || "").toLowerCase();
  const artistLower = artistName.toLowerCase();
  const text = `${page.description || ""} ${page.extract || ""}`;
  const textLower = text.toLowerCase();

  let score = 0;
  if (titleLower === cleanTitle) score += 4;
  else if (
    titleLower.startsWith(`${cleanTitle} (`) &&
    /\((album|ep|.*album|.*ep)\)/i.test(titleLower)
  ) {
    score += 7;
  } else if (titleLower.startsWith(`${cleanTitle} (`)) {
    score += 2;
  } else if (titleLower.includes(cleanTitle)) {
    score += 1;
  }

  if (artistLower && textLower.includes(artistLower)) score += 5;
  if (ALBUM_TEXT_RE.test(text)) score += 4;
  if (NON_MUSICAL_TITLE_RE.test(page.title || "")) score -= 8;
  if (/^list of /i.test(titleLower)) score -= 6;
  return score;
}

export function selectBestWikipediaAlbumPage(
  albumName: string,
  artistName: string,
  pages: WikipediaPage[],
): WikipediaPage | null {
  if (!Array.isArray(pages) || pages.length === 0) return null;
  const cleanTitle = cleanAlbumTitleForSearch(albumName) || albumName;
  return [...pages].sort(
    (left, right) =>
      scoreAlbumCandidate(cleanTitle, artistName, right) -
      scoreAlbumCandidate(cleanTitle, artistName, left),
  )[0];
}

export function normalizeWikipediaAlbumPage(
  albumName: string,
  artistName: string,
  page: WikipediaPage | null,
  lang = "en",
): CollectorPayload<AlbumSignals> | null {
  if (!page) return null;
  const cleanTitle = (cleanAlbumTitleForSearch(albumName) || albumName).toLowerCase();
  const titleLower = page.title.toLowerCase();
  const titleMatches =
    titleLower === cleanTitle ||
    titleLower.startsWith(`${cleanTitle} (`) ||
    cleanTitle.startsWith(`${titleLower} `);
  const combinedText = `${page.description || ""} ${page.extract || ""}`;
  const mentionsArtist =
    !artistName || combinedText.toLowerCase().includes(artistName.toLowerCase());
  const isAlbum = ALBUM_TEXT_RE.test(combinedText) || /\((?:.*album|ep)\)/i.test(page.title);
  const isNonMusical = NON_MUSICAL_TITLE_RE.test(page.title || "");

  const tags = extractMusicTags(page.categories);
  const subgenres = extractSubgenres(page.categories, combinedText);
  const culturalTags = extractCulturalTags(page.categories);
  const confidence: Confidence =
    titleMatches && mentionsArtist && isAlbum && !isNonMusical ? "medium-high" : "low";

  return {
    confidence,
    data: {
      lang,
      title: page.title,
      wikidataId: page.pageprops?.wikibase_item || "",
      description: firstSentences(page.description, 160),
      extract: firstSentences(page.extract, 360),
      ...(tags.length > 0 ? { tags } : {}),
      ...(subgenres.length > 0 ? { subgenres } : {}),
      ...(culturalTags.length > 0 ? { culturalTags } : {}),
    },
  };
}

async function queryWikipedia(
  lang: string,
  gsrsearch: string,
): Promise<Result<WikipediaPage[], FetchError>> {
  const api = createApiClient(`https://${lang}.wikipedia.org/w/api.php`, {
    envOverrideKey: "WIKIPEDIA_API_URL",
    userAgent: MUSIC_USER_AGENT,
  });
  const res = await api.get<{ query?: { pages?: Record<string, WikipediaPage> } }>("", {
    action: "query",
    generator: "search",
    gsrsearch,
    gsrlimit: 5,
    prop: "extracts|categories|description|pageprops",
    exintro: 1,
    explaintext: 1,
    cllimit: "max",
    format: "json",
  });
  if (!res.ok) return res;
  return ok(Object.values(res.value.query?.pages || {}));
}

const CULTURAL_SECTION_RE =
  /^(?:themes|legacy|cultural impact|in popular culture|artistry|musical style|lyrical themes?)$/i;

export function stripHtmlToText(html: string): string {
  return String(html || "")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<sup[\s\S]*?<\/sup>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\[\d+\]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

async function fetchCulturalContext(lang: string, pageTitle: string): Promise<string> {
  if (!pageTitle) return "";
  const api = createApiClient(`https://${lang}.wikipedia.org/w/api.php`, {
    envOverrideKey: "WIKIPEDIA_API_URL",
    userAgent: MUSIC_USER_AGENT,
  });
  const secRes = await api.get<{
    parse?: { sections?: Array<{ index?: string; line?: string }> };
  }>("", {
    action: "parse",
    page: pageTitle,
    prop: "sections",
    format: "json",
  });
  if (!secRes.ok) return "";
  const sections = secRes.value.parse?.sections || [];
  const target = sections.find((s) =>
    CULTURAL_SECTION_RE.test(stripHtmlToText(s.line || "").trim()),
  );
  if (!target?.index) return "";

  const bodyRes = await api.get<{ parse?: { text?: { "*"?: string } } }>("", {
    action: "parse",
    page: pageTitle,
    section: target.index,
    prop: "text",
    disabletoc: 1,
    format: "json",
  });
  if (!bodyRes.ok) return "";
  const plain = stripHtmlToText(bodyRes.value.parse?.text?.["*"] || "");
  return plain ? firstSentences(plain, 300) : "";
}

async function queryArtistLang(
  artistName: string,
  lang: string,
): Promise<Result<CollectorPayload<ArtistSignals>, FetchError>> {
  const query = lang === "en" ? `intitle:"${artistName}" music` : `intitle:"${artistName}"`;
  const pages = await queryWikipedia(lang, query);
  if (!pages.ok) return pages;
  const normalized = normalizeWikipediaPage(
    artistName,
    selectBestWikipediaPage(artistName, pages.value),
    lang,
  );
  if (!normalized) {
    return err({ kind: "not_found", message: `No Wikipedia page (${lang})` });
  }
  if (normalized.confidence === "medium-high" && normalized.data.title) {
    const context = await fetchCulturalContext(lang, normalized.data.title);
    if (context) normalized.data.culturalContext = context;
  }
  return ok(normalized);
}

async function queryAlbumLang(
  albumName: string,
  artistName: string,
  lang: string,
): Promise<Result<CollectorPayload<AlbumSignals>, FetchError>> {
  const cleanTitle = cleanAlbumTitleForSearch(albumName) || albumName;
  const query =
    lang === "en"
      ? `intitle:"${cleanTitle}" "${artistName}" album`
      : `intitle:"${cleanTitle}" "${artistName}"`;
  const pages = await queryWikipedia(lang, query);
  if (!pages.ok) return pages;
  const normalized = normalizeWikipediaAlbumPage(
    cleanTitle,
    artistName,
    selectBestWikipediaAlbumPage(cleanTitle, artistName, pages.value),
    lang,
  );
  if (!normalized) {
    return err({ kind: "not_found", message: `No Wikipedia album page (${lang})` });
  }
  if (normalized.confidence === "medium-high" && normalized.data.title) {
    const context = await fetchCulturalContext(lang, normalized.data.title);
    if (context) normalized.data.culturalContext = context;
  }
  return ok(normalized);
}

function getFallbackLang(): string {
  const raw = (process.env.SPOTIFY_CURATE_FALLBACK_LANG ?? "th").trim();
  return /^[a-z]{2,3}(-[a-z0-9]+)?$/i.test(raw) ? raw : "";
}

function shouldUseFallbackLang(text: string, fallbackLang: string): boolean {
  if (!fallbackLang || fallbackLang === "en") return false;
  if (process.env.SPOTIFY_CURATE_FORCE_FALLBACK_LANG === "1") return true;
  // Avoid redundant th.wikipedia.org round-trips for pure-ASCII Western artist/album names.
  return /[^\u0020-\u007e]/.test(text);
}

export const wikipediaArtistCollector = defineCollector<ArtistEntity, ArtistSignals, CacheScope>({
  id: "wikipedia",
  hostKey: "wikipedia",
  scope: "artists",
  provides: ["tags", "subgenres", "culturalTags", "origin", "description", "extract", "wikidataId"],
  rateLimitMs: 150,
  keyOf: (artist) => artist.id,
  labelOf: (artist) => artist.name,
  fetch(artist) {
    const fallbackLang = getFallbackLang();
    const strategies = [() => queryArtistLang(artist.name, "en")];
    if (shouldUseFallbackLang(artist.name, fallbackLang)) {
      strategies.push(() => queryArtistLang(artist.name, fallbackLang));
    }
    return waterfallResult(strategies, (res) => res.confidence === "medium-high");
  },
});

export const wikipediaAlbumCollector = defineCollector<AlbumEntity, AlbumSignals, CacheScope>({
  id: "wikipedia-album",
  hostKey: "wikipedia",
  scope: "albums",
  provides: ["tags", "subgenres", "culturalTags", "description", "extract", "wikidataId"],
  rateLimitMs: 150,
  keyOf: (album) => album.id,
  labelOf: (album) => album.name,
  fetch(album) {
    const fallbackLang = getFallbackLang();
    const strategies = [() => queryAlbumLang(album.name, album.artist, "en")];
    if (shouldUseFallbackLang(`${album.name} ${album.artist}`, fallbackLang)) {
      strategies.push(() => queryAlbumLang(album.name, album.artist, fallbackLang));
    }
    return waterfallResult(strategies, (res) => res.confidence === "medium-high");
  },
});
