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
  keyOf(entity: TEntity): string;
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

export interface CollectorTask<TEntity, TSignals, TScope extends string = string> {
  collector: Collector<TEntity, TSignals, TScope>;
  entities: TEntity[];
  store: EntitySignalStore;
}

/**
 * Runs collector tasks grouped by `hostKey`:
 * - Independent external hosts run concurrently via `Promise.all`.
 * - Collectors sharing a `hostKey` run sequentially with `rateLimitMs` pacing.
 * - Only `"not_found"` is negative-cached; transient `"network"`/`"rate_limited"`
 *   failures are NOT cached so retries recover automatically.
 */
export async function runCollectorsParallelByHost<TScope extends string>(params: {
  tasks: Array<CollectorTask<unknown, unknown, TScope>>;
  budget: number;
  refresh: boolean;
  onProgress?: (msg: string) => void;
}): Promise<{ runs: CollectorRunSummary<TScope>[]; totalRequests: number }> {
  let remaining = params.budget;
  let totalRequests = 0;

  const byHost = new Map<string, Array<CollectorTask<unknown, unknown, TScope>>>();
  for (const task of params.tasks) {
    const group = byHost.get(task.collector.hostKey) || [];
    group.push(task);
    byHost.set(task.collector.hostKey, group);
  }

  const runHostGroup = async (
    group: Array<CollectorTask<unknown, unknown, TScope>>,
  ): Promise<CollectorRunSummary<TScope>[]> => {
    const summaries: CollectorRunSummary<TScope>[] = [];

    for (const { collector, entities, store } of group) {
      let requests = 0;
      let hits = 0;
      let cached = 0;
      let transientErrors = 0;
      let skipped = 0;

      for (const entity of entities) {
        const key = collector.keyOf(entity);
        if (!key) continue;

        const existing = await store.get(key);
        if (!params.refresh && store.isFresh(existing?.sources?.[collector.id])) {
          cached += 1;
          continue;
        }

        if (remaining <= 0) {
          skipped += 1;
          continue;
        }

        if (requests > 0 && collector.rateLimitMs > 0) {
          await sleep(collector.rateLimitMs);
        }

        remaining -= 1;
        totalRequests += 1;
        requests += 1;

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
          hits += 1;
          await store.saveSource(key, {
            source: collector.id,
            fetchedAt,
            confidence: outcome.value.confidence,
            data: outcome.value.data as Record<string, unknown>,
          });
        } else if (outcome.error.kind === "not_found") {
          // Negative-cache confirmed misses only
          await store.saveSource(key, {
            source: collector.id,
            fetchedAt,
            confidence: "low",
            data: {},
          });
        } else {
          // Do not negative-cache transient network/rate-limit errors
          transientErrors += 1;
        }
      }

      params.onProgress?.(
        `[${collector.id}] reqs=${requests} hits=${hits} cached=${cached} errors=${transientErrors} skipped=${skipped}`,
      );
      summaries.push({
        collector: collector.id,
        scope: collector.scope,
        selected: entities.length,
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
