const CHUNK_RELOAD_KEY = "spotify-top-explorer-chunk-reload";
const CHUNK_RELOAD_COOLDOWN_MS = 10_000;

const CHUNK_ERROR_PATTERNS = [
  "valid javascript mime type",
  "importing a module script failed",
  "failed to fetch dynamically imported module",
  "error loading dynamically imported module",
];

const NETWORK_ERROR_PATTERNS = [
  "failed to fetch",
  "load failed",
  "networkerror when attempting to fetch resource",
];

const RUNTIME_ERROR_NAMES = new Set([
  "TypeError",
  "SyntaxError",
  "ReferenceError",
  "RangeError",
  "EvalError",
  "URIError",
  "DOMException",
]);

const URL_RE = /https?:\/\//i;

export function isChunkLoadError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const message = error.message.toLowerCase();
  return CHUNK_ERROR_PATTERNS.some((pattern) => message.includes(pattern));
}

export function isNetworkError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const message = error.message.toLowerCase();
  return NETWORK_ERROR_PATTERNS.some((pattern) => message.includes(pattern));
}

export function tryRecoverChunkError(
  error: unknown,
  now = Date.now(),
): boolean {
  if (typeof window === "undefined" || !isChunkLoadError(error)) {
    return false;
  }

  try {
    const lastReload = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY) || 0);
    if (Number.isFinite(lastReload) && now - lastReload < CHUNK_RELOAD_COOLDOWN_MS) {
      return false;
    }
    sessionStorage.setItem(CHUNK_RELOAD_KEY, String(now));
  } catch {
    // Storage may be unavailable in restricted browsing modes.
  }

  window.location.reload();
  return true;
}

export function registerChunkErrorRecovery(): void {
  if (typeof window === "undefined") return;
  window.addEventListener("vite:preloadError", (event) => {
    const payload = (event as Event & { payload?: unknown }).payload;
    if (tryRecoverChunkError(payload ?? new Error("Failed to fetch dynamically imported module"))) {
      event.preventDefault();
    }
  });
}

export function toUserErrorMessage(error: unknown, fallback: string): string {
  if (isChunkLoadError(error)) {
    console.error("Stale app chunk detected:", error);
    tryRecoverChunkError(error);
    return "A newer version of the app is available. Please refresh the page.";
  }

  if (isNetworkError(error)) {
    console.error("Network request failed:", error);
    return "Couldn’t reach the server. Check your connection and try again.";
  }

  if (!(error instanceof Error) || !error.message.trim()) {
    if (error !== undefined) console.error(error);
    return fallback;
  }

  if (RUNTIME_ERROR_NAMES.has(error.name) || URL_RE.test(error.message)) {
    console.error("Suppressed technical error:", error);
    return fallback;
  }

  return error.message;
}
