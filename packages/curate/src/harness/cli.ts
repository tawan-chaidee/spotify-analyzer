export const EXIT_CODES = {
  OK: 0,
  VALIDATION: 1,
  AUTH: 2,
  NOT_FOUND: 3,
  CONFLICT: 4,
  UPSTREAM: 5,
} as const;

export type ExitCode = (typeof EXIT_CODES)[keyof typeof EXIT_CODES];

export class CliError extends Error {
  readonly code: string;
  readonly exitCode: ExitCode;
  readonly fixCommand?: string;
  readonly details?: Record<string, unknown>;

  constructor(params: {
    code: string;
    message: string;
    exitCode: ExitCode;
    fixCommand?: string;
    details?: Record<string, unknown>;
  }) {
    super(params.message);
    this.name = "CliError";
    this.code = params.code;
    this.exitCode = params.exitCode;
    this.fixCommand = params.fixCommand;
    this.details = params.details;
  }
}

export interface OutputModeArgs {
  json?: boolean;
  human?: boolean;
}

export function installEpipeGuard(): void {
  process.stdout.on("error", (err: NodeJS.ErrnoException) => {
    if (err.code === "EPIPE") process.exit(0);
    throw err;
  });
}

export function wantsJson(args: OutputModeArgs): boolean {
  if (args.human) return false;
  if (args.json) return true;
  return !process.stdout.isTTY;
}

export function emitSuccess(
  args: OutputModeArgs,
  payload: Record<string, unknown>,
  renderHuman: () => string,
): void {
  if (wantsJson(args)) {
    process.stdout.write(`${JSON.stringify({ ok: true, ...payload }, null, 2)}\n`);
  } else {
    process.stdout.write(`${renderHuman().trimEnd()}\n`);
  }
}

export function emitError(args: OutputModeArgs, cliErr: CliError): void {
  if (wantsJson(args)) {
    process.stdout.write(
      `${JSON.stringify(
        {
          ok: false,
          error: {
            code: cliErr.code,
            message: cliErr.message,
            ...(cliErr.fixCommand ? { fixCommand: cliErr.fixCommand } : {}),
            ...(cliErr.details ? { details: cliErr.details } : {}),
          },
        },
        null,
        2,
      )}\n`,
    );
  } else {
    process.stderr.write(`Error [${cliErr.code}]: ${cliErr.message}\n`);
    if (cliErr.fixCommand) {
      process.stderr.write(`Fix: ${cliErr.fixCommand}\n`);
    }
  }
  process.exitCode = cliErr.exitCode || EXIT_CODES.VALIDATION;
}
