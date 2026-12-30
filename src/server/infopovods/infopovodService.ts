import crypto from 'crypto';
import { pgQueryOnHost } from '../pg/client/pgHttpClient';
import { getAllClusterHosts, getActiveHostUrl } from '../pg/mirror/mirrorConfig';
import {
  buildSeededRussianHolidaysForUser,
  type InfopovodItem,
  type InfopovodRecurrence
} from '../../shared/infopovods/russianHolidaysSeed';
import {
  buildInfopovodPromptSuffix,
  buildNativeAdRuleSuffix,
  getActiveInfopovods,
  getTodayDateIsoMsk,
  isValidIsoDate,
  isValidMonthDay,
  parseRecurrenceDays,
  toMonthDay
} from '../../shared/infopovods/infopovodPromptHelper';

export const USER_INFOPOVODS_TABLE = 'user_infopovods';

let schemaEnsured = false;

const CREATE_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS ${USER_INFOPOVODS_TABLE} (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  start_date TEXT NOT NULL DEFAULT '',
  end_date TEXT NOT NULL DEFAULT '',
  recurrence TEXT NOT NULL DEFAULT 'once',
  recurrence_days TEXT NOT NULL DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 0,
  is_default INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
)`;

const CREATE_INDEX_SQL = `CREATE INDEX IF NOT EXISTS idx_user_infopovods_user_id ON ${USER_INFOPOVODS_TABLE} (user_id)`;

export async function ensureInfopovodsTable(): Promise<void> {
  if (schemaEnsured) return;
  const hosts = getAllClusterHosts();
  let ensuredAny = false;
  await Promise.all(
    hosts.map(async (h) => {
      try {
        await pgQueryOnHost(h.url, CREATE_TABLE_SQL, [], { timeoutMs: 8000, retries: 1 });
        await pgQueryOnHost(
          h.url,
          `ALTER TABLE ${USER_INFOPOVODS_TABLE} ADD COLUMN IF NOT EXISTS recurrence TEXT NOT NULL DEFAULT 'once'`,
          [],
          { timeoutMs: 8000, retries: 0 }
        ).catch(() => null);
        await pgQueryOnHost(
          h.url,
          `ALTER TABLE ${USER_INFOPOVODS_TABLE} ADD COLUMN IF NOT EXISTS recurrence_days TEXT NOT NULL DEFAULT ''`,
          [],
          { timeoutMs: 8000, retries: 0 }
        ).catch(() => null);
        await pgQueryOnHost(h.url, CREATE_INDEX_SQL, [], { timeoutMs: 8000, retries: 0 }).catch(() => null);
        // Upgrade any previously seeded Russian holidays to yearly without year (MM-DD)
        await pgQueryOnHost(
          h.url,
          `UPDATE ${USER_INFOPOVODS_TABLE}
           SET recurrence = 'yearly',
               start_date = CASE WHEN LENGTH(start_date) = 10 THEN SUBSTRING(start_date FROM 6 FOR 5) ELSE start_date END,
               end_date = CASE WHEN LENGTH(end_date) = 10 THEN SUBSTRING(end_date FROM 6 FOR 5) ELSE end_date END
           WHERE is_default = 1 AND id NOT LIKE '%_recurring_%' AND (recurrence = 'once' OR LENGTH(start_date) = 10 OR LENGTH(end_date) = 10)`,
          [],
          { timeoutMs: 8000, retries: 0 }
        ).catch(() => null);
        ensuredAny = true;
      } catch (err: any) {
        console.warn(`[Infopovods] Table init warning on ${h.nodeId}:`, err?.message || err);
      }
    })
  );
  if (ensuredAny) {
    schemaEnsured = true;
  }
}

function normalizeUserId(raw: any): string {
  const s = String(raw || '').trim();
  return s || 'global_default';
}

function normalizeRecurrence(raw: any): InfopovodRecurrence {
  const val = String(raw || '').trim().toLowerCase();
  if (val === 'yearly' || val === 'weekly' || val === 'monthly' || val === 'daily') {
    return val;
  }
  return 'once';
}

function normalizeDatesForRecurrence(
  recurrence: InfopovodRecurrence,
  rawStart: any,
  rawEnd: any,
  rawDays: any
): { startDate: string; endDate: string; recurrenceDays: string } {
  if (recurrence === 'daily') {
    return { startDate: '', endDate: '', recurrenceDays: '' };
  }
  if (recurrence === 'weekly') {
    const days = parseRecurrenceDays(String(rawDays || ''));
    if (days.length === 0) {
      throw new Error('Выберите хотя бы один день недели для еженедельного инфоповода');
    }
    return { startDate: '', endDate: '', recurrenceDays: days.join(',') };
  }
  if (recurrence === 'monthly') {
    const s = Math.max(1, Math.min(31, Number(rawStart || 1)));
    const e = Math.max(1, Math.min(31, Number(rawEnd || s)));
    if (!Number.isFinite(s) || !Number.isFinite(e)) {
      throw new Error('Укажите числа месяца от 1 до 31');
    }
    return { startDate: String(Math.floor(s)), endDate: String(Math.floor(e)), recurrenceDays: '' };
  }
  if (recurrence === 'yearly') {
    const sMd = toMonthDay(String(rawStart || ''));
    const eMd = toMonthDay(String(rawEnd || rawStart || ''));
    if (!isValidMonthDay(sMd) || !isValidMonthDay(eMd)) {
      throw new Error('Укажите корректные месяц и день (ММ-ДД) для ежегодного инфоповода');
    }
    return { startDate: sMd, endDate: eMd, recurrenceDays: '' };
  }
  // once
  const s = String(rawStart || '').trim().slice(0, 10);
  const e = String(rawEnd || rawStart || '').trim().slice(0, 10);
  if (!isValidIsoDate(s) || !isValidIsoDate(e)) {
    throw new Error('Укажите корректные даты начала и окончания (ГГГГ-ММ-ДД)');
  }
  if (e < s) {
    throw new Error('Дата окончания не может быть раньше даты начала');
  }
  return { startDate: s, endDate: e, recurrenceDays: '' };
}

function mapRow(row: any): InfopovodItem {
  const isDefault = Number(row.is_default || 0) === 1 || row.is_default === true;
  const rawId = String(row.id || '');
  let recurrence = normalizeRecurrence(row.recurrence);
  let startDate = String(row.start_date || '').trim();
  let endDate = String(row.end_date || '').trim();
  const recurrenceDays = String(row.recurrence_days || '').trim();

  // Backward compat for old holiday rows before migration completes
  if (isDefault && !rawId.includes('_recurring_') && recurrence === 'once' && isValidIsoDate(startDate)) {
    recurrence = 'yearly';
    startDate = startDate.slice(5, 10);
    endDate = isValidIsoDate(endDate) ? endDate.slice(5, 10) : startDate;
  } else if (recurrence === 'yearly') {
    startDate = toMonthDay(startDate) || startDate;
    endDate = toMonthDay(endDate) || startDate;
  }

  return {
    id: rawId,
    userId: String(row.user_id || ''),
    title: String(row.title || ''),
    description: String(row.description || ''),
    startDate,
    endDate,
    recurrence,
    recurrenceDays,
    enabled: Number(row.enabled || 0) === 1 || row.enabled === true,
    isDefault,
    sortOrder: Number(row.sort_order || 0),
    updatedAt: String(row.updated_at || '')
  };
}

async function execDualWrite(sql: string, params: any[]): Promise<void> {
  await ensureInfopovodsTable();
  const activeUrl = getActiveHostUrl();
  const hosts = getAllClusterHosts();
  await pgQueryOnHost(activeUrl, sql, params, { timeoutMs: 10000, retries: 1 });
  const peers = hosts.filter((h) => h.url !== activeUrl);
  await Promise.all(
    peers.map((p) =>
      pgQueryOnHost(p.url, sql, params, { timeoutMs: 8000, retries: 0 }).catch((err) => {
        console.warn(`[Infopovods] Peer write warning (${p.nodeId}):`, err?.message || err);
      })
    )
  );
}

function nativeAdSettingKey(userId: string): string {
  return `native_ad_no_cta_enabled:${normalizeUserId(userId)}`;
}

/**
 * Returns whether the "Native advertising in Telegram RF (no direct CTA / no imperative)"
 * rule is enabled for the user. Defaults to TRUE (Jan 1 compliance).
 */
export async function getNativeAdRuleEnabled(rawUserId?: string | null): Promise<boolean> {
  const key = nativeAdSettingKey(String(rawUserId || 'global_default'));
  const activeUrl = getActiveHostUrl();
  try {
    const res = await pgQueryOnHost<{ setting_value: string }>(
      activeUrl,
      `SELECT setting_value FROM app_settings WHERE setting_key = $1 LIMIT 1`,
      [key],
      { timeoutMs: 5000, retries: 0 }
    );
    const val = res.rows?.[0]?.setting_value;
    if (val === undefined || val === null) {
      // Fallback to global default if user has no explicit override
      if (rawUserId && String(rawUserId).trim() !== 'global_default') {
        const gRes = await pgQueryOnHost<{ setting_value: string }>(
          activeUrl,
          `SELECT setting_value FROM app_settings WHERE setting_key = $1 LIMIT 1`,
          [nativeAdSettingKey('global_default')],
          { timeoutMs: 4000, retries: 0 }
        ).catch(() => ({ rows: [] as any[] }));
        const gVal = gRes.rows?.[0]?.setting_value;
        if (gVal === '0' || gVal === 'false') return false;
      }
      return true;
    }
    return val !== '0' && val !== 'false';
  } catch {
    return true;
  }
}

export async function setNativeAdRuleEnabled(
  rawUserId: string,
  enabled: boolean
): Promise<boolean> {
  const cleanUserId = normalizeUserId(rawUserId);
  const key = nativeAdSettingKey(cleanUserId);
  const val = enabled ? '1' : '0';
  const nowIso = new Date().toISOString();
  const activeUrl = getActiveHostUrl();
  const hosts = getAllClusterHosts();
  const sql = `INSERT INTO app_settings (setting_key, setting_value, updated_at)
               VALUES ($1, $2, $3)
               ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value, updated_at = EXCLUDED.updated_at`;
  await pgQueryOnHost(activeUrl, sql, [key, val, nowIso], { timeoutMs: 8000, retries: 1 });
  const peers = hosts.filter((h) => h.url !== activeUrl);
  await Promise.all(
    peers.map((p) => pgQueryOnHost(p.url, sql, [key, val, nowIso], { timeoutMs: 6000, retries: 0 }).catch(() => null))
  );
  return enabled;
}

export async function listUserInfopovods(
  rawUserId: string,
  options?: { autoSeed?: boolean }
): Promise<InfopovodItem[]> {
  await ensureInfopovodsTable();
  const userId = normalizeUserId(rawUserId);
  const activeUrl = getActiveHostUrl();

  const readRows = async () => {
    const res = await pgQueryOnHost(
      activeUrl,
      `SELECT id, user_id, title, description, start_date, end_date, recurrence, recurrence_days, enabled, is_default, sort_order, updated_at
       FROM ${USER_INFOPOVODS_TABLE}
       WHERE user_id = $1
       ORDER BY sort_order ASC, start_date ASC, title ASC`,
      [userId],
      { timeoutMs: 10000, retries: 1 }
    );
    return (res.rows || []).map(mapRow);
  };

  let items = await readRows();
  if (options?.autoSeed !== false) {
    const defaults = buildSeededRussianHolidaysForUser(userId);
    const existingIds = new Set(items.map((x) => x.id));
    const missing = defaults.filter((d) => !existingIds.has(d.id));
    if (missing.length > 0 && items.length === 0) {
      items = await seedDefaultInfopovodsForUser(userId);
    } else if (missing.some((m) => m.id.includes('_recurring_')) && items.length > 0) {
      // One-time auto-add of the new example recurring items (Friday, Monday, Weekend, Month start/end)
      for (const item of missing.filter((m) => m.id.includes('_recurring_'))) {
        await execDualWrite(
          `INSERT INTO ${USER_INFOPOVODS_TABLE}
             (id, user_id, title, description, start_date, end_date, recurrence, recurrence_days, enabled, is_default, sort_order, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
           ON CONFLICT (id) DO NOTHING`,
          [
            item.id, item.userId, item.title, item.description, item.startDate, item.endDate,
            item.recurrence, item.recurrenceDays, item.enabled ? 1 : 0, item.isDefault ? 1 : 0,
            item.sortOrder, item.updatedAt
          ]
        );
      }
      items = await readRows();
    }
  }
  return items;
}

export async function seedDefaultInfopovodsForUser(rawUserId: string): Promise<InfopovodItem[]> {
  await ensureInfopovodsTable();
  const userId = normalizeUserId(rawUserId);
  const defaults = buildSeededRussianHolidaysForUser(userId);

  for (const item of defaults) {
    await execDualWrite(
      `INSERT INTO ${USER_INFOPOVODS_TABLE}
         (id, user_id, title, description, start_date, end_date, recurrence, recurrence_days, enabled, is_default, sort_order, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       ON CONFLICT (id) DO NOTHING`,
      [
        item.id, item.userId, item.title, item.description, item.startDate, item.endDate,
        item.recurrence, item.recurrenceDays, item.enabled ? 1 : 0, item.isDefault ? 1 : 0,
        item.sortOrder, item.updatedAt
      ]
    );
  }

  return listUserInfopovods(userId, { autoSeed: false });
}

export async function createUserInfopovod(input: {
  userId: string;
  title: string;
  description?: string;
  startDate?: string;
  endDate?: string;
  recurrence?: InfopovodRecurrence;
  recurrenceDays?: string;
  enabled?: boolean;
}): Promise<InfopovodItem> {
  const userId = normalizeUserId(input.userId);
  const title = String(input.title || '').trim();
  const description = String(input.description || '').trim();
  const recurrence = normalizeRecurrence(input.recurrence);

  if (!title) throw new Error('Укажите название инфоповода');
  const normDates = normalizeDatesForRecurrence(recurrence, input.startDate, input.endDate, input.recurrenceDays);

  const nowIso = new Date().toISOString();
  const id = `infopovod_${crypto.randomBytes(8).toString('hex')}`;
  const sortOrder = 100 + Math.floor(Date.now() / 1000) % 100000;
  const enabled = Boolean(input.enabled);

  await execDualWrite(
    `INSERT INTO ${USER_INFOPOVODS_TABLE}
       (id, user_id, title, description, start_date, end_date, recurrence, recurrence_days, enabled, is_default, sort_order, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 0, $10, $11)`,
    [
      id, userId, title, description, normDates.startDate, normDates.endDate,
      recurrence, normDates.recurrenceDays, enabled ? 1 : 0, sortOrder, nowIso
    ]
  );

  return {
    id, userId, title, description,
    startDate: normDates.startDate,
    endDate: normDates.endDate,
    recurrence,
    recurrenceDays: normDates.recurrenceDays,
    enabled, isDefault: false, sortOrder, updatedAt: nowIso
  };
}

export async function updateUserInfopovod(
  id: string,
  userId: string,
  patch: Partial<{
    title: string;
    description: string;
    startDate: string;
    endDate: string;
    recurrence: InfopovodRecurrence;
    recurrenceDays: string;
    enabled: boolean;
  }>
): Promise<InfopovodItem> {
  await ensureInfopovodsTable();
  const cleanId = String(id || '').trim();
  const cleanUserId = normalizeUserId(userId);
  const activeUrl = getActiveHostUrl();

  const existingRes = await pgQueryOnHost(
    activeUrl,
    `SELECT id, user_id, title, description, start_date, end_date, recurrence, recurrence_days, enabled, is_default, sort_order, updated_at
     FROM ${USER_INFOPOVODS_TABLE}
     WHERE id = $1 AND user_id = $2
     LIMIT 1`,
    [cleanId, cleanUserId],
    { timeoutMs: 8000, retries: 1 }
  );
  const row = existingRes.rows?.[0];
  if (!row) throw new Error('Инфоповод не найден');
  const current = mapRow(row);

  const nextTitle = patch.title !== undefined ? String(patch.title || '').trim() : current.title;
  const nextDesc = patch.description !== undefined ? String(patch.description || '').trim() : current.description;
  const nextRecurrence = patch.recurrence !== undefined ? normalizeRecurrence(patch.recurrence) : current.recurrence;
  const nextEnabled = patch.enabled !== undefined ? Boolean(patch.enabled) : current.enabled;
  if (!nextTitle) throw new Error('Название инфоповода не может быть пустым');

  const normDates = normalizeDatesForRecurrence(
    nextRecurrence,
    patch.startDate !== undefined ? patch.startDate : current.startDate,
    patch.endDate !== undefined ? patch.endDate : current.endDate,
    patch.recurrenceDays !== undefined ? patch.recurrenceDays : current.recurrenceDays
  );

  const nowIso = new Date().toISOString();
  await execDualWrite(
    `UPDATE ${USER_INFOPOVODS_TABLE}
     SET title = $1, description = $2, start_date = $3, end_date = $4, recurrence = $5, recurrence_days = $6, enabled = $7, updated_at = $8
     WHERE id = $9 AND user_id = $10`,
    [
      nextTitle, nextDesc, normDates.startDate, normDates.endDate,
      nextRecurrence, normDates.recurrenceDays, nextEnabled ? 1 : 0, nowIso, cleanId, cleanUserId
    ]
  );

  return {
    ...current,
    title: nextTitle,
    description: nextDesc,
    startDate: normDates.startDate,
    endDate: normDates.endDate,
    recurrence: nextRecurrence,
    recurrenceDays: normDates.recurrenceDays,
    enabled: nextEnabled,
    updatedAt: nowIso
  };
}

export async function deleteUserInfopovod(id: string, userId: string): Promise<boolean> {
  await ensureInfopovodsTable();
  const cleanId = String(id || '').trim();
  const cleanUserId = normalizeUserId(userId);
  await execDualWrite(
    `DELETE FROM ${USER_INFOPOVODS_TABLE} WHERE id = $1 AND user_id = $2`,
    [cleanId, cleanUserId]
  );
  return true;
}

/**
 * Fetches currently active infopovods for a user directly from PostgreSQL (source of truth).
 * Matches yearly (no year!), weekly, monthly, daily, and once events accurately.
 */
export async function getActiveInfopovodsForUser(
  userId?: string | null,
  dateIso: string = getTodayDateIsoMsk()
): Promise<InfopovodItem[]> {
  const clean = String(userId || '').trim();
  if (!clean) return [];
  try {
    await ensureInfopovodsTable();
    const res = await pgQueryOnHost(
      getActiveHostUrl(),
      `SELECT id, user_id, title, description, start_date, end_date, recurrence, recurrence_days, enabled, is_default, sort_order, updated_at
       FROM ${USER_INFOPOVODS_TABLE}
       WHERE user_id = $1 AND enabled = 1
       ORDER BY sort_order ASC, title ASC`,
      [clean],
      { timeoutMs: 6000, retries: 0 }
    );
    return getActiveInfopovods((res.rows || []).map(mapRow), dateIso);
  } catch (err: any) {
    console.warn('[Infopovods] Active lookup warning:', err?.message || err);
    return [];
  }
}

export async function getActiveInfopovodPromptSuffix(
  userId: string | undefined | null,
  target: 'text' | 'image'
): Promise<string> {
  const active = await getActiveInfopovodsForUser(userId);
  return buildInfopovodPromptSuffix(active, target);
}

/**
 * Single authoritative lookup providing BOTH `{{infopovod_block}}` AND `{{native_ad_rule}}`
 * directly from PostgreSQL for any text or image prompt render.
 */
export async function getPromptInfopovodVars(
  userId: string | undefined | null,
  target: 'text' | 'image',
  dateIso: string = getTodayDateIsoMsk()
): Promise<{
  infopovod_block: string;
  native_ad_rule: string;
  nativeAdEnabled: boolean;
  activeInfopovods: InfopovodItem[];
}> {
  const [activeInfopovods, nativeAdEnabled] = await Promise.all([
    getActiveInfopovodsForUser(userId, dateIso),
    target === 'text' ? getNativeAdRuleEnabled(userId) : Promise.resolve(false)
  ]);
  return {
    infopovod_block: buildInfopovodPromptSuffix(activeInfopovods, target).trim(),
    native_ad_rule: target === 'text' ? buildNativeAdRuleSuffix(nativeAdEnabled) : '',
    nativeAdEnabled,
    activeInfopovods
  };
}
