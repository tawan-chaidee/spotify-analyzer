import { defineCommand } from "citty";
import { emitSuccess } from "../../harness/cli.ts";
import {
  formatRemoveTracksDryRunHuman,
  formatReorderAppliedHuman,
  formatReorderDryRunHuman,
} from "../format.ts";
import {
  workflowAddTracks,
  workflowCreatePlaylist,
  workflowEditPlaylist,
  workflowRemoveTracks,
  workflowReorder,
  workflowRestore,
} from "../workflows/index.ts";
import { normalizePlaylistTarget } from "../workflows/shared.ts";
import {
  commonOutputArgs,
  executeAction,
  parseCsvList,
  parseEnumFlag,
  parseIntFlag,
  parseOptionalBoolean,
} from "./shared.ts";

export const createPlaylistCommand = defineCommand({
  meta: {
    name: "create-playlist",
    description:
      "Create a new private Spotify playlist from a snapshot (optional plan) or track IDs",
  },
  args: {
    ...commonOutputArgs,
    name: { type: "string", required: true, description: "New playlist name" },
    description: { type: "string", description: "Optional playlist description" },
    source: {
      type: "string",
      alias: "s",
      description: "Source snapshot JSON (clones order if --order omitted)",
    },
    order: {
      type: "string",
      description: "Optional ReorderPlan JSON file; run `schema reorder-plan` for shape",
    },
    tracks: {
      type: "string",
      description: "Comma-separated Spotify track IDs, URLs, or URIs (build from scratch)",
    },
    confirm: {
      type: "string",
      description: "Confirmation token returned by dry-run (required with --yes)",
    },
    yes: { type: "boolean", alias: "y", description: "Execute live creation on Spotify" },
  },
  async run({ args }) {
    await executeAction(args, undefined, async () => {
      const res = await workflowCreatePlaylist({
        name: String(args.name),
        description: args.description,
        sourcePath: args.source,
        orderPath: args.order,
        tracks: args.tracks ? parseCsvList(args.tracks) : undefined,
        yes: Boolean(args.yes),
        confirm: args.confirm,
      });
      emitSuccess(args, res, () =>
        res.dryRun
          ? `Dry run: would create private playlist "${res.name}" (${res.totalTracks} tracks). Pass --yes --confirm ${res.confirmToken} to create.`
          : `Created private playlist "${res.name}" (${res.totalTracks} tracks): ${res.url}`,
      );
    });
  },
});

export const addTracksCommand = defineCommand({
  meta: {
    name: "add-tracks",
    description: "Add tracks to a Spotify playlist (dry-run by default; pass --yes to apply)",
  },
  args: {
    ...commonOutputArgs,
    playlistId: {
      type: "positional",
      required: true,
      description: "Spotify playlist ID or URL",
    },
    tracks: {
      type: "string",
      required: true,
      description: "Comma-separated Spotify track IDs, URLs, or URIs",
    },
    position: { type: "string", description: "Optional 0-indexed insertion position" },
    source: { type: "string", alias: "s", description: "Optional local snapshot JSON for dry-run" },
    confirm: {
      type: "string",
      description: "Confirmation token returned by dry-run (required with --yes)",
    },
    yes: { type: "boolean", alias: "y", description: "Apply addition to live Spotify playlist" },
  },
  async run({ args }) {
    const playlistId = normalizePlaylistTarget(String(args.playlistId));
    await executeAction(args, playlistId, async () => {
      const res = await workflowAddTracks({
        playlistId,
        tracks: parseCsvList(args.tracks),
        position: parseIntFlag(args.position, "--position", { min: 0 }),
        sourcePath: args.source,
        yes: Boolean(args.yes),
        confirm: args.confirm,
      });
      emitSuccess(args, res, () =>
        res.dryRun
          ? [
              `Dry run: would add ${res.urisToAdd.length} track(s) to ${res.playlistName} (${res.playlistId}):`,
              ...res.urisToAdd.map((uri, i) => `  ${i + 1}. ${uri}`),
              `Pass --yes --confirm ${res.confirmToken} to apply.`,
            ].join("\n")
          : `Added ${res.addedCount} track(s) to ${res.playlistName} (backup: ${res.backupPath}). Undo: ${res.undoCommand}`,
      );
    });
  },
});

export const removeTracksCommand = defineCommand({
  meta: {
    name: "remove-tracks",
    description: "Remove tracks from a Spotify playlist (dry-run by default; pass --yes to delete)",
  },
  args: {
    ...commonOutputArgs,
    playlistId: {
      type: "positional",
      required: true,
      description: "Spotify playlist ID or URL",
    },
    tracks: {
      type: "string",
      required: true,
      description: "Comma-separated Spotify track IDs, URLs, or URIs to remove",
    },
    source: { type: "string", alias: "s", description: "Optional local snapshot JSON for dry-run" },
    confirm: {
      type: "string",
      description: "Confirmation token returned by dry-run (required with --yes)",
    },
    yes: { type: "boolean", alias: "y", description: "Apply deletion to live Spotify playlist" },
  },
  async run({ args }) {
    const playlistId = normalizePlaylistTarget(String(args.playlistId));
    await executeAction(args, playlistId, async () => {
      const res = await workflowRemoveTracks({
        playlistId,
        tracks: parseCsvList(args.tracks),
        sourcePath: args.source,
        yes: Boolean(args.yes),
        confirm: args.confirm,
      });
      emitSuccess(args, res, () =>
        res.dryRun
          ? formatRemoveTracksDryRunHuman(res)
          : `Removed ${res.removedCount} track(s) from ${res.playlistName} (backup: ${res.backupPath}). Undo: ${res.undoCommand}`,
      );
    });
  },
});

export const editPlaylistCommand = defineCommand({
  meta: {
    name: "edit-playlist",
    description:
      "Edit a playlist's name, description, or visibility (dry-run by default; pass --yes to apply)",
  },
  args: {
    ...commonOutputArgs,
    playlistId: {
      type: "positional",
      required: true,
      description: "Spotify playlist ID or URL",
    },
    name: { type: "string", description: "New playlist name" },
    description: { type: "string", description: "New playlist description" },
    public: { type: "string", description: "Visibility: true | false" },
    confirm: {
      type: "string",
      description: "Confirmation token returned by dry-run (required with --yes)",
    },
    yes: {
      type: "boolean",
      alias: "y",
      description: "Apply metadata edit to live Spotify playlist",
    },
  },
  async run({ args }) {
    const playlistId = normalizePlaylistTarget(String(args.playlistId));
    await executeAction(args, playlistId, async () => {
      const res = await workflowEditPlaylist({
        playlistId,
        name: args.name,
        description: args.description,
        isPublic: parseOptionalBoolean(args.public, "--public"),
        yes: Boolean(args.yes),
        confirm: args.confirm,
      });
      emitSuccess(args, res, () =>
        res.dryRun
          ? `Dry run: would update ${res.playlistName} (${res.playlistId}): ${JSON.stringify(res.changes)}. Pass --yes --confirm ${res.confirmToken} to apply.`
          : `Updated playlist ${res.playlistId}: ${JSON.stringify(res.changes)}`,
      );
    });
  },
});

export const reorderCommand = defineCommand({
  meta: { name: "reorder", description: "Preview or safely apply a validated reorder plan" },
  args: {
    ...commonOutputArgs,
    playlistId: {
      type: "positional",
      required: false,
      description: "Spotify playlist ID, URL, or demo (optional when --source is provided)",
    },
    source: { type: "string", alias: "s", description: "Offline playlist snapshot JSON" },
    order: {
      type: "string",
      required: true,
      description:
        "ReorderPlan JSON (`{schemaVersion:1, playlistId, desiredOrder:[...]}`) or `-`; run `schema reorder-plan`",
    },
    view: { type: "string", description: "Human preview format: moves | final (default: moves)" },
    confirm: {
      type: "string",
      description: "Confirmation token returned by dry-run (required with --yes)",
    },
    yes: {
      type: "boolean",
      alias: "y",
      description: "Apply live mutation (creates backup & verifies)",
    },
  },
  async run({ args }) {
    const playlistId = normalizePlaylistTarget(String(args.playlistId || ""));
    await executeAction(args, playlistId || undefined, async () => {
      const view = parseEnumFlag(args.view, "--view", ["moves", "final"] as const, "moves");
      const res = await workflowReorder({
        playlistId,
        sourcePath: args.source,
        orderPath: String(args.order),
        view,
        yes: Boolean(args.yes),
        confirm: args.confirm,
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
              orderDiff: res.orderDiff,
              confirmToken: res.confirmToken,
            })
          : formatReorderAppliedHuman(res),
      );
    });
  },
});

export const restoreCommand = defineCommand({
  meta: { name: "restore", description: "Restore a live playlist order from a saved backup" },
  args: {
    ...commonOutputArgs,
    playlistId: {
      type: "positional",
      required: false,
      description: "Spotify playlist ID or URL (optional when --source is provided)",
    },
    source: {
      type: "string",
      alias: "s",
      description: "Offline current snapshot JSON (dry-run)",
    },
    backup: { type: "string", required: true, description: "Saved backup snapshot JSON" },
    confirm: {
      type: "string",
      description: "Confirmation token returned by dry-run (required with --yes)",
    },
    yes: { type: "boolean", alias: "y", description: "Apply restore to live Spotify playlist" },
  },
  async run({ args }) {
    const playlistId = normalizePlaylistTarget(String(args.playlistId || ""));
    await executeAction(args, playlistId || undefined, async () => {
      const res = await workflowRestore({
        playlistId,
        sourcePath: args.source,
        backupPath: String(args.backup),
        yes: Boolean(args.yes),
        confirm: args.confirm,
      });
      emitSuccess(args, res, () =>
        res.dryRun
          ? `Dry run restore for ${res.playlist.name}: ${res.moveCount} moves needed. Pass --yes --confirm ${res.confirmToken} to apply.`
          : `Restored ${res.playlistId} in ${res.appliedMoves} moves (pre-restore backup: ${res.backupPath}).`,
      );
    });
  },
});
