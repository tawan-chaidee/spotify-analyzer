import { type FetchError, sleep } from "./http.ts";
import type { Result } from "./result.ts";
import type { EntitySignalStore } from "./store.ts";

export interface CollectorPayload<TSignals> {
  confidence?: "high" | "medium-high" | "medium" | "low";
  data: Partial<TSignals>;
}

export interface Collector<TEntity, TSignals, TScope extends string = string> {
  readonly id: string;
  readonly hostKey: string;
  readonly scope: TScope;
  readonly provides: ReadonlyArray<keyof TSignals>;
  readonly rateLimitMs: number;
  readonly concurrency?: number;
  readonly isEnabled?: () => boolean;
  keyOf(entity: TEntity): string;
  labelOf?(entity: TEntity): string;
  fetch(entity: TEntity): Promise<Result<CollectorPayload<TSignals>, FetchError>>;
}

export function defineCollector<TEntity, TSignals, TScope extends string = string>(
  config: Collector<TEntity, TSignals, TScope>,
): Collector<TEntity, TSignals, TScope> {
  return config;
}

export interface CollectorRunSummary<TScope extends string = string> {
  collector: string;
  scope: TScope;
  selected: number;
  requests: number;
  hits: number;
  cached: number;
  transientErrors: number;
  skipped: number;
}

export interface CollectorProgressEvent<TScope extends string = string> {
  phase: "start" | "item" | "done";
  collector: string;
  scope: TScope;
  completed: number;
  total: number;
  hits: number;
  cached: number;
  errors: number;
  skipped: number;
  currentItem?: string;
  elapsedMs: number;
}

export interface CollectorTask<TEntity, TSignals, TScope extends string = string> {
  collector: Collector<TEntity, TSignals, TScope>;
  entities: TEntity[];
  store: EntitySignalStore;
}

function createHostPacer(minIntervalMs: number): () => Promise<void> {
  if (minIntervalMs <= 0) return async () => {};
  let nextSlotAt = 0;
  let chain = Promise.resolve();
  return () => {
    const ticket = chain.then(async () => {
      const now = Date.now();
      const waitMs = nextSlotAt - now;
      if (waitMs > 0) {
        await sleep(waitMs);
      }
      nextSlotAt = Date.now() + minIntervalMs;
    });
    chain = ticket.catch(() => {});
    return ticket;
  };
}

/**
 * Runs collector tasks grouped by `hostKey`:
 * - Independent external hosts run concurrently via `Promise.all`.
 * - Within each host, requests run with a paced concurrency pool (default 3)
 *   spaced by `rateLimitMs` so network RTT overlaps without bursting rate limits.
 * - Only `"not_found"` is negative-cached; transient `"network"`/`"rate_limited"`
 *   failures are NOT cached so retries recover automatically.
 */
export async function runCollectorsParallelByHost<TScope extends string>(params: {
  tasks: Array<CollectorTask<unknown, unknown, TScope>>;
  budget: number;
  refresh: boolean;
  concurrency?: number;
  onProgress?: (msg: string) => void;
  onProgressEvent?: (event: CollectorProgressEvent<TScope>) => void;
}): Promise<{ runs: CollectorRunSummary<TScope>[]; totalRequests: number }> {
  let remaining = params.budget;
  let totalRequests = 0;
  const defaultConcurrency = Math.max(1, Math.min(params.concurrency ?? 3, 6));
  const startedAt = Date.now();

  const byHost = new Map<string, Array<CollectorTask<unknown, unknown, TScope>>>();
  for (const task of params.tasks) {
    const group = byHost.get(task.collector.hostKey) || [];
    group.push(task);
    byHost.set(task.collector.hostKey, group);
    params.onProgressEvent?.({
      phase: "start",
      collector: task.collector.id,
      scope: task.collector.scope,
      completed: 0,
      total: task.entities.length,
      hits: 0,
      cached: 0,
      errors: 0,
      skipped: 0,
      elapsedMs: Date.now() - startedAt,
    });
  }

  const runHostGroup = async (
    group: Array<CollectorTask<unknown, unknown, TScope>>,
  ): Promise<CollectorRunSummary<TScope>[]> => {
    const summaries: CollectorRunSummary<TScope>[] = [];
    let consecutiveRateLimits = 0;
    let circuitOpen = false;

    for (const { collector, entities, store } of group) {
      let requests = 0;
      let hits = 0;
      let cached = 0;
      let transientErrors = 0;
      let skipped = 0;
      let completed = 0;
      const total = entities.length;

      const emitEvent = (phase: "start" | "item" | "done", currentItem?: string) => {
        params.onProgressEvent?.({
          phase,
          collector: collector.id,
          scope: collector.scope,
          completed,
          total,
          hits,
          cached,
          errors: transientErrors,
          skipped,
          ...(currentItem ? { currentItem } : {}),
          elapsedMs: Date.now() - startedAt,
        });
      };

      if (collector.isEnabled && !collector.isEnabled()) {
        skipped = total;
        completed = total;
        emitEvent("done");
        params.onProgress?.(
          `[${collector.id}] reqs=0 hits=0 cached=0 errors=0 skipped=${skipped} (disabled)`,
        );
        summaries.push({
          collector: collector.id,
          scope: collector.scope,
          selected: total,
          requests: 0,
          hits: 0,
          cached: 0,
          transientErrors: 0,
          skipped,
        });
        continue;
      }

      const cachedByKey = params.refresh
        ? {}
        : await store.getMany(entities.map((e) => collector.keyOf(e)));

      const poolSize = Math.max(
        1,
        Math.min(collector.concurrency ?? defaultConcurrency, total || 1),
      );
      const pace = createHostPacer(collector.rateLimitMs);
      let cursor = 0;

      const worker = async () => {
        while (cursor < total) {
          const idx = cursor;
          cursor += 1;
          const entity = entities[idx];
          const key = collector.keyOf(entity);
          const label = collector.labelOf?.(entity) || key;

          if (!key) {
            completed += 1;
            emitEvent("item", label);
            continue;
          }

          const existing = cachedByKey[key];
          if (!params.refresh && store.isFresh(existing?.sources?.[collector.id])) {
            cached += 1;
            completed += 1;
            emitEvent("item", label);
            continue;
          }

          if (circuitOpen || remaining <= 0) {
            skipped += 1;
            completed += 1;
            emitEvent("item", label);
            continue;
          }

          remaining -= 1;
          totalRequests += 1;
          requests += 1;
          await pace();

          let outcome: Result<CollectorPayload<unknown>, FetchError>;
          try {
            outcome = await collector.fetch(entity);
          } catch (error) {
            outcome = {
              ok: false,
              error: {
                kind: "network",
                message: error instanceof Error ? error.message : String(error),
              },
            };
          }

          const fetchedAt = new Date().toISOString();
          if (outcome.ok) {
            consecutiveRateLimits = 0;
            await store.saveSource(key, {
              source: collector.id,
              fetchedAt,
              confidence: outcome.value.confidence,
              data: outcome.value.data as Record<string, unknown>,
            });
            hits += 1;
          } else if (outcome.error.kind === "not_found") {
            consecutiveRateLimits = 0;
            await store.saveSource(key, {
              source: collector.id,
              fetchedAt,
              confidence: "low",
              data: {},
            });
          } else {
            transientErrors += 1;
            if (outcome.error.kind === "rate_limited") {
              consecutiveRateLimits += 1;
              if (consecutiveRateLimits >= 2) circuitOpen = true;
            }
          }

          completed += 1;
          emitEvent("item", label);
        }
      };

      await Promise.all(Array.from({ length: poolSize }, () => worker()));

      emitEvent("done");
      params.onProgress?.(
        `[${collector.id}] reqs=${requests} hits=${hits} cached=${cached} errors=${transientErrors} skipped=${skipped}${circuitOpen ? " (rate-limit breaker open)" : ""}`,
      );
      summaries.push({
        collector: collector.id,
        scope: collector.scope,
        selected: total,
        requests,
        hits,
        cached,
        transientErrors,
        skipped,
      });
    }

    return summaries;
  };

  const nested = await Promise.all([...byHost.values()].map(runHostGroup));
  return { runs: nested.flat(), totalRequests };
}
