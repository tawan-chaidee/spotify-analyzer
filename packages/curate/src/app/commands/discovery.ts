import { defineCommand } from "citty";
import { emitSuccess } from "../../harness/cli.ts";
import { formatInspectHuman, formatPlaylistsHuman } from "../format.ts";
import {
  workflowAuthLogin,
  workflowAuthStatus,
  workflowInspect,
  workflowPlaylists,
  workflowSearch,
} from "../workflows/index.ts";
import { commonOutputArgs, executeAction, parseEnumFlag, parseIntFlag } from "./shared.ts";

export const authCommand = defineCommand({
  meta: { name: "auth", description: "Manage Spotify PKCE authentication" },
  subCommands: {
    status: defineCommand({
      meta: { name: "status", description: "Check local Spotify session status" },
      args: { ...commonOutputArgs },
      async run({ args }) {
        await executeAction(args, undefined, async () => {
          const status = await workflowAuthStatus();
          const nextActions = status.connected
            ? ["spotify-curate playlists", "spotify-curate analyze top:6m --enrich"]
            : ["spotify-curate auth login --client-id <CLIENT_ID>"];
          const setupHint = status.connected
            ? undefined
            : "Create a Spotify Developer app (https://developer.spotify.com/dashboard) with Redirect URI http://127.0.0.1:43821/callback.";
          emitSuccess(
            args,
            { session: status, ...(setupHint ? { setupHint } : {}), nextActions },
            () =>
              status.connected
                ? `Connected (client ${status.clientId}, expires ${status.expiresAt})`
                : `Not connected (${status.configPath}). ${setupHint} Run: spotify-curate auth login --client-id <CLIENT_ID>`,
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
          const port = parseIntFlag(args.port, "--port", { min: 1, max: 65535 });
          const summary = await workflowAuthLogin({
            clientId,
            port,
            onAuthorizationUrl: (url) => {
              process.stderr.write(`Open this URL to authorize Spotify:\n${url}\n`);
            },
          });
          emitSuccess(
            args,
            { session: summary, nextActions: ["spotify-curate playlists"] },
            () => `Connected Spotify session (${summary.configPath})`,
          );
        });
      },
    }),
  },
});

export const playlistsCommand = defineCommand({
  meta: {
    name: "playlists",
    description: "List the signed-in user's Spotify playlists (and virtual targets)",
  },
  args: {
    ...commonOutputArgs,
    limit: {
      type: "string",
      alias: "l",
      description: "Max playlists to return (default: 50, max: 200)",
    },
  },
  async run({ args }) {
    await executeAction(args, undefined, async () => {
      const res = await workflowPlaylists({
        limit: parseIntFlag(args.limit, "--limit", { min: 1, max: 200 }),
      });
      emitSuccess(args, res, () => formatPlaylistsHuman(res.playlists));
    });
  },
});

export const inspectCommand = defineCommand({
  meta: {
    name: "inspect",
    description: "Inspect a Spotify target (playlist ID, top:4w|6m|1y, liked) or local snapshot",
  },
  args: {
    ...commonOutputArgs,
    target: {
      type: "positional",
      required: false,
      description:
        "Playlist ID/URL, top:4w|6m|1y, liked, or snapshot .json (optional with --source)",
    },
    source: { type: "string", alias: "s", description: "Read from local snapshot JSON file" },
    output: { type: "string", alias: "o", description: "Write normalized snapshot JSON to file" },
    limit: { type: "string", alias: "l", description: "Max tracks for top/liked targets" },
  },
  async run({ args }) {
    const target = String(args.target || "");
    await executeAction(args, target || undefined, async () => {
      const res = await workflowInspect({
        target,
        sourcePath: args.source,
        outputPath: args.output,
        limit: parseIntFlag(args.limit, "--limit", { min: 1 }),
      });
      emitSuccess(args, res, () => formatInspectHuman(res.playlist, res.savedTo));
    });
  },
});

export const searchCommand = defineCommand({
  meta: {
    name: "search",
    description: "Search Spotify catalog for verified track, album, or artist IDs",
  },
  args: {
    ...commonOutputArgs,
    query: {
      type: "positional",
      required: true,
      description: 'Search query (e.g. "No Surprises Radiohead")',
    },
    type: {
      type: "string",
      description: "Result type: track | album | artist (default: track)",
    },
    limit: { type: "string", alias: "l", description: "Max results (default: 5, max: 25)" },
  },
  async run({ args }) {
    await executeAction(args, undefined, async () => {
      const type = parseEnumFlag(
        args.type,
        "--type",
        ["track", "album", "artist"] as const,
        "track",
      );
      const limit = parseIntFlag(args.limit, "--limit", { min: 1, max: 25 });
      const extraQueries = Array.isArray(args._) ? args._.slice(1).map(String).filter(Boolean) : [];
      const queries = [String(args.query), ...extraQueries];

      if (queries.length === 1) {
        const res = await workflowSearch({ query: queries[0], type, limit });
        emitSuccess(args, res, () => {
          if (res.results.length === 0) return `No ${res.type} results for "${res.query}".`;
          return [
            `Search ${res.type}s for "${res.query}" (${res.results.length}):`,
            ...res.results.map((r, i) => {
              const by = r.artists?.length ? ` — ${r.artists.join(", ")}` : "";
              const alb = r.album ? ` (${r.album})` : "";
              return `${String(i + 1).padStart(2, " ")}. ${r.name}${by}${alb} — ${r.id}`;
            }),
          ].join("\n");
        });
        return;
      }

      const batches = await Promise.all(
        queries.map((query) => workflowSearch({ query, type, limit })),
      );
      emitSuccess(args, { type, queries, batches }, () =>
        batches
          .map((res) => {
            if (res.results.length === 0) return `No ${res.type} results for "${res.query}".`;
            return [
              `Search ${res.type}s for "${res.query}" (${res.results.length}):`,
              ...res.results.map((r, i) => {
                const by = r.artists?.length ? ` — ${r.artists.join(", ")}` : "";
                const alb = r.album ? ` (${r.album})` : "";
                return `${String(i + 1).padStart(2, " ")}. ${r.name}${by}${alb} — ${r.id}`;
              }),
            ].join("\n");
          })
          .join("\n\n"),
      );
    });
  },
});
