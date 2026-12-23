import {
  createShareRecord,
  type D1DatabaseLike,
  getShareRecord,
  MAX_SHARE_BODY_BYTES,
  pruneExpiredShares,
  readBoundedText,
  ShareHttpError,
  validateShareSnapshot,
} from "./share-store";

export interface WorkerEnv {
  ASSETS: { fetch(request: Request): Promise<Response> };
  DB?: D1DatabaseLike;
}

const BASE_SECURITY_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
};

function jsonResponse(
  body: unknown,
  status: number,
  extraHeaders?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...BASE_SECURITY_HEADERS,
      ...extraHeaders,
    },
  });
}

function isSameOriginPost(request: Request, url: URL): boolean {
  const origin = request.headers.get("origin");
  if (origin) return origin === url.origin;

  const referer = request.headers.get("referer");
  if (referer) {
    try {
      return new URL(referer).origin === url.origin;
    } catch {
      return false;
    }
  }

  return true;
}

export async function handleApiRequest(
  request: Request,
  env: WorkerEnv,
): Promise<Response> {
  const url = new URL(request.url);

  if (url.pathname === "/api/health") {
    if (request.method !== "GET") {
      return jsonResponse({ error: "Method not allowed." }, 405, {
        Allow: "GET",
        "Cache-Control": "no-store",
      });
    }
    if (!env.DB) {
      return jsonResponse({ ok: false }, 503, {
        "Cache-Control": "no-store",
      });
    }
    try {
      await env.DB.prepare("SELECT 1").first();
      return jsonResponse({ ok: true }, 200, {
        "Cache-Control": "no-store",
      });
    } catch {
      return jsonResponse({ ok: false }, 503, {
        "Cache-Control": "no-store",
      });
    }
  }

  if (url.pathname === "/api/share") {
    if (request.method !== "POST") {
      return jsonResponse({ error: "Method not allowed." }, 405, {
        Allow: "POST",
        "Cache-Control": "no-store",
      });
    }
    if (!isSameOriginPost(request, url)) {
      return jsonResponse({ error: "Cross-origin requests are not allowed." }, 403, {
        "Cache-Control": "no-store",
      });
    }
    const contentType = request.headers.get("content-type") || "";
    if (!contentType.toLowerCase().includes("application/json")) {
      return jsonResponse({ error: "Expected application/json body." }, 415, {
        "Cache-Control": "no-store",
      });
    }
    if (!env.DB) {
      return jsonResponse({ error: "Share storage is not configured." }, 503, {
        "Cache-Control": "no-store",
      });
    }

    try {
      const rawText = await readBoundedText(request, MAX_SHARE_BODY_BYTES);
      let parsed: unknown;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        throw new ShareHttpError(400, "Malformed JSON payload.");
      }
      const snapshot = validateShareSnapshot(parsed);
      const { id, expiresAt } = await createShareRecord(env.DB, snapshot);
      return jsonResponse(
        { id, url: `/s/${id}`, expiresAt },
        201,
        { "Cache-Control": "no-store" },
      );
    } catch (error) {
      if (error instanceof ShareHttpError) {
        return jsonResponse({ error: error.message }, error.status, {
          "Cache-Control": "no-store",
        });
      }
      return jsonResponse({ error: "Unable to save share link right now." }, 503, {
        "Cache-Control": "no-store",
      });
    }
  }

  if (url.pathname.startsWith("/api/share/")) {
    if (request.method !== "GET") {
      return jsonResponse({ error: "Method not allowed." }, 405, {
        Allow: "GET",
        "Cache-Control": "no-store",
      });
    }
    if (!env.DB) {
      return jsonResponse({ error: "Share storage is not configured." }, 503, {
        "Cache-Control": "no-store",
      });
    }

    const id = url.pathname.slice("/api/share/".length);
    try {
      const record = await getShareRecord(env.DB, id);
      if (!record) {
        return jsonResponse(
          { error: "This share link has expired or does not exist." },
          404,
          { "Cache-Control": "no-store" },
        );
      }
      return new Response(record.payload, {
        status: 200,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "public, max-age=86400, immutable",
          ...BASE_SECURITY_HEADERS,
        },
      });
    } catch (error) {
      if (error instanceof ShareHttpError) {
        return jsonResponse({ error: error.message }, error.status, {
          "Cache-Control": "no-store",
        });
      }
      return jsonResponse(
        { error: "Unable to load this shared view right now." },
        503,
        { "Cache-Control": "no-store" },
      );
    }
  }

  return jsonResponse({ error: "Not found." }, 404, {
    "Cache-Control": "no-store",
  });
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      return handleApiRequest(request, env);
    }
    return env.ASSETS.fetch(request);
  },

  async scheduled(_controller: unknown, env: WorkerEnv): Promise<void> {
    if (!env.DB) return;
    await pruneExpiredShares(env.DB);
  },
};
