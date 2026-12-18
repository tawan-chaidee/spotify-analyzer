#!/usr/bin/env node

import { setDefaultResultOrder } from "node:dns";
import { defineCommand, runMain } from "citty";
import { emitError, emitSuccess, installEpipeGuard, type OutputModeArgs } from "../harness/cli.ts";
import type { CacheScope } from "../storage/paths.ts";
import { classifyError } from "./errors.ts";
import {
  formatAnalyzeHuman,
  formatEnrichHuman,
  formatInspectHuman,
  formatPlaylistsHuman,
  formatReorderDryRunHuman,
} from "./format.ts";
import {
  workflowAddTracks,
  workflowAnalyze,
  workflowAuthLogin,
  workflowAuthStatus,
  workflowCacheClear,
  workflowCreatePlaylist,
  workflowEditPlaylist,
  workflowEnrich,
  workflowInspect,
  workflowPatch,
  workflowPlaylists,
  workflowRemoveTracks,
  workflowReorder,
  workflowRestore,
} from "./workflows.ts";

setDefaultResultOrder("ipv4first");
installEpipeGuard();

async function executeAction(
  args: OutputModeArgs,
  contextPlaylistId: string | undefined,
  fn: () => Promise<void>,
): Promise<void> {
  try {
    await fn();
  } catch (err) {
    emitError(args, classifyError(err, contextPlaylistId));
  }
}

const commonOutputArgs = {
  json: { type: "boolean", description: "Force structured JSON output" },
  human: { type: "boolean", description: "Force human-readable text output" },
} as const;

const authCommand = defineCommand({
  meta: { name: "auth", description: "Manage Spotify PKCE authentication" },
  subCommands: {
    status: defineCommand({
      meta: { name: "status", description: "Check local Spotify session status" },
      args: { ...commonOutputArgs },
      async run({ args }) {
        await executeAction(args, undefined, async () => {
          const status = await workflowAuthStatus();
          emitSuccess(args, { session: status }, () =>
            status.connected
              ? `Connected (client ${status.clientId}, expires ${status.expiresAt})`
              : `Not connected (${status.configPath})`,
          );
        });
      },
    }),
    login: defineCommand({
      meta: { name: "login", description: "Authorize with Spotify via PKCE" },
      args: {
        ...commonOutputArgs,
        "client-id": {
          type: "string",
          description: "32-char Spotify Client ID (or SPOTIFY_CLIENT_ID)",
        },
        port: { type: "string", description: "Local callback port (default 43821)" },
      },
      async run({ args }) {
        await executeAction(args, undefined, async () => {
          const clientId = String(args["client-id"] || process.env.SPOTIFY_CLIENT_ID || "");
          const port = args.port ? Number(args.port) : undefined;
          const summary = await workflowAuthLogin({
            clientId,
            port,
            onAuthorizationUrl: (url) => {
              process.stderr.write(`Open this URL to authorize Spotify:\n${url}\n`);
            },
          });
          emitSuccess(
            args,
            { session: summary },
            () => `Connected Spotify session (${summary.configPath})`,
          );
        });
      },
    }),
  },
});

const inspectCommand = defineCommand({
  meta: {
    name: "inspect",
    description: "Inspect a Spotify target (playlist ID, top:4w|6m|1y, liked) or local snapshot",
  },
  args: {
    ...commonOutputArgs,
    target: {
      type: "positional",
      required: true,
      description: "Playlist ID, playlist:<ID>, top:4w|6m|1y, liked, or demo",
    },
    source: { type: "string", description: "Read from local snapshot JSON file" },
    output: { type: "string", description: "Write normalized snapshot JSON to file" },
    limit: { type: "string", description: "Max tracks for top/liked targets" },
  },
  async run({ args }) {
    const target = String(args.target);
    await executeAction(args, target, async () => {
      const res = await workflowInspect({
        target,
        sourcePath: args.source,
        outputPath: args.output,
        limit: args.limit ? Number(args.limit) : undefined,
      });
      emitSuccess(args, res, () => formatInspectHuman(res.playlist, res.savedTo));
    });
  },
});

const enrichCommand = defineCommand({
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
        limit: args.limit ? Number(args.limit) : undefined,
        budget: args.budget ? Number(args.budget) : undefined,
        refresh: Boolean(args.refresh),
        onProgress: (msg) => process.stderr.write(`${msg}\n`),
      });
      emitSuccess(args, res, () => formatEnrichHuman(res.runs, res.totalRequests));
    });
  },
});

const cacheCommand = defineCommand({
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
          const scope = (args.scope || "all") as CacheScope | "all";
          if (!["tracks", "albums", "artists", "all"].includes(scope)) {
            throw new Error("`--scope` must be tracks, albums, artists, or all.");
          }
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

const analyzeCommand = defineCommand({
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
      const view = args.view || "full";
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

const patchCommand = defineCommand({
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
      const tags = args.tags
        ? String(args.tags)
            .split(",")
            .map((t) => t.trim())
            .filter(Boolean)
        : undefined;
      const year = args.year ? Number(args.year) : undefined;
      const source = args.by === "llm" ? "llm" : "user";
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

const createPlaylistCommand = defineCommand({
  meta: {
    name: "create-playlist",
    description: "Create a new private Spotify playlist from a snapshot and plan",
  },
  args: {
    ...commonOutputArgs,
    name: { type: "string", required: true, description: "New playlist name" },
    description: { type: "string", description: "Optional playlist description" },
    source: { type: "string", required: true, description: "Source snapshot JSON" },
    order: { type: "string", required: true, description: "Reorder plan JSON" },
    yes: { type: "boolean", description: "Execute live creation on Spotify" },
  },
  async run({ args }) {
    await executeAction(args, undefined, async () => {
      const res = await workflowCreatePlaylist({
        name: String(args.name),
        description: args.description,
        sourcePath: String(args.source),
        orderPath: String(args.order),
        yes: Boolean(args.yes),
      });
      emitSuccess(args, res, () =>
        res.dryRun
          ? `Dry run: would create private playlist "${res.name}" (${res.totalTracks} tracks). Pass --yes to create.`
          : `Created private playlist "${res.name}" (${res.totalTracks} tracks): ${res.url}`,
      );
    });
  },
});

const reorderCommand = defineCommand({
  meta: { name: "reorder", description: "Preview or safely apply a validated reorder plan" },
  args: {
    ...commonOutputArgs,
    playlistId: { type: "positional", required: true, description: "Spotify playlist ID or demo" },
    source: { type: "string", description: "Offline playlist snapshot JSON" },
    order: { type: "string", required: true, description: "Reorder plan JSON (or `-` for stdin)" },
    view: { type: "string", description: "Preview format: moves | final (default: moves)" },
    yes: { type: "boolean", description: "Apply live mutation (creates backup & verifies)" },
  },
  async run({ args }) {
    const playlistId = String(args.playlistId);
    await executeAction(args, playlistId, async () => {
      const view = args.view === "final" ? "final" : "moves";
      const res = await workflowReorder({
        playlistId,
        sourcePath: args.source,
        orderPath: String(args.order),
        view,
        yes: Boolean(args.yes),
      });
      emitSuccess(args, res, () =>
        res.dryRun
          ? formatReorderDryRunHuman({
              playlistName: res.playlist.name,
              playlistId: res.playlist.id,
              snapshotId: res.playlist.snapshotId,
              moveCount: res.moveCount,
              view: res.view,
              moves: res.moves,
              finalOrder: res.finalOrder,
            })
          : [
              `Applied ${res.appliedMoves} moves to ${res.playlistId}.`,
              `Previous snapshot: ${res.previousSnapshotId}`,
              `Current snapshot: ${res.snapshotId}`,
              `Live track-ID sequence verified: ${res.verified ? "yes" : "NO (mismatch!)"}`,
              `Backup: ${res.backupPath}`,
            ].join("\n"),
      );
    });
  },
});

const restoreCommand = defineCommand({
  meta: { name: "restore", description: "Restore a live playlist order from a saved backup" },
  args: {
    ...commonOutputArgs,
    playlistId: { type: "positional", required: true, description: "Spotify playlist ID" },
    source: { type: "string", description: "Offline current snapshot JSON (dry-run)" },
    backup: { type: "string", required: true, description: "Saved backup snapshot JSON" },
    yes: { type: "boolean", description: "Apply restore to live Spotify playlist" },
  },
  async run({ args }) {
    const playlistId = String(args.playlistId);
    await executeAction(args, playlistId, async () => {
      const res = await workflowRestore({
        playlistId,
        sourcePath: args.source,
        backupPath: String(args.backup),
        yes: Boolean(args.yes),
      });
      emitSuccess(args, res, () =>
        res.dryRun
          ? `Dry run restore for ${res.playlist.name}: ${res.moveCount} moves needed. Pass --yes to apply.`
          : `Restored ${res.playlistId} in ${res.appliedMoves} moves (pre-restore backup: ${res.backupPath}).`,
      );
    });
  },
});

const playlistsCommand = defineCommand({
  meta: {
    name: "playlists",
    description: "List the signed-in user's Spotify playlists (and virtual targets)",
  },
  args: {
    ...commonOutputArgs,
    limit: { type: "string", description: "Max playlists to return (default: 50, max: 200)" },
  },
  async run({ args }) {
    await executeAction(args, undefined, async () => {
      const res = await workflowPlaylists({
        limit: args.limit ? Number(args.limit) : undefined,
      });
      emitSuccess(args, res, () => formatPlaylistsHuman(res.playlists));
    });
  },
});

const addTracksCommand = defineCommand({
  meta: {
    name: "add-tracks",
    description: "Add tracks to a Spotify playlist (dry-run by default; pass --yes to apply)",
  },
  args: {
    ...commonOutputArgs,
    playlistId: { type: "positional", required: true, description: "Spotify playlist ID" },
    tracks: {
      type: "string",
      required: true,
      description: "Comma-separated Spotify track IDs, URLs, or URIs",
    },
    position: { type: "string", description: "Optional 0-indexed insertion position" },
    source: { type: "string", description: "Optional local snapshot JSON for dry-run" },
    yes: { type: "boolean", description: "Apply addition to live Spotify playlist" },
  },
  async run({ args }) {
    const playlistId = String(args.playlistId);
    await executeAction(args, playlistId, async () => {
      const tracks = String(args.tracks)
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await workflowAddTracks({
        playlistId,
        tracks,
        position: args.position !== undefined ? Number(args.position) : undefined,
        sourcePath: args.source,
        yes: Boolean(args.yes),
      });
      emitSuccess(args, res, () =>
        res.dryRun
          ? `Dry run: would add ${res.urisToAdd.length} track(s) to ${res.playlistName} (${res.playlistId}). Pass --yes to apply.`
          : `Added ${res.addedCount} track(s) to ${res.playlistName} (backup: ${res.backupPath}). Undo: ${res.undoCommand}`,
      );
    });
  },
});

const removeTracksCommand = defineCommand({
  meta: {
    name: "remove-tracks",
    description: "Remove tracks from a Spotify playlist (dry-run by default; pass --yes to delete)",
  },
  args: {
    ...commonOutputArgs,
    playlistId: { type: "positional", required: true, description: "Spotify playlist ID" },
    tracks: {
      type: "string",
      required: true,
      description: "Comma-separated Spotify track IDs, URLs, or URIs to remove",
    },
    source: { type: "string", description: "Optional local snapshot JSON for dry-run" },
    yes: { type: "boolean", description: "Apply deletion to live Spotify playlist" },
  },
  async run({ args }) {
    const playlistId = String(args.playlistId);
    await executeAction(args, playlistId, async () => {
      const tracks = String(args.tracks)
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await workflowRemoveTracks({
        playlistId,
        tracks,
        sourcePath: args.source,
        yes: Boolean(args.yes),
      });
      emitSuccess(args, res, () =>
        res.dryRun
          ? [
              `Dry run: would remove ${res.removeCount} track(s) from ${res.playlistName} (${res.playlistId}):`,
              ...res.tracksToRemove.map(
                (t) => `  #${t.position + 1} ${t.name} — ${t.artists.join(", ")} (${t.trackId})`,
              ),
              "Pass --yes to delete.",
            ].join("\n")
          : `Removed ${res.removedCount} track(s) from ${res.playlistName} (backup: ${res.backupPath}). Undo: ${res.undoCommand}`,
      );
    });
  },
});

const editPlaylistCommand = defineCommand({
  meta: {
    name: "edit-playlist",
    description:
      "Edit a playlist's name, description, or visibility (dry-run by default; pass --yes to apply)",
  },
  args: {
    ...commonOutputArgs,
    playlistId: { type: "positional", required: true, description: "Spotify playlist ID" },
    name: { type: "string", description: "New playlist name" },
    description: { type: "string", description: "New playlist description" },
    public: { type: "string", description: "Visibility: true | false" },
    yes: { type: "boolean", description: "Apply metadata edit to live Spotify playlist" },
  },
  async run({ args }) {
    const playlistId = String(args.playlistId);
    await executeAction(args, playlistId, async () => {
      const isPublic =
        args.public === undefined
          ? undefined
          : args.public === "true"
            ? true
            : args.public === "false"
              ? false
              : undefined;
      const res = await workflowEditPlaylist({
        playlistId,
        name: args.name,
        description: args.description,
        isPublic,
        yes: Boolean(args.yes),
      });
      emitSuccess(args, res, () =>
        res.dryRun
          ? `Dry run: would update ${res.playlistName} (${res.playlistId}): ${JSON.stringify(res.changes)}. Pass --yes to apply.`
          : `Updated playlist ${res.playlistId}: ${JSON.stringify(res.changes)}`,
      );
    });
  },
});

const main = defineCommand({
  meta: {
    name: "spotify-curate",
    version: "0.2.0",
    description:
      "Agent-first CLI and deterministic context harness for AI-assisted Spotify playlist curation.",
  },
  subCommands: {
    auth: authCommand,
    playlists: playlistsCommand,
    inspect: inspectCommand,
    enrich: enrichCommand,
    cache: cacheCommand,
    analyze: analyzeCommand,
    patch: patchCommand,
    "create-playlist": createPlaylistCommand,
    "add-tracks": addTracksCommand,
    "remove-tracks": removeTracksCommand,
    "edit-playlist": editPlaylistCommand,
    reorder: reorderCommand,
    restore: restoreCommand,
  },
});

runMain(main);
