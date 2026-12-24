// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  isChunkLoadError,
  toUserErrorMessage,
  tryRecoverChunkError,
} from "../../src/services/errors";

describe("error sanitization and chunk recovery", () => {
  const originalLocation = window.location;
  let reloadMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    sessionStorage.clear();
    reloadMock = vi.fn();
    vi.spyOn(console, "error").mockImplementation(() => {});
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { ...originalLocation, reload: reloadMock },
    });
  });

  afterEach(() => {
    Object.defineProperty(window, "location", {
      configurable: true,
      value: originalLocation,
    });
    vi.restoreAllMocks();
  });

  it("detects stale chunk errors across Safari, Chrome, and Firefox", () => {
    expect(
      isChunkLoadError(
        new TypeError(
          "'text/html' is not a valid JavaScript MIME type for module script 'https://app.example/assets/share-old.js'",
        ),
      ),
    ).toBe(true);
    expect(
      isChunkLoadError(new TypeError("Importing a module script failed.")),
    ).toBe(true);
    expect(
      isChunkLoadError(
        new TypeError("Failed to fetch dynamically imported module"),
      ),
    ).toBe(true);
    expect(isChunkLoadError(new Error("This share link has expired."))).toBe(
      false,
    );
  });

  it("reloads once on a chunk error and respects the cooldown to prevent loops", () => {
    const err = new TypeError(
      "'text/html' is not a valid JavaScript MIME type for module script 'https://app.example/assets/share-old.js'",
    );

    expect(tryRecoverChunkError(err, 100_000)).toBe(true);
    expect(reloadMock).toHaveBeenCalledTimes(1);

    // Within 10s cooldown -> does not loop.
    expect(tryRecoverChunkError(err, 105_000)).toBe(false);
    expect(reloadMock).toHaveBeenCalledTimes(1);

    // After 10s cooldown -> allowed again.
    expect(tryRecoverChunkError(err, 111_000)).toBe(true);
    expect(reloadMock).toHaveBeenCalledTimes(2);
  });

  it("hides technical runtime errors and URLs while preserving domain error messages", () => {
    const chunkErr = new TypeError(
      "'text/html' is not a valid JavaScript MIME type for module script 'https://app.example/assets/share-old.js'",
    );
    expect(toUserErrorMessage(chunkErr, "Unable to create share link.")).toBe(
      "A newer version of the app is available. Please refresh the page.",
    );
    expect(reloadMock).toHaveBeenCalledTimes(1);

    expect(
      toUserErrorMessage(new TypeError("Load failed"), "Fallback"),
    ).toBe("Couldn’t reach the server. Check your connection and try again.");

    expect(
      toUserErrorMessage(
        new TypeError("Cannot read properties of undefined (reading 'id')"),
        "Unable to load rankings.",
      ),
    ).toBe("Unable to load rankings.");

    expect(
      toUserErrorMessage(
        new Error("Request failed for https://secret.example/internal"),
        "Unable to create share link.",
      ),
    ).toBe("Unable to create share link.");

    expect(
      toUserErrorMessage(
        new Error("This share link has expired or does not exist."),
        "Invalid share link.",
      ),
    ).toBe("This share link has expired or does not exist.");
  });
});
