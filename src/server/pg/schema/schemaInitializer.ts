import crypto from 'crypto';
import { pgQuery, pgQueryOnHost } from '../client/pgHttpClient';
import { PROTALK_DB_CONFIG } from '../client/protalkConfig';
import {
  createProTalkTrigger,
  deployProTalkEdgeFunction,
  listProTalkCronJobs,
  listProTalkEdgeFunctions,
  listProTalkTriggers,
  upsertProTalkCronJob
} from '../client/protalkPlatformApi';
import { PG_TABLES } from './tableDefinitions';
import { SCENARIO_PROMPTS_SEED } from '../../scenarios/prompts/scenarioPromptsSeed';
import { DEFAULT_ECOSYSTEM_CONFIG } from '../../../shared/ecosystemProductsConfig';
import { syncSystemTemplatesToCloudPg } from '../../templates/systemTemplatesSync';
import { runOneTime829ScenarioMigration } from '../migration/migrateScenariosTo829';

/**
 * Ensures all 67 application tables, extended columns on file_folders / file_storage,
 * and indexes exist in ProTalk PostgreSQL (iismm2) on active or target host.
 */
export async function ensurePostgresSchemaInCloud(targetBaseUrl?: string): Promise<void> {
  const hostUrl = targetBaseUrl || PROTALK_DB_CONFIG.baseUrl;
  const runSql = <T = Record<string, any>>(sql: string, params: unknown[] = [], opts?: any) =>
    pgQueryOnHost<T>(hostUrl, sql, params, opts);

  let existingTables = new Set<string>();
  let existingFileStorageCols = new Set<string>();
  let schemaInspectionSucceeded = false;

  try {
    const [tablesRes, fsColsRes] = await Promise.all([
      runSql<{ table_name: string }>(
        `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'`,
        [],
        { safeMode: true }
      ),
      runSql<{ column_name: string }>(
        `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'file_storage'`,
        [],
        { safeMode: true }
      )
    ]);

    existingTables = new Set((tablesRes.rows || []).map((r) => String(r.table_name).toLowerCase()));
    existingFileStorageCols = new Set((fsColsRes.rows || []).map((r) => String(r.column_name).toLowerCase()));
    schemaInspectionSucceeded = true;
  } catch {
    // If information_schema inspection is restricted or unavailable,
    // trust that cloud tables are already provisioned and avoid destructive DDL
  }

  if (!schemaInspectionSucceeded) {
    return;
  }

  const allTablesPresent = PG_TABLES.every((t) => existingTables.has(t.name.toLowerCase()));
  const identityExtended = existingFileStorageCols.has('file_key') && existingFileStorageCols.has('user_id');

  // Fast path: all 50 tables and extended identity columns already exist in cloud PostgreSQL
  if (!allTablesPresent || !identityExtended) {
    const ffMeta = PG_TABLES.find((t) => t.name === 'file_folders');
    const fsMeta = PG_TABLES.find((t) => t.name === 'file_storage');

    if (ffMeta && !existingTables.has('file_folders')) {
      await runSql(ffMeta.ddl).catch(() => null);
      existingTables.add('file_folders');
    }
    if (fsMeta && !existingTables.has('file_storage')) {
      await runSql(fsMeta.ddl).catch(() => null);
      existingTables.add('file_storage');
    }

    if (!identityExtended && existingTables.has('file_folders') && existingTables.has('file_storage')) {
      await runSql(`
        ALTER TABLE file_folders
          ADD COLUMN IF NOT EXISTS user_id TEXT DEFAULT 'admin',
          ADD COLUMN IF NOT EXISTS color TEXT DEFAULT '#0284c7',
          ADD COLUMN IF NOT EXISTS folder_type TEXT DEFAULT 'custom',
          ADD COLUMN IF NOT EXISTS legacy_id INT8;
      `).catch(() => null);

      await runSql(`DROP INDEX IF EXISTS idx_file_folders_parent_name;`).catch(() => null);
      await runSql(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_file_folders_user_parent_name
        ON file_folders (COALESCE(user_id, 'admin'), COALESCE(parent_id, 0), lower(name));
      `).catch(() => null);

      await runSql(`
        ALTER TABLE file_storage
          DROP CONSTRAINT IF EXISTS file_storage_url_key;
      `).catch(() => null);
      await runSql(`DROP INDEX IF EXISTS file_storage_url_key;`).catch(() => null);

      await runSql(`
        ALTER TABLE file_storage
          ADD COLUMN IF NOT EXISTS file_key TEXT,
          ADD COLUMN IF NOT EXISTS user_id TEXT DEFAULT 'admin',
          ADD COLUMN IF NOT EXISTS name TEXT,
          ADD COLUMN IF NOT EXISTS slug_name TEXT,
          ADD COLUMN IF NOT EXISTS original_url TEXT,
          ADD COLUMN IF NOT EXISTS short_url TEXT,
          ADD COLUMN IF NOT EXISTS file_type TEXT DEFAULT 'photo',
          ADD COLUMN IF NOT EXISTS file_size INT8 DEFAULT 0,
          ADD COLUMN IF NOT EXISTS width INT4 DEFAULT 0,
          ADD COLUMN IF NOT EXISTS height INT4 DEFAULT 0,
          ADD COLUMN IF NOT EXISTS aspect_ratio DOUBLE PRECISION DEFAULT 1,
          ADD COLUMN IF NOT EXISTS legacy_id INT8;
      `).catch(() => null);
    }

    const missingNonIdentity = PG_TABLES.filter(
      (t) => !t.isIdentity && !existingTables.has(t.name.toLowerCase())
    );
    const batchSize = 8;

    for (let i = 0; i < missingNonIdentity.length; i += batchSize) {
      const slice = missingNonIdentity.slice(i, i + batchSize);
      await Promise.all(
        slice.map(async (tbl) => {
          await runSql(tbl.ddl).catch(() => null);
          existingTables.add(tbl.name.toLowerCase());
          if (tbl.indexes && tbl.indexes.length > 0) {
            for (const idxSql of tbl.indexes) {
              await runSql(idxSql).catch(() => null);
            }
          }
        })
      );
    }

    for (const tbl of PG_TABLES.filter((t) => t.isIdentity)) {
      if (tbl.indexes) {
        for (const idxSql of tbl.indexes) {
          await runSql(idxSql).catch(() => null);
        }
      }
    }
  }

  // Ensure extended posts columns for audio/protection/link preview exist in Cloud PG
  if (existingTables.has('posts')) {
    try {
      const postsColsRes = await runSql<{ column_name: string }>(
        `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'posts'`,
        [],
        { safeMode: true }
      );
      const existingPostsCols = new Set((postsColsRes.rows || []).map((r) => String(r.column_name).toLowerCase()));
      if (
        !existingPostsCols.has('audio_format') ||
        !existingPostsCols.has('protect_content') ||
        !existingPostsCols.has('link_preview_enabled') ||
        !existingPostsCols.has('link_preview_above_text') ||
        !existingPostsCols.has('include_title_in_post') ||
        !existingPostsCols.has('is_pinned') ||
        !existingPostsCols.has('style_id') ||
        !existingPostsCols.has('style_meta_json')
      ) {
        await runSql(`
          ALTER TABLE posts
            ADD COLUMN IF NOT EXISTS audio_format TEXT DEFAULT 'audio',
            ADD COLUMN IF NOT EXISTS audio_title TEXT,
            ADD COLUMN IF NOT EXISTS audio_performer TEXT,
            ADD COLUMN IF NOT EXISTS protect_content INT4 DEFAULT 0,
            ADD COLUMN IF NOT EXISTS link_preview_enabled INT4 DEFAULT 1,
            ADD COLUMN IF NOT EXISTS link_preview_above_text INT4 DEFAULT 0,
            ADD COLUMN IF NOT EXISTS include_title_in_post INT4 DEFAULT 0,
            ADD COLUMN IF NOT EXISTS is_pinned INT4 DEFAULT 0,
            ADD COLUMN IF NOT EXISTS style_id TEXT,
            ADD COLUMN IF NOT EXISTS style_title TEXT,
            ADD COLUMN IF NOT EXISTS style_category TEXT,
            ADD COLUMN IF NOT EXISTS structure_id TEXT,
            ADD COLUMN IF NOT EXISTS scenario_id TEXT,
            ADD COLUMN IF NOT EXISTS image_style_id TEXT,
            ADD COLUMN IF NOT EXISTS style_meta_json TEXT;
        `).catch(() => null);
      }
    } catch {}
  }

  // Ensure Function 818 (Muse) and Function 826 (826 Flux) columns exist on protalk_settings in Cloud PG
  if (existingTables.has('protalk_settings')) {
    try {
      const ptColsRes = await runSql<{ column_name: string }>(
        `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'protalk_settings'`,
        [],
        { safeMode: true }
      );
      const existingPtCols = new Set((ptColsRes.rows || []).map((r) => String(r.column_name).toLowerCase()));
      if (
        !existingPtCols.has('cost_image_818_iirky') ||
        !existingPtCols.has('function_818_id') ||
        !existingPtCols.has('cost_image_826_iirky') ||
        !existingPtCols.has('function_826_id')
      ) {
        await runSql(`
          ALTER TABLE protalk_settings
            ADD COLUMN IF NOT EXISTS cost_image_818_iirky INT4 DEFAULT 9,
            ADD COLUMN IF NOT EXISTS function_818_id INT4 DEFAULT 818,
            ADD COLUMN IF NOT EXISTS cost_image_826_iirky INT4 DEFAULT 7,
            ADD COLUMN IF NOT EXISTS function_826_id INT4 DEFAULT 826;
        `).catch(() => null);
      }
    } catch {}
  }

  // Ensure extended user_post_styles columns exist in Cloud PG
  if (existingTables.has('user_post_styles')) {
    try {
      const upsColsRes = await runSql<{ column_name: string }>(
        `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'user_post_styles'`,
        [],
        { safeMode: true }
      );
      const existingUpsCols = new Set((upsColsRes.rows || []).map((r) => String(r.column_name).toLowerCase()));
      if (!existingUpsCols.has('is_public') || !existingUpsCols.has('example_text') || !existingUpsCols.has('updated_at')) {
        await runSql(`
          ALTER TABLE user_post_styles
            ADD COLUMN IF NOT EXISTS is_public INT4 DEFAULT 1,
            ADD COLUMN IF NOT EXISTS example_text TEXT,
            ADD COLUMN IF NOT EXISTS example_media_urls TEXT,
            ADD COLUMN IF NOT EXISTS example_needs_refresh INT4 DEFAULT 0,
            ADD COLUMN IF NOT EXISTS prompt_updated_at TEXT,
            ADD COLUMN IF NOT EXISTS example_updated_at TEXT,
            ADD COLUMN IF NOT EXISTS channel_id TEXT,
            ADD COLUMN IF NOT EXISTS updated_at TEXT;
        `).catch(() => null);
      }
    } catch {}
  }

  // Ensure extended promo_folders columns exist in Cloud PG
  if (existingTables.has('promo_folders')) {
    try {
      const pfColsRes = await runSql<{ column_name: string }>(
        `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'promo_folders'`,
        [],
        { safeMode: true }
      );
      const existingPfCols = new Set((pfColsRes.rows || []).map((r) => String(r.column_name).toLowerCase()));
      if (
        !existingPfCols.has('attachment_type') ||
        !existingPfCols.has('attachment_urls') ||
        !existingPfCols.has('repeat_message_format') ||
        !existingPfCols.has('audio_format') ||
        !existingPfCols.has('reminder_sent') ||
        !existingPfCols.has('reminder_before_minutes') ||
        !existingPfCols.has('min_participants') ||
        !existingPfCols.has('recruitment_deadline_at') ||
        !existingPfCols.has('recruitment_closed_at') ||
        !existingPfCols.has('recruitment_closed_notified') ||
        !existingPfCols.has('last_reschedule_reason') ||
        !existingPfCols.has('last_reschedule_at')
      ) {
        await runSql(`
          ALTER TABLE promo_folders
            ADD COLUMN IF NOT EXISTS attachment_type TEXT,
            ADD COLUMN IF NOT EXISTS attachment_urls TEXT,
            ADD COLUMN IF NOT EXISTS audio_format TEXT DEFAULT 'audio',
            ADD COLUMN IF NOT EXISTS repeat_message_format TEXT DEFAULT 'rich',
            ADD COLUMN IF NOT EXISTS repeat_attachment_type TEXT,
            ADD COLUMN IF NOT EXISTS repeat_attachment_urls TEXT,
            ADD COLUMN IF NOT EXISTS reminder_before_minutes INT4 DEFAULT 60,
            ADD COLUMN IF NOT EXISTS reminder_sent INT4 DEFAULT 0,
            ADD COLUMN IF NOT EXISTS min_participants INT4 DEFAULT 10,
            ADD COLUMN IF NOT EXISTS recruitment_deadline_at TEXT,
            ADD COLUMN IF NOT EXISTS recruitment_closed_at TEXT,
            ADD COLUMN IF NOT EXISTS recruitment_closed_notified INT4 DEFAULT 0,
            ADD COLUMN IF NOT EXISTS last_reschedule_reason TEXT,
            ADD COLUMN IF NOT EXISTS last_reschedule_at TEXT;
        `).catch(() => null);
      }
    } catch {}
  }

  // Ensure extended promo_folder_templates columns exist in Cloud PG
  if (existingTables.has('promo_folder_templates')) {
    try {
      const pftColsRes = await runSql<{ column_name: string }>(
        `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'promo_folder_templates'`,
        [],
        { safeMode: true }
      );
      const existingPftCols = new Set((pftColsRes.rows || []).map((r) => String(r.column_name).toLowerCase()));
      if (!existingPftCols.has('min_participants')) {
        await runSql(`
          ALTER TABLE promo_folder_templates
            ADD COLUMN IF NOT EXISTS min_participants INT4 DEFAULT 10;
        `).catch(() => null);
      }
    } catch {}
  }

  // Ensure reminder and lifecycle columns exist on promo_selections in Cloud PG
  if (existingTables.has('promo_selections')) {
    try {
      const psColsRes = await runSql<{ column_name: string }>(
        `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'promo_selections'`,
        [],
        { safeMode: true }
      );
      const existingPsCols = new Set((psColsRes.rows || []).map((r) => String(r.column_name).toLowerCase()));
      if (
        !existingPsCols.has('reminder_sent') ||
        !existingPsCols.has('reminder_before_minutes') ||
        !existingPsCols.has('min_participants') ||
        !existingPsCols.has('last_reschedule_reason') ||
        !existingPsCols.has('last_reschedule_at')
      ) {
        await runSql(`
          ALTER TABLE promo_selections
            ADD COLUMN IF NOT EXISTS reminder_before_minutes INT4 DEFAULT 60,
            ADD COLUMN IF NOT EXISTS reminder_sent INT4 DEFAULT 0,
            ADD COLUMN IF NOT EXISTS min_participants INT4 DEFAULT 5,
            ADD COLUMN IF NOT EXISTS last_reschedule_reason TEXT,
            ADD COLUMN IF NOT EXISTS last_reschedule_at TEXT;
        `).catch(() => null);
      }
    } catch {}
  }

  // Ensure unified Telegram + Bell notification channel columns exist on push_notification_settings in Cloud PG
  if (existingTables.has('push_notification_settings')) {
    try {
      const pnsColsRes = await runSql<{ column_name: string }>(
        `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'push_notification_settings'`,
        [],
        { safeMode: true }
      );
      const existingPnsCols = new Set((pnsColsRes.rows || []).map((r) => String(r.column_name).toLowerCase()));
      if (!existingPnsCols.has('telegram_enabled') || !existingPnsCols.has('bell_enabled')) {
        await runSql(`
          ALTER TABLE push_notification_settings
            ADD COLUMN IF NOT EXISTS telegram_enabled INT4 DEFAULT 1,
            ADD COLUMN IF NOT EXISTS tg_cat_publish INT4 DEFAULT 1,
            ADD COLUMN IF NOT EXISTS tg_cat_folders INT4 DEFAULT 1,
            ADD COLUMN IF NOT EXISTS tg_cat_balance INT4 DEFAULT 1,
            ADD COLUMN IF NOT EXISTS tg_cat_social INT4 DEFAULT 1,
            ADD COLUMN IF NOT EXISTS tg_cat_ai INT4 DEFAULT 1,
            ADD COLUMN IF NOT EXISTS tg_cat_system INT4 DEFAULT 1,
            ADD COLUMN IF NOT EXISTS bell_enabled INT4 DEFAULT 1,
            ADD COLUMN IF NOT EXISTS bell_cat_publish INT4 DEFAULT 1,
            ADD COLUMN IF NOT EXISTS bell_cat_folders INT4 DEFAULT 1,
            ADD COLUMN IF NOT EXISTS bell_cat_balance INT4 DEFAULT 1,
            ADD COLUMN IF NOT EXISTS bell_cat_social INT4 DEFAULT 1,
            ADD COLUMN IF NOT EXISTS bell_cat_ai INT4 DEFAULT 1,
            ADD COLUMN IF NOT EXISTS bell_cat_system INT4 DEFAULT 1;
        `).catch(() => null);
      }
    } catch {}
  }

  // Ensure email_marketing_consent & email_unsubscribe_token exist on users table in Cloud PG
  if (existingTables.has('users')) {
    try {
      const usersColsRes = await runSql<{ column_name: string }>(
        `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'users'`,
        [],
        { safeMode: true }
      );
      const existingUsersCols = new Set((usersColsRes.rows || []).map((r) => String(r.column_name).toLowerCase()));
      if (
        !existingUsersCols.has('email_marketing_consent') ||
        !existingUsersCols.has('email_unsubscribe_token') ||
        !existingUsersCols.has('tg_photo_unique_id')
      ) {
        await runSql(`
          ALTER TABLE users
            ADD COLUMN IF NOT EXISTS email_marketing_consent INT4 DEFAULT 1,
            ADD COLUMN IF NOT EXISTS email_unsubscribe_token TEXT DEFAULT '',
            ADD COLUMN IF NOT EXISTS tg_photo_unique_id TEXT DEFAULT '';
        `).catch(() => null);
        await runSql(`CREATE INDEX IF NOT EXISTS idx_users_email_unsub_token ON users(email_unsubscribe_token);`).catch(() => null);
      }
    } catch {}
  }

  if (targetBaseUrl) {
    return;
  }

  // Ensure app_version = v.1.56 in app_settings if missing
  const nowIso = new Date().toISOString();
  await pgQuery(
    `INSERT INTO app_settings (setting_key, setting_value, updated_at)
     VALUES ('app_version', 'v.1.56', $1)
     ON CONFLICT (setting_key) DO NOTHING`,
    [nowIso]
  ).catch(() => null);

  // Seed default ecosystem_products_config once if missing (never overwrites admin edits)
  await pgQuery(
    `INSERT INTO app_settings (setting_key, setting_value, updated_at)
     VALUES ('ecosystem_products_config', $1, $2)
     ON CONFLICT (setting_key) DO NOTHING`,
    [JSON.stringify(DEFAULT_ECOSYSTEM_CONFIG), nowIso]
  ).catch(() => null);

  // Seed dedicated Telegram parser bot config (botToken + auto-generated webhookSecret) once if missing
  if (existingTables.has('telegram_bot_config')) {
    const parserInitialConfig = {
      botToken: '9148252558:AAGd02Kpskwg3z2-QEv0fFKD7vWWRy0mKV4',
      botUsername: '@iismmAI',
      botId: '9148252558',
      botName: 'Бот-парсер и рерайтер',
      syncMode: 'webhook',
      webhookUrl: 'https://iismm.ru/api/telegram/parser-webhook',
      webhookSecret: crypto.randomBytes(24).toString('hex'),
      webhookActive: false,
      proxyType: 'dialog_ai',
      apiBaseUrl: process.env.TELEGRAM_API_BASE || 'https://eu1.account.dialog.ai.atiks.org',
      updatedAt: nowIso
    };
    await pgQuery(
      `INSERT INTO telegram_bot_config (id, config_json)
       VALUES ('parser_bot', $1)
       ON CONFLICT (id) DO NOTHING`,
      [JSON.stringify(parserInitialConfig)]
    ).catch(() => null);
  }

  // One-time additive seed migration (v3) of scenario_block_prompts (never overwrites existing rows or manual edits)
  try {
    const markerRes = await pgQuery<{ setting_value: string }>(
      `SELECT setting_value FROM app_settings WHERE setting_key = 'scenario_block_prompts_seeded_v3' LIMIT 1`,
      [],
      { safeMode: true }
    );
    const alreadySeededV3 = Boolean(markerRes?.rows && markerRes.rows.length > 0);
    if (!alreadySeededV3) {
      const existingRowsRes = await pgQuery<{ node_type: string; prompt_type: string }>(
        `SELECT node_type, prompt_type FROM scenario_block_prompts`,
        [],
        { safeMode: true }
      ).catch(() => ({ rows: [] } as any));
      const existingKeys = new Set(
        (existingRowsRes?.rows || []).map((r: any) => `${String(r.node_type)}::${String(r.prompt_type)}`)
      );

      let failedCount = 0;
      for (const item of SCENARIO_PROMPTS_SEED) {
        const key = `${item.node_type}::${item.prompt_type}`;
        if (existingKeys.has(key)) continue;
        const sql = `INSERT INTO scenario_block_prompts (
             id, node_type, prompt_type, title, description,
             system_prompt, user_prompt_template, variables_hint, output_contract,
             is_active, created_at, updated_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
           ON CONFLICT (node_type, prompt_type) DO NOTHING`;
        const args = [
          item.id,
          item.node_type,
          item.prompt_type,
          item.title,
          item.description,
          item.system_prompt,
          item.user_prompt_template,
          item.variables_hint,
          item.output_contract,
          item.is_active,
          nowIso,
          nowIso
        ];
        try {
          await pgQuery(sql, args);
        } catch {
          try {
            await new Promise((r) => setTimeout(r, 250));
            await pgQuery(sql, args);
          } catch (insertErr) {
            failedCount++;
            console.warn(`[PostgreSQL ProTalk] Prompt seed failed for ${key}:`, insertErr);
          }
        }
      }

      if (failedCount === 0) {
        await pgQuery(
          `INSERT INTO app_settings (setting_key, setting_value, updated_at)
           VALUES ('scenario_block_prompts_seeded_v3', '1', $1)
           ON CONFLICT (setting_key) DO NOTHING`,
          [nowIso]
        ).catch(() => null);
      }
    }

    const upsertPromptSeedsWithMarker = async (markerKey: string, filterIds: Set<string> | null) => {
      const markerRes = await pgQuery<{ setting_value: string }>(
        `SELECT setting_value FROM app_settings WHERE setting_key = $1 LIMIT 1`,
        [markerKey],
        { safeMode: true }
      );
      if (markerRes?.rows && markerRes.rows.length > 0) return;
      let failed = 0;
      for (const item of SCENARIO_PROMPTS_SEED) {
        if (filterIds && !filterIds.has(item.id)) continue;
        const sql = `INSERT INTO scenario_block_prompts (
             id, node_type, prompt_type, title, description,
             system_prompt, user_prompt_template, variables_hint, output_contract,
             is_active, created_at, updated_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
           ON CONFLICT (node_type, prompt_type) DO UPDATE SET
             title = EXCLUDED.title,
             description = EXCLUDED.description,
             system_prompt = EXCLUDED.system_prompt,
             user_prompt_template = EXCLUDED.user_prompt_template,
             variables_hint = EXCLUDED.variables_hint,
             output_contract = EXCLUDED.output_contract,
             updated_at = EXCLUDED.updated_at`;
        try {
          await pgQuery(sql, [
            item.id,
            item.node_type,
            item.prompt_type,
            item.title,
            item.description,
            item.system_prompt,
            item.user_prompt_template,
            item.variables_hint,
            item.output_contract,
            item.is_active,
            nowIso,
            nowIso
          ]);
        } catch (syncErr) {
          failed++;
          console.warn(`[PostgreSQL ProTalk] ${markerKey} sync failed for ${item.node_type}::${item.prompt_type}:`, syncErr);
        }
      }
      if (failed === 0) {
        await pgQuery(
          `INSERT INTO app_settings (setting_key, setting_value, updated_at)
           VALUES ($1, '1', $2)
           ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value, updated_at = EXCLUDED.updated_at`,
          [markerKey, nowIso]
        ).catch(() => null);
      }
    };

    await upsertPromptSeedsWithMarker('scenario_prompts_v4_no_caps_v2_unified', null);
    await upsertPromptSeedsWithMarker(
      'scenario_prompts_v5_v2_single_paragraphs',
      new Set([
        'sbp_ai_generate_text_v2',
        'sbp_beauty_post_v2',
        'sbp_scenario_architect_create',
        'sbp_author_style_analyze',
        'sbp_post_editor_generate',
        'sbp_post_editor_rewrite',
        'sbp_post_editor_improve'
      ])
    );
    await upsertPromptSeedsWithMarker(
      'scenario_prompts_v6_two_step_v2_optional_beauty',
      new Set(['sbp_beauty_post_v2', 'sbp_scenario_architect_create', 'sbp_scenario_architect_edit'])
    );
    await upsertPromptSeedsWithMarker('scenario_prompts_v7_human_antislop_v1', null);
    await upsertPromptSeedsWithMarker(
      'scenario_prompts_v8_compact_topics',
      new Set([
        'sbp_ai_generate_topic_with_history',
        'sbp_ai_generate_topic_without_history',
        'sbp_ai_generate_topic_fast_default'
      ])
    );
    await upsertPromptSeedsWithMarker(
      'scenario_prompts_v9_muse_818',
      new Set([
        'sbp_img_prompt_whole_818',
        'sbp_img_prompt_part_818',
        'sbp_ai_gen_image_818',
        'sbp_scenario_architect_create',
        'sbp_scenario_architect_edit'
      ])
    );

    const v10MarkerRes = await pgQuery<{ setting_value: string }>(
      `SELECT setting_value FROM app_settings WHERE setting_key = 'scenario_prompts_v10_flux_826' LIMIT 1`,
      [],
      { safeMode: true }
    );
    if (!v10MarkerRes?.rows?.length) {
      await pgQuery(
        `DELETE FROM scenario_block_prompts
         WHERE id IN ('sbp_img_prompt_whole_784', 'sbp_img_prompt_part_784', 'sbp_ai_gen_image_784')
            OR prompt_type IN ('whole_post_784', 'per_part_784', 'func_784')`
      ).catch(() => null);
      await upsertPromptSeedsWithMarker(
        'scenario_prompts_v10_flux_826',
        new Set([
          'sbp_img_prompt_whole_621',
          'sbp_img_prompt_whole_787',
          'sbp_img_prompt_whole_791',
          'sbp_img_prompt_whole_818',
          'sbp_img_prompt_whole_826',
          'sbp_img_prompt_part_621',
          'sbp_img_prompt_part_787',
          'sbp_img_prompt_part_791',
          'sbp_img_prompt_part_818',
          'sbp_img_prompt_part_826',
          'sbp_ai_gen_image_621',
          'sbp_ai_gen_image_787',
          'sbp_ai_gen_image_791',
          'sbp_ai_gen_image_818',
          'sbp_ai_gen_image_826',
          'sbp_scenario_architect_create',
          'sbp_scenario_architect_edit'
        ])
      );
    }

    await upsertPromptSeedsWithMarker(
      'scenario_prompts_v11_rss_763_iirka',
      new Set([
        'sbp_scenario_architect_create',
        'sbp_scenario_architect_edit',
        'sbp_ai_rewrite_default'
      ])
    );

    await upsertPromptSeedsWithMarker(
      'scenario_prompts_v12_links_and_caps',
      new Set([
        'sbp_ai_rewrite_default'
      ])
    );

    await upsertPromptSeedsWithMarker(
      'scenario_prompts_v13_semantic_limits',
      new Set([
        'sbp_ai_generate_text_v2',
        'sbp_ai_generate_text_rich',
        'sbp_beauty_post_v2',
        'sbp_beauty_post_rich',
        'sbp_ai_rewrite_default'
      ])
    );

    await upsertPromptSeedsWithMarker(
      'scenario_prompts_v14_banana_829',
      new Set([
        'sbp_img_prompt_whole_829',
        'sbp_img_prompt_part_829',
        'sbp_ai_gen_image_829',
        'sbp_scenario_architect_create',
        'sbp_scenario_architect_edit'
      ])
    );

    await upsertPromptSeedsWithMarker('scenario_prompts_v15_allow_caps_no_forced_style', null);
  } catch (seedErr) {
    console.warn('[PostgreSQL ProTalk] Non-fatal scenario_block_prompts seed warning:', seedErr);
  }

  await runOneTime829ScenarioMigration(nowIso, existingTables);

  // Upgrade pricing_config & protalk_settings for 826 Flux (cost 7)
  if (existingTables.has('app_settings')) {
    try {
      const pricingV2Marker = await pgQuery<{ setting_value: string }>(
        `SELECT setting_value FROM app_settings WHERE setting_key = 'pricing_config_v2_flux_826' LIMIT 1`,
        [],
        { safeMode: true }
      );
      if (!pricingV2Marker?.rows?.length) {
        const existingPricingRes = await pgQuery<{ setting_value: string }>(
          `SELECT setting_value FROM app_settings WHERE setting_key = 'pricing_config' LIMIT 1`,
          [],
          { safeMode: true }
        ).catch(() => null);
        const rawVal = existingPricingRes?.rows?.[0]?.setting_value;
        if (rawVal) {
          try {
            const parsedPricing = JSON.parse(String(rawVal));
            if (parsedPricing && typeof parsedPricing === 'object') {
              const imgModels = { ...(parsedPricing.imageModels || {}) };
              delete imgModels.func_784;
              if (imgModels.func_826 === undefined) imgModels.func_826 = 7;
              parsedPricing.imageModels = imgModels;
              parsedPricing.updatedAt = nowIso;
              await pgQuery(
                `UPDATE app_settings SET setting_value = $1, updated_at = $2 WHERE setting_key = 'pricing_config'`,
                [JSON.stringify(parsedPricing), nowIso]
              ).catch(() => null);
            }
          } catch {}
        }
        await pgQuery(
          `UPDATE protalk_settings
           SET cost_image_826_iirky = COALESCE(cost_image_826_iirky, 7),
               function_826_id = COALESCE(function_826_id, 826)
           WHERE id = 'setting_1'`
        ).catch(() => null);
        await pgQuery(
          `INSERT INTO app_settings (setting_key, setting_value, updated_at)
           VALUES ('pricing_config_v2_flux_826', '1', $1)
           ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value, updated_at = EXCLUDED.updated_at`,
          [nowIso]
        ).catch(() => null);
      }
    } catch {}
  }

  // Seed & upgrade lively human templates catalog into Cloud PG generation_templates
  if (existingTables.has('generation_templates')) {
    try {
      const tplV8Marker = await pgQuery<{ setting_value: string }>(
        `SELECT setting_value FROM app_settings WHERE setting_key = 'human_templates_v8_image_styles_no_caps_202612' LIMIT 1`,
        [],
        { safeMode: true }
      );
      if (!tplV8Marker?.rows?.length) {
        const failedTpl = await syncSystemTemplatesToCloudPg({ overwriteSystem: true });
        await pgQuery(
          `UPDATE generation_templates
           SET config_json = REPLACE(config_json, 'func_784', 'func_826')
           WHERE is_system = 1 AND config_json LIKE '%func_784%'`
        ).catch(() => null);
        // Remove any lingering caps-lock bans and fix Иирк*/Rss casing in live DB templates & scenarios
        await pgQuery(
          `UPDATE generation_templates
           SET prompt = REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(prompt, 'без капслока', ''), 'не используй капслок', ''), 'Не используй капслок', ''), 'Иирки', 'ИИрки'), 'Иирок', 'ИИрок'), 'Иирка', 'ИИрка'),
               description = REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(description, 'без капслока', ''), 'не используй капслок', ''), 'Не используй капслок', ''), 'Иирки', 'ИИрки'), 'Иирок', 'ИИрок'), 'Иирка', 'ИИрка'),
               title = REPLACE(REPLACE(REPLACE(title, 'Иирки', 'ИИрки'), 'Иирок', 'ИИрок'), 'Иирка', 'ИИрка')
           WHERE prompt LIKE '%капслок%' OR description LIKE '%капслок%' OR prompt LIKE '%Иир%' OR description LIKE '%Иир%' OR title LIKE '%Иир%'`
        ).catch(() => null);
        if (existingTables.has('scenario_block_prompts')) {
          await pgQuery(
            `UPDATE scenario_block_prompts
             SET system_prompt = REPLACE(REPLACE(REPLACE(REPLACE(system_prompt, 'без капслока', ''), 'не используй капслок', ''), 'Иирки', 'ИИрки'), 'Иирок', 'ИИрок'),
                 user_prompt_template = REPLACE(REPLACE(REPLACE(REPLACE(user_prompt_template, 'без капслока', ''), 'не используй капслок', ''), 'Иирки', 'ИИрки'), 'Иирок', 'ИИрок')
             WHERE system_prompt LIKE '%капслок%' OR user_prompt_template LIKE '%капслок%' OR system_prompt LIKE '%Иир%' OR user_prompt_template LIKE '%Иир%'`
          ).catch(() => null);
        }
        if (existingTables.has('sceneries')) {
          await pgQuery(
            `UPDATE sceneries
             SET nodes_json = REPLACE(REPLACE(REPLACE(REPLACE(nodes_json, 'без капслока', ''), 'не используй капслок', ''), 'Иирки', 'ИИрки'), 'Иирок', 'ИИрок')
             WHERE nodes_json LIKE '%капслок%' OR nodes_json LIKE '%Иир%'`
          ).catch(() => null);
        }
        if (failedTpl === 0) {
          await pgQuery(
            `INSERT INTO app_settings (setting_key, setting_value, updated_at)
             VALUES ('human_templates_v1_seeded', '1', $1), ('human_templates_v2_deep_202612', '1', $1), ('human_templates_v3_muse_818_202612', '1', $1), ('human_templates_v4_muse_carousel_202612', '1', $1), ('human_templates_v5_flux_826_202612', '1', $1), ('human_templates_v6_rss_763_202612', '1', $1), ('human_templates_v7_banana_829_202612', '1', $1), ('human_templates_v8_image_styles_no_caps_202612', '1', $1)
             ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value, updated_at = EXCLUDED.updated_at`,
            [nowIso]
          ).catch(() => null);
        }
      }
    } catch (tplErr) {
      console.warn('[PostgreSQL ProTalk] generation_templates seed warning:', tplErr);
    }
  }

  // One-time backfill of scenario_logs from recent scheduled_jobs so run history isn't empty after table creation
  if (existingTables.has('scenario_logs') && existingTables.has('scheduled_jobs')) {
    try {
      const cntRes = await pgQuery<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt FROM scenario_logs`,
        [],
        { safeMode: true }
      );
      const existingCount = Number(cntRes?.rows?.[0]?.cnt || 0);
      if (existingCount === 0) {
        const recentJobsRes = await pgQuery<any>(
          `SELECT j.id, j.entity_id, j.user_id, j.status, j.scheduled_for, j.finished_at, j.error_text, j.payload_json, s.name AS scen_name
           FROM scheduled_jobs j
           LEFT JOIN sceneries s ON s.id = j.entity_id
           WHERE j.job_type = 'scenario' AND j.status IN ('completed', 'failed')
           ORDER BY COALESCE(NULLIF(j.finished_at, ''), j.scheduled_for, j.created_at) DESC
           LIMIT 60`,
          [],
          { safeMode: true }
        );
        for (const r of recentJobsRes?.rows || []) {
          let payload: any = {};
          try {
            payload = r.payload_json ? JSON.parse(String(r.payload_json)) : {};
          } catch {}
          const scenName = String(payload?.scenarioName || r.scen_name || r.entity_id || 'Сценарий').trim();
          const runAt = String(r.finished_at || r.scheduled_for || nowIso);
          const status = r.status === 'failed' ? 'failed' : 'success';
          const sourceUrl = String(payload?.initialContext?.sourceUrl || payload?.initialContext?.postUrl || '').trim();
          const sourceTitle = String(payload?.initialContext?.title || payload?.initialContext?.topic || '').trim();
          const detailsParts = [
            sourceTitle ? `Материал: ${sourceTitle}` : '',
            sourceUrl ? `Источник: ${sourceUrl}` : '',
            status === 'failed' && r.error_text
              ? `Ошибка: ${String(r.error_text)}`
              : status === 'success'
              ? 'Итог: выполнено (восстановлено из очереди запусков)'
              : 'Итог: ошибка выполнения'
          ].filter(Boolean);
          await pgQuery(
            `INSERT INTO scenario_logs (
               id, scenario_id, scenario_name, user_id, run_at, status, error,
               details, generated_text, generated_image_url, published_post_id,
               executed_steps, cost, updated_at
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, '', '', NULL, '[]', 0, $9)
             ON CONFLICT (id) DO NOTHING`,
            [
              `slog_${String(r.id)}`,
              String(r.entity_id || ''),
              scenName,
              r.user_id ? String(r.user_id) : null,
              runAt,
              status,
              r.error_text ? String(r.error_text) : null,
              detailsParts.join('\n'),
              nowIso
            ]
          ).catch(() => null);
        }
      }
    } catch (slogErr) {
      console.warn('[PostgreSQL ProTalk] scenario_logs backfill warning:', slogErr);
    }
  }
}

/**
 * Sets up lightweight, performance-oriented PostgreSQL Triggers, SQL Cron cleanup tasks,
 * and a health/backup Edge Function on ProTalk DB (only where beneficial for optimization).
 */
export async function setupProTalkTriggersCronAndEdge(): Promise<{
  triggersCreated: number;
  cronCreated: number;
  edgeDeployed: boolean;
}> {
  if (PROTALK_DB_CONFIG.nodeId === 'db2') {
    return { triggersCreated: 0, cronCreated: 0, edgeDeployed: false };
  }
  let triggersCreated = 0;
  let cronCreated = 0;
  let edgeDeployed = false;

  // 1. Lightweight BEFORE UPDATE updated_at triggers
  try {
    const existingTriggers = await listProTalkTriggers().catch(() => []);
    const existingNames = new Set(
      existingTriggers.map((t: any) => String(t.name || t.trigger_name || ''))
    );

    const triggerTables = [
      'users',
      'posts',
      'sceneries',
      'group_chats',
      'user_chats',
      'promo_folders',
      'promo_selections',
      'app_settings',
      'system_configs',
      'push_subscriptions',
      'push_notification_settings',
      'admin_mailings',
      'admin_mailing_recipients',
      'admin_external_bots',
      'admin_external_tg_users',
      'admin_cold_email_lists',
      'admin_cold_email_contacts',
      'generation_templates',
      'user_post_styles'
    ];

    for (const table of triggerTables) {
      const trgName = `trg_${table}_updated_at`;
      if (existingNames.has(trgName)) continue;
      try {
        await createProTalkTrigger({
          name: trgName,
          schema: 'public',
          table,
          timing: 'BEFORE',
          events: ['UPDATE'],
          plpgsqlBody: `NEW.updated_at = to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'); RETURN NEW;`
        });
        triggersCreated++;
      } catch {
        // Ignore if trigger already exists in pg_trigger
      }
    }
  } catch {
    // Non-fatal if platform triggers API is unavailable or already established
  }

  // 2. Native PostgreSQL SQL Cron jobs for autonomous DB hygiene
  try {
    const existingCron = await listProTalkCronJobs().catch(() => []);
    const cronNames = new Set(existingCron.map((c: any) => String(c.name || '')));

    if (!cronNames.has('iismm2_cleanup_old_logs')) {
      await upsertProTalkCronJob({
        name: 'iismm2_cleanup_old_logs',
        cronExpression: '15 3 * * *',
        actionType: 'sql',
        actionPayload: `DELETE FROM logs WHERE created_at IS NOT NULL AND created_at < to_char(NOW() - INTERVAL '30 days', 'YYYY-MM-DD');`,
        enabled: true
      }).catch(() => null);
      cronCreated++;
    }

    if (!cronNames.has('iismm2_cleanup_empty_chat_messages')) {
      await upsertProTalkCronJob({
        name: 'iismm2_cleanup_empty_chat_messages',
        cronExpression: '30 3 * * *',
        actionType: 'sql',
        actionPayload: `DELETE FROM chat_messages WHERE TRIM(COALESCE(text, '')) = '' AND TRIM(COALESCE(media_url, '')) = '' AND TRIM(COALESCE(images_json, '')) IN ('', 'null', '[]') AND TRIM(COALESCE(forwarded_json, '')) IN ('', 'null');`,
        enabled: true
      }).catch(() => null);
      cronCreated++;
    }
  } catch {
    // Non-fatal if platform cron API is unavailable or already established
  }

  // 3. Deploy lightweight Edge Function for DB status & autonomous snapshot trigger
  try {
    const existingFns = await listProTalkEdgeFunctions().catch(() => []);
    const hasHook = existingFns.some((f: any) => f.slug === 'db-health-backup-hook' && String(f.code || '').includes('proxy/query'));
    if (!hasHook) {
      await deployProTalkEdgeFunction({
        name: 'ИИSMM DB Health & Backup Hook',
        slug: 'db-health-backup-hook',
        runtime: 'edge',
        methods: ['GET', 'POST'],
        code: `export default async function handler(req) {
  const start = Date.now();
  const headers = { "Content-Type": "application/json", "X-User-Id": "recTWyxN1GrSPlSxc" };
  const q = async (query) => {
    const r = await fetch("https://db.pro-talk.ru/api/proxy/query", {
      method: "POST",
      headers,
      body: JSON.stringify({ database: "iismm2", query, params: [], safeMode: true })
    });
    return r.json();
  };
  const [ver, usersCnt, postsCnt] = await Promise.all([
    q("SELECT setting_value FROM app_settings WHERE setting_key = 'app_version' LIMIT 1"),
    q("SELECT COUNT(*)::int AS cnt FROM users"),
    q("SELECT COUNT(*)::int AS cnt FROM posts")
  ]);
  return {
    ok: true,
    database: "iismm2",
    engine: "PostgreSQL ProTalk",
    version: ver?.rows?.[0]?.setting_value || "v.1.56",
    users: usersCnt?.rows?.[0]?.cnt || 0,
    posts: postsCnt?.rows?.[0]?.cnt || 0,
    latencyMs: Date.now() - start,
    checkedAt: new Date().toISOString()
  };
}`,
        enabled: true
      }).catch(() => null);
      edgeDeployed = true;
    }
  } catch (err) {
    console.warn('[PostgreSQL ProTalk] Edge function setup warning:', err);
  }

  return { triggersCreated, cronCreated, edgeDeployed };
}
