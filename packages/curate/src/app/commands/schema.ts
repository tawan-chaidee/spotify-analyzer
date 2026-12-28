import { defineCommand } from "citty";
import { z } from "zod";
import { CliError, EXIT_CODES, emitSuccess } from "../../harness/cli.ts";
import { BatchPatchEntrySchema, PlaylistDocumentSchema, ReorderPlanSchema } from "../../schemas.ts";
import { commonOutputArgs, executeAction } from "./shared.ts";

interface SchemaDescriptor {
  name: string;
  summary: string;
  usedBy: string[];
  buildJsonSchema: () => Record<string, unknown>;
  examples: Record<string, unknown>;
  notes: string[];
}

const SCHEMA_REGISTRY: Record<string, SchemaDescriptor> = {
  "reorder-plan": {
    name: "reorder-plan",
    summary:
      "JSON payload accepted by `reorder --order <FILE|->` and `create-playlist --order <FILE>`.",
    usedBy: ["reorder --order", "create-playlist --order"],
    buildJsonSchema: () => ({
      ...(z.toJSONSchema(ReorderPlanSchema) as Record<string, unknown>),
      anyOf: [{ required: ["desiredOrder"] }, { required: ["desiredTrackIds"] }],
    }),
    examples: {
      byPosition: {
        schemaVersion: 1,
        playlistId: "demo-playlist",
        baseSnapshotId: "demo-snapshot-001",
        desiredOrder: [1, 0, 2, 3, 4],
      },
      byTrackId: {
        schemaVersion: 1,
        playlistId: "37i9dQZF1DXcBWIGoYBM5M",
        desiredTrackIds: ["4uLU6hMCjMI75M1A2tKUQC", "7GhIk7Il098yCjg4BQjzvb"],
      },
    },
    notes: [
      "Provide either `desiredOrder` (0-based original track positions, 0..N-1) or `desiredTrackIds` (1:1 permutation of trackId values or spotify:track:<id> URIs).",
      "Prefer `desiredOrder` when a playlist contains duplicate tracks or items without Spotify track IDs.",
    ],
  },
  "patch-batch": {
    name: "patch-batch",
    summary: "JSON array (or NDJSON lines) accepted by `patch --from <FILE|->`.",
    usedBy: ["patch --from"],
    buildJsonSchema: () =>
      z.toJSONSchema(z.array(BatchPatchEntrySchema)) as Record<string, unknown>,
    examples: {
      batchArray: [
        {
          id: "0OdUWJ0sBjDrqHygGUXeCF",
          scope: "artist",
          tags: ["indie-rock", "chamber-pop"],
          reason: "Resolve genre conflict across compilations",
        },
      ],
    },
    notes: [
      "Accepts either a JSON array of patch objects or newline-delimited JSON (one object per line).",
    ],
  },
  "playlist-snapshot": {
    name: "playlist-snapshot",
    summary:
      "Normalized playlist snapshot read/written by `--source <FILE>` and `inspect --output <FILE>`.",
    usedBy: ["inspect --output", "analyze --source", "enrich --source", "reorder --source"],
    buildJsonSchema: () =>
      z.toJSONSchema(PlaylistDocumentSchema, { io: "input" }) as Record<string, unknown>,
    examples: {
      minimal: {
        schemaVersion: 1,
        playlist: {
          id: "demo-playlist",
          name: "Demo Rotation",
          snapshotId: "snap-1",
        },
        items: [
          {
            position: 0,
            uri: "spotify:track:4uLU6hMCjMI75M1A2tKUQC",
            name: "Track One",
            artists: ["Artist A"],
          },
        ],
      },
    },
    notes: [
      "Item `position` values must be contiguous integers starting at 0.",
      "If `trackId` is omitted, it is automatically derived from `spotify:track:<id>` URIs.",
    ],
  },
};

export const SCHEMA_NAMES = Object.keys(SCHEMA_REGISTRY);

export const schemaCommand = defineCommand({
  meta: {
    name: "schema",
    description:
      "Print live JSON Schema and minimal examples for CLI file inputs (reorder-plan, patch-batch, playlist-snapshot)",
  },
  args: {
    ...commonOutputArgs,
    target: {
      type: "positional",
      required: false,
      description: `Schema name: ${SCHEMA_NAMES.join(" | ")} (omit to list all)`,
    },
  },
  async run({ args }) {
    await executeAction(args, undefined, async () => {
      const requested = args.target ? String(args.target).trim().toLowerCase() : "";
      if (!requested) {
        const schemas = SCHEMA_NAMES.map((key) => {
          const entry = SCHEMA_REGISTRY[key];
          return {
            name: entry.name,
            summary: entry.summary,
            usedBy: entry.usedBy,
          };
        });
        emitSuccess(
          args,
          {
            schemas,
            nextActions: SCHEMA_NAMES.map((name) => `spotify-curate schema ${name}`),
          },
          () =>
            [
              "Available CLI input schemas:",
              ...schemas.map((s) => `  ${s.name.padEnd(20, " ")} ${s.summary}`),
              "",
              "Inspect a schema: spotify-curate schema <name>",
            ].join("\n"),
        );
        return;
      }

      const entry = SCHEMA_REGISTRY[requested];
      if (!entry) {
        throw new CliError({
          code: "UNKNOWN_SCHEMA",
          message: `Unknown schema "${requested}". Available schemas: ${SCHEMA_NAMES.join(", ")}.`,
          exitCode: EXIT_CODES.VALIDATION,
          fixCommand: "spotify-curate schema",
        });
      }

      const jsonSchema = entry.buildJsonSchema();
      emitSuccess(
        args,
        {
          name: entry.name,
          summary: entry.summary,
          usedBy: entry.usedBy,
          jsonSchema,
          examples: entry.examples,
          notes: entry.notes,
          nextActions: [],
        },
        () =>
          [
            `Schema: ${entry.name}`,
            entry.summary,
            `Used by: ${entry.usedBy.join(", ")}`,
            "",
            "Notes:",
            ...entry.notes.map((n) => `  - ${n}`),
            "",
            "Examples:",
            JSON.stringify(entry.examples, null, 2),
            "",
            "JSON Schema:",
            JSON.stringify(jsonSchema, null, 2),
          ].join("\n"),
      );
    });
  },
});
