import { emitError, type OutputModeArgs } from "../../harness/cli.ts";
import { classifyError } from "../errors.ts";

export const commonOutputArgs = {
  json: { type: "boolean", description: "Force structured JSON output" },
  human: { type: "boolean", description: "Force human-readable text output" },
} as const;

export async function executeAction(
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

export function parseCsvList(raw: unknown): string[] {
  if (!raw) return [];
  return String(raw)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export function parseOptionalBoolean(raw: unknown): boolean | undefined {
  if (raw === "true") return true;
  if (raw === "false") return false;
  return undefined;
}
