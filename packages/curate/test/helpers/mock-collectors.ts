import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

export interface MockCollectorHits {
  spotify: number;
  lrclib: number;
  itunes: number;
  deezer: number;
  wikipedia: number;
}

export interface MockSpotifyTrack {
  id: string;
  uri: string;
  name: string;
  artists: Array<{ id: string; name: string }>;
  album: {
    id: string;
    name: string;
    album_type: string;
    release_date: string;
  };
  external_ids?: { isrc?: string };
  external_urls?: { spotify?: string };
}

export interface MockSpotifyWorldState {
  playlistId: string;
  playlistName: string;
  snapshotId: string;
  tracks: MockSpotifyTrack[];
  reorders: Array<{
    playlistId: string;
    rangeStart: number;
    insertBefore: number;
    rangeLength: number;
    snapshotId: string;
  }>;
  addedUris: string[];
  removedUris: string[];
  metadataEdits: Array<{ name?: string; description?: string; isPublic?: boolean }>;
  createdPlaylists: Array<{
    id: string;
    name: string;
    description: string;
    isPublic: boolean;
    uris: string[];
  }>;
}

export interface MockCollectorServer {
  baseUrl: string;
  hits: MockCollectorHits;
  spotify: MockSpotifyWorldState;
  resetSpotifyWorld: () => void;
  env: Record<string, string>;
  close: () => Promise<void>;
}

function defaultSpotifyTracks(): MockSpotifyTrack[] {
  return [
    {
      id: "trk-mystery",
      uri: "spotify:track:trk-mystery",
      name: "Mystery Closer",
      artists: [{ id: "art-beta", name: "Beta" }],
      album: {
        id: "alb-unknown",
        name: "Unknown EP",
        album_type: "single",
        release_date: "2022-09-10",
      },
      external_urls: { spotify: "https://open.spotify.com/track/trk-mystery" },
    },
    {
      id: "trk-middle",
      uri: "spotify:track:trk-middle",
      name: "Midnight Drive",
      artists: [{ id: "art-alpha", name: "Alpha" }],
      album: {
        id: "alb-debut",
        name: "Debut Album",
        album_type: "album",
        release_date: "2020-05-01",
      },
      external_ids: { isrc: "US1234567891" },
      external_urls: { spotify: "https://open.spotify.com/track/trk-middle" },
    },
    {
      id: "trk-opening",
      uri: "spotify:track:trk-opening",
      name: "Opening Sunrise",
      artists: [{ id: "art-alpha", name: "Alpha" }],
      album: {
        id: "alb-debut",
        name: "Debut Album",
        album_type: "album",
        release_date: "2020-05-01",
      },
      external_ids: { isrc: "US1234567890" },
      external_urls: { spotify: "https://open.spotify.com/track/trk-opening" },
    },
  ];
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const text = Buffer.concat(chunks).toString("utf8").trim();
  return text ? (JSON.parse(text) as Record<string, unknown>) : {};
}

/**
 * Starts a local 127.0.0.1 HTTP world-state server simulating Spotify, LRCLIB, iTunes,
 * Deezer, and Wikipedia so both Tier 1 E2E tests and Tier 2 multi-turn agent evals run
 * 100% hermetically without touching live APIs or user credentials.
 */
export async function startMockCollectorServer(): Promise<MockCollectorServer> {
  const hits: MockCollectorHits = {
    spotify: 0,
    lrclib: 0,
    itunes: 0,
    deezer: 0,
    wikipedia: 0,
  };

  const spotify: MockSpotifyWorldState = {
    playlistId: "pl-demo",
    playlistName: "Weekend Rotation",
    snapshotId: "snap-mock-1",
    tracks: defaultSpotifyTracks(),
    reorders: [],
    addedUris: [],
    removedUris: [],
    metadataEdits: [],
    createdPlaylists: [],
  };

  let snapshotCounter = 1;
  const resetSpotifyWorld = () => {
    snapshotCounter = 1;
    spotify.playlistName = "Weekend Rotation";
    spotify.snapshotId = "snap-mock-1";
    spotify.tracks = defaultSpotifyTracks();
    spotify.reorders = [];
    spotify.addedUris = [];
    spotify.removedUris = [];
    spotify.metadataEdits = [];
    spotify.createdPlaylists = [];
  };

  const server: Server = createServer(async (req, res) => {
    const url = new URL(req.url || "/", "http://127.0.0.1");
    const method = req.method || "GET";
    res.setHeader("content-type", "application/json");

    // --- Mock Spotify Web API ---
    if (url.pathname.startsWith("/spotify/")) {
      hits.spotify += 1;
      const sub = url.pathname.slice("/spotify".length);

      if (method === "GET" && sub === "/me/playlists") {
        res.end(
          JSON.stringify({
            items: [
              {
                id: spotify.playlistId,
                name: spotify.playlistName,
                owner: { id: "eval-user" },
                public: false,
                collaborative: false,
                tracks: { total: spotify.tracks.length },
                external_urls: {
                  spotify: `https://open.spotify.com/playlist/${spotify.playlistId}`,
                },
              },
              {
                id: "pl-chill",
                name: "Late Night Chill",
                owner: { id: "eval-user" },
                public: false,
                collaborative: false,
                tracks: { total: 12 },
                external_urls: {
                  spotify: "https://open.spotify.com/playlist/pl-chill",
                },
              },
              ...spotify.createdPlaylists.map((p) => ({
                id: p.id,
                name: p.name,
                owner: { id: "eval-user" },
                public: p.isPublic,
                collaborative: false,
                tracks: { total: p.uris.length },
                external_urls: { spotify: `https://open.spotify.com/playlist/${p.id}` },
              })),
            ],
            next: null,
          }),
        );
        return;
      }

      if (method === "POST" && sub === "/me/playlists") {
        const body = await readJsonBody(req);
        const id = `pl-created-${spotify.createdPlaylists.length + 1}`;
        const created = {
          id,
          name: String(body.name || "Untitled"),
          description: String(body.description || ""),
          isPublic: Boolean(body.public),
          uris: [] as string[],
        };
        spotify.createdPlaylists.push(created);
        res.end(
          JSON.stringify({
            id,
            name: created.name,
            external_urls: { spotify: `https://open.spotify.com/playlist/${id}` },
          }),
        );
        return;
      }

      const itemsMatch = sub.match(/^\/playlists\/([^/]+)\/items$/);
      if (itemsMatch) {
        const plId = decodeURIComponent(itemsMatch[1]);
        if (method === "GET") {
          res.end(
            JSON.stringify({
              items: spotify.tracks.map((track, idx) => ({
                added_at: `2026-12-01T10:0${idx}:00Z`,
                added_by: { id: "eval-user" },
                is_local: false,
                track,
              })),
              next: null,
            }),
          );
          return;
        }
        if (method === "POST") {
          const body = await readJsonBody(req);
          const uris = Array.isArray(body.uris) ? body.uris.map(String) : [];
          const targetPl = spotify.createdPlaylists.find((p) => p.id === plId);
          if (targetPl) {
            targetPl.uris.push(...uris);
            res.end(JSON.stringify({ snapshot_id: `snap-created-${uris.length}` }));
          } else {
            spotify.addedUris.push(...uris);
            const pos = typeof body.position === "number" ? body.position : spotify.tracks.length;
            const addedTracks: MockSpotifyTrack[] = uris.map((uri) => {
              const id = uri.replace(/^spotify:track:/, "");
              return {
                id,
                uri,
                name: `Added ${id}`,
                artists: [{ id: "art-added", name: "Guest" }],
                album: {
                  id: "alb-added",
                  name: "Added Single",
                  album_type: "single",
                  release_date: "2024-01-01",
                },
              };
            });
            spotify.tracks.splice(pos, 0, ...addedTracks);
            snapshotCounter += 1;
            spotify.snapshotId = `snap-mock-${snapshotCounter}`;
            res.end(JSON.stringify({ snapshot_id: spotify.snapshotId }));
          }
          return;
        }
        if (method === "DELETE") {
          const body = await readJsonBody(req);
          const rawItems = Array.isArray(body.items) ? body.items : [];
          const uris = rawItems
            .map((entry) =>
              entry && typeof entry === "object"
                ? String((entry as { uri?: unknown }).uri || "")
                : "",
            )
            .filter(Boolean);
          spotify.removedUris.push(...uris);
          const removeSet = new Set(uris);
          spotify.tracks = spotify.tracks.filter((t) => !removeSet.has(t.uri));
          snapshotCounter += 1;
          spotify.snapshotId = `snap-mock-${snapshotCounter}`;
          res.end(JSON.stringify({ snapshot_id: spotify.snapshotId }));
          return;
        }
        if (method === "PUT") {
          const body = await readJsonBody(req);
          const rangeStart = Number(body.range_start ?? 0);
          const insertBefore = Number(body.insert_before ?? 0);
          const rangeLength = Number(body.range_length ?? 1);
          const reqSnap = String(body.snapshot_id || "");

          spotify.reorders.push({
            playlistId: plId,
            rangeStart,
            insertBefore,
            rangeLength,
            snapshotId: reqSnap,
          });

          // Apply real Spotify range-move semantics to in-memory world state
          const slice = spotify.tracks.splice(rangeStart, rangeLength);
          const adjustedTarget =
            insertBefore > rangeStart ? insertBefore - rangeLength : insertBefore;
          spotify.tracks.splice(adjustedTarget, 0, ...slice);

          snapshotCounter += 1;
          spotify.snapshotId = `snap-mock-${snapshotCounter}`;
          res.end(JSON.stringify({ snapshot_id: spotify.snapshotId }));
          return;
        }
      }

      const metaMatch = sub.match(/^\/playlists\/([^/]+)$/);
      if (metaMatch) {
        const plId = decodeURIComponent(metaMatch[1]);
        if (method === "GET") {
          res.end(
            JSON.stringify({
              id: plId,
              name: spotify.playlistName,
              snapshot_id: spotify.snapshotId,
              owner: { id: "eval-user" },
            }),
          );
          return;
        }
        if (method === "PUT") {
          const body = await readJsonBody(req);
          if (typeof body.name === "string") spotify.playlistName = body.name;
          spotify.metadataEdits.push({
            ...(typeof body.name === "string" ? { name: body.name } : {}),
            ...(typeof body.description === "string" ? { description: body.description } : {}),
            ...(typeof body.public === "boolean" ? { isPublic: body.public } : {}),
          });
          res.statusCode = 204;
          res.end();
          return;
        }
      }

      res.statusCode = 404;
      res.end(
        JSON.stringify({ error: { message: `Unhandled mock Spotify route: ${method} ${sub}` } }),
      );
      return;
    }

    // --- Mock LRCLIB ---
    if (url.pathname.startsWith("/lrclib/get")) {
      hits.lrclib += 1;
      const track = url.searchParams.get("track_name") || "";
      if (track.includes("Opening") || track.includes("Midnight")) {
        res.end(
          JSON.stringify({
            plainLyrics:
              "Sunrise over the quiet street\nFirst step into the morning\nChorus lights up\nChorus shines bright\nWalking onward\nChorus lights up\nChorus shines bright\nPeaceful ending\nReady to begin",
          }),
        );
        return;
      }
      res.statusCode = 404;
      res.end(JSON.stringify({ message: "Not found" }));
      return;
    }

    if (url.pathname.startsWith("/lrclib/search")) {
      res.end(JSON.stringify([]));
      return;
    }

    // --- Mock iTunes ---
    if (url.pathname.startsWith("/itunes/search")) {
      hits.itunes += 1;
      const term = url.searchParams.get("term") || "";
      const entity = url.searchParams.get("entity");
      if (term.includes("Beta") || term.includes("Mystery") || term.includes("Unknown")) {
        res.end(JSON.stringify({ results: [] }));
        return;
      }
      if (entity === "song") {
        res.end(
          JSON.stringify({
            results: [
              {
                artistName: "Alpha",
                primaryGenreName: "Rock",
                releaseDate: "2020-05-01T00:00:00Z",
              },
            ],
          }),
        );
        return;
      }
      res.end(
        JSON.stringify({
          results: [
            {
              artistName: "Alpha",
              collectionName: "Debut Album",
              trackCount: 10,
              primaryGenreName: "Rock",
              copyright: "℗ 2020 Indie Label Records",
              collectionViewUrl: "https://music.apple.com/album/123",
            },
          ],
        }),
      );
      return;
    }

    // --- Mock Deezer ---
    if (url.pathname.startsWith("/deezer/")) {
      hits.deezer += 1;
      if (url.pathname.includes("/track/isrc:") || url.pathname.includes("/track/")) {
        const isSecond = url.pathname.endsWith("91");
        res.end(
          JSON.stringify({
            id: isSecond ? 1000 : 999,
            bpm: isSecond ? 128 : 118,
            gain: isSecond ? -5.8 : -7.2,
            release_date: "2020-05-01",
            preview: "https://cdn.example/preview.mp3",
          }),
        );
        return;
      }
      if (url.pathname.includes("/search/album")) {
        const q = url.searchParams.get("q") || "";
        if (q.includes("Beta") || q.includes("Unknown")) {
          res.end(JSON.stringify({ data: [] }));
          return;
        }
        res.end(
          JSON.stringify({
            data: [{ id: 555, title: "Debut Album", artist: { name: "Alpha" } }],
          }),
        );
        return;
      }
      if (url.pathname.includes("/album/")) {
        res.end(
          JSON.stringify({
            id: 555,
            title: "Debut Album",
            label: "Indie Label Records",
            record_type: "album",
            nb_tracks: 10,
            link: "https://www.deezer.com/album/555",
          }),
        );
        return;
      }
      res.end(JSON.stringify({ data: [] }));
      return;
    }

    // --- Mock Wikipedia ---
    if (url.pathname.startsWith("/wiki")) {
      hits.wikipedia += 1;
      const gsrsearch = url.searchParams.get("gsrsearch") || "";
      const titles = url.searchParams.get("titles") || "";
      if (gsrsearch.includes("Beta") || titles.includes("Beta") || gsrsearch.includes("Unknown")) {
        res.end(JSON.stringify({ query: { pages: {} } }));
        return;
      }
      if (gsrsearch.includes("album")) {
        res.end(
          JSON.stringify({
            query: {
              pages: {
                "2": {
                  title: "Debut Album",
                  description: "2020 studio album by Alpha",
                  extract: "Debut Album is the debut studio album by Alpha.",
                  categories: [{ title: "Category:Alternative rock albums" }],
                  pageprops: { wikibase_item: "Q456" },
                },
              },
            },
          }),
        );
        return;
      }
      res.end(
        JSON.stringify({
          query: {
            pages: {
              "1": {
                title: "Alpha (band)",
                description: "Alternative rock band",
                extract: "Alpha is an alternative rock band.",
                categories: [{ title: "Category:Alternative rock groups" }],
                pageprops: { wikibase_item: "Q123" },
              },
            },
          },
        }),
      );
      return;
    }

    res.statusCode = 404;
    res.end(JSON.stringify({ error: "unhandled" }));
  });

  await new Promise<void>((resolveListen) => server.listen(0, "127.0.0.1", resolveListen));
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  return {
    baseUrl,
    hits,
    spotify,
    resetSpotifyWorld,
    env: {
      SPOTIFY_API_URL: `${baseUrl}/spotify`,
      LRCLIB_API_URL: `${baseUrl}/lrclib`,
      ITUNES_API_URL: `${baseUrl}/itunes`,
      DEEZER_API_URL: `${baseUrl}/deezer`,
      WIKIPEDIA_API_URL: `${baseUrl}/wiki`,
      SPOTIFY_CURATE_FALLBACK_LANG: "en",
    },
    close: () =>
      new Promise<void>((resolveClose) => {
        server.close(() => resolveClose());
        server.closeAllConnections?.();
      }),
  };
}

export interface HermeticWorkspace {
  rootDir: string;
  dataDir: string;
  configDir: string;
  env: Record<string, string>;
  cleanup: () => Promise<void>;
}

/**
 * Creates a clean, disposable temp directory containing isolated `dataDir` and `configDir`
 * (pre-seeded with a mock Spotify session token so live user credentials are never touched).
 */
export async function createHermeticWorkspace(
  baseEnv: Record<string, string> = {},
): Promise<HermeticWorkspace> {
  const rootDir = await mkdtemp(join(tmpdir(), "spotify-curate-sandbox-"));
  const dataDir = join(rootDir, "data");
  const configDir = join(rootDir, "config");
  await mkdir(dataDir, { recursive: true, mode: 0o700 });
  await mkdir(configDir, { recursive: true, mode: 0o700 });

  await writeFile(
    join(configDir, "session.json"),
    JSON.stringify(
      {
        version: 1,
        clientId: "00000000000000000000000000000000",
        accessToken: "mock-eval-token",
        refreshToken: "mock-eval-refresh",
        expiresAt: 4_102_444_800_000,
        scope: "user-top-read playlist-read-private playlist-modify-private playlist-modify-public",
      },
      null,
      2,
    ),
    { mode: 0o600 },
  );

  return {
    rootDir,
    dataDir,
    configDir,
    env: {
      ...baseEnv,
      SPOTIFY_REORDER_DATA_DIR: dataDir,
      SPOTIFY_REORDER_CONFIG_DIR: configDir,
    },
    cleanup: () => rm(rootDir, { recursive: true, force: true }),
  };
}
