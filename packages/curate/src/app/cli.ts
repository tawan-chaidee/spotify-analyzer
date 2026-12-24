#!/usr/bin/env node

import { setDefaultResultOrder } from "node:dns";
import { createRequire } from "node:module";
import { defineCommand, runMain } from "citty";
import { installEpipeGuard } from "../harness/cli.ts";
import { analyzeCommand, cacheCommand, enrichCommand, patchCommand } from "./commands/curation.ts";
import {
  authCommand,
  inspectCommand,
  playlistsCommand,
  searchCommand,
} from "./commands/discovery.ts";
import {
  addTracksCommand,
  createPlaylistCommand,
  editPlaylistCommand,
  removeTracksCommand,
  reorderCommand,
  restoreCommand,
} from "./commands/mutations.ts";

setDefaultResultOrder("ipv4first");
installEpipeGuard();

const require = createRequire(import.meta.url);
const pkg = require("../../package.json") as { version?: string };

const main = defineCommand({
  meta: {
    name: "spotify-curate",
    version: pkg.version || "0.2.0",
    description:
      "Agent-first CLI and deterministic context harness for AI-assisted Spotify playlist curation.",
  },
  subCommands: {
    auth: authCommand,
    playlists: playlistsCommand,
    search: searchCommand,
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
