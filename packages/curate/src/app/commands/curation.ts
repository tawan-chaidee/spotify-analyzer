import { defineCommand } from "citty";
import { emitSuccess } from "../../harness/cli.ts";
import type { CacheScope } from "../../storage/paths.ts";
import { formatAnalyzeHuman, formatEnrichHuman } from "../format.ts";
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
    source: { type: "string", description: "Local snapshot JSON" },
    sources: {
      type: "string",
      description:
        "Collectors or alias (all, tracks, albums, artists, lrclib, itunes, deezer, wikipedia)",
    },
    limit: { type: "string", description: "Max entities per scope" },
    budget: { type: "string", description: "Max total network requests" },
    refresh: { type: "boolean", description: "Ignore 30-day cache TTL" },
  },
  async run({ args }) {
    const target = String(args.target);
    await executeAction(args, target, async () => {
      const res = await workflowEnrich({
        target,
        sourcePath: args.source,
        sourcesSpec: args.sources,
        limit: parseIntFlag(args.limit, "--limit", { min: 1 }),
        budget: parseIntFlag(args.budget, "--budget", { min: 0 }),
        refresh: Boolean(args.refresh),
        onProgress: (msg) => process.stderr.write(`${msg}\n`),
      });
      emitSuccess(args, res, () => formatEnrichHuman(res.runs, res.totalRequests));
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
    source: { type: "string", description: "Local snapshot JSON" },
    output: { type: "string", description: "Write AnalysisPack JSON to file" },
    view: {
      type: "string",
      description: "JSON payload view: full | summary | conflicts (default: full)",
    },
  },
  async run({ args }) {
    const target = String(args.target);
    await executeAction(args, target, async () => {
      const res = await workflowAnalyze({
        target,
        sourcePath: args.source,
        outputPath: args.output,
      });
      const view = parseEnumFlag(
        args.view,
        "--view",
        ["full", "summary", "conflicts"] as const,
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
                conflicts: res.analysis.conflicts,
                ...(res.savedTo ? { savedTo: res.savedTo } : {}),
                nextActions: res.nextActions,
              }
            : res;
      emitSuccess(args, payload, () => formatAnalyzeHuman(res.analysis, res.savedTo));
    });
  },
});

export const patchCommand = defineCommand({
  meta: { name: "patch", description: "Save a persistent conflict/metadata override for a track" },
  args: {
    ...commonOutputArgs,
    trackId: { type: "positional", required: true, description: "Spotify track ID" },
    tags: { type: "string", description: "Comma-separated override genre/scene tags" },
    year: { type: "string", description: "Override release year (YYYY)" },
    summary: { type: "string", description: "1-2 sentence track vibe/meaning summary" },
    reason: { type: "string", description: "Why this override was applied" },
    by: { type: "string", description: "Patch author: user | llm (default: user)" },
  },
  async run({ args }) {
    await executeAction(args, undefined, async () => {
      const tags = args.tags ? parseCsvList(args.tags) : undefined;
      const year = parseIntFlag(args.year, "--year", { min: 1900, max: 2100 });
      const source = parseEnumFlag(args.by, "--by", ["user", "llm"] as const, "user");
      const res = await workflowPatch({
        trackId: String(args.trackId),
        tags,
        year,
        summary: args.summary,
        reason: args.reason,
        source,
      });
      emitSuccess(
        args,
        res,
        () => `Saved patch for track ${res.patch.trackId} (${res.patch.updatedAt}).`,
      );
    });
  },
});
