import type { AnalysisPack, AnalyzedTrack, CatalogArtistNode } from "../../schemas.ts";
import { cleanAlbumTitleForSearch } from "../ref/taxonomy.ts";

export function buildCatalogHierarchy(
  items: AnalyzedTrack[],
  artists: AnalysisPack["artists"],
  albums: AnalysisPack["albums"],
): CatalogArtistNode[] {
  const artistByName = new Map<string, AnalysisPack["artists"][string]>();
  for (const artist of Object.values(artists)) {
    artistByName.set(artist.name, artist);
  }

  const artistGroups = new Map<
    string,
    {
      artistId: string;
      name: string;
      albums: Map<
        string,
        {
          albumIds: string[];
          name: string;
          year: number | null;
          label: string;
          genre: string;
          subgenres: string[];
          culturalTags: string[];
          description: string;
          extract: string;
          tracks: CatalogArtistNode["albums"][number]["tracks"];
        }
      >;
      positions: number[];
    }
  >();

  for (const item of items) {
    const primaryName = item.artists[0] || "Unknown artist";
    const artistMeta = artistByName.get(primaryName);
    const artistKey = artistMeta?.id || `name:${primaryName}`;

    let artistGroup = artistGroups.get(artistKey);
    if (!artistGroup) {
      artistGroup = {
        artistId: artistKey,
        name: primaryName,
        albums: new Map(),
        positions: [],
      };
      artistGroups.set(artistKey, artistGroup);
    }
    artistGroup.positions.push(item.position);

    const rawAlbumName = item.album?.name || "Unknown album";
    const canonicalAlbumName = cleanAlbumTitleForSearch(rawAlbumName) || rawAlbumName;
    const albumKey = canonicalAlbumName.toLowerCase();
    const albumMeta = item.album?.id ? albums[item.album.id] : undefined;

    let albumGroup = artistGroup.albums.get(albumKey);
    if (!albumGroup) {
      const yearFromRelease = albumMeta?.releaseDate
        ? Number(albumMeta.releaseDate.slice(0, 4)) || null
        : null;
      albumGroup = {
        albumIds: item.album?.id ? [item.album.id] : [],
        name: canonicalAlbumName,
        year: item.year ?? yearFromRelease,
        label: albumMeta?.label || item.album?.label || "",
        genre: albumMeta?.genre || "",
        subgenres: [...(albumMeta?.subgenres || [])],
        culturalTags: [...(albumMeta?.culturalTags || [])],
        description: albumMeta?.description || "",
        extract: albumMeta?.extract || "",
        tracks: [],
      };
      artistGroup.albums.set(albumKey, albumGroup);
    } else {
      if (item.album?.id && !albumGroup.albumIds.includes(item.album.id)) {
        albumGroup.albumIds.push(item.album.id);
      }
      if (!albumGroup.label && (albumMeta?.label || item.album?.label)) {
        albumGroup.label = albumMeta?.label || item.album?.label || "";
      }
      if (!albumGroup.genre && albumMeta?.genre) albumGroup.genre = albumMeta.genre;
      if (!albumGroup.description && albumMeta?.description) {
        albumGroup.description = albumMeta.description;
      }
      if (!albumGroup.extract && albumMeta?.extract) albumGroup.extract = albumMeta.extract;
      if (albumMeta?.subgenres?.length) {
        albumGroup.subgenres = [...new Set([...albumGroup.subgenres, ...albumMeta.subgenres])];
      }
      if (albumMeta?.culturalTags?.length) {
        albumGroup.culturalTags = [
          ...new Set([...albumGroup.culturalTags, ...albumMeta.culturalTags]),
        ];
      }
    }

    albumGroup.tracks.push({
      position: item.position,
      trackId: item.trackId,
      name: item.name,
      year: item.year,
      trackNumber: item.album?.trackNumber ?? null,
      ...(item.audio ? { audio: item.audio } : {}),
    });
  }

  return [...artistGroups.values()]
    .map((group): CatalogArtistNode => {
      const meta = artists[group.artistId];
      const albumNodes = [...group.albums.values()]
        .map((alb) => ({
          albumIds: alb.albumIds,
          name: alb.name,
          year: alb.year,
          ...(alb.label ? { label: alb.label } : {}),
          ...(alb.genre ? { genre: alb.genre } : {}),
          ...(alb.subgenres.length > 0 ? { subgenres: alb.subgenres } : {}),
          ...(alb.culturalTags.length > 0 ? { culturalTags: alb.culturalTags } : {}),
          ...(alb.description ? { description: alb.description } : {}),
          ...(alb.extract ? { extract: alb.extract } : {}),
          trackCount: alb.tracks.length,
          tracks: alb.tracks.sort((a, b) => a.position - b.position),
        }))
        .sort((a, b) => (a.year ?? 9999) - (b.year ?? 9999) || a.name.localeCompare(b.name));

      return {
        id: group.artistId,
        name: group.name,
        trackCount: group.positions.length,
        positions: group.positions,
        tags: meta?.tags || [],
        ...(meta?.subgenres?.length ? { subgenres: meta.subgenres } : {}),
        ...(meta?.culturalTags?.length ? { culturalTags: meta.culturalTags } : {}),
        ...(meta?.origin ? { origin: meta.origin } : {}),
        ...(meta?.description ? { description: meta.description } : {}),
        ...(meta?.extract ? { extract: meta.extract } : {}),
        albums: albumNodes,
      };
    })
    .sort((a, b) => b.trackCount - a.trackCount || a.name.localeCompare(b.name));
}
