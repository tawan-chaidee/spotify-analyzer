import { execFile } from "node:child_process";
import { resolve } from "node:path";

export const CLI_PATH = resolve("dist/app/cli.js");

export interface CliRunResult {
  status: number;
  stdout: string;
  stderr: string;
}

/**
 * Executes the compiled CLI (`dist/app/cli.js`) asynchronously in a child process.
 * Safe to call while hosting an in-process mock HTTP server on the same event loop.
 */
export function runCli(args: string[], env: Record<string, string> = {}): Promise<CliRunResult> {
  return new Promise((resolveRun) => {
    execFile(
      process.execPath,
      [CLI_PATH, ...args],
      { encoding: "utf8", env: { ...process.env, ...env } },
      (error, stdout, stderr) => {
        const status =
          error && typeof (error as { code?: unknown }).code === "number"
            ? Number((error as { code: number }).code)
            : error
              ? 1
              : 0;
        resolveRun({ status, stdout, stderr });
      },
    );
  });
}
