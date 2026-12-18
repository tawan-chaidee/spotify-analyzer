import { setDefaultResultOrder } from "node:dns";
import { err, ok, type Result } from "./result.ts";

setDefaultResultOrder("ipv4first");

export type FetchErrorKind = "not_found" | "rate_limited" | "network" | "http_error";

export interface FetchError {
  kind: FetchErrorKind;
  status?: number;
  message: string;
}

export const DEFAULT_USER_AGENT = "AgentHarness/0.2";

export function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function buildUrl(
  base: string,
  path = "",
  query?: Record<string, string | number | undefined>,
): URL {
  const normalizedBase = base.endsWith("/") ? base.slice(0, -1) : base;
  const normalizedPath = path ? (path.startsWith("/") ? path : `/${path}`) : "";
  const url = new URL(`${normalizedBase}${normalizedPath}`);
  if (query) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== "") {
        params.set(key, String(value));
      }
    }
    const qs = params.toString();
    if (qs) url.search = qs;
  }
  return url;
}

export async function fetchJsonResult<T = unknown>(
  url: string | URL,
  options: { timeoutMs?: number; maxRetries?: number; userAgent?: string } = {},
): Promise<Result<T, FetchError>> {
  const timeoutMs = options.timeoutMs ?? 12_000;
  const maxRetries = options.maxRetries ?? 2;
  const userAgent = options.userAgent ?? DEFAULT_USER_AGENT;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    let response: Response;
    try {
      response = await fetch(url, {
        headers: { "user-agent": userAgent },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      if (attempt < maxRetries) {
        await sleep(400 * (attempt + 1));
        continue;
      }
      return err({
        kind: "network",
        message: error instanceof Error ? error.message : "Network request failed",
      });
    }

    if (response.status === 404) {
      return err({ kind: "not_found", status: 404, message: "Resource not found" });
    }

    if (response.status === 429 || response.status === 503 || response.status === 403) {
      if (attempt < maxRetries) {
        const retryAfter = Number(response.headers.get("retry-after") || 0);
        const delayMs = retryAfter > 0 ? Math.min(retryAfter, 10) * 1000 : 400 * (attempt + 1);
        await sleep(delayMs);
        continue;
      }
      return err({
        kind: "rate_limited",
        status: response.status,
        message: `Rate limited or forbidden (${response.status})`,
      });
    }

    if (!response.ok) {
      return err({
        kind: "http_error",
        status: response.status,
        message: `Upstream returned HTTP ${response.status}`,
      });
    }

    try {
      return ok((await response.json()) as T);
    } catch {
      return err({ kind: "http_error", status: response.status, message: "Invalid JSON body" });
    }
  }

  return err({ kind: "network", message: "Exhausted retries" });
}

export interface ApiClient {
  get<T>(
    path?: string,
    query?: Record<string, string | number | undefined>,
  ): Promise<Result<T, FetchError>>;
}

export function createApiClient(
  defaultBaseUrl: string,
  options: { envOverrideKey?: string; userAgent?: string } = {},
): ApiClient {
  return {
    get<T>(path = "", query?: Record<string, string | number | undefined>) {
      const base =
        (options.envOverrideKey && process.env[options.envOverrideKey]) || defaultBaseUrl;
      return fetchJsonResult<T>(buildUrl(base, path, query), {
        userAgent: options.userAgent,
      });
    },
  };
}

/**
 * Runs candidate lookup strategies in order.
 * - Immediately returns the first `ok` result that satisfies `isComplete`.
 * - Keeps the first `ok` partial result as fallback if no later strategy is complete.
 * - If all fail, returns the most severe error (`network`/`rate_limited` over `not_found`)
 *   so transient network errors are never mistakenly negative-cached as `not_found`.
 */
export async function waterfallResult<T>(
  strategies: ReadonlyArray<() => Promise<Result<T, FetchError>>>,
  isComplete: (value: T) => boolean = () => true,
): Promise<Result<T, FetchError>> {
  let firstPartial: T | null = null;
  let lastTransientError: FetchError | null = null;
  let lastError: FetchError = { kind: "not_found", message: "No matching record" };

  for (const run of strategies) {
    const res = await run();
    if (res.ok) {
      if (isComplete(res.value)) return res;
      if (firstPartial === null) firstPartial = res.value;
    } else {
      lastError = res.error;
      if (res.error.kind === "network" || res.error.kind === "rate_limited") {
        lastTransientError = res.error;
      }
    }
  }

  if (firstPartial !== null) return ok(firstPartial);
  return err(lastTransientError ?? lastError);
}
