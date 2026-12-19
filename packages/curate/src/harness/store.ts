import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

export const DEFAULT_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export interface SourceRecord {
  source: string;
  fetchedAt: string;
  confidence?: "high" | "medium-high" | "medium" | "low";
  data: Record<string, unknown>;
}

export interface CachedEntity {
  id: string;
  sources: Record<string, SourceRecord>;
}

export interface EntitySignalStore {
  get(id: string): Promise<CachedEntity | null>;
  getMany(ids: string[]): Promise<Record<string, CachedEntity>>;
  saveSource(id: string, record: SourceRecord): Promise<CachedEntity>;
  isFresh(record: SourceRecord | undefined, maxAgeMs?: number): boolean;
  clear(): Promise<number>;
}

export interface PatchStore<TPatch extends { updatedAt: string }> {
  get(id: string): Promise<TPatch | null>;
  getAll(): Promise<Record<string, TPatch>>;
  save(id: string, patch: TPatch): Promise<TPatch>;
}

export interface EvidenceRepository<TScope extends string, TPatch extends { updatedAt: string }> {
  scope(name: TScope): EntitySignalStore;
  patches: PatchStore<TPatch>;
  clear(target?: TScope | "all"): Promise<{ clearedFiles: number; scopes: TScope[] }>;
}

function safeId(id: string): string {
  const cleaned = id.replaceAll(/[^a-zA-Z0-9_-]/g, "_");
  if (!cleaned) {
    throw new Error("Cache entry id must not be empty.");
  }
  return cleaned;
}

async function writeAtomicJson(target: string, data: unknown): Promise<void> {
  const temporary = `${target}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(temporary, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 });
  await rename(temporary, target);
}

export function createJsonEvidenceRepository<
  TScope extends string,
  TPatch extends { updatedAt: string },
>(config: {
  scopes: ReadonlyArray<TScope>;
  resolveScopeDir: (scope: TScope) => string;
  patchesDir: () => string;
  parseEntity: (id: string, raw: Record<string, unknown>) => CachedEntity | null;
  parsePatch: (raw: unknown) => TPatch | null;
  getPatchKey: (patch: TPatch) => string;
}): EvidenceRepository<TScope, TPatch> {
  const makeScopeStore = (scope: TScope): EntitySignalStore => {
    const filePath = (id: string) => join(config.resolveScopeDir(scope), `${safeId(id)}.json`);

    const get = async (id: string): Promise<CachedEntity | null> => {
      if (!id) return null;
      try {
        const raw = JSON.parse(await readFile(filePath(id), "utf8")) as Record<string, unknown>;
        return config.parseEntity(id, raw);
      } catch (error) {
        if ((error as NodeJS.ErrnoException)?.code === "ENOENT") return null;
        throw new Error(`Unable to read cached ${scope} entry for ${id}.`);
      }
    };

    const getMany = async (ids: string[]): Promise<Record<string, CachedEntity>> => {
      const unique = [...new Set(ids.filter(Boolean))];
      const entries = await Promise.all(unique.map(async (id) => [id, await get(id)] as const));
      const result: Record<string, CachedEntity> = {};
      for (const [id, entity] of entries) {
        if (entity && Object.keys(entity.sources).length > 0) {
          result[id] = entity;
        }
      }
      return result;
    };

    const saveLocks = new Map<string, Promise<unknown>>();

    const saveSource = (id: string, record: SourceRecord): Promise<CachedEntity> => {
      const prev = saveLocks.get(id) ?? Promise.resolve();
      const next = prev
        .catch(() => undefined)
        .then(async () => {
          const dir = config.resolveScopeDir(scope);
          await mkdir(dir, { recursive: true, mode: 0o700 });
          const existing = (await get(id)) || { id, sources: {} };
          const updated: CachedEntity = {
            id,
            sources: { ...existing.sources, [record.source]: record },
          };
          await writeAtomicJson(filePath(id), updated);
          return updated;
        });
      saveLocks.set(id, next);
      next.finally(() => {
        if (saveLocks.get(id) === next) saveLocks.delete(id);
      });
      return next;
    };

    const isFresh = (record: SourceRecord | undefined, maxAgeMs = DEFAULT_TTL_MS): boolean => {
      if (!record?.fetchedAt) return false;
      const ts = Date.parse(record.fetchedAt);
      return Number.isFinite(ts) && Date.now() - ts < maxAgeMs;
    };

    const clear = async (): Promise<number> => {
      const dir = config.resolveScopeDir(scope);
      let removed = 0;
      try {
        const files = await readdir(dir);
        for (const file of files) {
          if (!file.endsWith(".json")) continue;
          await rm(join(dir, file), { force: true });
          removed += 1;
        }
      } catch (error) {
        if ((error as NodeJS.ErrnoException)?.code !== "ENOENT") throw error;
      }
      return removed;
    };

    return { get, getMany, saveSource, isFresh, clear };
  };

  const scopeStores = new Map<TScope, EntitySignalStore>();
  for (const s of config.scopes) {
    scopeStores.set(s, makeScopeStore(s));
  }

  const patches: PatchStore<TPatch> = {
    async get(id: string): Promise<TPatch | null> {
      if (!id) return null;
      try {
        const raw = JSON.parse(
          await readFile(join(config.patchesDir(), `${safeId(id)}.json`), "utf8"),
        );
        return config.parsePatch(raw);
      } catch (error) {
        if ((error as NodeJS.ErrnoException)?.code === "ENOENT") return null;
        throw new Error(`Unable to read patch for ${id}.`);
      }
    },
    async getAll(): Promise<Record<string, TPatch>> {
      const dir = config.patchesDir();
      try {
        const files = await readdir(dir);
        const result: Record<string, TPatch> = {};
        for (const file of files) {
          if (!file.endsWith(".json")) continue;
          let raw: unknown;
          try {
            raw = JSON.parse(await readFile(join(dir, file), "utf8"));
          } catch {
            throw new Error(`Unable to parse patch file ${file}.`);
          }
          const parsed = config.parsePatch(raw);
          if (parsed) {
            result[config.getPatchKey(parsed)] = parsed;
          }
        }
        return result;
      } catch (error) {
        if ((error as NodeJS.ErrnoException)?.code === "ENOENT") return {};
        throw error;
      }
    },
    async save(id: string, patch: TPatch): Promise<TPatch> {
      const dir = config.patchesDir();
      await mkdir(dir, { recursive: true, mode: 0o700 });
      await writeAtomicJson(join(dir, `${safeId(id)}.json`), patch);
      return patch;
    },
  };

  return {
    scope(name: TScope): EntitySignalStore {
      const store = scopeStores.get(name);
      if (!store) throw new Error(`Unknown repository scope: ${name}`);
      return store;
    },
    patches,
    async clear(target: TScope | "all" = "all") {
      const targets: TScope[] = target === "all" ? [...config.scopes] : [target];
      let clearedFiles = 0;
      for (const s of targets) {
        clearedFiles += await this.scope(s).clear();
      }
      return { clearedFiles, scopes: targets };
    },
  };
}
