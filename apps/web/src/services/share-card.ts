import type { RankingListModel } from "../models/listening";
import { rangeLabel, rankingTitle } from "./content";
import { safeArtworkUrl } from "../utils/url";

const CARD_WIDTH = 1080;
const CARD_HEIGHT = 1350;

function truncateText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let end = text.length;
  while (end > 1 && ctx.measureText(`${text.slice(0, end)}…`).width > maxWidth) {
    end -= 1;
  }
  return `${text.slice(0, end)}…`;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function loadImage(url: string): Promise<HTMLImageElement | null> {
  const safe = safeArtworkUrl(url);
  if (!safe) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = safe;
  });
}

export async function renderTopCardCanvas(
  model: RankingListModel,
): Promise<HTMLCanvasElement> {
  const canvas = document.createElement("canvas");
  canvas.width = CARD_WIDTH;
  canvas.height = CARD_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas 2D context is unavailable in this browser.");
  }

  // Dark Spotify-inspired background + subtle emerald radial glow
  ctx.fillStyle = "#090b0a";
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

  const glow = ctx.createRadialGradient(220, 140, 40, 220, 140, 680);
  glow.addColorStop(0, "rgba(30, 215, 96, 0.22)");
  glow.addColorStop(1, "rgba(9, 11, 10, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

  // Border frame
  drawRoundedRect(ctx, 48, 48, CARD_WIDTH - 96, CARD_HEIGHT - 96, 28);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.12)";
  ctx.lineWidth = 2;
  ctx.stroke();

  // Header badge
  ctx.fillStyle = "#1ed760";
  ctx.font = "700 22px Inter, system-ui, sans-serif";
  ctx.fillText("SPOTIFY TOP EXPLORER", 96, 128);

  // Title & range
  ctx.fillStyle = "#ffffff";
  ctx.font = "800 64px Inter, system-ui, sans-serif";
  ctx.fillText(rankingTitle(model.type), 96, 206);

  ctx.fillStyle = "#b3b3b3";
  ctx.font = "500 28px Inter, system-ui, sans-serif";
  ctx.fillText(`Top 5 · ${rangeLabel(model.range)}`, 96, 256);

  const topFive = model.rows.slice(0, 5);
  const images = await Promise.all(
    topFive.map((row) => loadImage(row.imageUrl)),
  );

  let y = 320;
  const rowHeight = 166;
  for (let i = 0; i < topFive.length; i += 1) {
    const row = topFive[i];
    const img = images[i];

    // Row card
    drawRoundedRect(ctx, 96, y, CARD_WIDTH - 192, 142, 18);
    ctx.fillStyle = "rgba(255, 255, 255, 0.045)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Rank number
    ctx.fillStyle = i === 0 ? "#1ed760" : "#b3b3b3";
    ctx.font = "800 34px Inter, system-ui, sans-serif";
    ctx.fillText(String(row.rank).padStart(2, "0"), 126, y + 83);

    // Artwork
    const artX = 198;
    const artY = y + 21;
    const artSize = 100;
    ctx.save();
    drawRoundedRect(ctx, artX, artY, artSize, artSize, 12);
    ctx.clip();
    if (img) {
      ctx.drawImage(img, artX, artY, artSize, artSize);
    } else {
      ctx.fillStyle = "#181818";
      ctx.fillRect(artX, artY, artSize, artSize);
      ctx.fillStyle = "#1ed760";
      ctx.font = "700 32px Inter, system-ui, sans-serif";
      ctx.fillText(row.title.slice(0, 1).toUpperCase(), artX + 38, artY + 62);
    }
    ctx.restore();

    // Track/artist text
    const textX = 324;
    const maxTextWidth = CARD_WIDTH - 96 - textX - 28;
    ctx.fillStyle = "#ffffff";
    ctx.font = "700 32px Inter, system-ui, sans-serif";
    ctx.fillText(truncateText(ctx, row.title, maxTextWidth), textX, y + 66);

    ctx.fillStyle = "#b3b3b3";
    ctx.font = "400 24px Inter, system-ui, sans-serif";
    ctx.fillText(
      truncateText(ctx, row.subtitle, maxTextWidth),
      textX,
      y + 104,
    );

    y += rowHeight;
  }

  // Footer
  ctx.fillStyle = "rgba(255, 255, 255, 0.45)";
  ctx.font = "500 22px Inter, system-ui, sans-serif";
  ctx.fillText("spotify-analyzer.tawan-jhaidee.workers.dev", 96, CARD_HEIGHT - 92);

  return canvas;
}

export async function downloadTopCardPng(
  model: RankingListModel,
): Promise<void> {
  const canvas = await renderTopCardCanvas(model);
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/png"),
  );
  if (!blob) {
    throw new Error("Unable to generate PNG image.");
  }
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `spotify-top-5-${model.type}-${model.range}.png`;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}
