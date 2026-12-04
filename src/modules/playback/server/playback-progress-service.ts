import { getVideoSourceDetail, type VideoSourceAdapterOptions, type VideoSourceEndpoint } from "@/integrations/video-sources";
import { createDbAdapter } from "@/infrastructure/db/db-adapter";
import {
  createVideoSourceStore,
  getVideoSources,
  type VideoSourceStore,
} from "@/modules/admin/server/video-source-service";
import type { DbPort } from "@/shared/db/db-port";
import { createMediaSearchIndex } from "@/shared/media/search-index";

export interface StoredPlaybackProgressRecord {
  cover: string;
  douban_id: number;
  index?: string;
  original_episodes: number;
  play_time: number;
  play_episodes: number;
  remarks: string;
  save_time: number;
  search_title: string;
  source_name: string;
  title: string;
  total_time: number;
  year: string;
}

export type PlaybackProgressRecord = StoredPlaybackProgressRecord & {
  id: string;
  source: string;
};

export interface SavePlaybackProgressInput {
  id: string;
  play_episodes: number;
  play_time: number;
  source: string;
  total_time: number;
}

export interface PlaybackProgressOptions {
  detail?: Awaited<ReturnType<typeof getVideoSourceDetail>>;
  detailFetcher?: (
    source: VideoSourceEndpoint,
    id: string,
    options: Pick<VideoSourceAdapterOptions, "fetcher" | "timeoutMs">,
  ) => ReturnType<typeof getVideoSourceDetail>;
  fetcher?: VideoSourceAdapterOptions["fetcher"];
  now?: () => number;
  store?: PlaybackProgressStore;
  timeoutMs?: number;
  userId: string;
  videoSourceStore?: VideoSourceStore;
}

export interface InitialPlaybackProgressInput {
  detail: Awaited<ReturnType<typeof getVideoSourceDetail>>;
  id: string;
  source: string;
}

export interface InitialPlaybackProgressOptions {
  now?: () => number;
  store?: PlaybackProgressStore;
  userId: string;
}

export type PlaybackProgressStore = DbPort;

export class PlaybackProgressValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PlaybackProgressValidationError";
  }
}

export interface PlaybackProgressRow {
  user_id: unknown;
  source: unknown;
  resource_id: unknown;
  cover: unknown;
  douban_id: unknown;
  search_index: unknown;
  original_episodes: unknown;
  play_time: unknown;
  play_episodes: unknown;
  remarks: unknown;
  save_time: unknown;
  search_title: unknown;
  source_name: unknown;
  title: unknown;
  total_time: unknown;
  year: unknown;
}

const progressFieldDelimiter = ":";

export function createPlaybackProgressStore(): PlaybackProgressStore {
  return createDbAdapter();
}

export function createPlaybackProgressField(source: string, id: string) {
  return `${source.trim()}${progressFieldDelimiter}${id.trim()}`;
}

function readInt(value: unknown): number | null {
  const num = typeof value === "number" ? value : Number(value);
  return Number.isFinite(num) ? Math.trunc(num) : null;
}

export function mapPlaybackProgressRow(row: PlaybackProgressRow): PlaybackProgressRecord | null {
  const source = typeof row.source === "string" ? row.source : "";
  const id = typeof row.resource_id === "string" ? row.resource_id : "";
  const doubanId = readInt(row.douban_id);
  const originalEpisodes = readInt(row.original_episodes);
  const playTime = readInt(row.play_time);
  const playEpisodes = readInt(row.play_episodes);
  const saveTime = readInt(row.save_time);
  const totalTime = readInt(row.total_time);

  if (
    !source ||
    !id ||
    typeof row.cover !== "string" ||
    doubanId === null ||
    originalEpisodes === null ||
    playTime === null ||
    playEpisodes === null ||
    typeof row.remarks !== "string" ||
    saveTime === null ||
    typeof row.search_title !== "string" ||
    typeof row.source_name !== "string" ||
    typeof row.title !== "string" ||
    totalTime === null ||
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
    play_time: playTime,
    play_episodes: playEpisodes,
    remarks: row.remarks,
    save_time: saveTime,
    search_title: row.search_title,
    source_name: row.source_name,
    title: row.title,
    total_time: totalTime,
    year: row.year,
  };
}

function readRequiredString(value: unknown, name: string) {
  if (typeof value !== "string") {
    throw new PlaybackProgressValidationError(`${name} is required.`);
  }

  const text = value.trim();

  if (!text) {
    throw new PlaybackProgressValidationError(`${name} is required.`);
  }

  return text;
}

function readFiniteNonNegativeNumber(value: unknown, name: string) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new PlaybackProgressValidationError(`${name} must be non-negative.`);
  }

  return Math.floor(value);
}

function readPositiveInteger(value: unknown, name: string) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 1) {
    throw new PlaybackProgressValidationError(`${name} must be a positive integer.`);
  }

  return Math.floor(value);
}

function normalizeSaveInput(input: SavePlaybackProgressInput) {
  return {
    id: readRequiredString(input.id, "id"),
    play_episodes: readPositiveInteger(input.play_episodes, "play_episodes"),
    play_time: readFiniteNonNegativeNumber(input.play_time, "play_time"),
    source: readRequiredString(input.source, "source"),
    total_time: readFiniteNonNegativeNumber(input.total_time, "total_time"),
  };
}

function createRemarks(detail: Awaited<ReturnType<typeof getVideoSourceDetail>>, episodeCount: number) {
  return detail.remarks || (episodeCount > 0 ? `更新至${episodeCount}集` : "");
}

function createPlaybackProgressIndex(detail: Awaited<ReturnType<typeof getVideoSourceDetail>>) {
  return createMediaSearchIndex({
    className: detail.className,
    title: detail.title,
    typeName: detail.typeName,
    year: detail.year,
  });
}

function createStoredPlaybackProgressRecord({
  detail,
  playEpisodes,
  now,
  playTime,
  totalTime,
}: {
  detail: Awaited<ReturnType<typeof getVideoSourceDetail>>;
  playEpisodes: number;
  now: number;
  playTime: number;
  totalTime: number;
}): StoredPlaybackProgressRecord {
  const episodeCount = detail.episodes.length;
  const clampedIndex = episodeCount > 0 ? Math.min(Math.max(playEpisodes, 1), episodeCount) : playEpisodes;

  return {
    cover: detail.posterUrl,
    douban_id: 0,
    index: createPlaybackProgressIndex(detail),
    original_episodes: episodeCount,
    play_time: playTime,
    play_episodes: clampedIndex,
    remarks: createRemarks(detail, episodeCount),
    save_time: now,
    search_title: "",
    source_name: detail.sourceName,
    title: detail.title,
    total_time: totalTime,
    year: detail.year,
  };
}

async function findSource(sourceKey: string, videoSourceStore: VideoSourceStore) {
  const collection = await getVideoSources(videoSourceStore);
  const source = collection.sources.find((item) => item.key === sourceKey && item.status === "enabled");

  if (!source) {
    throw new PlaybackProgressValidationError("source not found.");
  }

  return {
    apiUrl: source.apiUrl,
    key: source.key,
    name: source.name,
  };
}

async function readStoredProgress({
  id,
  source,
  store,
  userId,
}: {
  id: string;
  source: string;
  store: PlaybackProgressStore;
  userId: string;
}): Promise<PlaybackProgressRecord | null> {
  const result = await store.query<PlaybackProgressRow>(
    `SELECT user_id, source, resource_id, cover, douban_id, search_index, original_episodes,
            play_time, play_episodes, remarks, save_time, search_title, source_name, title, total_time, year
     FROM playback_progress
     WHERE user_id = $1 AND source = $2 AND resource_id = $3
     LIMIT 1`,
    [userId, source, id],
  );

  const row = result.rows[0];
  return row ? mapPlaybackProgressRow(row) : null;
}

async function saveStoredProgress({
  id,
  record,
  source,
  store,
  userId,
}: {
  id: string;
  record: StoredPlaybackProgressRecord;
  source: string;
  store: PlaybackProgressStore;
  userId: string;
}) {
  await store.query(
    `INSERT INTO playback_progress (
       user_id, source, resource_id, cover, douban_id, search_index, original_episodes,
       play_time, play_episodes, remarks, save_time, search_title, source_name, title, total_time, year
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
     ON CONFLICT (user_id, source, resource_id) DO UPDATE SET
       cover = EXCLUDED.cover,
       douban_id = EXCLUDED.douban_id,
       search_index = EXCLUDED.search_index,
       original_episodes = EXCLUDED.original_episodes,
       play_time = EXCLUDED.play_time,
       play_episodes = EXCLUDED.play_episodes,
       remarks = EXCLUDED.remarks,
       save_time = EXCLUDED.save_time,
       search_title = EXCLUDED.search_title,
       source_name = EXCLUDED.source_name,
       title = EXCLUDED.title,
       total_time = EXCLUDED.total_time,
       year = EXCLUDED.year`,
    [
      userId,
      source,
      id,
      record.cover,
      record.douban_id,
      record.index ?? null,
      record.original_episodes,
      record.play_time,
      record.play_episodes,
      record.remarks,
      record.save_time,
      record.search_title,
      record.source_name,
      record.title,
      record.total_time,
      record.year,
    ],
  );
}

export async function savePlaybackProgress(input: SavePlaybackProgressInput, options: PlaybackProgressOptions) {
  const normalizedInput = normalizeSaveInput(input);
  const store = options.store ?? createPlaybackProgressStore();
  const videoSourceStore = options.videoSourceStore ?? createVideoSourceStore();
  const source = await findSource(normalizedInput.source, videoSourceStore);
  const detail = options.detail ?? await (options.detailFetcher ?? getVideoSourceDetail)(source, normalizedInput.id, {
    ...(options.fetcher ? { fetcher: options.fetcher } : {}),
    ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
  });
  const record = createStoredPlaybackProgressRecord({
    detail,
    playEpisodes: normalizedInput.play_episodes,
    now: options.now?.() ?? Date.now(),
    playTime: normalizedInput.play_time,
    totalTime: normalizedInput.total_time,
  });

  await saveStoredProgress({
    id: normalizedInput.id,
    record,
    source: normalizedInput.source,
    store,
    userId: options.userId,
  });

  return {
    id: normalizedInput.id,
    source: normalizedInput.source,
    ...record,
  };
}

export async function migratePlaybackProgressRecord(
  input: SavePlaybackProgressInput,
  options: PlaybackProgressOptions & { previousProgress?: { id: string; source: string } | null },
) {
  const progress = await savePlaybackProgress(input, options);
  const previousProgress = options.previousProgress;

  if (previousProgress && (previousProgress.source !== progress.source || previousProgress.id !== progress.id)) {
    try {
      await deletePlaybackProgress(
        options.userId,
        { id: previousProgress.id, source: previousProgress.source },
        { ...(options.store ? { store: options.store } : {}) },
      );
    } catch {
      // Keep the new record even if the stale entry cannot be removed.
    }
  }

  return progress;
}

export async function getOrCreateInitialPlaybackProgress(
  input: InitialPlaybackProgressInput,
  options: InitialPlaybackProgressOptions,
) {
  const source = readRequiredString(input.source, "source");
  const id = readRequiredString(input.id, "id");
  const store = options.store ?? createPlaybackProgressStore();
  const existing = await readStoredProgress({ id, source, store, userId: options.userId });

  if (existing) {
    return existing;
  }

  const record = createStoredPlaybackProgressRecord({
    detail: input.detail,
    playEpisodes: 1,
    now: options.now?.() ?? Date.now(),
    playTime: 0,
    totalTime: 0,
  });

  await saveStoredProgress({ id, record, source, store, userId: options.userId });

  return {
    id,
    source,
    ...record,
  };
}

export async function findPlaybackProgressByIndex(
  userId: string,
  index: string,
  { store = createPlaybackProgressStore() }: { store?: PlaybackProgressStore } = {},
) {
  const normalizedIndex = readRequiredString(index, "index");
  const result = await store.query<PlaybackProgressRow>(
    `SELECT user_id, source, resource_id, cover, douban_id, search_index, original_episodes,
            play_time, play_episodes, remarks, save_time, search_title, source_name, title, total_time, year
     FROM playback_progress
     WHERE user_id = $1 AND search_index = $2
     ORDER BY save_time DESC
     LIMIT 1`,
    [userId, normalizedIndex],
  );

  let found: PlaybackProgressRecord | null = null;

  for (const row of result.rows) {
    const mapped = mapPlaybackProgressRow(row);
    if (!mapped || mapped.index !== normalizedIndex) {
      continue;
    }
    if (!found || mapped.save_time >= found.save_time) {
      found = mapped;
    }
  }

  return found;
}

export async function deletePlaybackProgress(
  userId: string,
  input: { id: string; source: string },
  { store = createPlaybackProgressStore() }: { store?: PlaybackProgressStore } = {},
) {
  const source = readRequiredString(input.source, "source");
  const id = readRequiredString(input.id, "id");

  await store.query(
    "DELETE FROM playback_progress WHERE user_id = $1 AND source = $2 AND resource_id = $3",
    [userId, source, id],
  );
}
