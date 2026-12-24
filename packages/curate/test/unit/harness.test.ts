import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { defineCollector, runCollectorsParallelByHost } from "../../src/harness/collector.ts";
import { buildUrl, waterfallResult } from "../../src/harness/http.ts";
import { err, ok } from "../../src/harness/result.ts";
import { type CachedEntity, createJsonEvidenceRepository } from "../../src/harness/store.ts";

test("harness/http: builds URLs and preserves transient network errors in waterfallResult", async () => {
  const url = buildUrl("https://api.deezer.com/", "search/album", {
    q: "Slot Machine Mutation",
    limit: 3,
    empty: "",
  });
  assert.equal(
    url.toString(),
    "https://api.deezer.com/search/album?q=Slot+Machine+Mutation&limit=3",
  );

  // Waterfall keeps partial ok if later strategy fails
  const partial = await waterfallResult(
    [
      async () => ok({ bpm: null as number | null, gain: -7.5 }),
      async () => err({ kind: "not_found", message: "miss" }),
    ],
    (res) => Boolean(res.bpm),
  );
  assert.equal(partial.ok, true);
  if (partial.ok) assert.equal(partial.value.gain, -7.5);

  // Waterfall surfaces network error rather than masking it as not_found
  const netFail = await waterfallResult([
    async () => err({ kind: "network", message: "timeout" }),
    async () => err({ kind: "not_found", message: "miss" }),
  ]);
  assert.equal(netFail.ok, false);
  if (!netFail.ok) assert.equal(netFail.error.kind, "network");
});

test("harness/collector + store: negative-caches not_found only and serializes concurrent saveSource writes", async () => {
  const tempRoot = await mkdtemp(join(tmpdir(), "spotify-harness-test-"));
  const repo = createJsonEvidenceRepository<"items", { updatedAt: string }>({
    scopes: ["items"],
    resolveScopeDir: (scope) => join(tempRoot, "cache", scope),
    patchesDir: () => join(tempRoot, "patches"),
    parseEntity: (id, raw) =>
      raw && typeof raw.sources === "object"
        ? { id, sources: raw.sources as CachedEntity["sources"] }
        : null,
    parsePatch: (raw) =>
      raw && typeof (raw as { updatedAt?: unknown }).updatedAt === "string"
        ? (raw as { updatedAt: string })
        : null,
  });

  try {
    const itemStore = repo.scope("items");

    // Regression: concurrent saveSource calls on the same key must preserve every source
    const now = new Date().toISOString();
    await Promise.all([
      itemStore.saveSource("shared-key", { source: "src-a", fetchedAt: now, data: { a: 1 } }),
      itemStore.saveSource("shared-key", { source: "src-b", fetchedAt: now, data: { b: 2 } }),
      itemStore.saveSource("shared-key", { source: "src-c", fetchedAt: now, data: { c: 3 } }),
    ]);
    const saved = await itemStore.get("shared-key");
    assert.deepEqual(Object.keys(saved?.sources ?? {}).sort(), ["src-a", "src-b", "src-c"]);

    const mockCollector = defineCollector<{ id: string }, { genre?: string }, "items">({
      id: "mock",
      hostKey: "mock-host",
      scope: "items",
      provides: ["genre"],
      rateLimitMs: 0,
      keyOf: (e) => e.id,
      async fetch(e) {
        if (e.id === "net-fail") return err({ kind: "network", message: "timeout" });
        return err({ kind: "not_found", message: "404" });
      },
    });

    const batch = await runCollectorsParallelByHost({
      tasks: [
        {
          collector: mockCollector as never,
          entities: [{ id: "net-fail" }, { id: "missing-404" }],
          store: itemStore,
        },
      ],
      budget: 10,
      refresh: false,
    });
    assert.equal(batch.runs[0].transientErrors, 1);
    assert.equal(await itemStore.get("net-fail"), null);
    assert.ok((await itemStore.get("missing-404"))?.sources.mock);

    // Regression: concurrent host groups must not exceed shared budget
    const hostA = defineCollector<{ id: string }, { ok?: boolean }, "items">({
      id: "host-a",
      hostKey: "host-a",
      scope: "items",
      provides: ["ok"],
      rateLimitMs: 10,
      keyOf: (e) => e.id,
      async fetch() {
        return ok({ ok: true });
      },
    });
    const hostB = defineCollector<{ id: string }, { ok?: boolean }, "items">({
      id: "host-b",
      hostKey: "host-b",
      scope: "items",
      provides: ["ok"],
      rateLimitMs: 10,
      keyOf: (e) => e.id,
      async fetch() {
        return ok({ ok: true });
      },
    });
    const budgeted = await runCollectorsParallelByHost({
      tasks: [
        {
          collector: hostA as never,
          entities: [{ id: "b1" }, { id: "b2" }, { id: "b3" }],
          store: itemStore,
        },
        {
          collector: hostB as never,
          entities: [{ id: "b1" }, { id: "b2" }, { id: "b3" }],
          store: itemStore,
        },
      ],
      budget: 2,
      refresh: true,
    });
    assert.equal(budgeted.totalRequests, 2);

    const rateLimited = defineCollector<{ id: string }, { ok?: boolean }, "items">({
      id: "rl-host",
      hostKey: "rl-host",
      scope: "items",
      provides: ["ok"],
      rateLimitMs: 0,
      concurrency: 1,
      keyOf: (e) => e.id,
      async fetch() {
        return err({ kind: "rate_limited", status: 429, message: "Too Many Requests" });
      },
    });
    const progressLines: string[] = [];
    const breaker = await runCollectorsParallelByHost({
      tasks: [
        {
          collector: rateLimited as never,
          entities: [{ id: "r1" }, { id: "r2" }, { id: "r3" }, { id: "r4" }, { id: "r5" }],
          store: itemStore,
        },
      ],
      budget: 10,
      refresh: true,
      onProgress: (line) => progressLines.push(line),
    });
    assert.equal(breaker.runs[0].requests, 2);
    assert.equal(breaker.runs[0].transientErrors, 2);
    assert.equal(breaker.runs[0].skipped, 3);
    assert.match(progressLines[0] || "", /rate-limit breaker open/);
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
});
