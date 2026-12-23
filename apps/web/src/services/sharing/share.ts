import type { ListeningData } from "../../models/listening";
import type { CompactSnapshot } from "../../models/share";
import { appPath } from "../auth";
import {
  decodeShareHash,
  encodeShareValue,
} from "./codec";
import { SHARE_HASH_PREFIX } from "./hash";
import {
  compactListeningData,
  expandListeningData,
} from "./snapshot";

const SHARE_API_TIMEOUT_MS = 3_000;
const SHORT_SHARE_ID_RE = /^[A-Za-z0-9_-]{8,16}$/;
export const SHARE_CACHE_STORAGE_KEY = "spotify-top-explorer-share-cache";
export const SHARE_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

interface CachedShareEntry {
  fingerprint: string;
  url: string;
  expiresAt: number;
}

const inFlightShares = new Map<string, Promise<string>>();

function fingerprintSnapshot(snapshot: CompactSnapshot): string {
  const canonical = JSON.stringify({
    version: snapshot.version,
    data: snapshot.data,
  });
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5 ^ 0x9e3779b9;
  for (let i = 0; i < canonical.length; i++) {
    const code = canonical.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code + i;
    h2 = Math.imul(h2, 0x01000193);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(8, "0")}:${canonical.length}`;
}

function readCachedShortUrl(fingerprint: string, now: number): string | null {
  try {
    const raw = localStorage.getItem(SHARE_CACHE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedShareEntry>;
    if (
      parsed.fingerprint !== fingerprint ||
      typeof parsed.url !== "string" ||
      typeof parsed.expiresAt !== "number" ||
      parsed.expiresAt <= now
    ) {
      return null;
    }
    const prefix = `${window.location.origin}/s/`;
    if (!parsed.url.startsWith(prefix)) return null;
    const id = parsed.url.slice(prefix.length);
    return SHORT_SHARE_ID_RE.test(id) ? parsed.url : null;
  } catch {
    return null;
  }
}

function writeCachedShortUrl(
  fingerprint: string,
  url: string,
  now: number,
): void {
  try {
    const entry: CachedShareEntry = {
      fingerprint,
      url,
      expiresAt: now + SHARE_CACHE_TTL_MS,
    };
    localStorage.setItem(SHARE_CACHE_STORAGE_KEY, JSON.stringify(entry));
  } catch {
    // Ignore storage quota or private-mode failures.
  }
}

async function tryCreateShortShareUrl(
  snapshot: ReturnType<typeof compactListeningData>,
): Promise<string | null> {
  if (typeof fetch !== "function") return null;
  try {
    const response = await fetch("/api/share", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(snapshot),
      signal:
        typeof AbortSignal !== "undefined" &&
        typeof AbortSignal.timeout === "function"
          ? AbortSignal.timeout(SHARE_API_TIMEOUT_MS)
          : undefined,
    });
    if (!response.ok) return null;
    const payload = (await response.json()) as { id?: unknown };
    if (typeof payload.id !== "string" || !SHORT_SHARE_ID_RE.test(payload.id)) {
      return null;
    }
    return `${window.location.origin}/s/${payload.id}`;
  } catch {
    return null;
  }
}

export async function createShareUrl(
  data: ListeningData,
  now = Date.now(),
): Promise<string> {
  const snapshot = compactListeningData(data);
  const fingerprint = fingerprintSnapshot(snapshot);
  const cached = readCachedShortUrl(fingerprint, now);
  if (cached) return cached;

  const pending = inFlightShares.get(fingerprint);
  if (pending) return pending;

  const task = (async () => {
    const shortUrl = await tryCreateShortShareUrl(snapshot);
    if (shortUrl) {
      writeCachedShortUrl(fingerprint, shortUrl, now);
      return shortUrl;
    }

    const encoded = await encodeShareValue(snapshot);
    return `${window.location.origin}${appPath()}${SHARE_HASH_PREFIX}${encoded}`;
  })().finally(() => {
    inFlightShares.delete(fingerprint);
  });

  inFlightShares.set(fingerprint, task);
  return task;
}

export async function openShareData(
  hash: string,
): Promise<ListeningData> {
  return expandListeningData(await decodeShareHash(hash));
}

export async function openShortShareData(
  id: string,
): Promise<ListeningData> {
  if (!SHORT_SHARE_ID_RE.test(id)) {
    throw new Error("Invalid share link.");
  }

  let response: Response;
  try {
    response = await fetch(`/api/share/${encodeURIComponent(id)}`, {
      headers: { Accept: "application/json" },
    });
  } catch {
    throw new Error(
      "Unable to load this shared view right now. Please try again.",
    );
  }

  if (response.status === 404) {
    throw new Error("This share link has expired or does not exist.");
  }
  if (!response.ok) {
    throw new Error(
      "Unable to load this shared view right now. Please try again.",
    );
  }

  const raw = (await response.json()) as unknown;
  return expandListeningData(raw);
}

export {
  clearShareHash,
  hasShareHash,
  hasShortSharePath,
  readShareIdFromPath,
} from "./hash";
