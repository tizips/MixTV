import {
  createPlaybackProgressStore,
  mapPlaybackProgressRow,
  type PlaybackProgressRecord,
  type PlaybackProgressRow,
  type PlaybackProgressStore,
} from "@/modules/playback/server/playback-progress-service";

export type HistoryItem = PlaybackProgressRecord;

export type HistoryStore = PlaybackProgressStore;

export interface HistoryServiceOptions {
  store?: HistoryStore;
}

export class HistoryValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "HistoryValidationError";
  }
}

function asObject(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new HistoryValidationError("Request body must be an object.");
  }

  return input as Record<string, unknown>;
}

function readRequiredString(input: Record<string, unknown>, key: string) {
  const value = input[key];

  if (typeof value !== "string") {
    throw new HistoryValidationError(`${key} is required.`);
  }

  const text = value.trim();

  if (!text) {
    throw new HistoryValidationError(`${key} is required.`);
  }

  return text;
}

function readHistoryInput(input: unknown) {
  const payload = asObject(input);

  return {
    id: readRequiredString(payload, "id"),
    source: readRequiredString(payload, "source"),
  };
}

function sortHistory(history: HistoryItem[]) {
  return [...history].sort((left, right) => right.save_time - left.save_time);
}

export async function listPlaybackHistory(
  userId: string,
  { store = createPlaybackProgressStore() }: HistoryServiceOptions = {},
) {
  const result = await store.query<PlaybackProgressRow>(
    `SELECT user_id, source, resource_id, cover, douban_id, search_index, original_episodes,
            play_time, play_episodes, remarks, save_time, search_title, source_name, title, total_time, year
     FROM playback_progress
     WHERE user_id = $1
     ORDER BY save_time DESC`,
    [userId],
  );

  return sortHistory(
    result.rows
      .map(mapPlaybackProgressRow)
      .filter((item): item is HistoryItem => item !== null),
  );
}

export async function getPlaybackHistoryItem(
  userId: string,
  input: unknown,
  { store = createPlaybackProgressStore() }: HistoryServiceOptions = {},
) {
  const { id, source } = readHistoryInput(input);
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

export async function deleteHistoryPlaybackProgress(
  userId: string,
  input: unknown,
  { store = createPlaybackProgressStore() }: HistoryServiceOptions = {},
) {
  const { id, source } = readHistoryInput(input);

  await store.query(
    "DELETE FROM playback_progress WHERE user_id = $1 AND source = $2 AND resource_id = $3",
    [userId, source, id],
  );

  return listPlaybackHistory(userId, { store });
}

export async function updatePlaybackHistoryTotalEpisodes(
  userId: string,
  history: HistoryItem,
  totalEpisodes: number,
  { store = createPlaybackProgressStore() }: HistoryServiceOptions = {},
) {
  const normalizedEpisodes = Math.max(0, Math.floor(totalEpisodes));
  const updatedHistory: HistoryItem = {
    ...history,
    original_episodes: normalizedEpisodes,
  };

  await store.query(
    `INSERT INTO playback_progress (
       user_id, source, resource_id, cover, douban_id, search_index, original_episodes,
       play_time, play_episodes, remarks, save_time, search_title, source_name, title, total_time, year
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
     ON CONFLICT (user_id, source, resource_id) DO UPDATE SET
       original_episodes = EXCLUDED.original_episodes`,
    [
      userId,
      updatedHistory.source,
      updatedHistory.id,
      updatedHistory.cover,
      updatedHistory.douban_id,
      updatedHistory.index ?? null,
      updatedHistory.original_episodes,
      updatedHistory.play_time,
      updatedHistory.play_episodes,
      updatedHistory.remarks,
      updatedHistory.save_time,
      updatedHistory.search_title,
      updatedHistory.source_name,
      updatedHistory.title,
      updatedHistory.total_time,
      updatedHistory.year,
    ],
  );

  return updatedHistory;
}
