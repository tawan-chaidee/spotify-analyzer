import { describe, expect, it } from "vitest";
import type { CompactSnapshot } from "../../src/models/share";
import { handleApiRequest, type WorkerEnv } from "../../worker/index";
import {
  createShareRecord,
  type D1DatabaseLike,
  type D1PreparedStatementLike,
  isAllowedShareArtworkUrl,
  MAX_SHARE_BODY_BYTES,
  pruneExpiredShares,
} from "../../worker/share-store";

interface StoredRow {
  id: string;
  payload: string;
  created_at: number;
  expires_at: number;
}

function createMockD1(): { db: D1DatabaseLike; rows: Map<string, StoredRow> } {
  const rows = new Map<string, StoredRow>();

  const db: D1DatabaseLike = {
    prepare(query: string): D1PreparedStatementLike {
      let args: unknown[] = [];
      const stmt: D1PreparedStatementLike = {
        bind(...values: unknown[]) {
          args = values;
          return stmt;
        },
        async first<T = Record<string, unknown>>(): Promise<T | null> {
          if (query.trim() === "SELECT 1") {
            return { 1: 1 } as T;
          }
          if (query.startsWith("SELECT payload, expires_at FROM shares")) {
            const [id, now] = args as [string, number];
            const row = rows.get(id);
            if (!row || row.expires_at <= now) return null;
            return {
              payload: row.payload,
              expires_at: row.expires_at,
            } as T;
          }
          return null;
        },
        async run() {
          if (query.startsWith("INSERT INTO shares")) {
            const [id, payload, created_at, expires_at] = args as [
              string,
              string,
              number,
              number,
            ];
            const existing = rows.get(id);
            if (existing && query.includes("ON CONFLICT(id) DO UPDATE")) {
              rows.set(id, { ...existing, expires_at });
            } else {
              rows.set(id, { id, payload, created_at, expires_at });
            }
          } else if (query.startsWith("DELETE FROM shares")) {
            const [now] = args as [number];
            for (const [id, row] of rows) {
              if (row.expires_at <= now) rows.delete(id);
            }
          }
          return { success: true };
        },
      };
      return stmt;
    },
  };

  return { db, rows };
}

function validSnapshot(imageUrl = "https://i.scdn.co/image/abc123"): CompactSnapshot {
  return {
    version: 1,
    created_at: "2026-12-23T00:00:00.000Z",
    data: {
      tracks: {
        short_term: [],
        medium_term: [
          [
            "track123",
            "No Surprises",
            ["Radiohead"],
            "album123",
            "OK Computer",
            "1997-05-21",
            imageUrl,
            229120,
            0,
          ],
        ],
        long_term: [],
      },
      artists: {
        short_term: [],
        medium_term: [["artist123", "Radiohead", imageUrl]],
        long_term: [],
      },
    },
  };
}

function createEnv(db?: D1DatabaseLike): WorkerEnv {
  return {
    ASSETS: {
      async fetch() {
        return new Response("asset");
      },
    },
    DB: db,
  };
}

describe("Worker share API & D1 store", () => {
  it("reports healthy when D1 is bound and 503 when missing", async () => {
    const { db } = createMockD1();
    const ok = await handleApiRequest(
      new Request("https://app.example/api/health"),
      createEnv(db),
    );
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ ok: true });
    expect(ok.headers.get("X-Content-Type-Options")).toBe("nosniff");

    const missing = await handleApiRequest(
      new Request("https://app.example/api/health"),
      createEnv(undefined),
    );
    expect(missing.status).toBe(503);
    expect(await missing.json()).toEqual({ ok: false });
  });

  it("creates and retrieves a short share link with security & cache headers", async () => {
    const { db } = createMockD1();
    const env = createEnv(db);
    const snapshot = validSnapshot();

    const createRes = await handleApiRequest(
      new Request("https://app.example/api/share", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://app.example",
        },
        body: JSON.stringify(snapshot),
      }),
      env,
    );

    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      id: string;
      url: string;
      expiresAt: number;
    };
    expect(created.id).toMatch(/^[A-Za-z0-9_-]{12}$/);
    expect(created.url).toBe(`/s/${created.id}`);

    const getRes = await handleApiRequest(
      new Request(`https://app.example/api/share/${created.id}`),
      env,
    );
    expect(getRes.status).toBe(200);
    expect(getRes.headers.get("Cache-Control")).toContain("immutable");
    expect(getRes.headers.get("X-Frame-Options")).toBe("DENY");
    expect(await getRes.json()).toEqual(snapshot);
  });

  it("deduplicates identical snapshots by content hash and refreshes TTL", async () => {
    const { db, rows } = createMockD1();
    const first = validSnapshot();
    const sameContentDifferentTimestamp: CompactSnapshot = {
      ...validSnapshot(),
      created_at: "2026-12-24T12:34:56.000Z",
    };

    const rec1 = await createShareRecord(db, first, 1_000);
    const rec2 = await createShareRecord(db, sameContentDifferentTimestamp, 5_000);

    expect(rec2.id).toBe(rec1.id);
    expect(rows.size).toBe(1);
    expect(rows.get(rec1.id)?.created_at).toBe(1_000);
    expect(rows.get(rec1.id)?.expires_at).toBeGreaterThan(rec1.expiresAt);

    const changed = validSnapshot();
    changed.data.tracks.medium_term[0][1] = "Paranoid Android";
    const rec3 = await createShareRecord(db, changed, 6_000);

    expect(rec3.id).not.toBe(rec1.id);
    expect(rows.size).toBe(2);
  });

  it("rejects cross-origin POSTs, oversized bodies, invalid artwork URLs, and bad IDs", async () => {
    const { db } = createMockD1();
    const env = createEnv(db);

    const crossOrigin = await handleApiRequest(
      new Request("https://app.example/api/share", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://evil.example",
        },
        body: JSON.stringify(validSnapshot()),
      }),
      env,
    );
    expect(crossOrigin.status).toBe(403);

    const oversized = await handleApiRequest(
      new Request("https://app.example/api/share", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://app.example",
        },
        body: "x".repeat(MAX_SHARE_BODY_BYTES + 10),
      }),
      env,
    );
    expect(oversized.status).toBe(413);

    const badArt = await handleApiRequest(
      new Request("https://app.example/api/share", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://app.example",
        },
        body: JSON.stringify(validSnapshot("https://evil.example/pixel.png")),
      }),
      env,
    );
    expect(badArt.status).toBe(400);

    const badId = await handleApiRequest(
      new Request("https://app.example/api/share/bad!id"),
      env,
    );
    expect(badId.status).toBe(400);

    const missing = await handleApiRequest(
      new Request("https://app.example/api/share/AbCdEf123456"),
      env,
    );
    expect(missing.status).toBe(404);
  });

  it("prunes expired shares and validates Spotify artwork hosts", async () => {
    const { db, rows } = createMockD1();
    rows.set("expired12345", {
      id: "expired12345",
      payload: "{}",
      created_at: 100,
      expires_at: 200,
    });
    rows.set("active123456", {
      id: "active123456",
      payload: "{}",
      created_at: 100,
      expires_at: 500,
    });

    await pruneExpiredShares(db, 300);
    expect(rows.has("expired12345")).toBe(false);
    expect(rows.has("active123456")).toBe(true);

    expect(isAllowedShareArtworkUrl("")).toBe(true);
    expect(isAllowedShareArtworkUrl("https://i.scdn.co/image/123")).toBe(true);
    expect(isAllowedShareArtworkUrl("https://image-cdn-ak.spotifycdn.com/a")).toBe(true);
    expect(isAllowedShareArtworkUrl("http://i.scdn.co/image/123")).toBe(false);
    expect(isAllowedShareArtworkUrl("https://evil.example/a.png")).toBe(false);
  });
});
