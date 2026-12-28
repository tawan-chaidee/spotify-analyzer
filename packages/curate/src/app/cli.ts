#!/usr/bin/env node

import { setDefaultResultOrder } from "node:dns";
import { readFileSync } from "node:fs";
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
import { schemaCommand } from "./commands/schema.ts";

setDefaultResultOrder("ipv4first");
installEpipeGuard();

declare const __CURATE_VERSION__: string | undefined;

function resolveCliVersion(): string {
  if (typeof __CURATE_VERSION__ === "string" && __CURATE_VERSION__.length > 0) {
    return __CURATE_VERSION__;
  }
  try {
    const raw = readFileSync(new URL("../../package.json", import.meta.url), "utf8");
    const pkg = JSON.parse(raw) as { version?: string };
    return pkg.version || "0.2.0";
  } catch {
    return "0.2.0";
  }
}

const main = defineCommand({
  meta: {
    name: "spotify-curate",
    version: resolveCliVersion(),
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
    schema: schemaCommand,
  },
});

runMain(main);
