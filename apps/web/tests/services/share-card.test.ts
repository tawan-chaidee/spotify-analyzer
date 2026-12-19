// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import type { RankingListModel } from "../../src/models/listening";
import {
  downloadTopCardPng,
  renderTopCardCanvas,
} from "../../src/services/share-card";

function makeRanking(): RankingListModel {
  return {
    type: "tracks",
    range: "medium_term",
    showTrend: true,
    rows: [
      {
        id: "trk-1",
        rank: 1,
        title: "Fragile (A Very Long Title That Should Truncate Cleanly On Canvas)",
        subtitle: "Laufey · Everything I Know About Love",
        imageUrl: "",
        spotifyUrl: "https://open.spotify.com/track/trk-1",
      },
      {
        id: "trk-2",
        rank: 2,
        title: "Paranoid Android",
        subtitle: "Radiohead · OK Computer",
        imageUrl: "",
        spotifyUrl: "https://open.spotify.com/track/trk-2",
      },
    ],
  };
}

function createFakeContext() {
  const fillTexts: string[] = [];
  const ctx = {
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    font: "",
    fillRect: vi.fn(),
    createRadialGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    arcTo: vi.fn(),
    closePath: vi.fn(),
    stroke: vi.fn(),
    fill: vi.fn(),
    save: vi.fn(),
    clip: vi.fn(),
    restore: vi.fn(),
    drawImage: vi.fn(),
    measureText: vi.fn((text: string) => ({ width: text.length * 16 })),
    fillText: vi.fn((text: string) => fillTexts.push(text)),
  };
  return { ctx, fillTexts };
}

describe("Top 5 PNG share card", () => {
  it("renders a 1080x1350 card with ranked tracks and downloads a PNG", async () => {
    const { ctx, fillTexts } = createFakeContext();
    const origCreate = document.createElement.bind(document);
    const clickSpy = vi.fn();
    const createObjectURL = vi.fn(() => "blob:top5");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", { ...URL, createObjectURL, revokeObjectURL });

    const createElementSpy = vi
      .spyOn(document, "createElement")
      .mockImplementation(((tag: string) => {
        if (tag === "canvas") {
          return {
            width: 0,
            height: 0,
            getContext: () => ctx,
            toBlob: (cb: (b: Blob | null) => void) =>
              cb(new Blob(["png"], { type: "image/png" })),
          } as unknown as HTMLCanvasElement;
        }
        if (tag === "a") {
          return {
            href: "",
            download: "",
            click: clickSpy,
          } as unknown as HTMLAnchorElement;
        }
        return origCreate(tag);
      }) as typeof document.createElement);

    try {
      const canvas = await renderTopCardCanvas(makeRanking());
      expect(canvas.width).toBe(1080);
      expect(canvas.height).toBe(1350);
      expect(fillTexts).toContain("SPOTIFY TOP EXPLORER");
      expect(fillTexts).toContain("01");
      expect(fillTexts).toContain("Paranoid Android");

      await downloadTopCardPng(makeRanking());
      expect(createObjectURL).toHaveBeenCalledTimes(1);
      expect(clickSpy).toHaveBeenCalledTimes(1);
    } finally {
      createElementSpy.mockRestore();
      vi.unstubAllGlobals();
    }
  });
});
