import type { CollectorProgressEvent } from "../harness/collector.ts";
import type { CacheScope } from "../storage/paths.ts";

export type ProgressMode = "auto" | "bar" | "json" | "none";

export interface ProgressReporter {
  onEvent: (event: CollectorProgressEvent<CacheScope>) => void;
  onSummaryLine: (line: string) => void;
  finish: () => void;
}

export function createProgressReporter(
  mode: ProgressMode = "auto",
  opts: {
    isTTY?: boolean;
    noColor?: boolean;
    write?: (chunk: string) => void;
  } = {},
): ProgressReporter {
  const isTTY = opts.isTTY ?? Boolean(process.stderr.isTTY);
  const write = opts.write ?? ((chunk: string) => process.stderr.write(chunk));
  const resolvedMode: Exclude<ProgressMode, "auto"> =
    mode === "auto" ? (isTTY ? "bar" : "none") : mode;

  if (resolvedMode === "none") {
    return {
      onEvent: () => {},
      onSummaryLine: (line) => {
        if (mode === "auto") write(`${line}\n`);
      },
      finish: () => {},
    };
  }

  if (resolvedMode === "json") {
    return {
      onEvent: (event) => {
        write(`${JSON.stringify({ type: "progress", ...event })}\n`);
      },
      onSummaryLine: () => {},
      finish: () => {},
    };
  }

  const noColor = opts.noColor ?? Boolean(process.env.NO_COLOR);
  const totals = new Map<string, { completed: number; total: number }>();
  let lastRenderAt = 0;
  let lastElapsedMs = 0;
  let rendered = false;

  const render = (force = false, activeCollector?: string) => {
    const now = Date.now();
    if (!force && now - lastRenderAt < 80) return;
    lastRenderAt = now;

    let completedAll = 0;
    let totalAll = 0;
    for (const stat of totals.values()) {
      completedAll += stat.completed;
      totalAll += stat.total;
    }
    const pct = totalAll > 0 ? Math.min(100, Math.round((completedAll / totalAll) * 100)) : 100;
    const width = 20;
    const filled = Math.round((pct / 100) * width);
    const bar = noColor
      ? `${"#".repeat(filled)}${"-".repeat(width - filled)}`
      : `${"█".repeat(filled)}${"░".repeat(width - filled)}`;
    const active = activeCollector ? ` · ${activeCollector}` : "";
    const elapsed = lastElapsedMs > 0 ? ` · ${(lastElapsedMs / 1000).toFixed(1)}s` : "";
    const prefix = noColor ? "\r" : "\r\x1b[2K";
    write(`${prefix}Enriching [${bar}] ${completedAll}/${totalAll} (${pct}%)${active}${elapsed}`);
    rendered = true;
  };

  const cleanupOnSigint = () => {
    if (rendered) {
      write("\n");
      rendered = false;
    }
    process.exit(130);
  };
  if (isTTY && opts.write === undefined) {
    process.once("SIGINT", cleanupOnSigint);
  }

  return {
    onEvent: (event) => {
      lastElapsedMs = Math.max(lastElapsedMs, event.elapsedMs);
      totals.set(event.collector, { completed: event.completed, total: event.total });
      render(event.phase === "done", `${event.collector} ${event.completed}/${event.total}`);
    },
    onSummaryLine: () => {},
    finish: () => {
      if (isTTY && opts.write === undefined) {
        process.off("SIGINT", cleanupOnSigint);
      }
      if (rendered) {
        render(true);
        write("\n");
        rendered = false;
      }
    },
  };
}
