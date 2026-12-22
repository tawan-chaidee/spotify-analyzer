import type {
  PlaylistFilter,
  PlaylistSort,
  PlaylistSummary,
} from "../models/playlist";
import { createSearchIndex } from "./search";

export function filterAndSortPlaylists(
  playlists: PlaylistSummary[],
  options: {
    query: string;
    filter: PlaylistFilter;
    sort: PlaylistSort;
  },
): PlaylistSummary[] {
  const byAccess = playlists.filter((playlist) => {
    if (options.filter === "owned" && !playlist.isOwned) return false;
    if (options.filter === "followed" && playlist.isOwned) return false;
    return true;
  });

  const filtered = options.query.trim()
    ? createSearchIndex(byAccess, (playlist) => ({
        fields: [playlist.name, playlist.ownerName, playlist.description],
      })).search(options.query)
    : byAccess;

  if (options.sort === "name") {
    return [...filtered].sort((left, right) =>
      left.name.localeCompare(right.name),
    );
  }
  if (options.sort === "tracks") {
    return [...filtered].sort(
      (left, right) => right.trackCount - left.trackCount,
    );
  }
  return filtered;
}
