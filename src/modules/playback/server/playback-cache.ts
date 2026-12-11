import { createDbAdapter } from "@/infrastructure/db/db-adapter";
import type { DbPort } from "@/shared/db/db-port";
import type { VideoSourceResource } from "@/integrations/video-sources";

export type PlaybackCacheStore = DbPort;

const playbackCacheTtlSeconds = 60 * 60;
const playbackSourcesCacheTtlSeconds = 60 * 60;

interface PlaybackDetailCachePayload {
  total_episodes: number;
  id: string;
  idx: string;
  key: string;
  cover: string;
  source: string;
  title: string;
  year: string;
  remarks: string;
  tag: string;
  episodes: string[];
  description: string;
}

export interface PlaybackSourceCacheItem {
  id: string;
  key: string;
  name: string;
  probe_url: string;
  quality?: string;
  source_name: string;
  total_episodes: number;
}

type PlaybackSourcesCachePayload = PlaybackSourceCacheItem & {
  order: number;
  quality: string | undefined;
};

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function parseDoubanId(idx: string) {
  if (!idx.startsWith("douban:")) {
    return undefined;
  }

  const id = Number(idx.slice("douban:".length));
  return Number.isFinite(id) ? id : undefined;
}

function parseDetailCachePayload(value: Record<string, unknown>): PlaybackDetailCachePayload | null {
  if (
    typeof value.total_episodes !== "number" ||
    typeof value.id !== "string" ||
    typeof value.idx !== "string" ||
    typeof value.key !== "string" ||
    typeof value.cover !== "string" ||
    typeof value.source !== "string" ||
    typeof value.title !== "string" ||
    typeof value.year !== "string" ||
    typeof value.remarks !== "string" ||
    typeof value.tag !== "string" ||
    typeof value.description !== "string" ||
    !isStringArray(value.episodes)
  ) {
    return null;
  }

  return {
    description: value.description,
    id: value.id,
    idx: value.idx,
    key: value.key,
    cover: value.cover,
    source: value.source,
    title: value.title,
    year: value.year,
    remarks: value.remarks,
    tag: value.tag,
    episodes: value.episodes,
    total_episodes: value.total_episodes,
  };
}

function convertDetailCachePayloadToResource(payload: PlaybackDetailCachePayload): VideoSourceResource {
  return {
    description: payload.description,
    doubanId: parseDoubanId(payload.idx),
    episodes: payload.episodes,
    id: payload.id,
    posterUrl: payload.cover,
    remarks: payload.remarks,
    sourceKey: payload.key,
    sourceName: payload.source,
    title: payload.title,
    typeName: payload.tag,
    year: payload.year,
  };
}

function parseJsonValue(value: unknown): unknown {
  if (typeof value !== "string") {
    return value;
  }

  try {
    return JSON.parse(value) as unknown;
  } catch {
    return null;
  }
}

function parseCachedResource(value: unknown): VideoSourceResource | null {
  const parsed = parseJsonValue(value);

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return null;
  }

  const payload = parseDetailCachePayload(parsed as Record<string, unknown>);
  return payload ? convertDetailCachePayloadToResource(payload) : null;
}

function isPlaybackSourcesCachePayload(value: unknown): value is PlaybackSourcesCachePayload {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }

  const payload = value as Record<string, unknown>;

  return typeof payload.order === "number"
    && typeof payload.id === "string"
    && typeof payload.key === "string"
    && typeof payload.name === "string"
    && typeof payload.probe_url === "string"
    && (typeof payload.quality === "string" || payload.quality === undefined)
    && typeof payload.source_name === "string"
    && typeof payload.total_episodes === "number";
}

function parsePlaybackSourcesCachePayload(value: unknown): PlaybackSourcesCachePayload | null {
  const parsed = parseJsonValue(value);
  return isPlaybackSourcesCachePayload(parsed) ? parsed : null;
}

function createPlaybackCachePayload(resource: VideoSourceResource): PlaybackDetailCachePayload {
  return {
    total_episodes: resource.episodes.length,
    id: resource.id,
    idx: resource.doubanId ? `douban:${resource.doubanId}` : "",
    key: resource.sourceKey,
    cover: resource.posterUrl,
    source: resource.sourceName,
    title: resource.title,
    year: resource.year,
    remarks: resource.remarks ?? "",
    tag: resource.typeName ?? resource.className ?? "",
    episodes: resource.episodes,
    description: resource.description,
  };
}

function parsePlaybackCacheKey(cacheKey: string): { sourceKey: string; resourceId: string } {
  const prefix = "cache:video:";
  const body = cacheKey.startsWith(prefix) ? cacheKey.slice(prefix.length) : cacheKey;
  const separatorIndex = body.indexOf(":");

  if (separatorIndex <= 0) {
    return { sourceKey: body, resourceId: "" };
  }

  return {
    sourceKey: body.slice(0, separatorIndex),
    resourceId: body.slice(separatorIndex + 1),
  };
}

export function createPlaybackCacheStore(): PlaybackCacheStore {
  return createDbAdapter();
}

export function createPlaybackCacheKey(sourceKey: string, id: string) {
  return `cache:video:${sourceKey}:${id}`;
}

export function createPlaybackSourcesCacheKey(index: string) {
  return index.trim();
}

export async function readPlaybackCacheEntry(cacheStore: PlaybackCacheStore, cacheKey: string) {
  try {
    const { sourceKey, resourceId } = parsePlaybackCacheKey(cacheKey);
    const result = await cacheStore.query<{ payload: unknown }>(
      `SELECT payload
       FROM playback_detail_cache
       WHERE source_key = $1 AND resource_id = $2 AND expires_at > NOW()
       LIMIT 1`,
      [sourceKey, resourceId],
    );
    const row = result.rows[0];
    return row ? parseCachedResource(row.payload) : null;
  } catch {
    return null;
  }
}

export async function deletePlaybackCacheEntry(cacheStore: PlaybackCacheStore, cacheKey: string) {
  try {
    const { sourceKey, resourceId } = parsePlaybackCacheKey(cacheKey);
    await cacheStore.query(
      "DELETE FROM playback_detail_cache WHERE source_key = $1 AND resource_id = $2",
      [sourceKey, resourceId],
    );
  } catch {
    // Ignore cache delete failures.
  }
}

export async function savePlaybackCacheEntry(
  cacheStore: PlaybackCacheStore,
  cacheKey: string,
  resource: VideoSourceResource,
) {
  try {
    const { sourceKey, resourceId } = parsePlaybackCacheKey(cacheKey);
    const expiresAt = new Date(Date.now() + playbackCacheTtlSeconds * 1000).toISOString();

    await cacheStore.query(
      `INSERT INTO playback_detail_cache (source_key, resource_id, payload, expires_at)
       VALUES ($1, $2, $3::jsonb, $4)
       ON CONFLICT (source_key, resource_id) DO UPDATE SET
         payload = EXCLUDED.payload,
         expires_at = EXCLUDED.expires_at`,
      [sourceKey, resourceId, JSON.stringify(createPlaybackCachePayload(resource)), expiresAt],
    );
  } catch {
    // Playback should still work when cache storage is temporarily unavailable.
  }
}

function isPlaybackSourcesCacheItem(value: unknown): value is PlaybackSourceCacheItem[] {
  if (!Array.isArray(value)) {
    return false;
  }
  return value.every((source) => {
    if (!source || typeof source !== "object" || Array.isArray(source)) {
      return false;
    }

    const item = source as Record<string, unknown>;

    return typeof item.id === "string"
      && typeof item.key === "string"
      && typeof item.name === "string"
      && typeof item.probe_url === "string"
      && (typeof item.quality === "string" || item.quality === undefined)
      && typeof item.source_name === "string"
      && typeof item.total_episodes === "number";
  });
}

export async function readPlaybackSourcesCacheEntry(cacheStore: PlaybackCacheStore, cacheKey: string) {
  try {
    const result = await cacheStore.query<{ source_key: unknown; payload: unknown; sort_order: unknown }>(
      `SELECT source_key, payload, sort_order
       FROM playback_sources_cache
       WHERE cache_key = $1 AND expires_at > NOW()
       ORDER BY sort_order ASC`,
      [cacheKey],
    );

    const entries = result.rows
      .map((row) => {
        const payload = parsePlaybackSourcesCachePayload(row.payload);
        const field = typeof row.source_key === "string" ? row.source_key : payload?.key ?? "";

        if (!payload || !field) {
          return null;
        }

        return {
          ...payload,
          order: typeof row.sort_order === "number" ? row.sort_order : payload.order,
          quality: payload.quality || undefined,
          key: field,
        };
      })
      .filter((entry): entry is PlaybackSourcesCachePayload => entry !== null)
      .sort((left, right) => left.order - right.order)
      .map((item) => ({
        id: item.id,
        key: item.key,
        name: item.name,
        probe_url: item.probe_url,
        quality: item.quality,
        source_name: item.source_name,
        total_episodes: item.total_episodes,
      }));

    if (entries.length === 0) {
      return null;
    }

    return isPlaybackSourcesCacheItem(entries) ? entries : null;
  } catch {
    return null;
  }
}

export async function deletePlaybackSourcesCacheEntry(
  cacheStore: PlaybackCacheStore,
  cacheKey: string,
) {
  try {
    await cacheStore.query(
      "DELETE FROM playback_sources_cache WHERE cache_key = $1",
      [cacheKey],
    );
  } catch {
    // Ignore cache delete failures.
  }
}

export async function savePlaybackSourcesCacheEntry(
  cacheStore: PlaybackCacheStore,
  cacheKey: string,
  payload: PlaybackSourceCacheItem[],
) {
  if (payload.length === 0) {
    return;
  }

  try {
    const expiresAt = new Date(Date.now() + playbackSourcesCacheTtlSeconds * 1000).toISOString();

    await cacheStore.transaction(async (client) => {
      await client.query("DELETE FROM playback_sources_cache WHERE cache_key = $1", [cacheKey]);

      for (const [order, item] of payload.entries()) {
        await client.query(
          `INSERT INTO playback_sources_cache (cache_key, source_key, payload, sort_order, expires_at)
           VALUES ($1, $2, $3::jsonb, $4, $5)
           ON CONFLICT (cache_key, source_key) DO UPDATE SET
             payload = EXCLUDED.payload,
             sort_order = EXCLUDED.sort_order,
             expires_at = EXCLUDED.expires_at`,
          [
            cacheKey,
            item.key,
            JSON.stringify({
              id: item.id,
              key: item.key,
              name: item.name,
              order,
              probe_url: item.probe_url,
              quality: item.quality ?? "",
              source_name: item.source_name,
              total_episodes: item.total_episodes,
            }),
            order,
            expiresAt,
          ],
        );
      }
    });
  } catch {
    // Playback source lookup should still work when cache storage is temporarily unavailable.
  }
}
