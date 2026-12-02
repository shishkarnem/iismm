import { getPgDB, pgQuery, savePgDB } from '../../../db/postgres';
import { TELEGRAM_GATEWAY_PRESETS, normalizeTelegramGatewayUrl } from '../../../telegram/apiEndpointFallback';

export type ExternalTgSubscriptionStatus =
  | 'unchecked'
  | 'Активный'
  | 'Блок'
  | 'Удален'
  | 'Не подписан'
  | 'Ошибка';

export interface ExternalBotRecord {
  id: string;
  name: string;
  botUsername: string;
  botId: string;
  botToken: string;
  apiBaseUrl: string;
  proxyType: string;
  isVerified: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SafeExternalBotView extends Omit<ExternalBotRecord, 'botToken'> {
  hasToken: boolean;
  tokenHint: string;
}

export interface ExternalTgUserRecord {
  id: string;
  botId: string;
  batchLabel: string;
  telegramId: number;
  firstName: string;
  lastName: string;
  username: string;
  subscriptionStatus: ExternalTgSubscriptionStatus;
  lastError: string;
  lastCheckedAt: string;
  createdAt: string;
  updatedAt: string;
  displayName: string;
}

export interface ExternalTgBotStats {
  total: number;
  unchecked: number;
  active: number;
  notSubscribed: number;
  blocked: number;
  deleted: number;
  error: number;
}

let coldTablesEnsured = false;

export async function ensureColdMailingTablesReady(): Promise<void> {
  if (coldTablesEnsured) return;

  const ddls = [
    `CREATE TABLE IF NOT EXISTS admin_external_bots (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      bot_username TEXT DEFAULT '',
      bot_id TEXT DEFAULT '',
      bot_token TEXT NOT NULL,
      api_base_url TEXT DEFAULT 'https://eu1.account.dialog.ai.atiks.org',
      proxy_type TEXT DEFAULT 'dialog_ai',
      is_verified INT4 DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );`,
    `CREATE TABLE IF NOT EXISTS admin_external_tg_users (
      id TEXT PRIMARY KEY,
      bot_id TEXT NOT NULL,
      batch_label TEXT DEFAULT '',
      telegram_id INT8 NOT NULL,
      first_name TEXT DEFAULT '',
      last_name TEXT DEFAULT '',
      username TEXT DEFAULT '',
      subscription_status TEXT NOT NULL DEFAULT 'unchecked',
      last_error TEXT DEFAULT '',
      last_checked_at TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );`,
    `CREATE TABLE IF NOT EXISTS admin_cold_email_lists (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      total_count INT4 DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );`,
    `CREATE TABLE IF NOT EXISTS admin_cold_email_contacts (
      id TEXT PRIMARY KEY,
      list_id TEXT NOT NULL,
      email TEXT NOT NULL,
      display_name TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active',
      unsubscribe_token TEXT NOT NULL,
      last_error TEXT DEFAULT '',
      last_sent_at TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );`
  ];

  const indexes = [
    `CREATE INDEX IF NOT EXISTS idx_ext_bots_created ON admin_external_bots(created_at DESC);`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_ext_tg_bot_uid ON admin_external_tg_users(bot_id, telegram_id);`,
    `CREATE INDEX IF NOT EXISTS idx_ext_tg_bot_status ON admin_external_tg_users(bot_id, subscription_status);`,
    `CREATE INDEX IF NOT EXISTS idx_cold_email_lists_created ON admin_cold_email_lists(created_at DESC);`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_cold_email_list_addr ON admin_cold_email_contacts(list_id, email);`,
    `CREATE INDEX IF NOT EXISTS idx_cold_email_unsub ON admin_cold_email_contacts(unsubscribe_token);`,
    `CREATE INDEX IF NOT EXISTS idx_cold_email_status ON admin_cold_email_contacts(list_id, status);`
  ];

  try {
    const db = await getPgDB();
    for (const ddl of ddls) {
      db.mem.public.none(ddl);
    }
    for (const idx of indexes) {
      try { db.mem.public.none(idx); } catch {}
    }
  } catch {}

  try {
    for (const ddl of ddls) {
      await pgQuery(ddl, [], { safeMode: false, retries: 1 });
    }
    for (const idx of indexes) {
      await pgQuery(idx, [], { safeMode: false, retries: 1 }).catch(() => null);
    }
    coldTablesEnsured = true;
  } catch {}
}

function mapBotRow(r: any): ExternalBotRecord {
  return {
    id: String(r.id || ''),
    name: String(r.name || ''),
    botUsername: String(r.bot_username || ''),
    botId: String(r.bot_id || ''),
    botToken: String(r.bot_token || ''),
    apiBaseUrl: normalizeTelegramGatewayUrl(String(r.api_base_url || TELEGRAM_GATEWAY_PRESETS.dialog_ai)),
    proxyType: String(r.proxy_type || 'dialog_ai'),
    isVerified: Boolean(Number(r.is_verified || 0)),
    createdAt: String(r.created_at || ''),
    updatedAt: String(r.updated_at || '')
  };
}

function buildUserDisplayName(r: any): string {
  const full = [r.first_name, r.last_name].filter(Boolean).join(' ').trim();
  if (full) return full;
  if (r.username) return String(r.username);
  return `TG ID ${r.telegram_id}`;
}

function mapExtTgUserRow(r: any): ExternalTgUserRecord {
  return {
    id: String(r.id || ''),
    botId: String(r.bot_id || ''),
    batchLabel: String(r.batch_label || ''),
    telegramId: Number(r.telegram_id || 0),
    firstName: String(r.first_name || ''),
    lastName: String(r.last_name || ''),
    username: String(r.username || ''),
    subscriptionStatus: (r.subscription_status || 'unchecked') as ExternalTgSubscriptionStatus,
    lastError: String(r.last_error || ''),
    lastCheckedAt: String(r.last_checked_at || ''),
    createdAt: String(r.created_at || ''),
    updatedAt: String(r.updated_at || ''),
    displayName: buildUserDisplayName(r)
  };
}

export function toSafeBotView(bot: ExternalBotRecord): SafeExternalBotView {
  const { botToken, ...rest } = bot;
  const trimmed = String(botToken || '').trim();
  const hasToken = trimmed.length > 10;
  const tail = hasToken ? trimmed.slice(-4) : '';
  return {
    ...rest,
    hasToken,
    tokenHint: hasToken ? `Сохранён (...${tail})` : 'Токен не указан'
  };
}

export async function listExternalBots(): Promise<ExternalBotRecord[]> {
  await ensureColdMailingTablesReady();
  try {
    const res = await pgQuery<any>(
      `SELECT * FROM admin_external_bots ORDER BY created_at DESC`,
      [],
      { safeMode: true, retries: 1 }
    );
    return (res.rows || []).map(mapBotRow);
  } catch {
    const db = await getPgDB();
    const res = db.exec(`SELECT * FROM admin_external_bots ORDER BY created_at DESC`);
    if (!res[0]) return [];
    const cols = res[0].columns;
    return res[0].values.map((vals) => {
      const obj: Record<string, any> = {};
      cols.forEach((c, idx) => { obj[c] = vals[idx]; });
      return mapBotRow(obj);
    });
  }
}

export async function getExternalBotById(id: string): Promise<ExternalBotRecord | null> {
  await ensureColdMailingTablesReady();
  try {
    const res = await pgQuery<any>(
      `SELECT * FROM admin_external_bots WHERE id = $1 LIMIT 1`,
      [id],
      { safeMode: true, retries: 1 }
    );
    if (res.rows?.[0]) return mapBotRow(res.rows[0]);
  } catch {}
  const db = await getPgDB();
  const stmt = db.prepare(`SELECT * FROM admin_external_bots WHERE id = ? LIMIT 1`);
  stmt.bind([id]);
  let row: any = null;
  if (stmt.step()) row = stmt.getAsObject();
  stmt.free();
  return row ? mapBotRow(row) : null;
}

export async function upsertExternalBot(params: {
  id?: string;
  name: string;
  botToken: string;
  botUsername?: string;
  botId?: string;
  apiBaseUrl?: string;
  proxyType?: string;
  isVerified?: boolean;
}): Promise<ExternalBotRecord> {
  await ensureColdMailingTablesReady();
  const nowIso = new Date().toISOString();
  const existing = params.id ? await getExternalBotById(params.id) : null;
  const id = existing?.id || params.id || `extbot_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const record: ExternalBotRecord = {
    id,
    name: params.name.trim() || (params.botUsername ? `@${params.botUsername.replace(/^@/, '')}` : 'Внешний бот'),
    botUsername: String(params.botUsername ?? existing?.botUsername ?? '').replace(/^@/, '').trim(),
    botId: String(params.botId ?? existing?.botId ?? '').trim(),
    botToken: params.botToken.trim(),
    apiBaseUrl: normalizeTelegramGatewayUrl(params.apiBaseUrl || existing?.apiBaseUrl || TELEGRAM_GATEWAY_PRESETS.dialog_ai),
    proxyType: String(params.proxyType || existing?.proxyType || 'dialog_ai'),
    isVerified: params.isVerified !== undefined ? Boolean(params.isVerified) : Boolean(existing?.isVerified),
    createdAt: existing?.createdAt || nowIso,
    updatedAt: nowIso
  };

  await pgQuery(
    `INSERT INTO admin_external_bots (
      id, name, bot_username, bot_id, bot_token, api_base_url, proxy_type, is_verified, created_at, updated_at
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
    ON CONFLICT (id) DO UPDATE SET
      name = EXCLUDED.name,
      bot_username = EXCLUDED.bot_username,
      bot_id = EXCLUDED.bot_id,
      bot_token = EXCLUDED.bot_token,
      api_base_url = EXCLUDED.api_base_url,
      proxy_type = EXCLUDED.proxy_type,
      is_verified = EXCLUDED.is_verified,
      updated_at = EXCLUDED.updated_at`,
    [
      record.id,
      record.name,
      record.botUsername,
      record.botId,
      record.botToken,
      record.apiBaseUrl,
      record.proxyType,
      record.isVerified ? 1 : 0,
      record.createdAt,
      record.updatedAt
    ],
    { safeMode: false, retries: 2 }
  );

  const db = await getPgDB();
  db.run(
    `INSERT OR REPLACE INTO admin_external_bots (
      id, name, bot_username, bot_id, bot_token, api_base_url, proxy_type, is_verified, created_at, updated_at
    ) VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [
      record.id,
      record.name,
      record.botUsername,
      record.botId,
      record.botToken,
      record.apiBaseUrl,
      record.proxyType,
      record.isVerified ? 1 : 0,
      record.createdAt,
      record.updatedAt
    ]
  );
  savePgDB();
  return record;
}

export async function deleteExternalBot(botId: string): Promise<void> {
  await ensureColdMailingTablesReady();
  await pgQuery(`DELETE FROM admin_external_tg_users WHERE bot_id = $1`, [botId], { safeMode: false, retries: 1 }).catch(() => null);
  await pgQuery(`DELETE FROM admin_external_bots WHERE id = $1`, [botId], { safeMode: false, retries: 1 }).catch(() => null);
  const db = await getPgDB();
  db.run(`DELETE FROM admin_external_tg_users WHERE bot_id = ?`, [botId]);
  db.run(`DELETE FROM admin_external_bots WHERE id = ?`, [botId]);
  savePgDB();
}

export async function listExternalTgUsers(
  botId: string,
  statusFilter?: string,
  limit = 5000
): Promise<ExternalTgUserRecord[]> {
  await ensureColdMailingTablesReady();
  try {
    const sql = statusFilter && statusFilter !== 'all'
      ? `SELECT * FROM admin_external_tg_users WHERE bot_id = $1 AND subscription_status = $2 ORDER BY created_at DESC LIMIT $3`
      : `SELECT * FROM admin_external_tg_users WHERE bot_id = $1 ORDER BY created_at DESC LIMIT $2`;
    const params = statusFilter && statusFilter !== 'all' ? [botId, statusFilter, limit] : [botId, limit];
    const res = await pgQuery<any>(sql, params, { safeMode: true, retries: 1 });
    return (res.rows || []).map(mapExtTgUserRow);
  } catch {
    const db = await getPgDB();
    const sql = statusFilter && statusFilter !== 'all'
      ? `SELECT * FROM admin_external_tg_users WHERE bot_id = ? AND subscription_status = ? ORDER BY created_at DESC LIMIT ?`
      : `SELECT * FROM admin_external_tg_users WHERE bot_id = ? ORDER BY created_at DESC LIMIT ?`;
    const params = statusFilter && statusFilter !== 'all' ? [botId, statusFilter, limit] : [botId, limit];
    const res = db.exec(sql, params);
    if (!res[0]) return [];
    const cols = res[0].columns;
    return res[0].values.map((vals) => {
      const obj: Record<string, any> = {};
      cols.forEach((c, idx) => { obj[c] = vals[idx]; });
      return mapExtTgUserRow(obj);
    });
  }
}

export async function getExternalTgBotStats(botId: string): Promise<ExternalTgBotStats> {
  const rows = await listExternalTgUsers(botId, undefined, 10000);
  const stats: ExternalTgBotStats = {
    total: rows.length,
    unchecked: 0,
    active: 0,
    notSubscribed: 0,
    blocked: 0,
    deleted: 0,
    error: 0
  };
  for (const r of rows) {
    if (r.subscriptionStatus === 'Активный') stats.active++;
    else if (r.subscriptionStatus === 'Не подписан') stats.notSubscribed++;
    else if (r.subscriptionStatus === 'Блок') stats.blocked++;
    else if (r.subscriptionStatus === 'Удален') stats.deleted++;
    else if (r.subscriptionStatus === 'Ошибка') stats.error++;
    else stats.unchecked++;
  }
  return stats;
}

export async function parseAndImportExternalTgUsers(params: {
  botId: string;
  rawText: string;
  batchLabel?: string;
}): Promise<{
  totalParsed: number;
  addedCount: number;
  skippedDuplicates: number;
  invalidLines: number;
  stats: ExternalTgBotStats;
}> {
  await ensureColdMailingTablesReady();
  const lines = String(params.rawText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const existing = await listExternalTgUsers(params.botId, undefined, 20000);
  const existingSet = new Set(existing.map((u) => Number(u.telegramId)));
  const seenInImport = new Set<number>();

  let totalParsed = 0;
  let skippedDuplicates = 0;
  let invalidLines = 0;

  const toInsert: Array<{ telegramId: number; firstName: string; username: string }> = [];

  for (const line of lines) {
    // Support single line with multiple comma-separated IDs if no names (e.g. "111, 222, 333")
    const maybePlainList = /^[\d\s,;]+$/.test(line)
      ? line.split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean)
      : [line];

    for (const chunk of maybePlainList) {
      const cleaned = chunk.replace(/["']/g, '').trim();
      if (!cleaned) continue;

      // Match leading digits as Telegram user ID (5-15 digits)
      const m = cleaned.match(/^(\d{5,15})(?:[\s;,\t|]+(.*))?$/);
      if (!m) {
        if (!/telegram|user_id|tg_id|^id$/i.test(cleaned)) {
          invalidLines++;
        }
        continue;
      }

      const tgId = Number(m[1]);
      if (!Number.isSafeInteger(tgId) || tgId <= 0) {
        invalidLines++;
        continue;
      }
      totalParsed++;

      if (existingSet.has(tgId) || seenInImport.has(tgId)) {
        skippedDuplicates++;
        continue;
      }
      seenInImport.add(tgId);

      const rest = String(m[2] || '').trim();
      let username = '';
      let firstName = '';
      if (rest) {
        const atMatch = rest.match(/@[A-Za-z0-9_]{3,}/);
        if (atMatch) {
          username = atMatch[0];
          firstName = rest.replace(atMatch[0], '').replace(/[;,\t|]+/g, ' ').trim();
        } else {
          firstName = rest.replace(/[;,\t|]+/g, ' ').trim();
        }
      }

      toInsert.push({ telegramId: tgId, firstName: firstName.slice(0, 120), username: username.slice(0, 80) });
    }
  }

  const nowIso = new Date().toISOString();
  const batchLabel = String(params.batchLabel || '').trim() || `Импорт от ${new Date().toLocaleDateString('ru-RU')}`;
  const db = await getPgDB();
  const chunkSize = 80;

  for (let i = 0; i < toInsert.length; i += chunkSize) {
    const slice = toInsert.slice(i, i + chunkSize);
    const placeholders: string[] = [];
    const values: any[] = [];

    slice.forEach((item, j) => {
      const b = j * 11;
      const rowId = `extu_${Date.now()}_${i + j}_${Math.random().toString(36).slice(2, 6)}`;
      placeholders.push(
        `($${b + 1},$${b + 2},$${b + 3},$${b + 4},$${b + 5},$${b + 6},$${b + 7},$${b + 8},$${b + 9},$${b + 10},$${b + 11})`
      );
      values.push(
        rowId,
        params.botId,
        batchLabel,
        item.telegramId,
        item.firstName,
        item.username,
        'unchecked',
        '',
        '',
        nowIso,
        nowIso
      );

      db.run(
        `INSERT OR IGNORE INTO admin_external_tg_users (
          id, bot_id, batch_label, telegram_id, first_name, last_name, username,
          subscription_status, last_error, last_checked_at, created_at, updated_at
        ) VALUES (?,?,?,?,?,'',?,?,?,?,?,?)`,
        [rowId, params.botId, batchLabel, item.telegramId, item.firstName, item.username, 'unchecked', '', '', nowIso, nowIso]
      );
    });

    await pgQuery(
      `INSERT INTO admin_external_tg_users (
        id, bot_id, batch_label, telegram_id, first_name, username,
        subscription_status, last_error, last_checked_at, created_at, updated_at
      ) VALUES ${placeholders.join(', ')}
      ON CONFLICT (bot_id, telegram_id) DO NOTHING`,
      values,
      { safeMode: false, retries: 2 }
    );
  }

  savePgDB();
  const stats = await getExternalTgBotStats(params.botId);

  return {
    totalParsed,
    addedCount: toInsert.length,
    skippedDuplicates,
    invalidLines,
    stats
  };
}

export async function updateExternalTgUserCheckResult(params: {
  botId: string;
  telegramId: number;
  subscriptionStatus: ExternalTgSubscriptionStatus;
  firstName?: string;
  lastName?: string;
  username?: string;
  lastError?: string;
}): Promise<void> {
  const nowIso = new Date().toISOString();
  const fName = String(params.firstName || '').trim();
  const lName = String(params.lastName || '').trim();
  const uName = String(params.username || '').trim();
  const errTxt = String(params.lastError || '').slice(0, 300);

  await pgQuery(
    `UPDATE admin_external_tg_users
     SET subscription_status = $1,
         first_name = CASE WHEN $2 != '' THEN $2 ELSE first_name END,
         last_name = CASE WHEN $3 != '' THEN $3 ELSE last_name END,
         username = CASE WHEN $4 != '' THEN $4 ELSE username END,
         last_error = $5,
         last_checked_at = $6,
         updated_at = $7
     WHERE bot_id = $8 AND telegram_id = $9`,
    [params.subscriptionStatus, fName, lName, uName, errTxt, nowIso, nowIso, params.botId, params.telegramId],
    { safeMode: false, retries: 1 }
  ).catch(() => null);

  const db = await getPgDB();
  db.run(
    `UPDATE admin_external_tg_users
     SET subscription_status = ?,
         first_name = CASE WHEN ? != '' THEN ? ELSE first_name END,
         last_name = CASE WHEN ? != '' THEN ? ELSE last_name END,
         username = CASE WHEN ? != '' THEN ? ELSE username END,
         last_error = ?,
         last_checked_at = ?,
         updated_at = ?
     WHERE bot_id = ? AND telegram_id = ?`,
    [
      params.subscriptionStatus,
      fName,
      fName,
      lName,
      lName,
      uName,
      uName,
      errTxt,
      nowIso,
      nowIso,
      params.botId,
      params.telegramId
    ]
  );
}

export async function deleteExternalTgUsers(botId: string, ids?: string[]): Promise<void> {
  await ensureColdMailingTablesReady();
  const db = await getPgDB();
  if (Array.isArray(ids) && ids.length > 0) {
    for (const id of ids) {
      await pgQuery(
        `DELETE FROM admin_external_tg_users WHERE bot_id = $1 AND id = $2`,
        [botId, id],
        { safeMode: false, retries: 1 }
      ).catch(() => null);
      db.run(`DELETE FROM admin_external_tg_users WHERE bot_id = ? AND id = ?`, [botId, id]);
    }
  } else {
    await pgQuery(
      `DELETE FROM admin_external_tg_users WHERE bot_id = $1`,
      [botId],
      { safeMode: false, retries: 1 }
    ).catch(() => null);
    db.run(`DELETE FROM admin_external_tg_users WHERE bot_id = ?`, [botId]);
  }
  savePgDB();
}
