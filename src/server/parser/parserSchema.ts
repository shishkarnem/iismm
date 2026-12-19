import { getPgDB, pgQuery } from '../db/postgres';

let schemaEnsurePromise: Promise<void> | null = null;

const PARSER_DDLS: string[] = [
  `CREATE TABLE IF NOT EXISTS parser_crosspost_rules (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    source_channel TEXT NOT NULL,
    source_channel_id TEXT DEFAULT '',
    source_title TEXT DEFAULT '',
    target_channel TEXT NOT NULL,
    enabled INT4 DEFAULT 1,
    delivery_mode TEXT DEFAULT 'immediate',
    rewrite_enabled INT4 DEFAULT 0,
    rewrite_prompt TEXT DEFAULT '',
    use_style INT4 DEFAULT 0,
    style_id TEXT DEFAULT '',
    style_title TEXT DEFAULT '',
    message_format TEXT DEFAULT 'v2',
    save_to_posts INT4 DEFAULT 1,
    linked_scenario_id TEXT DEFAULT '',
    include_source_link INT4 DEFAULT 0,
    skip_forwards INT4 DEFAULT 0,
    posts_processed INT4 DEFAULT 0,
    last_post_at TEXT DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );`,
  `CREATE INDEX IF NOT EXISTS idx_pcr_user ON parser_crosspost_rules(user_id);`,
  `CREATE INDEX IF NOT EXISTS idx_pcr_source ON parser_crosspost_rules(source_channel, enabled);`,
  `CREATE TABLE IF NOT EXISTS channel_queue_settings (
    channel_key TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    channel_label TEXT DEFAULT '',
    enabled INT4 DEFAULT 1,
    timezone TEXT DEFAULT 'Europe/Moscow',
    slots_json TEXT DEFAULT '["09:00","13:00","17:00","21:00"]',
    days_of_week_json TEXT DEFAULT '[1,2,3,4,5,6,7]',
    min_interval_minutes INT4 DEFAULT 30,
    default_delivery_mode TEXT DEFAULT 'queue',
    updated_at TEXT NOT NULL
  );`,
  `CREATE INDEX IF NOT EXISTS idx_cqs_user ON channel_queue_settings(user_id);`,
  `CREATE TABLE IF NOT EXISTS parser_bot_sessions (
    id TEXT PRIMARY KEY,
    telegram_user_id INT8 NOT NULL,
    user_id TEXT NOT NULL,
    state TEXT DEFAULT 'awaiting_post',
    source_chat_id TEXT DEFAULT '',
    source_chat_title TEXT DEFAULT '',
    source_message_id TEXT DEFAULT '',
    media_group_id TEXT DEFAULT '',
    original_text TEXT DEFAULT '',
    current_text TEXT DEFAULT '',
    message_format TEXT DEFAULT 'v2',
    attachment_type TEXT DEFAULT 'none',
    attachment_urls_json TEXT DEFAULT '[]',
    target_channel TEXT DEFAULT '',
    rewrite_prompt TEXT DEFAULT '',
    use_style INT4 DEFAULT 0,
    style_id TEXT DEFAULT '',
    last_bot_message_id TEXT DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );`,
  `CREATE INDEX IF NOT EXISTS idx_pbs_tg_user ON parser_bot_sessions(telegram_user_id);`,
  `CREATE TABLE IF NOT EXISTS parser_seen_posts (
    dedup_key TEXT PRIMARY KEY,
    chat_key TEXT NOT NULL,
    message_id TEXT DEFAULT '',
    media_group_id TEXT DEFAULT '',
    content_hash TEXT DEFAULT '',
    saved_post_id TEXT DEFAULT '',
    status TEXT DEFAULT 'processed',
    created_at_ms INT8 NOT NULL,
    created_at TEXT NOT NULL
  );`,
  `CREATE INDEX IF NOT EXISTS idx_psp_chat_msg ON parser_seen_posts(chat_key, message_id);`,
  `CREATE INDEX IF NOT EXISTS idx_psp_chat_hash ON parser_seen_posts(chat_key, content_hash, created_at_ms);`,
  `CREATE TABLE IF NOT EXISTS parser_monitored_channels (
    channel_key TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    chat_id TEXT DEFAULT '',
    chat_username TEXT DEFAULT '',
    chat_title TEXT DEFAULT '',
    bot_username TEXT DEFAULT '@iismmAI',
    is_admin INT4 DEFAULT 0,
    member_status TEXT DEFAULT '',
    last_verified_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );`,
  `CREATE INDEX IF NOT EXISTS idx_pmc_user ON parser_monitored_channels(user_id);`,
  // Idempotent column migrations for existing parser_bot_sessions tables
  `ALTER TABLE parser_bot_sessions ADD COLUMN IF NOT EXISTS chat_id TEXT DEFAULT '';`,
  `ALTER TABLE parser_bot_sessions ADD COLUMN IF NOT EXISTS source_channel TEXT DEFAULT '';`,
  `ALTER TABLE parser_bot_sessions ADD COLUMN IF NOT EXISTS source_url TEXT DEFAULT '';`,
  `ALTER TABLE parser_bot_sessions ADD COLUMN IF NOT EXISTS media_urls_json TEXT DEFAULT '[]';`,
  `ALTER TABLE parser_bot_sessions ADD COLUMN IF NOT EXISTS style_title TEXT DEFAULT '';`,
  `ALTER TABLE parser_bot_sessions ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'draft';`,
  `ALTER TABLE parser_bot_sessions ADD COLUMN IF NOT EXISTS control_message_id INT4 DEFAULT 0;`,
  `ALTER TABLE parser_bot_sessions ADD COLUMN IF NOT EXISTS awaiting_prompt_reply INT4 DEFAULT 0;`,
  `ALTER TABLE parser_bot_sessions ADD COLUMN IF NOT EXISTS inline_buttons_json TEXT DEFAULT '[]';`,
  `ALTER TABLE parser_bot_sessions ADD COLUMN IF NOT EXISTS detected_format TEXT DEFAULT 'v2';`,
  `ALTER TABLE parser_bot_sessions ADD COLUMN IF NOT EXISTS format_mode TEXT DEFAULT 'auto';`,
  `ALTER TABLE parser_bot_sessions ADD COLUMN IF NOT EXISTS bot_scenario_id TEXT DEFAULT '';`,
  `ALTER TABLE parser_bot_sessions ADD COLUMN IF NOT EXISTS duplicate_warning TEXT DEFAULT '';`,
  // Idempotent column migrations for existing parser_crosspost_rules tables
  `ALTER TABLE parser_crosspost_rules ADD COLUMN IF NOT EXISTS title TEXT DEFAULT '';`,
  `ALTER TABLE parser_crosspost_rules ADD COLUMN IF NOT EXISTS source_channel_key TEXT DEFAULT '';`,
  `ALTER TABLE parser_crosspost_rules ADD COLUMN IF NOT EXISTS source_channel_label TEXT DEFAULT '';`,
  `ALTER TABLE parser_crosspost_rules ADD COLUMN IF NOT EXISTS source_channels_json TEXT DEFAULT '[]';`,
  `ALTER TABLE parser_crosspost_rules ADD COLUMN IF NOT EXISTS target_channel_key TEXT DEFAULT '';`,
  `ALTER TABLE parser_crosspost_rules ADD COLUMN IF NOT EXISTS target_channel_label TEXT DEFAULT '';`,
  `ALTER TABLE parser_crosspost_rules ADD COLUMN IF NOT EXISTS last_triggered_at TEXT DEFAULT '';`,
  `ALTER TABLE parser_crosspost_rules ADD COLUMN IF NOT EXISTS runs_count INT4 DEFAULT 0;`,
  `ALTER TABLE parser_crosspost_rules ADD COLUMN IF NOT EXISTS use_source_refs INT4 DEFAULT 1;`,
  `ALTER TABLE parser_crosspost_rules ADD COLUMN IF NOT EXISTS source_media_mode TEXT DEFAULT 'keep_original';`,
  `ALTER TABLE parser_crosspost_rules ADD COLUMN IF NOT EXISTS paused_until TEXT DEFAULT '';`,
  `ALTER TABLE parser_crosspost_rules ADD COLUMN IF NOT EXISTS paused_at TEXT DEFAULT '';`,
  `ALTER TABLE parser_crosspost_rules ADD COLUMN IF NOT EXISTS pause_reason TEXT DEFAULT '';`,
  `ALTER TABLE sceneries ADD COLUMN IF NOT EXISTS paused_until TEXT;`,
  `ALTER TABLE sceneries ADD COLUMN IF NOT EXISTS paused_at TEXT;`,
  `ALTER TABLE sceneries ADD COLUMN IF NOT EXISTS pause_reason TEXT;`,
  `CREATE INDEX IF NOT EXISTS idx_pcr_source_key ON parser_crosspost_rules(source_channel_key, enabled);`,
  // Idempotent column migrations for monitored channels (pause, counters, last post sync)
  `ALTER TABLE parser_monitored_channels ADD COLUMN IF NOT EXISTS is_active INT4 DEFAULT 1;`,
  `ALTER TABLE parser_monitored_channels ADD COLUMN IF NOT EXISTS posts_count INT4 DEFAULT 0;`,
  `ALTER TABLE parser_monitored_channels ADD COLUMN IF NOT EXISTS last_post_url TEXT DEFAULT '';`,
  `ALTER TABLE parser_monitored_channels ADD COLUMN IF NOT EXISTS last_synced_at TEXT DEFAULT '';`,
  `CREATE INDEX IF NOT EXISTS idx_pmc_chat_id ON parser_monitored_channels(chat_id);`,
  // Idempotent column migrations for parser_seen_posts (raw_hash edit tracking, slug, post_url, updated_at)
  `ALTER TABLE parser_seen_posts ADD COLUMN IF NOT EXISTS raw_hash TEXT DEFAULT '';`,
  `ALTER TABLE parser_seen_posts ADD COLUMN IF NOT EXISTS article_slug TEXT DEFAULT '';`,
  `ALTER TABLE parser_seen_posts ADD COLUMN IF NOT EXISTS channel_username TEXT DEFAULT '';`,
  `ALTER TABLE parser_seen_posts ADD COLUMN IF NOT EXISTS channel_title TEXT DEFAULT '';`,
  `ALTER TABLE parser_seen_posts ADD COLUMN IF NOT EXISTS post_url TEXT DEFAULT '';`,
  `ALTER TABLE parser_seen_posts ADD COLUMN IF NOT EXISTS updated_at TEXT DEFAULT '';`,
  `CREATE INDEX IF NOT EXISTS idx_psp_media_group ON parser_seen_posts(media_group_id);`,
  // File storage description column for [tg_uid:...] & [sha256:...] media deduplication
  `ALTER TABLE file_storage ADD COLUMN IF NOT EXISTS description TEXT DEFAULT '';`,
  // System logs for parser sync diagnostics & quiet INFO tracking
  `CREATE TABLE IF NOT EXISTS system_logs (
    id TEXT PRIMARY KEY,
    level TEXT NOT NULL,
    source TEXT NOT NULL,
    message TEXT NOT NULL,
    created_at TEXT NOT NULL
  );`,
  `CREATE INDEX IF NOT EXISTS idx_syslogs_source_created ON system_logs(source, created_at);`,
  // External RSS trigger deduplication & poller state tables
  `CREATE TABLE IF NOT EXISTS rss_seen_items (
    dedup_key TEXT PRIMARY KEY,
    scope TEXT NOT NULL,
    user_id TEXT DEFAULT '',
    scenario_id TEXT DEFAULT '',
    feed_url TEXT DEFAULT '',
    item_guid TEXT DEFAULT '',
    title TEXT DEFAULT '',
    link TEXT DEFAULT '',
    content_hash TEXT DEFAULT '',
    created_at_ms INT8 NOT NULL,
    created_at TEXT NOT NULL
  );`,
  `CREATE INDEX IF NOT EXISTS idx_rsi_scope_scen ON rss_seen_items(scope, scenario_id, created_at_ms);`,
  `CREATE INDEX IF NOT EXISTS idx_rsi_user_hash ON rss_seen_items(user_id, content_hash, created_at_ms);`,
  `CREATE TABLE IF NOT EXISTS rss_feed_state (
    state_key TEXT PRIMARY KEY,
    scenario_id TEXT NOT NULL,
    feed_url TEXT NOT NULL,
    last_etag TEXT DEFAULT '',
    last_modified TEXT DEFAULT '',
    last_item_guid TEXT DEFAULT '',
    last_checked_at TEXT DEFAULT '',
    last_checked_ms INT8 DEFAULT 0,
    last_error TEXT DEFAULT ''
  );`,
  `ALTER TABLE rss_seen_items ADD COLUMN IF NOT EXISTS pub_date_ms INT8 DEFAULT 0;`,
  `ALTER TABLE rss_seen_items ADD COLUMN IF NOT EXISTS pub_date_iso TEXT DEFAULT '';`,
  `ALTER TABLE rss_seen_items ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'processed';`,
  `ALTER TABLE rss_feed_state ADD COLUMN IF NOT EXISTS last_item_pub_date_ms INT8 DEFAULT 0;`,
  `ALTER TABLE rss_feed_state ADD COLUMN IF NOT EXISTS last_item_pub_date_iso TEXT DEFAULT '';`,
  `ALTER TABLE rss_feed_state ADD COLUMN IF NOT EXISTS last_item_title TEXT DEFAULT '';`,
  `ALTER TABLE rss_feed_state ADD COLUMN IF NOT EXISTS total_items_count INT4 DEFAULT 0;`,
  `ALTER TABLE rss_feed_state ADD COLUMN IF NOT EXISTS fresh_items_count INT4 DEFAULT 0;`,
  `ALTER TABLE rss_feed_state ADD COLUMN IF NOT EXISTS unseen_items_count INT4 DEFAULT 0;`,
  `ALTER TABLE rss_feed_state ADD COLUMN IF NOT EXISTS seen_items_count INT4 DEFAULT 0;`,
  `ALTER TABLE rss_feed_state ADD COLUMN IF NOT EXISTS last_poll_decision TEXT DEFAULT '';`,
  `ALTER TABLE rss_feed_state ADD COLUMN IF NOT EXISTS last_triggered_at TEXT DEFAULT '';`,
  `ALTER TABLE rss_feed_state ADD COLUMN IF NOT EXISTS last_triggered_ms INT8 DEFAULT 0;`,
  `CREATE INDEX IF NOT EXISTS idx_rfs_scenario ON rss_feed_state(scenario_id);`
];

export async function ensureParserSchema(): Promise<void> {
  if (schemaEnsurePromise) return schemaEnsurePromise;
  schemaEnsurePromise = (async () => {
    try {
      const db = await getPgDB();
      for (const ddl of PARSER_DDLS) {
        try {
          db.mem.public.none(ddl);
        } catch {}
      }
    } catch {}

    try {
      for (const ddl of PARSER_DDLS) {
        await pgQuery(ddl, [], { safeMode: false, retries: 1 });
      }
    } catch {
      schemaEnsurePromise = null;
    }
  })();
  return schemaEnsurePromise;
}
