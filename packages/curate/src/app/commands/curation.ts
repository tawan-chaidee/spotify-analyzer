import { defineCommand } from "citty";
import { emitSuccess } from "../../harness/cli.ts";
import type { CacheScope } from "../../storage/paths.ts";
import { formatAnalyzeHuman, formatEnrichHuman, formatHierarchyHuman } from "../format.ts";
import { createProgressReporter, type ProgressMode } from "../progress.ts";
import {
  workflowAnalyze,
  workflowCacheClear,
  workflowEnrich,
  workflowPatch,
} from "../workflows/index.ts";
import {
  commonOutputArgs,
  executeAction,
  parseCsvList,
  parseEnumFlag,
  parseIntFlag,
} from "./shared.ts";

export const enrichCommand = defineCommand({
  meta: {
    name: "enrich",
    description: "Run parallel per-host collectors into the per-source cache",
  },
  args: {
    ...commonOutputArgs,
    target: {
      type: "positional",
      required: true,
      description: "Playlist ID, top:4w|6m|1y, liked, or demo",
    },
    source: { type: "string", alias: "s", description: "Local snapshot JSON" },
    sources: {
      type: "string",
      description:
        "Collectors or alias (all, tracks, albums, artists, lrclib, itunes, deezer, wikipedia, lastfm, musicbrainz, culture)",
    },
    limit: { type: "string", alias: "l", description: "Max entities per scope" },
    budget: { type: "string", description: "Max total network requests" },
    concurrency: { type: "string", description: "Per-host concurrency pool (1-6, default: 3)" },
    progress: {
      type: "string",
      description: "Progress output on stderr: auto | bar | json | none (default: auto)",
    },
    quiet: { type: "boolean", alias: "q", description: "Silence stderr progress output" },
    refresh: { type: "boolean", description: "Ignore 30-day cache TTL" },
  },
  async run({ args }) {
    const target = String(args.target);
    await executeAction(args, target, async () => {
      const progressMode = args.quiet
        ? "none"
        : (parseEnumFlag(
            args.progress,
            "--progress",
            ["auto", "bar", "json", "none"] as const,
            "auto",
          ) as ProgressMode);
      const reporter = createProgressReporter(progressMode);
      try {
        const res = await workflowEnrich({
          target,
          sourcePath: args.source,
          sourcesSpec: args.sources,
          limit: parseIntFlag(args.limit, "--limit", { min: 1 }),
          budget: parseIntFlag(args.budget, "--budget", { min: 0 }),
          concurrency: parseIntFlag(args.concurrency, "--concurrency", { min: 1, max: 6 }),
          refresh: Boolean(args.refresh),
          onProgress: reporter.onSummaryLine,
          onProgressEvent: reporter.onEvent,
        });
        reporter.finish();
        emitSuccess(args, res, () => formatEnrichHuman(res.runs, res.totalRequests));
      } finally {
        reporter.finish();
      }
    });
  },
});

export const cacheCommand = defineCommand({
  meta: { name: "cache", description: "Manage per-source enrichment cache" },
  subCommands: {
    clear: defineCommand({
      meta: { name: "clear", description: "Clear cached collector records" },
      args: {
        ...commonOutputArgs,
        scope: { type: "string", description: "tracks | albums | artists | all (default: all)" },
      },
      async run({ args }) {
        await executeAction(args, undefined, async () => {
          const scope = parseEnumFlag(
            args.scope,
            "--scope",
            ["tracks", "albums", "artists", "all"] as const,
            "all",
          ) as CacheScope | "all";
          const res = await workflowCacheClear({ scope });
          emitSuccess(
            args,
            res,
            () => `Cleared ${res.clearedFiles} cache files (${res.scopes.join(", ")}).`,
          );
        });
      },
    }),
  },
});

export const analyzeCommand = defineCommand({
  meta: {
    name: "analyze",
    description: "Compile compact AnalysisPack and detect/auto-patch conflicts",
  },
  args: {
    ...commonOutputArgs,
    target: {
      type: "positional",
      required: true,
      description: "Playlist ID, top:4w|6m|1y, liked, or demo",
    },
    source: { type: "string", alias: "s", description: "Local snapshot JSON" },
    output: { type: "string", alias: "o", description: "Write AnalysisPack JSON to file" },
    enrich: { type: "boolean", description: "Run enrich before compiling analysis" },
    sources: { type: "string", description: "Collectors for --enrich (default: all)" },
    refresh: { type: "boolean", description: "Ignore 30-day cache TTL when using --enrich" },
    progress: {
      type: "string",
      description: "Progress output on stderr when using --enrich: auto | bar | json | none",
    },
    quiet: { type: "boolean", alias: "q", description: "Silence stderr progress output" },
    view: {
      type: "string",
      description: "JSON payload view: full | summary | hierarchy | conflicts (default: full)",
    },
  },
  async run({ args }) {
    const target = String(args.target);
    await executeAction(args, target, async () => {
      const progressMode = args.quiet
        ? "none"
        : (parseEnumFlag(
            args.progress,
            "--progress",
            ["auto", "bar", "json", "none"] as const,
            "auto",
          ) as ProgressMode);
      const reporter = createProgressReporter(progressMode);
      try {
        const res = await workflowAnalyze({
          target,
          sourcePath: args.source,
          outputPath: args.output,
          enrich: Boolean(args.enrich),
          sourcesSpec: args.sources,
          refresh: Boolean(args.refresh),
          onProgress: reporter.onSummaryLine,
          onProgressEvent: reporter.onEvent,
        });
        reporter.finish();
        const view = parseEnumFlag(
          args.view,
          "--view",
          ["full", "summary", "hierarchy", "conflicts"] as const,
          "full",
        );
        const payload =
          view === "conflicts"
            ? {
                playlist: res.analysis.playlist,
                manifest: res.analysis.manifest,
                conflicts: res.analysis.conflicts,
                ...(res.savedTo ? { savedTo: res.savedTo } : {}),
                nextActions: res.nextActions,
              }
            : view === "summary"
              ? {
                  playlist: res.analysis.playlist,
                  manifest: res.analysis.manifest,
                  stats: res.analysis.stats,
                  globalMotifs: res.analysis.globalMotifs,
                  orderAnalysis: res.analysis.orderAnalysis,
                  conflicts: res.analysis.conflicts,
                  ...(res.savedTo ? { savedTo: res.savedTo } : {}),
                  nextActions: res.nextActions,
                }
              : view === "hierarchy"
                ? {
                    playlist: res.analysis.playlist,
                    manifest: res.analysis.manifest,
                    stats: res.analysis.stats,
                    globalMotifs: res.analysis.globalMotifs,
                    orderAnalysis: res.analysis.orderAnalysis,
                    hierarchy: res.analysis.hierarchy,
                    conflicts: res.analysis.conflicts,
                    ...(res.savedTo ? { savedTo: res.savedTo } : {}),
                    nextActions: res.nextActions,
                  }
                : res;
        emitSuccess(args, payload, () =>
          view === "hierarchy"
            ? formatHierarchyHuman(res.analysis, res.savedTo)
            : formatAnalyzeHuman(res.analysis, res.savedTo),
        );
      } finally {
        reporter.finish();
      }
    });
  },
});

export const patchCommand = defineCommand({
  meta: {
    name: "patch",
    description: "Save a persistent conflict, genre, or cultural metadata override",
  },
  args: {
    ...commonOutputArgs,
    trackId: { type: "positional", required: true, description: "Spotify track/artist/album ID" },
    scope: {
      type: "string",
      description: "Entity scope: track | artist | album (default: track)",
    },
    tags: { type: "string", description: "Comma-separated override genre/scene tags" },
    "cultural-tags": {
      type: "string",
      description: "Comma-separated cultural/scene tags (e.g. queer-anthem,sadcore)",
    },
    year: { type: "string", description: "Override release year (YYYY)" },
    summary: { type: "string", description: "1-2 sentence vibe/cultural summary" },
    reason: { type: "string", description: "Why this override was applied" },
    by: { type: "string", description: "Patch author: user | llm (default: user)" },
  },
  async run({ args }) {
    await executeAction(args, undefined, async () => {
      const scope = parseEnumFlag(
        args.scope,
        "--scope",
        ["track", "artist", "album"] as const,
        "track",
      );
      const tags = args.tags ? parseCsvList(args.tags) : undefined;
      const culturalTags = args["cultural-tags"] ? parseCsvList(args["cultural-tags"]) : undefined;
      const year = parseIntFlag(args.year, "--year", { min: 1900, max: 2100 });
      const source = parseEnumFlag(args.by, "--by", ["user", "llm"] as const, "user");
      const res = await workflowPatch({
        trackId: String(args.trackId),
        scope,
        tags,
        culturalTags,
        year,
        summary: args.summary,
        reason: args.reason,
        source,
      });
      emitSuccess(
        args,
        res,
        () => `Saved patch for ${res.patch.scope} ${res.patch.trackId} (${res.patch.updatedAt}).`,
      );
    });
  },
});
