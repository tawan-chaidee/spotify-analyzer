import { emitError, type OutputModeArgs } from "../../harness/cli.ts";
import { CliError, classifyError, EXIT_CODES } from "../errors.ts";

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

export function parseOptionalBoolean(raw: unknown, flagName = "--public"): boolean | undefined {
  if (raw === undefined || raw === "") return undefined;
  if (raw === "true" || raw === true) return true;
  if (raw === "false" || raw === false) return false;
  throw new CliError({
    code: "INVALID_ARGUMENT",
    message: `Invalid value for ${flagName}: "${String(raw)}". Expected true or false.`,
    exitCode: EXIT_CODES.VALIDATION,
  });
}

export function parseIntFlag(
  raw: unknown,
  flagName: string,
  opts: { min?: number; max?: number } = {},
): number | undefined {
  if (raw === undefined || raw === "") return undefined;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed)) {
    throw new CliError({
      code: "INVALID_ARGUMENT",
      message: `Invalid integer for ${flagName}: "${String(raw)}".`,
      exitCode: EXIT_CODES.VALIDATION,
    });
  }
  if (opts.min !== undefined && parsed < opts.min) {
    throw new CliError({
      code: "INVALID_ARGUMENT",
      message: `${flagName} must be >= ${opts.min} (received ${parsed}).`,
      exitCode: EXIT_CODES.VALIDATION,
    });
  }
  if (opts.max !== undefined && parsed > opts.max) {
    throw new CliError({
      code: "INVALID_ARGUMENT",
      message: `${flagName} must be <= ${opts.max} (received ${parsed}).`,
      exitCode: EXIT_CODES.VALIDATION,
    });
  }
  return parsed;
}

export function parseEnumFlag<T extends string>(
  raw: unknown,
  flagName: string,
  allowed: readonly T[],
  fallback: T,
): T {
  if (raw === undefined || raw === "") return fallback;
  const value = String(raw);
  if (allowed.includes(value as T)) return value as T;
  throw new CliError({
    code: "INVALID_ARGUMENT",
    message: `Invalid value for ${flagName}: "${value}". Expected one of: ${allowed.join(", ")}.`,
    exitCode: EXIT_CODES.VALIDATION,
  });
}
