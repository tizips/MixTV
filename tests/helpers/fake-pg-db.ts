import { vi } from "vitest";
import type { DbPort, SqlExecutor, SqlQueryResult } from "@/shared/db/db-port";

export interface FakePgSeed {
  app_configs?: Array<{ key: string; value: Record<string, unknown>; updated_at?: string | null }>;
  users?: Array<Record<string, unknown>>;
  video_sources?: Array<Record<string, unknown>>;
  favorites?: Array<Record<string, unknown>>;
  playback_progress?: Array<Record<string, unknown>>;
  playback_ad_skip_rules?: Array<Record<string, unknown>>;
  search_histories?: Array<{ user_id: string; keyword: string; searched_at: number }>;
  media_search_cache?: Array<Record<string, unknown>>;
  playback_detail_cache?: Array<Record<string, unknown>>;
  playback_sources_cache?: Array<Record<string, unknown>>;
  history_update_cache?: Array<Record<string, unknown>>;
  traffic_stats?: Array<Record<string, unknown>>;
}

function normalizeSql(sql: string) {
  return sql.replace(/\s+/g, " ").trim();
}

function isNotExpired(expiresAt: unknown) {
  if (expiresAt === undefined || expiresAt === null) {
    return true;
  }

  const ts = Date.parse(String(expiresAt));
  return Number.isNaN(ts) || ts > Date.now();
}

function cloneState<T>(value: T): T {
  return structuredClone(value);
}

export function createFakePgDb(seed: FakePgSeed = {}): DbPort & {
  queryMock: ReturnType<typeof vi.fn>;
  state: Required<FakePgSeed>;
} {
  let state: Required<FakePgSeed> = {
    app_configs: cloneState(seed.app_configs ?? []),
    users: cloneState(seed.users ?? []),
    video_sources: cloneState(seed.video_sources ?? []),
    favorites: cloneState(seed.favorites ?? []),
    playback_progress: cloneState(seed.playback_progress ?? []),
    playback_ad_skip_rules: cloneState(seed.playback_ad_skip_rules ?? []),
    search_histories: cloneState(seed.search_histories ?? []),
    media_search_cache: cloneState(seed.media_search_cache ?? []),
    playback_detail_cache: cloneState(seed.playback_detail_cache ?? []),
    playback_sources_cache: cloneState(seed.playback_sources_cache ?? []),
    history_update_cache: cloneState(seed.history_update_cache ?? []),
    traffic_stats: cloneState(seed.traffic_stats ?? []),
  };

  async function executeQuery<TRow = Record<string, unknown>>(
    text: string,
    params: readonly unknown[] = [],
  ): Promise<SqlQueryResult<TRow>> {
    const sql = normalizeSql(text);

    // app_configs
    if (sql.startsWith("SELECT value, updated_at FROM app_configs WHERE key = $1")) {
      const row = state.app_configs.find((item) => item.key === params[0]);
      return {
        rows: (row ? [{ value: row.value, updated_at: row.updated_at ?? null }] : []) as TRow[],
        rowCount: row ? 1 : 0,
      };
    }

    if (sql.startsWith("INSERT INTO app_configs")) {
      const [key, rawValue, updatedAt] = params;
      const value = typeof rawValue === "string" ? (JSON.parse(rawValue) as Record<string, unknown>) : (rawValue as Record<string, unknown>);
      const idx = state.app_configs.findIndex((item) => item.key === key);
      const record = {
        key: String(key),
        value,
        updated_at: typeof updatedAt === "string" ? updatedAt : null,
      };
      if (idx >= 0) {
        state.app_configs[idx] = record;
      } else {
        state.app_configs.push(record);
      }
      return { rows: [] as TRow[], rowCount: 1 };
    }

    // users
    if (sql.startsWith("SELECT username, role, status, password_hash, created_at, updated_at FROM users")) {
      const sorted = [...state.users].sort((a, b) =>
        String(a.created_at).localeCompare(String(b.created_at)) || String(a.username).localeCompare(String(b.username)),
      );
      return { rows: sorted as TRow[], rowCount: sorted.length };
    }

    if (sql.startsWith("INSERT INTO users")) {
      const [username, role, status, passwordHash, createdAt, updatedAt] = params;
      const idx = state.users.findIndex((item) => item.username === username);
      if (idx >= 0) {
        const existing = state.users[idx];
        state.users[idx] = {
          ...existing,
          role,
          status,
          password_hash: passwordHash ?? existing.password_hash ?? null,
          updated_at: updatedAt ?? null,
        };
      } else {
        state.users.push({
          username,
          role,
          status,
          password_hash: passwordHash ?? null,
          created_at: createdAt,
          updated_at: updatedAt ?? null,
        });
      }
      return { rows: [] as TRow[], rowCount: 1 };
    }

    if (sql.startsWith("DELETE FROM users WHERE username = $1")) {
      const before = state.users.length;
      state.users = state.users.filter((item) => item.username !== params[0]);
      return { rows: [] as TRow[], rowCount: before - state.users.length };
    }

    // video_sources
    if (sql.startsWith("SELECT key, name, api_url, no, status, adult, type, weight, validity, updated_at FROM video_sources")) {
      return { rows: [...state.video_sources] as TRow[], rowCount: state.video_sources.length };
    }

    if (sql.startsWith("INSERT INTO video_sources")) {
      const [key, name, apiUrl, no, status, adult, type, weight, validity, updatedAt] = params;
      const idx = state.video_sources.findIndex((item) => item.key === key);
      const row = {
        key,
        name,
        api_url: apiUrl,
        no,
        status,
        adult,
        type,
        weight,
        validity,
        updated_at: updatedAt ?? null,
      };
      if (idx >= 0) {
        state.video_sources[idx] = sql.includes("weight = EXCLUDED.weight")
          ? row
          : { ...row, weight: state.video_sources[idx].weight };
      } else {
        state.video_sources.push(row);
      }
      return { rows: [] as TRow[], rowCount: 1 };
    }

    if (sql.startsWith("DELETE FROM video_sources WHERE key = $1")) {
      const before = state.video_sources.length;
      state.video_sources = state.video_sources.filter((item) => item.key !== params[0]);
      return { rows: [] as TRow[], rowCount: before - state.video_sources.length };
    }

    // favorites
    if (sql.startsWith("SELECT resource_id FROM favorites WHERE user_id = $1 AND source = $2 AND resource_id = $3")) {
      const row = state.favorites.find(
        (item) => item.user_id === params[0] && item.source === params[1] && item.resource_id === params[2],
      );
      return { rows: (row ? [{ resource_id: row.resource_id }] : []) as TRow[], rowCount: row ? 1 : 0 };
    }

    if (sql.startsWith("SELECT") && sql.includes("FROM favorites WHERE user_id = $1 AND source = $2 AND resource_id = $3")) {
      const rows = state.favorites.filter(
        (item) => item.user_id === params[0] && item.source === params[1] && item.resource_id === params[2],
      );
      return { rows: rows.slice(0, 1) as TRow[], rowCount: rows.length > 0 ? 1 : 0 };
    }

    if (sql.startsWith("SELECT") && sql.includes("FROM favorites WHERE user_id = $1")) {
      const rows = state.favorites
        .filter((item) => item.user_id === params[0])
        .sort((a, b) => Number(b.save_time) - Number(a.save_time));
      return { rows: rows as TRow[], rowCount: rows.length };
    }

    if (sql.startsWith("INSERT INTO favorites")) {
      const [
        user_id,
        source,
        resource_id,
        cover,
        douban_id,
        original_episodes,
        search_index,
        remarks,
        save_time,
        search_title,
        source_name,
        title,
        year,
      ] = params;
      const row = {
        user_id,
        source,
        resource_id,
        cover,
        douban_id,
        original_episodes,
        search_index,
        remarks,
        save_time,
        search_title,
        source_name,
        title,
        year,
      };
      const idx = state.favorites.findIndex(
        (item) => item.user_id === user_id && item.source === source && item.resource_id === resource_id,
      );
      if (idx >= 0) {
        state.favorites[idx] = row;
      } else {
        state.favorites.push(row);
      }
      return { rows: [] as TRow[], rowCount: 1 };
    }

    if (sql.startsWith("DELETE FROM favorites WHERE user_id = $1 AND source = $2 AND resource_id = $3")) {
      const before = state.favorites.length;
      state.favorites = state.favorites.filter(
        (item) => !(item.user_id === params[0] && item.source === params[1] && item.resource_id === params[2]),
      );
      return { rows: [] as TRow[], rowCount: before - state.favorites.length };
    }

    // playback_progress
    if (sql.startsWith("SELECT DISTINCT user_id FROM playback_progress")) {
      const userIds = [...new Set(state.playback_progress.map((item) => String(item.user_id)))];
      return { rows: userIds.map((user_id) => ({ user_id })) as TRow[], rowCount: userIds.length };
    }

    if (sql.startsWith("SELECT") && sql.includes("FROM playback_progress WHERE user_id = $1 AND search_index = $2")) {
      const rows = state.playback_progress
        .filter((item) => item.user_id === params[0] && item.search_index === params[1])
        .sort((a, b) => Number(b.save_time) - Number(a.save_time));
      return { rows: rows.slice(0, 1) as TRow[], rowCount: rows.length > 0 ? 1 : 0 };
    }

    if (sql.startsWith("SELECT") && sql.includes("FROM playback_progress WHERE user_id = $1 AND source = $2 AND resource_id = $3")) {
      const rows = state.playback_progress.filter(
        (item) => item.user_id === params[0] && item.source === params[1] && item.resource_id === params[2],
      );
      return { rows: rows.slice(0, 1) as TRow[], rowCount: rows.length > 0 ? 1 : 0 };
    }

    if (sql.startsWith("SELECT") && sql.includes("FROM playback_progress WHERE user_id = $1")) {
      const rows = state.playback_progress
        .filter((item) => item.user_id === params[0])
        .sort((a, b) => Number(b.save_time) - Number(a.save_time));
      return { rows: rows as TRow[], rowCount: rows.length };
    }

    if (sql.startsWith("INSERT INTO playback_progress")) {
      const [
        user_id,
        source,
        resource_id,
        cover,
        douban_id,
        search_index,
        original_episodes,
        play_time,
        play_episodes,
        remarks,
        save_time,
        search_title,
        source_name,
        title,
        total_time,
        year,
      ] = params;
      const idx = state.playback_progress.findIndex(
        (item) => item.user_id === user_id && item.source === source && item.resource_id === resource_id,
      );
      if (idx >= 0 && sql.includes("DO UPDATE SET original_episodes = EXCLUDED.original_episodes") && !sql.includes("play_time = EXCLUDED.play_time")) {
        state.playback_progress[idx] = {
          ...state.playback_progress[idx],
          original_episodes,
        };
      } else {
        const row = {
          user_id,
          source,
          resource_id,
          cover,
          douban_id,
          search_index,
          original_episodes,
          play_time,
          play_episodes,
          remarks,
          save_time,
          search_title,
          source_name,
          title,
          total_time,
          year,
        };
        if (idx >= 0) {
          state.playback_progress[idx] = row;
        } else {
          state.playback_progress.push(row);
        }
      }
      return { rows: [] as TRow[], rowCount: 1 };
    }

    if (sql.startsWith("DELETE FROM playback_progress WHERE user_id = $1 AND source = $2 AND resource_id = $3")) {
      const before = state.playback_progress.length;
      state.playback_progress = state.playback_progress.filter(
        (item) => !(item.user_id === params[0] && item.source === params[1] && item.resource_id === params[2]),
      );
      return { rows: [] as TRow[], rowCount: before - state.playback_progress.length };
    }

    // search_histories
    if (sql.startsWith("SELECT keyword FROM search_histories WHERE user_id = $1")) {
      const limit = Number(params[1] ?? 20);
      const rows = state.search_histories
        .filter((item) => item.user_id === params[0])
        .sort((a, b) => b.searched_at - a.searched_at)
        .slice(0, limit)
        .map((item) => ({ keyword: item.keyword }));
      return { rows: rows as TRow[], rowCount: rows.length };
    }

    if (sql.startsWith("INSERT INTO search_histories")) {
      const [userId, keyword, searchedAt] = params;
      const idx = state.search_histories.findIndex(
        (item) => item.user_id === userId && item.keyword === keyword,
      );
      const row = {
        user_id: String(userId),
        keyword: String(keyword),
        searched_at: Number(searchedAt),
      };
      if (idx >= 0) {
        state.search_histories[idx] = row;
      } else {
        state.search_histories.push(row);
      }
      return { rows: [] as TRow[], rowCount: 1 };
    }

    if (sql.startsWith("DELETE FROM search_histories WHERE user_id = $1 AND keyword NOT IN")) {
      const userId = String(params[0]);
      const limit = Number(params[1] ?? 20);
      const keep = new Set(
        state.search_histories
          .filter((item) => item.user_id === userId)
          .sort((a, b) => b.searched_at - a.searched_at)
          .slice(0, limit)
          .map((item) => item.keyword),
      );
      const before = state.search_histories.length;
      state.search_histories = state.search_histories.filter(
        (item) => item.user_id !== userId || keep.has(item.keyword),
      );
      return { rows: [] as TRow[], rowCount: before - state.search_histories.length };
    }

    if (sql.startsWith("DELETE FROM search_histories WHERE user_id = $1 AND keyword = $2")) {
      const before = state.search_histories.length;
      state.search_histories = state.search_histories.filter(
        (item) => !(item.user_id === params[0] && item.keyword === params[1]),
      );
      return { rows: [] as TRow[], rowCount: before - state.search_histories.length };
    }

    if (sql.startsWith("DELETE FROM search_histories WHERE user_id = $1")) {
      const before = state.search_histories.length;
      state.search_histories = state.search_histories.filter((item) => item.user_id !== params[0]);
      return { rows: [] as TRow[], rowCount: before - state.search_histories.length };
    }

    // media_search_cache
    if (sql.startsWith("INSERT INTO media_search_cache")) {
      const [search_index, resource_key, resource_id, name, quality, total_episodes, expires_at] = params;
      const idx = state.media_search_cache.findIndex(
        (item) => item.search_index === search_index && item.resource_key === resource_key,
      );
      const row = { search_index, resource_key, resource_id, name, quality, total_episodes, expires_at };
      if (idx >= 0) {
        state.media_search_cache[idx] = row;
      } else {
        state.media_search_cache.push(row);
      }
      return { rows: [] as TRow[], rowCount: 1 };
    }

    if (sql.startsWith("SELECT") && sql.includes("FROM media_search_cache WHERE search_index = $1")) {
      const rows = state.media_search_cache.filter(
        (item) => item.search_index === params[0] && isNotExpired(item.expires_at),
      );
      return { rows: rows as TRow[], rowCount: rows.length };
    }

    if (sql.startsWith("DELETE FROM media_search_cache WHERE search_index = $1 AND resource_key = $2")) {
      const before = state.media_search_cache.length;
      state.media_search_cache = state.media_search_cache.filter(
        (item) => !(item.search_index === params[0] && item.resource_key === params[1]),
      );
      return { rows: [] as TRow[], rowCount: before - state.media_search_cache.length };
    }

    // playback_detail_cache
    if (sql.startsWith("SELECT") && sql.includes("FROM playback_detail_cache WHERE source_key = $1 AND resource_id = $2")) {
      const row = state.playback_detail_cache.find(
        (item) =>
          item.source_key === params[0] &&
          item.resource_id === params[1] &&
          isNotExpired(item.expires_at),
      );
      return { rows: (row ? [{ payload: row.payload }] : []) as TRow[], rowCount: row ? 1 : 0 };
    }

    if (sql.startsWith("INSERT INTO playback_detail_cache")) {
      const [source_key, resource_id, rawPayload, expires_at] = params;
      const payload = typeof rawPayload === "string" ? JSON.parse(rawPayload) : rawPayload;
      const idx = state.playback_detail_cache.findIndex(
        (item) => item.source_key === source_key && item.resource_id === resource_id,
      );
      const row = { source_key, resource_id, payload, expires_at };
      if (idx >= 0) {
        state.playback_detail_cache[idx] = row;
      } else {
        state.playback_detail_cache.push(row);
      }
      return { rows: [] as TRow[], rowCount: 1 };
    }

    if (sql.startsWith("DELETE FROM playback_detail_cache WHERE source_key = $1 AND resource_id = $2")) {
      const before = state.playback_detail_cache.length;
      state.playback_detail_cache = state.playback_detail_cache.filter(
        (item) => !(item.source_key === params[0] && item.resource_id === params[1]),
      );
      return { rows: [] as TRow[], rowCount: before - state.playback_detail_cache.length };
    }

    // playback_sources_cache
    if (sql.startsWith("SELECT") && sql.includes("FROM playback_sources_cache WHERE cache_key = $1")) {
      const rows = state.playback_sources_cache
        .filter((item) => item.cache_key === params[0] && isNotExpired(item.expires_at))
        .sort((a, b) => Number(a.sort_order) - Number(b.sort_order));
      return { rows: rows as TRow[], rowCount: rows.length };
    }

    if (sql.startsWith("DELETE FROM playback_sources_cache WHERE cache_key = $1")) {
      const before = state.playback_sources_cache.length;
      state.playback_sources_cache = state.playback_sources_cache.filter(
        (item) => item.cache_key !== params[0],
      );
      return { rows: [] as TRow[], rowCount: before - state.playback_sources_cache.length };
    }

    if (sql.startsWith("INSERT INTO playback_sources_cache")) {
      const [cache_key, source_key, rawPayload, sort_order, expires_at] = params;
      const payload = typeof rawPayload === "string" ? JSON.parse(rawPayload) : rawPayload;
      const idx = state.playback_sources_cache.findIndex(
        (item) => item.cache_key === cache_key && item.source_key === source_key,
      );
      const row = { cache_key, source_key, payload, sort_order, expires_at };
      if (idx >= 0) {
        state.playback_sources_cache[idx] = row;
      } else {
        state.playback_sources_cache.push(row);
      }
      return { rows: [] as TRow[], rowCount: 1 };
    }

    // history_update_cache
    if (sql.includes("FROM history_update_cache WHERE source = $1 AND resource_id = $2")) {
      const row = state.history_update_cache.find(
        (item) =>
          item.source === params[0] &&
          item.resource_id === params[1] &&
          isNotExpired(item.expires_at),
      );
      return {
        rows: (row ? [{ original_episodes: row.original_episodes }] : []) as TRow[],
        rowCount: row ? 1 : 0,
      };
    }

    if (sql.startsWith("INSERT INTO history_update_cache")) {
      const [source, resource_id, original_episodes, expires_at] = params;
      const idx = state.history_update_cache.findIndex(
        (item) => item.source === source && item.resource_id === resource_id,
      );
      const row = { source, resource_id, original_episodes, expires_at };
      if (idx >= 0) {
        state.history_update_cache[idx] = row;
      } else {
        state.history_update_cache.push(row);
      }
      return { rows: [] as TRow[], rowCount: 1 };
    }

    // traffic_stats
    if (sql.startsWith("INSERT INTO traffic_stats")) {
      const [day_key, minute_key, kind, count, duration_ms, success_count, fail_count, expires_at] = params;
      const idx = state.traffic_stats.findIndex(
        (item) => item.day_key === day_key && item.minute_key === minute_key && item.kind === kind,
      );
      if (idx >= 0) {
        const current = state.traffic_stats[idx];
        state.traffic_stats[idx] = {
          day_key,
          minute_key,
          kind,
          count: Number(current.count) + Number(count),
          duration_ms: Number(current.duration_ms) + Number(duration_ms),
          success_count: Number(current.success_count) + Number(success_count),
          fail_count: Number(current.fail_count) + Number(fail_count),
          expires_at,
        };
      } else {
        state.traffic_stats.push({
          day_key,
          minute_key,
          kind,
          count,
          duration_ms,
          success_count,
          fail_count,
          expires_at,
        });
      }
      return { rows: [] as TRow[], rowCount: 1 };
    }

    if (sql.includes("FROM traffic_stats WHERE day_key = $1 AND minute_key = $2")) {
      const rows = state.traffic_stats.filter(
        (item) =>
          item.day_key === params[0] &&
          item.minute_key === params[1] &&
          isNotExpired(item.expires_at),
      );
      return { rows: rows as TRow[], rowCount: rows.length };
    }

    if (sql.includes("FROM traffic_stats WHERE day_key = ANY($1)")) {
      const dayKeys = new Set(Array.isArray(params[0]) ? params[0] : []);
      const rows = state.traffic_stats.filter(
        (item) => dayKeys.has(item.day_key) && isNotExpired(item.expires_at),
      );
      return { rows: rows as TRow[], rowCount: rows.length };
    }

    // playback_ad_skip_rules
    if (sql.startsWith("SELECT scope, target_key, config FROM playback_ad_skip_rules WHERE user_id = $1")) {
      const rows = state.playback_ad_skip_rules
        .filter((item) => item.user_id === params[0])
        .map((item) => ({
          scope: item.scope,
          target_key: item.target_key,
          config: item.config,
        }));
      return { rows: rows as TRow[], rowCount: rows.length };
    }

    if (sql.startsWith("INSERT INTO playback_ad_skip_rules")) {
      const [user_id, scope, target_key, rawConfig, updated_at] = params;
      const config =
        typeof rawConfig === "string"
          ? (JSON.parse(rawConfig) as Record<string, unknown>)
          : (rawConfig as Record<string, unknown>);
      const idx = state.playback_ad_skip_rules.findIndex(
        (item) => item.user_id === user_id && item.scope === scope && item.target_key === target_key,
      );
      const row = {
        user_id,
        scope,
        target_key,
        config,
        updated_at,
      };
      if (idx >= 0) {
        state.playback_ad_skip_rules[idx] = row;
      } else {
        state.playback_ad_skip_rules.push(row);
      }
      return { rows: [] as TRow[], rowCount: 1 };
    }

    if (sql.startsWith("DELETE FROM playback_ad_skip_rules WHERE user_id = $1 AND scope = $2 AND target_key = $3")) {
      const before = state.playback_ad_skip_rules.length;
      state.playback_ad_skip_rules = state.playback_ad_skip_rules.filter(
        (item) => !(item.user_id === params[0] && item.scope === params[1] && item.target_key === params[2]),
      );
      return { rows: [] as TRow[], rowCount: before - state.playback_ad_skip_rules.length };
    }

    throw new Error(`Unhandled SQL in fakePgDb: ${sql}`);
  }

  const queryMock = vi.fn(executeQuery);

  return {
    get state() {
      return state;
    },
    queryMock,
    query: queryMock as unknown as DbPort["query"],
    async transaction<TResult>(fn: (client: SqlExecutor) => Promise<TResult>): Promise<TResult> {
      const snapshot = cloneState(state);
      try {
        return await fn({
          query: queryMock as unknown as SqlExecutor["query"],
        });
      } catch (error) {
        state = snapshot;
        throw error;
      }
    },
  };
}
