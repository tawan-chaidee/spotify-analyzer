import { ZodError } from "zod";
import { CliError, EXIT_CODES } from "../harness/cli.ts";
import { SpotifyApiError } from "../spotify/client.ts";

export { CliError, EXIT_CODES, type ExitCode } from "../harness/cli.ts";

export function classifyError(error: unknown, contextPlaylistId?: string): CliError {
  if (error instanceof CliError) return error;

  if (error instanceof ZodError) {
    const detail = error.issues
      .map((issue) => `${issue.path.join(".") || "document"}: ${issue.message}`)
      .join("; ");
    return new CliError({
      code: "VALIDATION_ERROR",
      message: detail || "Schema validation failed.",
      exitCode: EXIT_CODES.VALIDATION,
    });
  }

  if (error instanceof SpotifyApiError) {
    if (error.status === 401 || error.status === 403) {
      return new CliError({
        code: "SPOTIFY_AUTH_ERROR",
        message: error.message,
        exitCode: EXIT_CODES.AUTH,
        fixCommand: "spotify-curate auth login --client-id <CLIENT_ID>",
      });
    }
    if (error.status === 404) {
      return new CliError({
        code: "SPOTIFY_NOT_FOUND",
        message: error.message,
        exitCode: EXIT_CODES.NOT_FOUND,
      });
    }
    return new CliError({
      code: "SPOTIFY_UPSTREAM_ERROR",
      message: error.message,
      exitCode: EXIT_CODES.UPSTREAM,
    });
  }

  const errno = (error as NodeJS.ErrnoException)?.code;
  if (errno === "ENOENT") {
    return new CliError({
      code: "FILE_NOT_FOUND",
      message: error instanceof Error ? error.message : "File not found.",
      exitCode: EXIT_CODES.NOT_FOUND,
    });
  }

  const message = error instanceof Error ? error.message : String(error);

  if (/not connected|expired or was revoked/i.test(message)) {
    return new CliError({
      code: "AUTH_REQUIRED",
      message,
      exitCode: EXIT_CODES.AUTH,
      fixCommand: "spotify-curate auth login --client-id <CLIENT_ID>",
    });
  }

  if (/Playlist changed after the reorder plan/i.test(message)) {
    return new CliError({
      code: "SNAPSHOT_STALE",
      message,
      exitCode: EXIT_CODES.CONFLICT,
      fixCommand: contextPlaylistId
        ? `spotify-curate inspect ${contextPlaylistId} --output snapshot.json`
        : "spotify-curate inspect <PLAYLIST_ID> --output snapshot.json",
    });
  }

  return new CliError({
    code: "INVALID_REQUEST",
    message,
    exitCode: EXIT_CODES.VALIDATION,
  });
}
