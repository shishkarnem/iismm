import type { PgTableMeta } from '../tableDefinitionsCore';

export const PG_PARSER_AND_QUEUE_TABLES: PgTableMeta[] = [
  {
    name: 'scheduled_jobs',
    pk: ['id'],
    hasUpdatedAt: true,
    ddl: `CREATE TABLE IF NOT EXISTS scheduled_jobs (
      id TEXT PRIMARY KEY,
      job_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      cron_id TEXT DEFAULT '',
      user_id TEXT NOT NULL DEFAULT '',
      slot_key TEXT NOT NULL DEFAULT '',
      run_id TEXT NOT NULL UNIQUE,
      scheduled_for TEXT NOT NULL,
      enqueued_at TEXT NOT NULL,
      available_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'queued',
      priority INT4 NOT NULL DEFAULT 10,
      attempts INT4 NOT NULL DEFAULT 0,
      max_attempts INT4 NOT NULL DEFAULT 2,
      locked_by TEXT DEFAULT '',
      locked_until TEXT DEFAULT '',
      last_heartbeat_at TEXT DEFAULT '',
      payload_json TEXT DEFAULT '{}',
      error_text TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      finished_at TEXT DEFAULT ''
    );`,
    indexes: [
      `CREATE INDEX IF NOT EXISTS idx_sched_jobs_status_avail ON scheduled_jobs(status, priority DESC, available_at ASC);`,
      `CREATE INDEX IF NOT EXISTS idx_sched_jobs_type_status ON scheduled_jobs(job_type, status, available_at ASC);`,
      `CREATE INDEX IF NOT EXISTS idx_sched_jobs_user_status ON scheduled_jobs(user_id, status);`,
      `CREATE INDEX IF NOT EXISTS idx_sched_jobs_entity ON scheduled_jobs(entity_id, slot_key);`
    ]
  },
  {
    name: 'balance_holds',
    pk: ['hold_id'],
    ddl: `CREATE TABLE IF NOT EXISTS balance_holds (
      hold_id TEXT PRIMARY KEY,
      idempotency_key TEXT NOT NULL UNIQUE,
      user_id TEXT NOT NULL,
      entity_type TEXT NOT NULL DEFAULT 'scenario',
      entity_id TEXT NOT NULL DEFAULT '',
      held_amount INT8 NOT NULL DEFAULT 0,
      actual_amount INT8 NOT NULL DEFAULT 0,
      held_tarif INT8 NOT NULL DEFAULT 0,
      held_start INT8 NOT NULL DEFAULT 0,
      held_ref INT8 NOT NULL DEFAULT 0,
      held_admin INT8 NOT NULL DEFAULT 0,
      held_pay INT8 NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'held',
      description TEXT DEFAULT '',
      tx_id TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      settled_at TEXT DEFAULT ''
    );`,
    indexes: [
      `CREATE INDEX IF NOT EXISTS idx_balance_holds_user_status ON balance_holds(user_id, status);`,
      `CREATE INDEX IF NOT EXISTS idx_balance_holds_entity ON balance_holds(entity_id, status);`
    ]
  },
  {
    name: 'parser_crosspost_rules',
    pk: ['id'],
    hasUpdatedAt: true,
    ddl: `CREATE TABLE IF NOT EXISTS parser_crosspost_rules (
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
    indexes: [
      `CREATE INDEX IF NOT EXISTS idx_pcr_user ON parser_crosspost_rules(user_id);`,
      `CREATE INDEX IF NOT EXISTS idx_pcr_source ON parser_crosspost_rules(source_channel, enabled);`
    ]
  },
  {
    name: 'channel_queue_settings',
    pk: ['channel_key'],
    hasUpdatedAt: true,
    ddl: `CREATE TABLE IF NOT EXISTS channel_queue_settings (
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
    indexes: [`CREATE INDEX IF NOT EXISTS idx_cqs_user ON channel_queue_settings(user_id);`]
  },
  {
    name: 'parser_bot_sessions',
    pk: ['id'],
    hasUpdatedAt: true,
    ddl: `CREATE TABLE IF NOT EXISTS parser_bot_sessions (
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
    indexes: [`CREATE INDEX IF NOT EXISTS idx_pbs_tg_user ON parser_bot_sessions(telegram_user_id);`]
  },
  {
    name: 'parser_seen_posts',
    pk: ['dedup_key'],
    ddl: `CREATE TABLE IF NOT EXISTS parser_seen_posts (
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
    indexes: [
      `CREATE INDEX IF NOT EXISTS idx_psp_chat_msg ON parser_seen_posts(chat_key, message_id);`,
      `CREATE INDEX IF NOT EXISTS idx_psp_chat_hash ON parser_seen_posts(chat_key, content_hash, created_at_ms);`
    ]
  },
  {
    name: 'rss_seen_items',
    pk: ['dedup_key'],
    ddl: `CREATE TABLE IF NOT EXISTS rss_seen_items (
      dedup_key TEXT PRIMARY KEY,
      scope TEXT NOT NULL,
      user_id TEXT DEFAULT '',
      scenario_id TEXT DEFAULT '',
      feed_url TEXT DEFAULT '',
      item_guid TEXT DEFAULT '',
      title TEXT DEFAULT '',
      link TEXT DEFAULT '',
      content_hash TEXT DEFAULT '',
      pub_date_ms INT8 DEFAULT 0,
      pub_date_iso TEXT DEFAULT '',
      status TEXT DEFAULT 'processed',
      created_at_ms INT8 NOT NULL,
      created_at TEXT NOT NULL
    );`,
    indexes: [
      `CREATE INDEX IF NOT EXISTS idx_rsi_scope_scen ON rss_seen_items(scope, scenario_id, created_at_ms);`,
      `CREATE INDEX IF NOT EXISTS idx_rsi_user_hash ON rss_seen_items(user_id, content_hash, created_at_ms);`
    ]
  },
  {
    name: 'rss_feed_state',
    pk: ['state_key'],
    ddl: `CREATE TABLE IF NOT EXISTS rss_feed_state (
      state_key TEXT PRIMARY KEY,
      scenario_id TEXT NOT NULL,
      feed_url TEXT NOT NULL,
      last_etag TEXT DEFAULT '',
      last_modified TEXT DEFAULT '',
      last_item_guid TEXT DEFAULT '',
      last_item_pub_date_ms INT8 DEFAULT 0,
      last_item_pub_date_iso TEXT DEFAULT '',
      last_item_title TEXT DEFAULT '',
      total_items_count INT4 DEFAULT 0,
      fresh_items_count INT4 DEFAULT 0,
      unseen_items_count INT4 DEFAULT 0,
      seen_items_count INT4 DEFAULT 0,
      last_poll_decision TEXT DEFAULT '',
      last_triggered_at TEXT DEFAULT '',
      last_triggered_ms INT8 DEFAULT 0,
      last_checked_at TEXT DEFAULT '',
      last_checked_ms INT8 DEFAULT 0,
      last_error TEXT DEFAULT ''
    );`,
    indexes: [`CREATE INDEX IF NOT EXISTS idx_rfs_scenario ON rss_feed_state(scenario_id);`]
  },
  {
    name: 'vk_accounts',
    pk: ['user_id'],
    hasUpdatedAt: true,
    ddl: `CREATE TABLE IF NOT EXISTS vk_accounts (
      user_id TEXT PRIMARY KEY,
      vk_user_id TEXT NOT NULL,
      full_name TEXT DEFAULT '',
      first_name TEXT DEFAULT '',
      last_name TEXT DEFAULT '',
      avatar_url TEXT DEFAULT '',
      email TEXT DEFAULT '',
      access_token TEXT NOT NULL DEFAULT '',
      refresh_token TEXT NOT NULL DEFAULT '',
      device_id TEXT DEFAULT '',
      expires_at BIGINT DEFAULT 0,
      scopes TEXT DEFAULT '',
      updated_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );`,
    indexes: [`CREATE INDEX IF NOT EXISTS idx_vk_accounts_vk_uid ON vk_accounts(vk_user_id);`]
  },
  {
    name: 'vk_targets',
    pk: ['id'],
    hasUpdatedAt: true,
    ddl: `CREATE TABLE IF NOT EXISTS vk_targets (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      vk_user_id TEXT NOT NULL,
      target_type TEXT NOT NULL,
      owner_id TEXT NOT NULL,
      group_id TEXT,
      name TEXT NOT NULL DEFAULT '',
      screen_name TEXT DEFAULT '',
      avatar_url TEXT DEFAULT '',
      role TEXT DEFAULT '',
      is_selected INT4 DEFAULT 0,
      crosspost_tg_to_vk INT4 DEFAULT 0,
      crosspost_vk_to_tg INT4 DEFAULT 0,
      tg_channel_id TEXT DEFAULT '',
      callback_secret TEXT DEFAULT '',
      updated_at TEXT NOT NULL
    );`,
    indexes: [
      `CREATE INDEX IF NOT EXISTS idx_vk_targets_user ON vk_targets (user_id);`,
      `CREATE INDEX IF NOT EXISTS idx_vk_targets_group ON vk_targets (group_id);`
    ]
  },
  {
    name: 'vk_crosspost_links',
    pk: ['id'],
    ddl: `CREATE TABLE IF NOT EXISTS vk_crosspost_links (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      target_owner_id TEXT NOT NULL,
      vk_post_id TEXT DEFAULT '',
      tg_chat_id TEXT DEFAULT '',
      tg_message_id TEXT DEFAULT '',
      direction TEXT NOT NULL,
      content_hash TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );`,
    indexes: [`CREATE INDEX IF NOT EXISTS idx_vk_crosspost_lookup ON vk_crosspost_links (target_owner_id, vk_post_id);`]
  },
  {
    name: 'vk_oauth_states',
    pk: ['state'],
    ddl: `CREATE TABLE IF NOT EXISTS vk_oauth_states (
      state TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      code_verifier TEXT NOT NULL,
      nonce_hash TEXT NOT NULL,
      redirect_uri TEXT NOT NULL,
      origin TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      result_json TEXT DEFAULT '',
      expires_at BIGINT NOT NULL,
      created_at TEXT NOT NULL
    );`,
    indexes: [`CREATE INDEX IF NOT EXISTS idx_vk_oauth_states_exp ON vk_oauth_states (expires_at);`]
  },
  {
    name: 'vk_rate_events',
    pk: ['id'],
    ddl: `CREATE TABLE IF NOT EXISTS vk_rate_events (
      id TEXT PRIMARY KEY,
      token_owner_id TEXT NOT NULL,
      target_owner_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      created_at_ms INT8 NOT NULL,
      created_at TEXT NOT NULL
    );`,
    indexes: [
      `CREATE INDEX IF NOT EXISTS idx_vk_rate_events_owner_time ON vk_rate_events (token_owner_id, created_at_ms);`,
      `CREATE INDEX IF NOT EXISTS idx_vk_rate_events_target_time ON vk_rate_events (target_owner_id, created_at_ms);`
    ]
  },
  {
    name: 'vk_deferred_jobs',
    pk: ['id'],
    hasUpdatedAt: true,
    ddl: `CREATE TABLE IF NOT EXISTS vk_deferred_jobs (
      id TEXT PRIMARY KEY,
      requester_user_id TEXT NOT NULL,
      token_owner_id TEXT NOT NULL,
      target_id TEXT NOT NULL,
      target_owner_id TEXT NOT NULL,
      target_name TEXT DEFAULT '',
      target_type TEXT DEFAULT 'group',
      source TEXT DEFAULT 'manual',
      payload_json TEXT NOT NULL DEFAULT '{}',
      reason_code TEXT DEFAULT '',
      reason_text TEXT DEFAULT '',
      original_time_iso TEXT NOT NULL,
      scheduled_for_ms INT8 NOT NULL,
      scheduled_for_iso TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'queued',
      attempts INT4 NOT NULL DEFAULT 0,
      last_error TEXT DEFAULT '',
      vk_post_id TEXT DEFAULT '',
      post_url TEXT DEFAULT '',
      notified_at TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );`,
    indexes: [
      `CREATE INDEX IF NOT EXISTS idx_vk_deferred_due ON vk_deferred_jobs (status, scheduled_for_ms);`,
      `CREATE INDEX IF NOT EXISTS idx_vk_deferred_user ON vk_deferred_jobs (requester_user_id, status);`,
      `CREATE INDEX IF NOT EXISTS idx_vk_deferred_target ON vk_deferred_jobs (target_owner_id, status, scheduled_for_ms);`
    ]
  },
  {
    name: 'crosspost_channels',
    pk: ['id'],
    hasUpdatedAt: true,
    ddl: `CREATE TABLE IF NOT EXISTS crosspost_channels (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      platform TEXT NOT NULL,
      name TEXT NOT NULL,
      endpoint_url TEXT DEFAULT '',
      secret_token_enc TEXT DEFAULT '',
      config_json TEXT DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'pending',
      last_check_message TEXT DEFAULT '',
      last_checked_at TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );`,
    indexes: [
      `CREATE INDEX IF NOT EXISTS idx_xp_channels_user ON crosspost_channels (user_id, platform);`
    ]
  },
  {
    name: 'crosspost_jobs',
    pk: ['id'],
    hasUpdatedAt: true,
    ddl: `CREATE TABLE IF NOT EXISTS crosspost_jobs (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      post_id TEXT DEFAULT '',
      channel_id TEXT NOT NULL,
      channel_name TEXT DEFAULT '',
      platform TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      title TEXT DEFAULT '',
      formatted_text TEXT DEFAULT '',
      media_urls_json TEXT DEFAULT '[]',
      external_post_id TEXT DEFAULT '',
      external_post_url TEXT DEFAULT '',
      error_text TEXT DEFAULT '',
      attempts INT4 DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      published_at TEXT DEFAULT ''
    );`,
    indexes: [
      `CREATE INDEX IF NOT EXISTS idx_xp_jobs_user_created ON crosspost_jobs (user_id, created_at DESC);`,
      `CREATE INDEX IF NOT EXISTS idx_xp_jobs_post ON crosspost_jobs (post_id);`
    ]
  }
];
