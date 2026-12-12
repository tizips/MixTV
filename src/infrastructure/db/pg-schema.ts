export const POSTGRES_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS app_configs (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL,
  updated_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS users (
  username TEXT PRIMARY KEY,
  role TEXT NOT NULL,
  status TEXT NOT NULL,
  password_hash TEXT,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS video_sources (
  key TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  api_url TEXT NOT NULL,
  no INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'enabled',
  adult BOOLEAN NOT NULL DEFAULT FALSE,
  type TEXT NOT NULL DEFAULT 'normal',
  weight INTEGER NOT NULL DEFAULT 1,
  validity TEXT NOT NULL DEFAULT 'warning',
  updated_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS favorites (
  user_id TEXT NOT NULL,
  source TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  cover TEXT NOT NULL DEFAULT '',
  douban_id INTEGER NOT NULL DEFAULT 0,
  original_episodes INTEGER NOT NULL DEFAULT 0,
  search_index TEXT,
  remarks TEXT NOT NULL DEFAULT '',
  save_time BIGINT NOT NULL,
  search_title TEXT NOT NULL DEFAULT '',
  source_name TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  year TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (user_id, source, resource_id)
);

CREATE INDEX IF NOT EXISTS idx_favorites_user_save_time
  ON favorites (user_id, save_time DESC);

CREATE TABLE IF NOT EXISTS playback_progress (
  user_id TEXT NOT NULL,
  source TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  cover TEXT NOT NULL DEFAULT '',
  douban_id INTEGER NOT NULL DEFAULT 0,
  search_index TEXT,
  original_episodes INTEGER NOT NULL DEFAULT 0,
  play_time INTEGER NOT NULL DEFAULT 0,
  play_episodes INTEGER NOT NULL DEFAULT 0,
  remarks TEXT NOT NULL DEFAULT '',
  save_time BIGINT NOT NULL,
  search_title TEXT NOT NULL DEFAULT '',
  source_name TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  total_time INTEGER NOT NULL DEFAULT 0,
  year TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (user_id, source, resource_id)
);

CREATE INDEX IF NOT EXISTS idx_playback_progress_user_save_time
  ON playback_progress (user_id, save_time DESC);

CREATE INDEX IF NOT EXISTS idx_playback_progress_user_search_index
  ON playback_progress (user_id, search_index);

CREATE TABLE IF NOT EXISTS search_histories (
  user_id TEXT NOT NULL,
  keyword TEXT NOT NULL,
  searched_at BIGINT NOT NULL,
  PRIMARY KEY (user_id, keyword)
);

CREATE INDEX IF NOT EXISTS idx_search_histories_user_searched_at
  ON search_histories (user_id, searched_at DESC);

CREATE TABLE IF NOT EXISTS media_search_cache (
  search_index TEXT NOT NULL,
  resource_key TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  name TEXT NOT NULL,
  quality TEXT NOT NULL DEFAULT '',
  total_episodes INTEGER NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (search_index, resource_key)
);

CREATE INDEX IF NOT EXISTS idx_media_search_cache_expires_at
  ON media_search_cache (expires_at);

CREATE TABLE IF NOT EXISTS playback_detail_cache (
  source_key TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  payload JSONB NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (source_key, resource_id)
);

CREATE TABLE IF NOT EXISTS playback_sources_cache (
  cache_key TEXT NOT NULL,
  source_key TEXT NOT NULL,
  payload JSONB NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (cache_key, source_key)
);

CREATE TABLE IF NOT EXISTS history_update_cache (
  source TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  original_episodes INTEGER NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (source, resource_id)
);

CREATE TABLE IF NOT EXISTS traffic_stats (
  day_key TEXT NOT NULL,
  minute_key TEXT NOT NULL,
  kind TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  duration_ms BIGINT NOT NULL DEFAULT 0,
  success_count INTEGER NOT NULL DEFAULT 0,
  fail_count INTEGER NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (day_key, minute_key, kind)
);

CREATE INDEX IF NOT EXISTS idx_traffic_stats_day_key
  ON traffic_stats (day_key);

CREATE INDEX IF NOT EXISTS idx_traffic_stats_expires_at
  ON traffic_stats (expires_at);

CREATE TABLE IF NOT EXISTS playback_ad_skip_rules (
  user_id TEXT NOT NULL,
  scope TEXT NOT NULL,
  target_key TEXT NOT NULL,
  config JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (user_id, scope, target_key)
);

CREATE INDEX IF NOT EXISTS idx_playback_ad_skip_rules_user_scope
  ON playback_ad_skip_rules (user_id, scope);
`;
