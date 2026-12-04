import { createDbAdapter } from "@/infrastructure/db/db-adapter";
import type { DbPort } from "@/shared/db/db-port";

export interface MediaSearchCacheEntry {
  id: string;
  quality: string;
  resourceKey: string;
  name: string;
  total_episodes: number;
}

export type MediaSearchCacheStore = DbPort;

interface MediaSearchCacheRow {
  resource_key: unknown;
  resource_id: unknown;
  name: unknown;
  quality: unknown;
  total_episodes: unknown;
}

const mediaSearchCacheTtlSeconds = 60 * 60;
let mediaSearchCacheStore: MediaSearchCacheStore | null = null;

function createMediaSearchCacheStore(): MediaSearchCacheStore {
  mediaSearchCacheStore ??= createDbAdapter();

  return mediaSearchCacheStore;
}

export async function saveMediaSearchCacheEntries(
  index: string,
  entries: MediaSearchCacheEntry[],
  { store = createMediaSearchCacheStore() }: { store?: MediaSearchCacheStore } = {},
) {
  const normalizedIndex = index.trim();

  if (!normalizedIndex || entries.length === 0) {
    return;
  }

  const expiresAt = new Date(Date.now() + mediaSearchCacheTtlSeconds * 1000).toISOString();

  for (const entry of entries) {
    const resourceKey = entry.resourceKey.trim();

    if (!resourceKey) {
      continue;
    }

    await store.query(
      `INSERT INTO media_search_cache (
         search_index, resource_key, resource_id, name, quality, total_episodes, expires_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (search_index, resource_key) DO UPDATE SET
         resource_id = EXCLUDED.resource_id,
         name = EXCLUDED.name,
         quality = EXCLUDED.quality,
         total_episodes = EXCLUDED.total_episodes,
         expires_at = EXCLUDED.expires_at`,
      [
        normalizedIndex,
        resourceKey,
        entry.id,
        entry.name,
        entry.quality,
        entry.total_episodes,
        expiresAt,
      ],
    );
  }
}

export async function readMediaSearchCacheEntries(
  index: string,
  { store = createMediaSearchCacheStore() }: { store?: MediaSearchCacheStore } = {},
): Promise<MediaSearchCacheEntry[]> {
  const normalizedIndex = index.trim();

  if (!normalizedIndex) {
    return [];
  }

  const result = await store.query<MediaSearchCacheRow>(
    `SELECT resource_key, resource_id, name, quality, total_episodes
     FROM media_search_cache
     WHERE search_index = $1 AND expires_at > NOW()`,
    [normalizedIndex],
  );

  return result.rows
    .map((row): MediaSearchCacheEntry | null => {
      if (
        typeof row.resource_key !== "string" ||
        typeof row.resource_id !== "string" ||
        typeof row.name !== "string" ||
        typeof row.quality !== "string"
      ) {
        return null;
      }

      const totalEpisodes = Number(row.total_episodes);

      return {
        id: row.resource_id,
        name: row.name,
        quality: row.quality,
        resourceKey: row.resource_key,
        total_episodes: Number.isFinite(totalEpisodes) ? totalEpisodes : 0,
      };
    })
    .filter((entry): entry is MediaSearchCacheEntry => entry !== null);
}

export async function deleteMediaSearchCacheEntry(
  index: string,
  resourceKey: string,
  { store = createMediaSearchCacheStore() }: { store?: MediaSearchCacheStore } = {},
) {
  const normalizedIndex = index.trim();
  const normalizedResourceKey = resourceKey.trim();

  if (!normalizedIndex || !normalizedResourceKey) {
    return;
  }

  await store.query(
    "DELETE FROM media_search_cache WHERE search_index = $1 AND resource_key = $2",
    [normalizedIndex, normalizedResourceKey],
  );
}
