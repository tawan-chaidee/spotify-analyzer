import { describe, expect, it } from "vitest";
import {
  createSearchIndex,
  normalizeSearchText,
  parseReleaseYear,
} from "../../src/services/search";

interface SampleItem {
  id: string;
  title: string;
  artist: string;
  album: string;
  year: number | null;
}

const ITEMS: SampleItem[] = [
  { id: "1", title: "No Surprises", artist: "Radiohead", album: "OK Computer", year: 1997 },
  { id: "2", title: "Fade Into You", artist: "Mazzy Star", album: "So Tonight That I Might See", year: 1993 },
  { id: "3", title: "Ruthless", artist: "The Marías", album: "Superclean, Vol. II", year: 2018 },
  { id: "4", title: "Your Best American Girl", artist: "Mitski", album: "Puberty 2", year: 2016 },
  { id: "5", title: "From The Start", artist: "Laufey", album: "Bewitched", year: 2023 },
];

describe("search", () => {
  it("normalizes diacritics and punctuation", () => {
    expect(normalizeSearchText("The Marías — Superclean!")).toBe(
      "the marias superclean",
    );
    expect(normalizeSearchText("Björk")).toBe("bjork");
  });

  it("parses valid release years", () => {
    expect(parseReleaseYear("1997-05-21")).toBe(1997);
    expect(parseReleaseYear("2023")).toBe(2023);
    expect(parseReleaseYear("")).toBeNull();
    expect(parseReleaseYear("invalid")).toBeNull();
  });

  it("builds an inverted year index and filters by exact year, decade, and range", () => {
    const index = createSearchIndex(ITEMS, (item) => ({
      fields: [item.title, item.artist, item.album],
      year: item.year,
    }));

    expect(index.yearIndex.get(1997)?.map((i) => i.id)).toEqual(["1"]);
    expect(index.search("1997").map((i) => i.id)).toEqual(["1"]);
    expect(index.search("90s").map((i) => i.id)).toEqual(["1", "2"]);
    expect(index.search("1990s").map((i) => i.id)).toEqual(["1", "2"]);
    expect(index.search("2015-2020").map((i) => i.id)).toEqual(["3", "4"]);
    expect(index.search("2020..2025").map((i) => i.id)).toEqual(["5"]);
  });

  it("supports multi-token AND queries and diacritic-insensitive matching", () => {
    const index = createSearchIndex(ITEMS, (item) => ({
      fields: [item.title, item.artist, item.album],
      year: item.year,
    }));

    expect(index.search("marias").map((i) => i.id)).toEqual(["3"]);
    expect(index.search("mitski 2016").map((i) => i.id)).toEqual(["4"]);
    expect(index.search("90s mazzy").map((i) => i.id)).toEqual(["2"]);
    expect(index.search("mitski 1997")).toEqual([]);
  });

  it("falls back to edit-distance-1 typo tolerance on tokens >= 4 chars", () => {
    const index = createSearchIndex(ITEMS, (item) => ({
      fields: [item.title, item.artist, item.album],
      year: item.year,
    }));

    expect(index.search("radiohaed").map((i) => i.id)).toEqual(["1"]);
    expect(index.search("mitsky").map((i) => i.id)).toEqual(["4"]);
    expect(index.search("xyz")).toEqual([]);
  });
});
