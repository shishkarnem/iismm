import crypto from 'crypto';
import { pgQuery } from '../db/postgres';
import { pgQueryOnHost } from '../pg/client/pgHttpClient';
import { PROTALK_DB_CONFIG } from '../pg/client/protalkConfig';
import { ensureParserSchema } from '../parser/parserSchema';
import { ParsedRssItem } from './rssFeedParser';

export interface RssFeedStateRow {
  state_key: string;
  scenario_id: string;
  feed_url: string;
  last_item_guid: string;
  last_item_pub_date_ms: number;
  last_item_pub_date_iso: string;
  last_item_title: string;
  total_items_count: number;
  fresh_items_count: number;
  unseen_items_count: number;
  seen_items_count: number;
  last_poll_decision: string;
  last_triggered_at: string;
  last_triggered_ms: number;
  last_checked_at: string;
  last_checked_ms: number;
  last_error: string;
}

export interface RssSeenHistoryRow {
  dedup_key: string;
  title: string;
  link: string;
  feed_url: string;
  pub_date_iso: string;
  pub_date_ms: number;
  created_at: string;
  status: string;
}

export function buildRssItemDedupKey(
  item: ParsedRssItem,
  scope: 'per_scenario' | 'per_user' | 'none',
  scenarioId: string,
  userId: string
): string {
  const idPart = crypto
    .createHash('sha256')
    .update(`${item.feedUrl}::${item.guid || item.link || item.title}`)
    .digest('hex')
    .slice(0, 28);
  if (scope === 'per_user') return `user:${userId}:${idPart}`;
  return `scen:${scenarioId}:${idPart}`;
}

export async function loadSeenDedupKeysSet(
  scope: 'per_scenario' | 'per_user' | 'none',
  scenarioId: string,
  userId: string
): Promise<Set<string>> {
  const seenSet = new Set<string>();
  if (scope === 'none') return seenSet;
  await ensureParserSchema();

  const sql =
    scope === 'per_user'
      ? `SELECT dedup_key FROM rss_seen_items WHERE scope = 'per_user' AND user_id = $1 AND COALESCE(status, 'processed') <> 'failed' ORDER BY created_at_ms DESC LIMIT 800`
      : `SELECT dedup_key FROM rss_seen_items WHERE scope = 'per_scenario' AND scenario_id = $1 AND COALESCE(status, 'processed') <> 'failed' ORDER BY created_at_ms DESC LIMIT 500`;
  const sqlParams = [scope === 'per_user' ? userId : scenarioId];

  const loadFromHost = async (hostUrl?: string) => {
    const res = hostUrl
      ? await pgQueryOnHost<{ dedup_key: string }>(hostUrl, sql, sqlParams, {
          safeMode: true,
          retries: 0,
          timeoutMs: 2500
        })
      : await pgQuery<{ dedup_key: string }>(sql, sqlParams, { safeMode: true, retries: 1 });
    for (const row of res.rows || []) {
      seenSet.add(String(row.dedup_key || ''));
    }
  };

  await Promise.all([
    loadFromHost().catch(() => undefined),
    PROTALK_DB_CONFIG.mirrorBaseUrl && PROTALK_DB_CONFIG.mirrorBaseUrl !== PROTALK_DB_CONFIG.baseUrl
      ? loadFromHost(PROTALK_DB_CONFIG.mirrorBaseUrl).catch(() => undefined)
      : Promise.resolve()
  ]);

  return seenSet;
}

export async function filterUnseenRssItems(
  items: ParsedRssItem[],
  scope: 'per_scenario' | 'per_user' | 'none',
  scenarioId: string,
  userId: string,
  watermarkPubDateMs = 0
): Promise<{ unseen: ParsedRssItem[]; seenCount: number; keys: string[] }> {
  if (items.length === 0) return { unseen: [], seenCount: 0, keys: [] };
  const keys = items.map((it) => buildRssItemDedupKey(it, scope, scenarioId, userId));

  if (scope === 'none') {
    if (watermarkPubDateMs > 0) {
      const newer = items.filter((it) => !it.hasPubDate || it.pubDateMs > watermarkPubDateMs);
      return {
        unseen: newer,
        seenCount: Math.max(0, items.length - newer.length),
        keys
      };
    }
    return { unseen: items, seenCount: 0, keys };
  }

  const seenSet = await loadSeenDedupKeysSet(scope, scenarioId, userId);
  const unseen = items.filter((_, idx) => !seenSet.has(keys[idx]));
  return {
    unseen,
    seenCount: Math.max(0, items.length - unseen.length),
    keys
  };
}

export async function markRssItemsSeen(
  items: ParsedRssItem[],
  scope: 'per_scenario' | 'per_user' | 'none',
  scenarioId: string,
  userId: string,
  status: 'queued' | 'processed' = 'processed'
): Promise<string[]> {
  if (scope === 'none' || items.length === 0) return [];
  await ensureParserSchema();
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const insertSql = `INSERT INTO rss_seen_items (
       dedup_key, scope, user_id, scenario_id, feed_url, item_guid,
       title, link, content_hash, pub_date_ms, pub_date_iso, status, created_at_ms, created_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
     ON CONFLICT (dedup_key) DO UPDATE SET
       status = EXCLUDED.status,
       pub_date_ms = EXCLUDED.pub_date_ms,
       pub_date_iso = EXCLUDED.pub_date_iso`;

  const markedKeys: string[] = [];
  for (const item of items) {
    const dedupKey = buildRssItemDedupKey(item, scope, scenarioId, userId);
    markedKeys.push(dedupKey);
    const args = [
      dedupKey,
      scope,
      userId,
      scenarioId,
      item.feedUrl,
      item.guid,
      item.title.slice(0, 280),
      item.link.slice(0, 500),
      item.contentHash,
      Number(item.pubDateMs || 0),
      String(item.pubDateIso || ''),
      status,
      nowMs,
      nowIso
    ];
    await Promise.all([
      pgQuery(insertSql, args, { safeMode: false, retries: 1 }).catch(() => null),
      PROTALK_DB_CONFIG.mirrorBaseUrl && PROTALK_DB_CONFIG.mirrorBaseUrl !== PROTALK_DB_CONFIG.baseUrl
        ? pgQueryOnHost(PROTALK_DB_CONFIG.mirrorBaseUrl, insertSql, args, {
            safeMode: false,
            retries: 0,
            timeoutMs: 2500
          }).catch(() => null)
        : Promise.resolve(null)
    ]);
  }
  return markedKeys;
}

export async function releaseRssSeenKeys(dedupKeys: string[]): Promise<void> {
  const cleanKeys = Array.from(new Set((dedupKeys || []).map((k) => String(k || '').trim()).filter(Boolean)));
  if (cleanKeys.length === 0) return;
  await ensureParserSchema();
  const placeholders = cleanKeys.map((_, idx) => `$${idx + 1}`).join(', ');
  const delSql = `DELETE FROM rss_seen_items WHERE dedup_key IN (${placeholders})`;
  await Promise.all([
    pgQuery(delSql, cleanKeys, { safeMode: false, retries: 1 }).catch(() => null),
    PROTALK_DB_CONFIG.mirrorBaseUrl && PROTALK_DB_CONFIG.mirrorBaseUrl !== PROTALK_DB_CONFIG.baseUrl
      ? pgQueryOnHost(PROTALK_DB_CONFIG.mirrorBaseUrl, delSql, cleanKeys, {
          safeMode: false,
          retries: 0,
          timeoutMs: 2500
        }).catch(() => null)
      : Promise.resolve(null)
  ]);
}

export async function resetRssSeenHistoryForScenario(
  scenarioId: string,
  userId?: string
): Promise<number> {
  if (!scenarioId) return 0;
  await ensureParserSchema();
  const delSeenSql = `DELETE FROM rss_seen_items WHERE scenario_id = $1`;
  const delStateSql = `UPDATE rss_feed_state SET
    last_item_guid = '',
    last_item_pub_date_ms = 0,
    last_item_pub_date_iso = '',
    last_item_title = '',
    unseen_items_count = 0,
    seen_items_count = 0,
    last_poll_decision = 'История обработанных статей очищена вручную — при следующей проверке все свежие записи будут доступны заново.'
    WHERE scenario_id = $1`;

  let deletedCount = 0;
  const runOnHost = async (hostUrl?: string) => {
    const countRes = hostUrl
      ? await pgQueryOnHost<{ cnt: string }>(
          hostUrl,
          `SELECT COUNT(*)::text AS cnt FROM rss_seen_items WHERE scenario_id = $1`,
          [scenarioId],
          { safeMode: true, retries: 0, timeoutMs: 2500 }
        ).catch(() => ({ rows: [] as any[] }))
      : await pgQuery<{ cnt: string }>(
          `SELECT COUNT(*)::text AS cnt FROM rss_seen_items WHERE scenario_id = $1`,
          [scenarioId],
          { safeMode: true, retries: 1 }
        ).catch(() => ({ rows: [] as any[] }));
    deletedCount = Math.max(deletedCount, Number(countRes.rows?.[0]?.cnt || 0));

    if (hostUrl) {
      await pgQueryOnHost(hostUrl, delSeenSql, [scenarioId], { safeMode: false, retries: 0, timeoutMs: 2500 }).catch(() => null);
      if (userId) {
        await pgQueryOnHost(
          hostUrl,
          `DELETE FROM rss_seen_items WHERE scope = 'per_user' AND user_id = $1 AND scenario_id = $2`,
          [userId, scenarioId],
          { safeMode: false, retries: 0, timeoutMs: 2500 }
        ).catch(() => null);
      }
      await pgQueryOnHost(hostUrl, delStateSql, [scenarioId], { safeMode: false, retries: 0, timeoutMs: 2500 }).catch(() => null);
    } else {
      await pgQuery(delSeenSql, [scenarioId], { safeMode: false, retries: 1 }).catch(() => null);
      if (userId) {
        await pgQuery(
          `DELETE FROM rss_seen_items WHERE scope = 'per_user' AND user_id = $1 AND scenario_id = $2`,
          [userId, scenarioId],
          { safeMode: false, retries: 1 }
        ).catch(() => null);
      }
      await pgQuery(delStateSql, [scenarioId], { safeMode: false, retries: 1 }).catch(() => null);
    }
  };

  await Promise.all([
    runOnHost(),
    PROTALK_DB_CONFIG.mirrorBaseUrl && PROTALK_DB_CONFIG.mirrorBaseUrl !== PROTALK_DB_CONFIG.baseUrl
      ? runOnHost(PROTALK_DB_CONFIG.mirrorBaseUrl)
      : Promise.resolve()
  ]);

  return deletedCount;
}

export async function getRssFeedStateForScenario(scenarioId: string): Promise<RssFeedStateRow | null> {
  if (!scenarioId) return null;
  await ensureParserSchema();
  const sql = `SELECT * FROM rss_feed_state WHERE state_key = $1 LIMIT 1`;
  const [resPrimary, resMirror] = await Promise.all([
    pgQuery<any>(sql, [`rss:${scenarioId}`], { safeMode: true, retries: 1 }).catch(() => ({ rows: [] })),
    PROTALK_DB_CONFIG.mirrorBaseUrl && PROTALK_DB_CONFIG.mirrorBaseUrl !== PROTALK_DB_CONFIG.baseUrl
      ? pgQueryOnHost<any>(PROTALK_DB_CONFIG.mirrorBaseUrl, sql, [`rss:${scenarioId}`], {
          safeMode: true,
          retries: 0,
          timeoutMs: 2500
        }).catch(() => ({ rows: [] }))
      : Promise.resolve({ rows: [] })
  ]);

  const r1 = resPrimary.rows?.[0];
  const r2 = resMirror.rows?.[0];
  const chosen =
    r1 && r2
      ? Number(r1.last_checked_ms || 0) >= Number(r2.last_checked_ms || 0)
        ? r1
        : r2
      : r1 || r2;
  if (!chosen) return null;

  return {
    state_key: String(chosen.state_key || ''),
    scenario_id: String(chosen.scenario_id || scenarioId),
    feed_url: String(chosen.feed_url || ''),
    last_item_guid: String(chosen.last_item_guid || ''),
    last_item_pub_date_ms: Number(chosen.last_item_pub_date_ms || 0),
    last_item_pub_date_iso: String(chosen.last_item_pub_date_iso || ''),
    last_item_title: String(chosen.last_item_title || ''),
    total_items_count: Number(chosen.total_items_count || 0),
    fresh_items_count: Number(chosen.fresh_items_count || 0),
    unseen_items_count: Number(chosen.unseen_items_count || 0),
    seen_items_count: Number(chosen.seen_items_count || 0),
    last_poll_decision: String(chosen.last_poll_decision || ''),
    last_triggered_at: String(chosen.last_triggered_at || ''),
    last_triggered_ms: Number(chosen.last_triggered_ms || 0),
    last_checked_at: String(chosen.last_checked_at || ''),
    last_checked_ms: Number(chosen.last_checked_ms || 0),
    last_error: String(chosen.last_error || '')
  };
}

export async function getRecentRssSeenHistory(
  scenarioId: string,
  limit = 12
): Promise<RssSeenHistoryRow[]> {
  if (!scenarioId) return [];
  await ensureParserSchema();
  const sql = `SELECT dedup_key, title, link, feed_url, pub_date_iso, pub_date_ms, created_at, COALESCE(status, 'processed') AS status
    FROM rss_seen_items
    WHERE scenario_id = $1 AND COALESCE(status, 'processed') <> 'failed'
    ORDER BY created_at_ms DESC
    LIMIT $2`;
  const [resPrimary, resMirror] = await Promise.all([
    pgQuery<any>(sql, [scenarioId, limit], { safeMode: true, retries: 1 }).catch(() => ({ rows: [] })),
    PROTALK_DB_CONFIG.mirrorBaseUrl && PROTALK_DB_CONFIG.mirrorBaseUrl !== PROTALK_DB_CONFIG.baseUrl
      ? pgQueryOnHost<any>(PROTALK_DB_CONFIG.mirrorBaseUrl, sql, [scenarioId, limit], {
          safeMode: true,
          retries: 0,
          timeoutMs: 2500
        }).catch(() => ({ rows: [] }))
      : Promise.resolve({ rows: [] })
  ]);

  const byKey = new Map<string, RssSeenHistoryRow>();
  for (const r of [...(resPrimary.rows || []), ...(resMirror.rows || [])]) {
    const dk = String(r.dedup_key || '');
    if (!dk || byKey.has(dk)) continue;
    byKey.set(dk, {
      dedup_key: dk,
      title: String(r.title || ''),
      link: String(r.link || ''),
      feed_url: String(r.feed_url || ''),
      pub_date_iso: String(r.pub_date_iso || ''),
      pub_date_ms: Number(r.pub_date_ms || 0),
      created_at: String(r.created_at || ''),
      status: String(r.status || 'processed')
    });
  }
  return Array.from(byKey.values()).slice(0, limit);
}

export async function upsertRssFeedStateBothHosts(params: {
  scenarioId: string;
  feedUrl: string;
  lastItemGuid: string;
  lastItemPubDateMs?: number;
  lastItemPubDateIso?: string;
  lastItemTitle?: string;
  totalItemsCount?: number;
  freshItemsCount?: number;
  unseenItemsCount?: number;
  seenItemsCount?: number;
  lastPollDecision?: string;
  lastTriggeredMs?: number;
  lastTriggeredAt?: string;
  nowMs: number;
  lastError?: string;
}): Promise<void> {
  await ensureParserSchema();
  const sql = `INSERT INTO rss_feed_state (
       state_key, scenario_id, feed_url, last_item_guid,
       last_item_pub_date_ms, last_item_pub_date_iso, last_item_title,
       total_items_count, fresh_items_count, unseen_items_count, seen_items_count,
       last_poll_decision, last_triggered_at, last_triggered_ms,
       last_checked_at, last_checked_ms, last_error
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
     ON CONFLICT (state_key) DO UPDATE SET
       feed_url = EXCLUDED.feed_url,
       last_item_guid = COALESCE(NULLIF(EXCLUDED.last_item_guid, ''), rss_feed_state.last_item_guid),
       last_item_pub_date_ms = GREATEST(rss_feed_state.last_item_pub_date_ms, EXCLUDED.last_item_pub_date_ms),
       last_item_pub_date_iso = CASE
         WHEN EXCLUDED.last_item_pub_date_ms >= rss_feed_state.last_item_pub_date_ms AND EXCLUDED.last_item_pub_date_iso <> ''
         THEN EXCLUDED.last_item_pub_date_iso
         ELSE rss_feed_state.last_item_pub_date_iso
       END,
       last_item_title = COALESCE(NULLIF(EXCLUDED.last_item_title, ''), rss_feed_state.last_item_title),
       total_items_count = EXCLUDED.total_items_count,
       fresh_items_count = EXCLUDED.fresh_items_count,
       unseen_items_count = EXCLUDED.unseen_items_count,
       seen_items_count = EXCLUDED.seen_items_count,
       last_poll_decision = EXCLUDED.last_poll_decision,
       last_triggered_at = COALESCE(NULLIF(EXCLUDED.last_triggered_at, ''), rss_feed_state.last_triggered_at),
       last_triggered_ms = GREATEST(rss_feed_state.last_triggered_ms, EXCLUDED.last_triggered_ms),
       last_checked_at = EXCLUDED.last_checked_at,
       last_checked_ms = EXCLUDED.last_checked_ms,
       last_error = EXCLUDED.last_error`;
  const args = [
    `rss:${params.scenarioId}`,
    params.scenarioId,
    params.feedUrl || '',
    params.lastItemGuid || '',
    Number(params.lastItemPubDateMs || 0),
    String(params.lastItemPubDateIso || ''),
    String(params.lastItemTitle || '').slice(0, 280),
    Number(params.totalItemsCount || 0),
    Number(params.freshItemsCount || 0),
    Number(params.unseenItemsCount || 0),
    Number(params.seenItemsCount || 0),
    String(params.lastPollDecision || ''),
    String(params.lastTriggeredAt || ''),
    Number(params.lastTriggeredMs || 0),
    new Date(params.nowMs).toISOString(),
    params.nowMs,
    params.lastError || ''
  ];
  await Promise.all([
    pgQuery(sql, args, { safeMode: false, retries: 1 }).catch(() => null),
    PROTALK_DB_CONFIG.mirrorBaseUrl && PROTALK_DB_CONFIG.mirrorBaseUrl !== PROTALK_DB_CONFIG.baseUrl
      ? pgQueryOnHost(PROTALK_DB_CONFIG.mirrorBaseUrl, sql, args, {
          safeMode: false,
          retries: 0,
          timeoutMs: 2500
        }).catch(() => null)
      : Promise.resolve(null)
  ]);
}
