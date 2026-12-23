import { appPath } from "../auth";

export const SHARE_HASH_PREFIX = "#share=";
const SHORT_SHARE_PATH_RE = /^\/s\/([A-Za-z0-9_-]{8,16})\/?$/;

export function shareHashPrefix(): string {
  return SHARE_HASH_PREFIX;
}

export function hasShareHash(): boolean {
  return window.location.hash.startsWith(SHARE_HASH_PREFIX);
}

export function readShareIdFromPath(
  pathname = window.location.pathname,
): string | null {
  const match = pathname.match(SHORT_SHARE_PATH_RE);
  return match ? match[1] : null;
}

export function hasShortSharePath(): boolean {
  return readShareIdFromPath() !== null;
}

export function clearShareHash(): void {
  window.history.replaceState({}, "", appPath());
}
