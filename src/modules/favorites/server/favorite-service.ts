import { getVideoSourceDetail, type VideoSourceAdapterOptions, type VideoSourceEndpoint } from "@/integrations/video-sources";
import { createDbAdapter } from "@/infrastructure/db/db-adapter";
import {
  createVideoSourceStore,
  getVideoSources,
  type VideoSourceStore,
} from "@/modules/admin/server/video-source-service";
import type { DbPort } from "@/shared/db/db-port";
import { createMediaSearchIndex } from "@/shared/media/search-index";

export interface StoredFavoriteRecord {
  cover: string;
  douban_id: number;
  original_episodes: number;
  index?: string;
  remarks: string;
  save_time: number;
  search_title: string;
  source_name: string;
  title: string;
  year: string;
}

export type FavoriteItem = StoredFavoriteRecord & {
  id: string;
  source: string;
};

export interface FavoriteServiceOptions {
  detailFetcher?: (
    source: VideoSourceEndpoint,
    id: string,
    options: Pick<VideoSourceAdapterOptions, "fetcher" | "timeoutMs">,
  ) => ReturnType<typeof getVideoSourceDetail>;
  fetcher?: VideoSourceAdapterOptions["fetcher"];
  now?: () => number;
  store?: FavoriteStore;
  timeoutMs?: number;
  userId: string;
  videoSourceStore?: VideoSourceStore;
}

export interface MigrateFavoriteInput {
  current: {
    id: string;
    source: string;
  };
  target: {
    id: string;
    source: string;
  };
}

export interface MigrateFavoriteOptions extends FavoriteServiceOptions {
  detail?: Awaited<ReturnType<typeof getVideoSourceDetail>>;
}

export type FavoriteStore = DbPort;

export class FavoriteValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FavoriteValidationError";
  }
}

interface FavoriteRow {
  user_id: unknown;
  source: unknown;
  resource_id: unknown;
  cover: unknown;
  douban_id: unknown;
  original_episodes: unknown;
  search_index: unknown;
  remarks: unknown;
  save_time: unknown;
  search_title: unknown;
  source_name: unknown;
  title: unknown;
  year: unknown;
}

const favoriteKeyDelimiter = ":";

export function createFavoriteStore(): FavoriteStore {
  return createDbAdapter();
}

export function createFavoriteKey(source: string, id: string) {
  return `${source.trim()}${favoriteKeyDelimiter}${id.trim()}`;
}

function defaultNowMs() {
  return Date.now();
}

function asObject(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new FavoriteValidationError("Request body must be an object.");
  }

  return input as Record<string, unknown>;
}

function readRequiredString(input: Record<string, unknown>, key: string) {
  const value = input[key];

  if (typeof value !== "string") {
    throw new FavoriteValidationError(`${key} is required.`);
  }

  const text = value.trim();
  if (!text) {
    throw new FavoriteValidationError(`${key} is required.`);
  }

  return text;
}

function readInt(value: unknown): number | null {
  const num = typeof value === "number" ? value : Number(value);
  return Number.isFinite(num) ? Math.trunc(num) : null;
}

function mapFavoriteRow(row: FavoriteRow): FavoriteItem | null {
  const source = typeof row.source === "string" ? row.source : "";
  const id = typeof row.resource_id === "string" ? row.resource_id : "";
  const saveTime = readInt(row.save_time);
  const doubanId = readInt(row.douban_id);
  const originalEpisodes = readInt(row.original_episodes);

  if (
    !source ||
    !id ||
    typeof row.cover !== "string" ||
    doubanId === null ||
    originalEpisodes === null ||
    typeof row.remarks !== "string" ||
    saveTime === null ||
    typeof row.search_title !== "string" ||
    typeof row.source_name !== "string" ||
    typeof row.title !== "string" ||
    typeof row.year !== "string"
  ) {
    return null;
  }

  return {
    id,
    source,
    cover: row.cover,
    douban_id: doubanId,
    ...(typeof row.search_index === "string" && row.search_index
      ? { index: row.search_index }
      : {}),
    original_episodes: originalEpisodes,
    remarks: row.remarks,
    save_time: saveTime,
    search_title: row.search_title,
    source_name: row.source_name,
    title: row.title,
    year: row.year,
  };
}

function sortFavorites(favorites: FavoriteItem[]) {
  return [...favorites].sort((left, right) => right.save_time - left.save_time);
}

function readFavoriteInput(input: unknown) {
  const payload = asObject(input);

  return {
    id: readRequiredString(payload, "id"),
    source: readRequiredString(payload, "source"),
  };
}

async function findSource(sourceKey: string, videoSourceStore: VideoSourceStore) {
  const collection = await getVideoSources(videoSourceStore);
  const source = collection.sources.find((item) => item.key === sourceKey && item.status === "enabled");

  if (!source) {
    throw new FavoriteValidationError("source not found.");
  }

  return {
    apiUrl: source.apiUrl,
    key: source.key,
    name: source.name,
  };
}

function createFavoriteIndex(detail: {
  className?: string;
  title: string;
  typeName?: string;
  year: string;
}) {
  return createMediaSearchIndex(detail);
}

export async function createFavorite(input: unknown, options: FavoriteServiceOptions) {
  const { id, source: sourceKey } = readFavoriteInput(input);
  const store = options.store ?? createFavoriteStore();
  const videoSourceStore = options.videoSourceStore ?? createVideoSourceStore();
  const source = await findSource(sourceKey, videoSourceStore);
  const detail = await (options.detailFetcher ?? getVideoSourceDetail)(source, id, {
    ...(options.fetcher ? { fetcher: options.fetcher } : {}),
    ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
  });
  const episodeCount = detail.episodes.length;
  const index = createFavoriteIndex({
    className: detail.className,
    title: detail.title,
    typeName: detail.typeName,
    year: detail.year,
  });
  const record: StoredFavoriteRecord = {
    cover: detail.posterUrl,
    douban_id: 0,
    index,
    original_episodes: episodeCount,
    remarks: detail.remarks || (episodeCount > 0 ? `更新至${episodeCount}集` : ""),
    save_time: options.now?.() ?? defaultNowMs(),
    search_title: "",
    source_name: detail.sourceName,
    title: detail.title,
    year: detail.year,
  };

  await store.query(
    `INSERT INTO favorites (
       user_id, source, resource_id, cover, douban_id, original_episodes,
       search_index, remarks, save_time, search_title, source_name, title, year
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
     ON CONFLICT (user_id, source, resource_id) DO UPDATE SET
       cover = EXCLUDED.cover,
       douban_id = EXCLUDED.douban_id,
       original_episodes = EXCLUDED.original_episodes,
       search_index = EXCLUDED.search_index,
       remarks = EXCLUDED.remarks,
       save_time = EXCLUDED.save_time,
       search_title = EXCLUDED.search_title,
       source_name = EXCLUDED.source_name,
       title = EXCLUDED.title,
       year = EXCLUDED.year`,
    [
      options.userId,
      sourceKey,
      id,
      record.cover,
      record.douban_id,
      record.original_episodes,
      record.index ?? null,
      record.remarks,
      record.save_time,
      record.search_title,
      record.source_name,
      record.title,
      record.year,
    ],
  );

  return { id, source: sourceKey, ...record };
}

export async function migrateFavoriteRecord(
  input: MigrateFavoriteInput,
  options: MigrateFavoriteOptions,
) {
  const current = {
    id: input.current.id.trim(),
    source: input.current.source.trim(),
  };
  const target = {
    id: input.target.id.trim(),
    source: input.target.source.trim(),
  };

  if (!current.id || !current.source || !target.id || !target.source) {
    throw new FavoriteValidationError("current and target favorite keys are required.");
  }

  if (current.id === target.id && current.source === target.source) {
    return null;
  }

  const store = options.store ?? createFavoriteStore();
  const existing = await getFavoriteItem(options.userId, current, { store });

  if (!existing) {
    return null;
  }

  const videoSourceStore = options.videoSourceStore ?? createVideoSourceStore();
  const source = await findSource(target.source, videoSourceStore);
  const detail = options.detail ?? await (options.detailFetcher ?? getVideoSourceDetail)(source, target.id, {
    ...(options.fetcher ? { fetcher: options.fetcher } : {}),
    ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
  });
  const episodeCount = detail.episodes.length;
  const record: StoredFavoriteRecord = {
    cover: detail.posterUrl,
    douban_id: existing.douban_id,
    index: createFavoriteIndex({
      className: detail.className,
      title: detail.title,
      typeName: detail.typeName,
      year: detail.year,
    }),
    original_episodes: episodeCount,
    remarks: detail.remarks || (episodeCount > 0 ? `更新至${episodeCount}集` : ""),
    save_time: existing.save_time,
    search_title: existing.search_title,
    source_name: detail.sourceName,
    title: detail.title,
    year: detail.year,
  };

  const migrated = await store.transaction(async (client) => {
    const check = await client.query<{ resource_id: unknown }>(
      "SELECT resource_id FROM favorites WHERE user_id = $1 AND source = $2 AND resource_id = $3 LIMIT 1",
      [options.userId, current.source, current.id],
    );

    if (check.rows.length === 0) {
      return false;
    }

    await client.query(
      `INSERT INTO favorites (
         user_id, source, resource_id, cover, douban_id, original_episodes,
         search_index, remarks, save_time, search_title, source_name, title, year
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       ON CONFLICT (user_id, source, resource_id) DO UPDATE SET
         cover = EXCLUDED.cover,
         douban_id = EXCLUDED.douban_id,
         original_episodes = EXCLUDED.original_episodes,
         search_index = EXCLUDED.search_index,
         remarks = EXCLUDED.remarks,
         save_time = EXCLUDED.save_time,
         search_title = EXCLUDED.search_title,
         source_name = EXCLUDED.source_name,
         title = EXCLUDED.title,
         year = EXCLUDED.year`,
      [
        options.userId,
        target.source,
        target.id,
        record.cover,
        record.douban_id,
        record.original_episodes,
        record.index ?? null,
        record.remarks,
        record.save_time,
        record.search_title,
        record.source_name,
        record.title,
        record.year,
      ],
    );

    await client.query(
      "DELETE FROM favorites WHERE user_id = $1 AND source = $2 AND resource_id = $3",
      [options.userId, current.source, current.id],
    );

    return true;
  });

  if (!migrated) {
    return null;
  }

  return { id: target.id, source: target.source, ...record };
}

export async function listFavorites(
  userId: string,
  { store = createFavoriteStore() }: { store?: FavoriteStore } = {},
) {
  const result = await store.query<FavoriteRow>(
    `SELECT user_id, source, resource_id, cover, douban_id, original_episodes,
            search_index, remarks, save_time, search_title, source_name, title, year
     FROM favorites
     WHERE user_id = $1
     ORDER BY save_time DESC`,
    [userId],
  );

  return sortFavorites(
    result.rows
      .map(mapFavoriteRow)
      .filter((favorite): favorite is FavoriteItem => favorite !== null),
  );
}

export async function getFavoriteItem(
  userId: string,
  input: unknown,
  { store = createFavoriteStore() }: { store?: FavoriteStore } = {},
) {
  const { id, source } = readFavoriteInput(input);
  const result = await store.query<FavoriteRow>(
    `SELECT user_id, source, resource_id, cover, douban_id, original_episodes,
            search_index, remarks, save_time, search_title, source_name, title, year
     FROM favorites
     WHERE user_id = $1 AND source = $2 AND resource_id = $3
     LIMIT 1`,
    [userId, source, id],
  );

  const row = result.rows[0];
  return row ? mapFavoriteRow(row) : null;
}

export async function hasFavorite(
  userId: string,
  input: unknown,
  { store = createFavoriteStore() }: { store?: FavoriteStore } = {},
) {
  const { id, source } = readFavoriteInput(input);
  const result = await store.query<{ exists?: unknown; resource_id?: unknown }>(
    "SELECT resource_id FROM favorites WHERE user_id = $1 AND source = $2 AND resource_id = $3 LIMIT 1",
    [userId, source, id],
  );

  return result.rows.length > 0;
}

export async function deleteFavorite(
  userId: string,
  input: unknown,
  { store = createFavoriteStore() }: { store?: FavoriteStore } = {},
) {
  const { id, source } = readFavoriteInput(input);

  await store.query(
    "DELETE FROM favorites WHERE user_id = $1 AND source = $2 AND resource_id = $3",
    [userId, source, id],
  );

  return listFavorites(userId, { store });
}
