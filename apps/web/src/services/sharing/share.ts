import type { ListeningData } from "../../models/listening";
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
const shortLinkCache = new WeakMap<ListeningData, string>();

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
): Promise<string> {
  const cached = shortLinkCache.get(data);
  if (cached) return cached;

  const snapshot = compactListeningData(data);
  const shortUrl = await tryCreateShortShareUrl(snapshot);
  if (shortUrl) {
    shortLinkCache.set(data, shortUrl);
    return shortUrl;
  }

  const encoded = await encodeShareValue(snapshot);
  return `${window.location.origin}${appPath()}${SHARE_HASH_PREFIX}${encoded}`;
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
