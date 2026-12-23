import type { CompactSnapshot } from "../src/models/share";
import { expandListeningData } from "../src/services/sharing/snapshot";

export const MAX_SHARE_BODY_BYTES = 128 * 1024;
export const SHARE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const SHARE_ID_RE = /^[A-Za-z0-9_-]{8,16}$/;

const SPOTIFY_IMAGE_HOSTS = new Set(["i.scdn.co", "mosaic.scdn.co"]);

export interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  run(): Promise<{ success: boolean }>;
}

export interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatementLike;
}

export class ShareHttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ShareHttpError";
    this.status = status;
  }
}

export function isValidShareId(id: string): boolean {
  return SHARE_ID_RE.test(id);
}

export function isAllowedShareArtworkUrl(value: string): boolean {
  if (!value) return true;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") return false;
    return (
      SPOTIFY_IMAGE_HOSTS.has(url.hostname) ||
      url.hostname.endsWith(".spotifycdn.com")
    );
  } catch {
    return false;
  }
}

export async function deriveShareId(snapshot: CompactSnapshot): Promise<string> {
  const canonical = JSON.stringify({
    version: snapshot.version,
    data: snapshot.data,
  });
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(canonical),
  );
  const bytes = new Uint8Array(digest, 0, 9);
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary)
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

export async function readBoundedText(
  request: Request,
  maxBytes = MAX_SHARE_BODY_BYTES,
): Promise<string> {
  const contentLength = request.headers.get("content-length");
  if (contentLength !== null) {
    const declared = Number(contentLength);
    if (Number.isFinite(declared) && declared > maxBytes) {
      throw new ShareHttpError(413, "Share payload is too large.");
    }
  }

  if (!request.body) {
    return "";
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    totalBytes += value.byteLength;
    if (totalBytes > maxBytes) {
      await reader.cancel();
      throw new ShareHttpError(413, "Share payload is too large.");
    }
    chunks.push(value);
  }

  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return new TextDecoder().decode(combined);
}

export function validateShareSnapshot(raw: unknown): CompactSnapshot {
  let expanded: ReturnType<typeof expandListeningData>;
  try {
    expanded = expandListeningData(raw);
  } catch {
    throw new ShareHttpError(400, "Invalid share snapshot format.");
  }

  for (const tracks of Object.values(expanded.tracks)) {
    for (const track of tracks) {
      if (!isAllowedShareArtworkUrl(track.album.imageUrl)) {
        throw new ShareHttpError(400, "Invalid artwork URL in share snapshot.");
      }
    }
  }

  for (const artists of Object.values(expanded.artists)) {
    for (const artist of artists) {
      if (!isAllowedShareArtworkUrl(artist.imageUrl)) {
        throw new ShareHttpError(400, "Invalid artwork URL in share snapshot.");
      }
    }
  }

  return raw as CompactSnapshot;
}

export async function createShareRecord(
  db: D1DatabaseLike,
  snapshot: CompactSnapshot,
  now = Date.now(),
): Promise<{ id: string; expiresAt: number }> {
  const id = await deriveShareId(snapshot);
  const expiresAt = now + SHARE_TTL_MS;
  const serialized = JSON.stringify(snapshot);

  await db
    .prepare(
      "INSERT INTO shares (id, payload, created_at, expires_at) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET expires_at = excluded.expires_at",
    )
    .bind(id, serialized, now, expiresAt)
    .run();

  return { id, expiresAt };
}

export async function getShareRecord(
  db: D1DatabaseLike,
  id: string,
  now = Date.now(),
): Promise<{ payload: string; expiresAt: number } | null> {
  if (!isValidShareId(id)) {
    throw new ShareHttpError(400, "Invalid share link identifier.");
  }

  const row = await db
    .prepare(
      "SELECT payload, expires_at FROM shares WHERE id = ? AND expires_at > ?",
    )
    .bind(id, now)
    .first<{ payload: string; expires_at: number }>();

  if (!row || typeof row.payload !== "string") {
    return null;
  }

  return {
    payload: row.payload,
    expiresAt: Number(row.expires_at),
  };
}

export async function pruneExpiredShares(
  db: D1DatabaseLike,
  now = Date.now(),
): Promise<void> {
  await db
    .prepare("DELETE FROM shares WHERE expires_at <= ?")
    .bind(now)
    .run();
}
