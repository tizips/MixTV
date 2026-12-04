import { getVideoSourceDetail, type VideoSourceAdapterOptions, type VideoSourceEndpoint } from "@/integrations/video-sources";
import { createDbAdapter } from "@/infrastructure/db/db-adapter";
import {
  createVideoSourceStore,
  getVideoSources,
  type VideoSourceStore,
} from "@/modules/admin/server/video-source-service";
import { createPlaybackProgressStore } from "@/modules/playback/server/playback-progress-service";
import { type HistoryItem, listPlaybackHistory, updatePlaybackHistoryTotalEpisodes, type HistoryStore } from "./history-service";

export type HistoryUpdateCacheStore = ReturnType<typeof createHistoryUpdateCacheStore>;

export type HistoryUpdateSummary = {
  checked: number;
  errors: number;
  skipped: number;
  updated: number;
  users: number;
};

export type HistoryUpdateCountSummary = {
  history: number;
};

export type HistoryUpdateEvent =
  | { total: number; type: "start" }
  | { id: string; reason: "older_than_30_days"; source: string; type: "skip" }
  | {
      cached: boolean;
      id: string;
      newTotalEpisodes: number;
      oldTotalEpisodes: number;
      source: string;
      type: "unchanged" | "update";
      updated: boolean;
    }
  | { id: string; message: string; source: string; type: "error" }
  | { checked: number; errors: number; skipped: number; updated: number; type: "done" };

export interface HistoryUpdateOptions {
  cacheStore?: HistoryUpdateCacheStore;
  detailFetcher?: (
    source: VideoSourceEndpoint,
    id: string,
    options: Pick<VideoSourceAdapterOptions, "fetcher" | "timeoutMs">,
  ) => ReturnType<typeof getVideoSourceDetail>;
  fetcher?: VideoSourceAdapterOptions["fetcher"];
  historyStore?: HistoryStore;
  now?: () => number;
  timeoutMs?: number;
  videoSourceStore?: VideoSourceStore;
}

export type HistoryUpdateAllOptions = HistoryUpdateOptions;

export class HistoryUpdateValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "HistoryUpdateValidationError";
  }
}

const thirtyDaysInMs = 30 * 24 * 60 * 60 * 1000;
const historyUpdateCacheSeconds = 2 * 60 * 60;

function normalizeHistoryUpdateTotal(totalEpisodes: number) {
  if (!Number.isFinite(totalEpisodes) || totalEpisodes < 0) {
    throw new HistoryUpdateValidationError("original_episodes must be non-negative.");
  }

  return Math.floor(totalEpisodes);
}

function createVideoSourceEndpoint(source: Awaited<ReturnType<typeof getVideoSources>>["sources"][number]): VideoSourceEndpoint {
  return {
    apiUrl: source.apiUrl,
    key: source.key,
    name: source.name,
  };
}

async function readCachedSourceTotal(
  cacheStore: HistoryUpdateCacheStore,
  source: string,
  resourceId: string,
) {
  const result = await cacheStore.query<{ original_episodes: unknown }>(
    `SELECT original_episodes
     FROM history_update_cache
     WHERE source = $1 AND resource_id = $2 AND expires_at > NOW()
     LIMIT 1`,
    [source, resourceId],
  );

  const row = result.rows[0];
  if (!row) {
    return null;
  }

  const totalEpisodes = Number(row.original_episodes);

  if (!Number.isFinite(totalEpisodes) || totalEpisodes < 0) {
    return null;
  }

  return {
    original_episodes: Math.floor(totalEpisodes),
  };
}

async function saveCachedSourceTotal(
  cacheStore: HistoryUpdateCacheStore,
  source: string,
  resourceId: string,
  totalEpisodes: number,
) {
  const expiresAt = new Date(Date.now() + historyUpdateCacheSeconds * 1000).toISOString();

  await cacheStore.query(
    `INSERT INTO history_update_cache (source, resource_id, original_episodes, expires_at)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (source, resource_id) DO UPDATE SET
       original_episodes = EXCLUDED.original_episodes,
       expires_at = EXCLUDED.expires_at`,
    [source, resourceId, totalEpisodes, expiresAt],
  );
}

async function findEnabledSource(sourceKey: string, videoSourceStore: VideoSourceStore) {
  const collection = await getVideoSources(videoSourceStore);
  const source = collection.sources.find((item) => item.key === sourceKey && item.status === "enabled");

  return source ? createVideoSourceEndpoint(source) : null;
}

function isStaleHistoryItem(item: HistoryItem, currentTime: number) {
  return currentTime - item.save_time > thirtyDaysInMs;
}

function createHistoryUpdateEvent(
  item: HistoryItem,
  type: "unchanged" | "update",
  cached: boolean,
  newTotalEpisodes: number,
): HistoryUpdateEvent {
  return {
    cached,
    id: item.id,
    newTotalEpisodes,
    oldTotalEpisodes: item.original_episodes,
    source: item.source,
    type,
    updated: newTotalEpisodes > item.original_episodes,
  };
}

export function createHistoryUpdateCacheStore() {
  return createDbAdapter();
}

async function listPlaybackHistoryUserIds(store: HistoryStore) {
  const result = await store.query<{ user_id: unknown }>(
    "SELECT DISTINCT user_id FROM playback_progress",
  );

  return [
    ...new Set(
      result.rows
        .map((row) => (typeof row.user_id === "string" ? row.user_id.trim() : ""))
        .filter((userId) => userId.length > 0),
    ),
  ];
}

async function resolveHistoryUpdateTotalEpisodes(
  item: HistoryItem,
  options: Pick<HistoryUpdateOptions, "cacheStore" | "detailFetcher" | "fetcher" | "timeoutMs" | "videoSourceStore">,
) {
  const {
    cacheStore = createHistoryUpdateCacheStore(),
    detailFetcher = getVideoSourceDetail,
    fetcher,
    timeoutMs,
    videoSourceStore = createVideoSourceStore(),
  } = options;
  const cached = await readCachedSourceTotal(cacheStore, item.source, item.id);
  const isCached = typeof cached?.original_episodes === "number";
  let resolvedTotalEpisodes = cached?.original_episodes;

  if (typeof resolvedTotalEpisodes !== "number") {
    const source = await findEnabledSource(item.source, videoSourceStore);

    if (!source) {
      throw new HistoryUpdateValidationError("source not found.");
    }

    const detail = await detailFetcher(source, item.id, {
      ...(fetcher ? { fetcher } : {}),
      ...(timeoutMs === undefined ? {} : { timeoutMs }),
    });

    resolvedTotalEpisodes = detail.episodes.length;
    await saveCachedSourceTotal(cacheStore, item.source, item.id, resolvedTotalEpisodes);
  }

  return {
    cached: isCached,
    totalEpisodes: normalizeHistoryUpdateTotal(resolvedTotalEpisodes),
  };
}

export async function* checkHistoryUpdates(userId: string, options: HistoryUpdateOptions = {}): AsyncGenerator<HistoryUpdateEvent> {
  const {
    historyStore,
    now = Date.now,
  } = options;
  const history = await listPlaybackHistory(userId, { store: historyStore });
  const currentTime = now();
  let checked = 0;
  let skipped = 0;
  let updated = 0;
  let errors = 0;

  yield { total: history.length, type: "start" };

  for (const item of history) {
    if (isStaleHistoryItem(item, currentTime)) {
      skipped += 1;
      yield { id: item.id, reason: "older_than_30_days", source: item.source, type: "skip" };
      continue;
    }

    checked += 1;

    try {
      const { cached, totalEpisodes: normalizedTotalEpisodes } = await resolveHistoryUpdateTotalEpisodes(item, options);

      if (normalizedTotalEpisodes > item.original_episodes) {
        await updatePlaybackHistoryTotalEpisodes(userId, item, normalizedTotalEpisodes, { store: historyStore });
        updated += 1;
        yield createHistoryUpdateEvent(item, "update", cached, normalizedTotalEpisodes);
      } else {
        yield createHistoryUpdateEvent(item, "unchanged", cached, normalizedTotalEpisodes);
      }
    } catch (error) {
      errors += 1;
      yield {
        id: item.id,
        message: error instanceof Error ? error.message : "History update check failed.",
        source: item.source,
        type: "error",
      };
    }
  }

  yield { checked, errors, skipped, type: "done", updated };
}

export async function countHistoryUpdates(userId: string, options: HistoryUpdateOptions = {}): Promise<HistoryUpdateCountSummary> {
  const { historyStore } = options;
  const history = await listPlaybackHistory(userId, { store: historyStore });
  const historyCount = history.filter((item) => item.original_episodes > item.play_episodes).length;

  return { history: historyCount };
}

async function checkHistoryUpdatesForUser(userId: string, options: HistoryUpdateOptions) {
  let checked = 0;
  let errors = 0;
  let skipped = 0;
  let updated = 0;

  for await (const event of checkHistoryUpdates(userId, options)) {
    if (event.type !== "done") {
      continue;
    }

    checked += event.checked;
    errors += event.errors;
    skipped += event.skipped;
    updated += event.updated;
  }

  return { checked, errors, skipped, updated };
}

export async function checkAllHistoryUpdates(options: HistoryUpdateAllOptions = {}): Promise<HistoryUpdateSummary> {
  const historyStore = options.historyStore ?? createPlaybackProgressStore();
  const userIds = await listPlaybackHistoryUserIds(historyStore);
  const summary: HistoryUpdateSummary = {
    checked: 0,
    errors: 0,
    skipped: 0,
    updated: 0,
    users: 0,
  };

  for (const userId of userIds) {
    summary.users += 1;
    const result = await checkHistoryUpdatesForUser(userId, {
      ...options,
      historyStore,
    });

    summary.checked += result.checked;
    summary.errors += result.errors;
    summary.skipped += result.skipped;
    summary.updated += result.updated;
  }

  return summary;
}
