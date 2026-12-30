import crypto from 'crypto';
import { DB } from '../../db';
import { getPgDB, pgQuery, savePgDB } from '../../db/postgres';
import { pgQueryOnHost } from '../../pg/client/pgHttpClient';
import { MIRROR_PROTALK_DB_URL, PRIMARY_PROTALK_DB_URL, PROTALK_DB_CONFIG } from '../../pg/client/protalkConfig';
import type { MailingChannelType } from './mailingAdaptiveLoad';

export interface EligibleRecipientRow {
  userId: string;
  telegramId: number;
  email: string;
  firstName: string;
  lastName: string;
  username: string;
  photoUrl: string;
  status: string;
  tariff: string;
  displayName: string;
}

export type MailingSourceType = 'internal' | 'cold_tg' | 'cold_email';

export interface MailingCampaignRecord {
  id: string;
  channel: MailingChannelType;
  sourceType: MailingSourceType;
  externalBotId: string;
  coldListId: string;
  title: string;
  subject: string;
  content: string;
  attachmentsJson: string;
  inlineButtonsJson: string;
  batchSize: number;
  delayMs: number;
  status: 'pending' | 'running' | 'paused' | 'completed' | 'stopped' | 'failed';
  totalRecipients: number;
  sentCount: number;
  failedCount: number;
  blockedCount: number;
  deletedCount: number;
  pendingCount?: number;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  finishedAt: string;
}

export interface MailingRecipientRecord {
  id: string;
  mailingId: string;
  userId: string;
  telegramId: number;
  email: string;
  displayName: string;
  status: 'pending' | 'sent' | 'failed' | 'blocked' | 'deleted';
  errorText: string;
  messageId: string;
  sentAt: string;
  updatedAt: string;
}

let tablesEnsured = false;

export async function ensureMailingTablesReady(): Promise<void> {
  if (tablesEnsured) return;
  const ddl1 = `CREATE TABLE IF NOT EXISTS admin_mailings (
    id TEXT PRIMARY KEY,
    channel TEXT NOT NULL,
    source_type TEXT DEFAULT 'internal',
    external_bot_id TEXT DEFAULT '',
    cold_list_id TEXT DEFAULT '',
    title TEXT NOT NULL DEFAULT '',
    subject TEXT DEFAULT '',
    content TEXT NOT NULL DEFAULT '',
    attachments_json TEXT DEFAULT '{}',
    inline_buttons_json TEXT DEFAULT '[]',
    batch_size INT4 DEFAULT 5,
    delay_ms INT4 DEFAULT 1000,
    status TEXT NOT NULL DEFAULT 'pending',
    total_recipients INT4 DEFAULT 0,
    sent_count INT4 DEFAULT 0,
    failed_count INT4 DEFAULT 0,
    blocked_count INT4 DEFAULT 0,
    deleted_count INT4 DEFAULT 0,
    created_by TEXT DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    finished_at TEXT DEFAULT ''
  );`;
  const ddl2 = `CREATE TABLE IF NOT EXISTS admin_mailing_recipients (
    id TEXT PRIMARY KEY,
    mailing_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    telegram_id INT8 DEFAULT 0,
    email TEXT DEFAULT '',
    display_name TEXT DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending',
    error_text TEXT DEFAULT '',
    message_id TEXT DEFAULT '',
    sent_at TEXT DEFAULT '',
    updated_at TEXT NOT NULL
  );`;

  try {
    const db = await getPgDB();
    db.mem.public.none(ddl1);
    db.mem.public.none(ddl2);
    db.mem.public.none(`ALTER TABLE admin_mailings ADD COLUMN IF NOT EXISTS source_type TEXT DEFAULT 'internal';`);
    db.mem.public.none(`ALTER TABLE admin_mailings ADD COLUMN IF NOT EXISTS external_bot_id TEXT DEFAULT '';`);
    db.mem.public.none(`ALTER TABLE admin_mailings ADD COLUMN IF NOT EXISTS cold_list_id TEXT DEFAULT '';`);
  } catch {}

  try {
    await pgQuery(ddl1, [], { safeMode: false, retries: 1 });
    await pgQuery(ddl2, [], { safeMode: false, retries: 1 });
    await pgQuery(`ALTER TABLE admin_mailings ADD COLUMN IF NOT EXISTS source_type TEXT DEFAULT 'internal';`, [], { safeMode: false, retries: 1 }).catch(() => null);
    await pgQuery(`ALTER TABLE admin_mailings ADD COLUMN IF NOT EXISTS external_bot_id TEXT DEFAULT '';`, [], { safeMode: false, retries: 1 }).catch(() => null);
    await pgQuery(`ALTER TABLE admin_mailings ADD COLUMN IF NOT EXISTS cold_list_id TEXT DEFAULT '';`, [], { safeMode: false, retries: 1 }).catch(() => null);
    await pgQuery(`CREATE INDEX IF NOT EXISTS idx_admin_mailings_created ON admin_mailings(created_at DESC);`, [], { safeMode: false, retries: 1 }).catch(() => null);
    await pgQuery(`CREATE INDEX IF NOT EXISTS idx_amr_mailing_status ON admin_mailing_recipients(mailing_id, status);`, [], { safeMode: false, retries: 1 }).catch(() => null);
    tablesEnsured = true;
  } catch {}
}

function mapCampaignRow(r: any): MailingCampaignRecord {
  const rawSource = String(r.source_type || 'internal');
  const sourceType: MailingSourceType =
    rawSource === 'cold_tg' ? 'cold_tg' : rawSource === 'cold_email' ? 'cold_email' : 'internal';
  return {
    id: String(r.id || ''),
    channel: (r.channel === 'email_html' ? 'email_html' : 'telegram_rich') as MailingChannelType,
    sourceType,
    externalBotId: String(r.external_bot_id || ''),
    coldListId: String(r.cold_list_id || ''),
    title: String(r.title || ''),
    subject: String(r.subject || ''),
    content: String(r.content || ''),
    attachmentsJson: String(r.attachments_json || '{}'),
    inlineButtonsJson: String(r.inline_buttons_json || '[]'),
    batchSize: Number(r.batch_size || 5),
    delayMs: Number(r.delay_ms || 1000),
    status: (r.status || 'pending') as MailingCampaignRecord['status'],
    totalRecipients: Number(r.total_recipients || 0),
    sentCount: Number(r.sent_count || 0),
    failedCount: Number(r.failed_count || 0),
    blockedCount: Number(r.blocked_count || 0),
    deletedCount: Number(r.deleted_count || 0),
    createdBy: String(r.created_by || ''),
    createdAt: String(r.created_at || ''),
    updatedAt: String(r.updated_at || ''),
    finishedAt: String(r.finished_at || '')
  };
}

function mapRecipientRow(r: any): MailingRecipientRecord {
  return {
    id: String(r.id || ''),
    mailingId: String(r.mailing_id || ''),
    userId: String(r.user_id || ''),
    telegramId: Number(r.telegram_id || 0),
    email: String(r.email || ''),
    displayName: String(r.display_name || ''),
    status: (r.status || 'pending') as MailingRecipientRecord['status'],
    errorText: String(r.error_text || ''),
    messageId: String(r.message_id || ''),
    sentAt: String(r.sent_at || ''),
    updatedAt: String(r.updated_at || '')
  };
}

function buildDisplayName(row: any): string {
  const full = [row.first_name, row.last_name].filter(Boolean).join(' ').trim();
  if (full) return full;
  if (row.username) return String(row.username);
  if (row.email) return String(row.email);
  return `Пользователь ${row.id}`;
}

export async function fetchEligibleRecipients(channel: MailingChannelType): Promise<EligibleRecipientRow[]> {
  await getPgDB();
  let rows: any[] = [];
  try {
    const cloud = await pgQuery<any>(
      `SELECT id, telegram_id, email, first_name, last_name, username, photo_url, status, tariff, email_marketing_consent
       FROM users ORDER BY created_at DESC NULLS LAST`,
      [],
      { safeMode: true, retries: 1 }
    );
    rows = cloud.rows || [];
  } catch {
    const db = await getPgDB();
    const res = db.exec(`SELECT id, telegram_id, email, first_name, last_name, username, photo_url, status, tariff, email_marketing_consent FROM users`);
    if (res[0]) {
      const cols = res[0].columns;
      rows = res[0].values.map((vals) => {
        const obj: Record<string, any> = {};
        cols.forEach((c, idx) => { obj[c] = vals[idx]; });
        return obj;
      });
    }
  }

  const result: EligibleRecipientRow[] = [];
  for (const r of rows) {
    const tgId = Number(r.telegram_id || 0);
    const email = String(r.email || '').trim();
    const status = String(r.status || 'Активный').trim();
    const hasEmailConsent =
      r.email_marketing_consent === null ||
      r.email_marketing_consent === undefined ||
      Number(r.email_marketing_consent) !== 0;

    if (channel === 'telegram_rich') {
      // Telegram mailing targets ONLY users with status === 'Активный' and valid telegram_id
      if (status !== 'Активный' || !tgId || tgId <= 0) continue;
    } else {
      // Email mailing targets users with valid email who have not opted out of email marketing
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) continue;
      if (!hasEmailConsent) continue;
    }

    result.push({
      userId: String(r.id),
      telegramId: tgId,
      email,
      firstName: String(r.first_name || ''),
      lastName: String(r.last_name || ''),
      username: String(r.username || ''),
      photoUrl: String(r.photo_url || ''),
      status,
      tariff: String(r.tariff || 'Старт'),
      displayName: buildDisplayName(r)
    });
  }
  return result;
}

export async function createMailingCampaign(params: {
  channel: MailingChannelType;
  sourceType?: MailingSourceType;
  externalBotId?: string;
  coldListId?: string;
  title: string;
  subject?: string;
  content: string;
  attachmentsJson?: string;
  inlineButtonsJson?: string;
  batchSize: number;
  delayMs: number;
  createdBy: string;
  recipients: Array<{
    userId: string;
    telegramId: number;
    email: string;
    displayName: string;
  }>;
}): Promise<{ campaign: MailingCampaignRecord; recipients: MailingRecipientRecord[] }> {
  await ensureMailingTablesReady();
  const nowIso = new Date().toISOString();
  const mailingId = `mail_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  const campaign: MailingCampaignRecord = {
    id: mailingId,
    channel: params.channel,
    sourceType: params.sourceType || 'internal',
    externalBotId: params.externalBotId || '',
    coldListId: params.coldListId || '',
    title: params.title.trim() || (params.channel === 'email_html' ? (params.subject || 'Email рассылка') : 'Telegram рассылка'),
    subject: String(params.subject || ''),
    content: params.content,
    attachmentsJson: params.attachmentsJson || '{}',
    inlineButtonsJson: params.inlineButtonsJson || '[]',
    batchSize: params.batchSize,
    delayMs: params.delayMs,
    status: 'running',
    totalRecipients: params.recipients.length,
    sentCount: 0,
    failedCount: 0,
    blockedCount: 0,
    deletedCount: 0,
    createdBy: params.createdBy,
    createdAt: nowIso,
    updatedAt: nowIso,
    finishedAt: ''
  };

  await pgQuery(
    `INSERT INTO admin_mailings (
      id, channel, source_type, external_bot_id, cold_list_id, title, subject, content, attachments_json, inline_buttons_json,
      batch_size, delay_ms, status, total_recipients, sent_count, failed_count,
      blocked_count, deleted_count, created_by, created_at, updated_at, finished_at
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,0,0,0,0,$15,$16,$17,'')`,
    [
      campaign.id, campaign.channel, campaign.sourceType, campaign.externalBotId, campaign.coldListId,
      campaign.title, campaign.subject, campaign.content,
      campaign.attachmentsJson, campaign.inlineButtonsJson, campaign.batchSize, campaign.delayMs,
      campaign.status, campaign.totalRecipients, campaign.createdBy, campaign.createdAt, campaign.updatedAt
    ],
    { safeMode: false, retries: 2 }
  );

  const db = await getPgDB();
  db.run(
    `INSERT INTO admin_mailings (
      id, channel, source_type, external_bot_id, cold_list_id, title, subject, content, attachments_json, inline_buttons_json,
      batch_size, delay_ms, status, total_recipients, sent_count, failed_count,
      blocked_count, deleted_count, created_by, created_at, updated_at, finished_at
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,0,0,0,?,?,?,'')`,
    [
      campaign.id, campaign.channel, campaign.sourceType, campaign.externalBotId, campaign.coldListId,
      campaign.title, campaign.subject, campaign.content,
      campaign.attachmentsJson, campaign.inlineButtonsJson, campaign.batchSize, campaign.delayMs,
      campaign.status, campaign.totalRecipients, campaign.createdBy, campaign.createdAt, campaign.updatedAt
    ]
  );

  const recipientRecords: MailingRecipientRecord[] = params.recipients.map((r, idx) => ({
    id: `mrec_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
    mailingId,
    userId: r.userId,
    telegramId: Number(r.telegramId || 0),
    email: String(r.email || ''),
    displayName: r.displayName || r.email || String(r.telegramId || r.userId),
    status: 'pending',
    errorText: '',
    messageId: '',
    sentAt: '',
    updatedAt: nowIso
  }));

  const chunkSize = 80;
  for (let i = 0; i < recipientRecords.length; i += chunkSize) {
    const slice = recipientRecords.slice(i, i + chunkSize);
    const placeholders: string[] = [];
    const values: any[] = [];
    slice.forEach((rec, j) => {
      const base = j * 10;
      placeholders.push(`($${base + 1},$${base + 2},$${base + 3},$${base + 4},$${base + 5},$${base + 6},$${base + 7},$${base + 8},$${base + 9},$${base + 10},$${base + 10})`);
      values.push(rec.id, rec.mailingId, rec.userId, rec.telegramId, rec.email, rec.displayName, rec.status, rec.errorText, rec.messageId, rec.updatedAt);
    });
    // Wait: placeholders above had $base+1..$base+10 for 11 columns? Let's write explicit 11 params cleanly!
    const exactPlaceholders: string[] = [];
    const exactValues: any[] = [];
    slice.forEach((rec, j) => {
      const b = j * 11;
      exactPlaceholders.push(`($${b + 1},$${b + 2},$${b + 3},$${b + 4},$${b + 5},$${b + 6},$${b + 7},$${b + 8},$${b + 9},$${b + 10},$${b + 11})`);
      exactValues.push(rec.id, rec.mailingId, rec.userId, rec.telegramId, rec.email, rec.displayName, rec.status, rec.errorText, rec.messageId, rec.sentAt, rec.updatedAt);
    });
    void placeholders;
    void values;
    await pgQuery(
      `INSERT INTO admin_mailing_recipients (
        id, mailing_id, user_id, telegram_id, email, display_name, status, error_text, message_id, sent_at, updated_at
      ) VALUES ${exactPlaceholders.join(', ')}`,
      exactValues,
      { safeMode: false, retries: 2 }
    );
    for (const rec of slice) {
      db.run(
        `INSERT INTO admin_mailing_recipients (
          id, mailing_id, user_id, telegram_id, email, display_name, status, error_text, message_id, sent_at, updated_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
        [rec.id, rec.mailingId, rec.userId, rec.telegramId, rec.email, rec.displayName, rec.status, rec.errorText, rec.messageId, rec.sentAt, rec.updatedAt]
      );
    }
  }

  savePgDB();
  return { campaign, recipients: recipientRecords };
}

export interface MailingStatusCounts {
  total: number;
  sentCount: number;
  failedCount: number;
  blockedCount: number;
  deletedCount: number;
  pendingCount: number;
}

function getClusterHosts(): { active: string; peer: string } {
  const active = PROTALK_DB_CONFIG.baseUrl || PRIMARY_PROTALK_DB_URL;
  const peer =
    active.replace(/\/+$/, '') === PRIMARY_PROTALK_DB_URL.replace(/\/+$/, '')
      ? MIRROR_PROTALK_DB_URL
      : PRIMARY_PROTALK_DB_URL;
  return { active, peer };
}

export async function getMailingStatusCounts(mailingId: string): Promise<MailingStatusCounts> {
  await ensureMailingTablesReady();
  const counts: MailingStatusCounts = {
    total: 0,
    sentCount: 0,
    failedCount: 0,
    blockedCount: 0,
    deletedCount: 0,
    pendingCount: 0
  };
  let rows: Array<{ status?: string; cnt?: number | string }> = [];
  try {
    const res = await pgQuery<{ status: string; cnt: number }>(
      `SELECT status, COUNT(*)::int AS cnt FROM admin_mailing_recipients WHERE mailing_id = $1 GROUP BY status`,
      [mailingId],
      { safeMode: true, retries: 1 }
    );
    rows = res.rows || [];
  } catch {
    const db = await getPgDB();
    const res = db.exec(
      `SELECT status, COUNT(*) AS cnt FROM admin_mailing_recipients WHERE mailing_id = ? GROUP BY status`,
      [mailingId]
    );
    if (res[0]) {
      rows = res[0].values.map((v) => ({ status: String(v[0] || ''), cnt: Number(v[1] || 0) }));
    }
  }
  for (const r of rows) {
    const cnt = Math.max(0, Number(r.cnt || 0));
    const st = String(r.status || 'pending');
    counts.total += cnt;
    if (st === 'sent') counts.sentCount += cnt;
    else if (st === 'failed') counts.failedCount += cnt;
    else if (st === 'blocked') counts.blockedCount += cnt;
    else if (st === 'deleted') counts.deletedCount += cnt;
    else counts.pendingCount += cnt;
  }
  return counts;
}

async function attachLiveCountsToCampaigns(campaigns: MailingCampaignRecord[]): Promise<MailingCampaignRecord[]> {
  if (campaigns.length === 0) return campaigns;
  const ids = campaigns.map((c) => c.id).filter(Boolean);
  if (ids.length === 0) return campaigns;

  const byId = new Map<string, MailingStatusCounts>();
  try {
    const placeholders = ids.map((_, idx) => `$${idx + 1}`).join(',');
    const res = await pgQuery<{ mailing_id: string; status: string; cnt: number }>(
      `SELECT mailing_id, status, COUNT(*)::int AS cnt
       FROM admin_mailing_recipients
       WHERE mailing_id IN (${placeholders})
       GROUP BY mailing_id, status`,
      ids,
      { safeMode: true, retries: 1 }
    );
    for (const r of res.rows || []) {
      const mid = String(r.mailing_id || '');
      if (!mid) continue;
      const entry = byId.get(mid) || {
        total: 0, sentCount: 0, failedCount: 0, blockedCount: 0, deletedCount: 0, pendingCount: 0
      };
      const cnt = Math.max(0, Number(r.cnt || 0));
      const st = String(r.status || 'pending');
      entry.total += cnt;
      if (st === 'sent') entry.sentCount += cnt;
      else if (st === 'failed') entry.failedCount += cnt;
      else if (st === 'blocked') entry.blockedCount += cnt;
      else if (st === 'deleted') entry.deletedCount += cnt;
      else entry.pendingCount += cnt;
      byId.set(mid, entry);
    }
  } catch {
    return campaigns;
  }

  return campaigns.map((c) => {
    const real = byId.get(c.id);
    if (!real || real.total === 0) {
      const processed = c.sentCount + c.failedCount + c.blockedCount + c.deletedCount;
      return { ...c, pendingCount: Math.max(0, c.totalRecipients - processed) };
    }
    const status =
      c.status === 'completed' && real.pendingCount > 0 ? 'stopped' : c.status;
    return {
      ...c,
      status,
      totalRecipients: real.total,
      sentCount: real.sentCount,
      failedCount: real.failedCount,
      blockedCount: real.blockedCount,
      deletedCount: real.deletedCount,
      pendingCount: real.pendingCount
    };
  });
}

export async function getMailingCampaignById(id: string): Promise<MailingCampaignRecord | null> {
  await ensureMailingTablesReady();
  let base: MailingCampaignRecord | null = null;
  try {
    const res = await pgQuery<any>(`SELECT * FROM admin_mailings WHERE id = $1 LIMIT 1`, [id], { safeMode: true, retries: 1 });
    if (res.rows?.[0]) base = mapCampaignRow(res.rows[0]);
  } catch {}
  if (!base) {
    const db = await getPgDB();
    const stmt = db.prepare(`SELECT * FROM admin_mailings WHERE id = ? LIMIT 1`);
    stmt.bind([id]);
    let row: any = null;
    if (stmt.step()) row = stmt.getAsObject();
    stmt.free();
    base = row ? mapCampaignRow(row) : null;
  }
  if (!base) return null;
  const [enriched] = await attachLiveCountsToCampaigns([base]);
  return enriched || base;
}

export async function listMailingCampaigns(limit = 40): Promise<MailingCampaignRecord[]> {
  await ensureMailingTablesReady();
  let list: MailingCampaignRecord[] = [];
  try {
    const res = await pgQuery<any>(
      `SELECT * FROM admin_mailings ORDER BY created_at DESC LIMIT $1`,
      [limit],
      { safeMode: true, retries: 1 }
    );
    list = (res.rows || []).map(mapCampaignRow);
  } catch {
    const db = await getPgDB();
    const res = db.exec(`SELECT * FROM admin_mailings ORDER BY created_at DESC LIMIT ?`, [limit]);
    if (!res[0]) return [];
    const cols = res[0].columns;
    list = res[0].values.map((vals) => {
      const obj: Record<string, any> = {};
      cols.forEach((c, idx) => { obj[c] = vals[idx]; });
      return mapCampaignRow(obj);
    });
  }
  return attachLiveCountsToCampaigns(list);
}

export async function getMailingRecipients(
  mailingId: string,
  statusFilter?: string,
  limit = 1000
): Promise<MailingRecipientRecord[]> {
  await ensureMailingTablesReady();
  const safeLimit = Math.max(1, Math.min(50000, Number(limit) || 1000));
  // Page in chunks of <= 100 because mirror db2.pro-talk.ru silently caps SELECT responses at 100 rows.
  const pageSize = Math.min(100, safeLimit);
  try {
    const collected: MailingRecipientRecord[] = [];
    const seenIds = new Set<string>();
    for (let offset = 0; offset < safeLimit; offset += pageSize) {
      const take = Math.min(pageSize, safeLimit - offset);
      const sql = statusFilter
        ? `SELECT * FROM admin_mailing_recipients WHERE mailing_id = $1 AND status = $2 ORDER BY id ASC LIMIT $3 OFFSET $4`
        : `SELECT * FROM admin_mailing_recipients WHERE mailing_id = $1 ORDER BY id ASC LIMIT $2 OFFSET $3`;
      const params = statusFilter ? [mailingId, statusFilter, take, offset] : [mailingId, take, offset];
      const res = await pgQuery<any>(sql, params, { safeMode: true, retries: 1 });
      const rows = (res.rows || []).map(mapRecipientRow);
      for (const row of rows) {
        if (!seenIds.has(row.id)) {
          seenIds.add(row.id);
          collected.push(row);
        }
      }
      if (rows.length < take) break;
    }
    return collected;
  } catch {
    const db = await getPgDB();
    const sql = statusFilter
      ? `SELECT * FROM admin_mailing_recipients WHERE mailing_id = ? AND status = ? ORDER BY id ASC LIMIT ?`
      : `SELECT * FROM admin_mailing_recipients WHERE mailing_id = ? ORDER BY id ASC LIMIT ?`;
    const params = statusFilter ? [mailingId, statusFilter, safeLimit] : [mailingId, safeLimit];
    const res = db.exec(sql, params);
    if (!res[0]) return [];
    const cols = res[0].columns;
    return res[0].values.map((vals) => {
      const obj: Record<string, any> = {};
      cols.forEach((c, idx) => { obj[c] = vals[idx]; });
      return mapRecipientRow(obj);
    });
  }
}

export async function recordRecipientDeliveryResult(params: {
  recipientId: string;
  status: 'sent' | 'failed' | 'blocked' | 'deleted';
  messageId?: string;
  errorText?: string;
}): Promise<void> {
  const nowIso = new Date().toISOString();
  const sentAt = params.status === 'sent' ? nowIso : '';
  await pgQuery(
    `UPDATE admin_mailing_recipients
     SET status = $1, error_text = $2, message_id = $3, sent_at = $4, updated_at = $5
     WHERE id = $6`,
    [params.status, params.errorText || '', params.messageId || '', sentAt, nowIso, params.recipientId],
    { safeMode: false, retries: 2 }
  );
  const db = await getPgDB();
  db.run(
    `UPDATE admin_mailing_recipients SET status = ?, error_text = ?, message_id = ?, sent_at = ?, updated_at = ? WHERE id = ?`,
    [params.status, params.errorText || '', params.messageId || '', sentAt, nowIso, params.recipientId]
  );
}

export async function recalculateAndSaveCampaignProgress(
  mailingId: string,
  options?: { batchSize?: number; delayMs?: number; forceStatus?: MailingCampaignRecord['status'] }
): Promise<MailingCampaignRecord | null> {
  const counts = await getMailingStatusCounts(mailingId);
  const { total, sentCount, failedCount, blockedCount, deletedCount, pendingCount } = counts;

  const nowIso = new Date().toISOString();
  let nextStatus: MailingCampaignRecord['status'];
  if (options?.forceStatus) {
    // Never falsely mark a campaign with pending recipients as 'completed'
    nextStatus = options.forceStatus === 'completed' && pendingCount > 0 ? 'running' : options.forceStatus;
  } else {
    nextStatus = pendingCount === 0 ? 'completed' : 'running';
  }
  const current = await getMailingCampaignById(mailingId);
  const finishedAt =
    pendingCount === 0 || nextStatus === 'stopped'
      ? nowIso
      : nextStatus === 'running'
      ? ''
      : current?.finishedAt || '';

  const nextBatchSize = options?.batchSize || current?.batchSize || 5;
  const nextDelayMs = options?.delayMs || current?.delayMs || 1000;
  const nextTotal = total > 0 ? total : current?.totalRecipients || 0;

  const { active, peer } = getClusterHosts();
  const updateSql = `UPDATE admin_mailings
     SET status = $1, batch_size = $2, delay_ms = $3, total_recipients = $4,
         sent_count = $5, failed_count = $6, blocked_count = $7, deleted_count = $8,
         updated_at = $9, finished_at = $10
     WHERE id = $11`;
  const updateArgs = [
    nextStatus, nextBatchSize, nextDelayMs, nextTotal,
    sentCount, failedCount, blockedCount, deletedCount, nowIso, finishedAt, mailingId
  ];
  await pgQueryOnHost(active, updateSql, updateArgs, { timeoutMs: 12000, retries: 2 }).catch(() => null);
  if (peer && peer !== active) {
    await pgQueryOnHost(peer, updateSql, updateArgs, { timeoutMs: 10000, retries: 1 }).catch(() => null);
  }

  const db = await getPgDB();
  db.run(
    `UPDATE admin_mailings
     SET status = ?, batch_size = ?, delay_ms = ?, total_recipients = ?, sent_count = ?, failed_count = ?, blocked_count = ?, deleted_count = ?, updated_at = ?, finished_at = ?
     WHERE id = ?`,
    [nextStatus, nextBatchSize, nextDelayMs, nextTotal, sentCount, failedCount, blockedCount, deletedCount, nowIso, finishedAt, mailingId]
  );
  savePgDB();

  return getMailingCampaignById(mailingId);
}

export async function resetFailedRecipientsForRetry(
  mailingId: string,
  options?: { batchSize?: number; delayMs?: number }
): Promise<{ resetCount: number; campaign: MailingCampaignRecord | null }> {
  await ensureMailingTablesReady();
  const current = await getMailingCampaignById(mailingId);
  if (!current) return { resetCount: 0, campaign: null };

  const failedRecipients = await getMailingRecipients(mailingId, 'failed', 5000);
  if (failedRecipients.length === 0) {
    return { resetCount: 0, campaign: current };
  }

  let nowIso = new Date().toISOString();
  if (nowIso === current.createdAt) {
    nowIso = new Date(Date.now() + 1).toISOString();
  }

  await pgQuery(
    `UPDATE admin_mailing_recipients
     SET status = 'pending', error_text = '', message_id = '', sent_at = '', updated_at = $1
     WHERE mailing_id = $2 AND status = 'failed'`,
    [nowIso, mailingId],
    { safeMode: false, retries: 2 }
  );

  const db = await getPgDB();
  db.run(
    `UPDATE admin_mailing_recipients
     SET status = 'pending', error_text = '', message_id = '', sent_at = '', updated_at = ?
     WHERE mailing_id = ? AND status = 'failed'`,
    [nowIso, mailingId]
  );

  const updated = await recalculateAndSaveCampaignProgress(mailingId, {
    batchSize: options?.batchSize,
    delayMs: options?.delayMs,
    forceStatus: 'running'
  });

  return { resetCount: failedRecipients.length, campaign: updated };
}

export async function getCampaignExistingRecipientKeys(mailingId: string): Promise<{
  userIds: Set<string>;
  telegramIds: Set<number>;
  emails: Set<string>;
  existingCount: number;
}> {
  await ensureMailingTablesReady();
  const userIds = new Set<string>();
  const telegramIds = new Set<number>();
  const emails = new Set<string>();
  let existingCount = 0;

  const absorbRow = (r: { user_id?: any; telegram_id?: any; email?: any }) => {
    existingCount++;
    const uid = String(r.user_id || '').trim();
    if (uid) userIds.add(uid);
    const tgId = Number(r.telegram_id || 0);
    if (Number.isFinite(tgId) && tgId > 0) telegramIds.add(tgId);
    const em = String(r.email || '').trim().toLowerCase();
    if (em) emails.add(em);
  };

  try {
    // Page by 100 because mirror db2.pro-talk.ru silently caps SELECT responses at 100 rows.
    const pageSize = 100;
    const maxRows = 50000;
    for (let offset = 0; offset < maxRows; offset += pageSize) {
      const res = await pgQuery<{ user_id: string; telegram_id: number; email: string }>(
        `SELECT user_id, telegram_id, email FROM admin_mailing_recipients WHERE mailing_id = $1 ORDER BY id ASC LIMIT $2 OFFSET $3`,
        [mailingId, pageSize, offset],
        { safeMode: true, retries: 1 }
      );
      const rows = res.rows || [];
      for (const r of rows) absorbRow(r);
      if (rows.length < pageSize) break;
    }
  } catch {
    const db = await getPgDB();
    const res = db.exec(
      `SELECT user_id, telegram_id, email FROM admin_mailing_recipients WHERE mailing_id = ? ORDER BY id ASC`,
      [mailingId]
    );
    if (res[0]) {
      for (const vals of res[0].values) {
        absorbRow({ user_id: vals[0], telegram_id: vals[1], email: vals[2] });
      }
    }
  }

  return { userIds, telegramIds, emails, existingCount };
}

export async function appendMissingRecipientsToCampaign(params: {
  mailingId: string;
  recipients: Array<{
    userId: string;
    telegramId: number;
    email: string;
    displayName: string;
  }>;
  nextStatus: MailingCampaignRecord['status'];
}): Promise<{
  addedCount: number;
  skippedCount: number;
  campaign: MailingCampaignRecord | null;
}> {
  await ensureMailingTablesReady();
  const existingKeys = await getCampaignExistingRecipientKeys(params.mailingId);
  const seenBatchUserIds = new Set<string>();
  const seenBatchTgIds = new Set<number>();
  const seenBatchEmails = new Set<string>();

  const nowIso = new Date().toISOString();
  const toInsert: MailingRecipientRecord[] = [];
  let skippedCount = 0;

  params.recipients.forEach((r, idx) => {
    const uid = String(r.userId || '').trim();
    const tgId = Number(r.telegramId || 0);
    const emailLower = String(r.email || '').trim().toLowerCase();

    const dupByUid = Boolean(uid && (existingKeys.userIds.has(uid) || seenBatchUserIds.has(uid)));
    const dupByTg = Boolean(tgId > 0 && (existingKeys.telegramIds.has(tgId) || seenBatchTgIds.has(tgId)));
    const dupByEmail = Boolean(emailLower && (existingKeys.emails.has(emailLower) || seenBatchEmails.has(emailLower)));

    if (dupByUid || dupByTg || dupByEmail) {
      skippedCount++;
      return;
    }
    if (uid) seenBatchUserIds.add(uid);
    if (tgId > 0) seenBatchTgIds.add(tgId);
    if (emailLower) seenBatchEmails.add(emailLower);

    toInsert.push({
      id: `mrec_${Date.now()}_add_${idx}_${Math.random().toString(36).slice(2, 6)}`,
      mailingId: params.mailingId,
      userId: uid,
      telegramId: tgId,
      email: String(r.email || '').trim(),
      displayName: r.displayName || r.email || String(tgId || uid),
      status: 'pending',
      errorText: '',
      messageId: '',
      sentAt: '',
      updatedAt: nowIso
    });
  });

  if (toInsert.length === 0) {
    return {
      addedCount: 0,
      skippedCount,
      campaign: await getMailingCampaignById(params.mailingId)
    };
  }

  const db = await getPgDB();
  const chunkSize = 80;
  for (let i = 0; i < toInsert.length; i += chunkSize) {
    const slice = toInsert.slice(i, i + chunkSize);
    const placeholders: string[] = [];
    const values: any[] = [];
    slice.forEach((rec, j) => {
      const b = j * 11;
      placeholders.push(
        `($${b + 1},$${b + 2},$${b + 3},$${b + 4},$${b + 5},$${b + 6},$${b + 7},$${b + 8},$${b + 9},$${b + 10},$${b + 11})`
      );
      values.push(
        rec.id, rec.mailingId, rec.userId, rec.telegramId, rec.email,
        rec.displayName, rec.status, rec.errorText, rec.messageId, rec.sentAt, rec.updatedAt
      );
    });
    await pgQuery(
      `INSERT INTO admin_mailing_recipients (
        id, mailing_id, user_id, telegram_id, email, display_name, status, error_text, message_id, sent_at, updated_at
      ) VALUES ${placeholders.join(', ')}`,
      values,
      { safeMode: false, retries: 2 }
    );
    for (const rec of slice) {
      db.run(
        `INSERT INTO admin_mailing_recipients (
          id, mailing_id, user_id, telegram_id, email, display_name, status, error_text, message_id, sent_at, updated_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
        [
          rec.id, rec.mailingId, rec.userId, rec.telegramId, rec.email,
          rec.displayName, rec.status, rec.errorText, rec.messageId, rec.sentAt, rec.updatedAt
        ]
      );
    }
  }

  savePgDB();
  const updated = await recalculateAndSaveCampaignProgress(params.mailingId, {
    forceStatus: params.nextStatus
  });

  return {
    addedCount: toInsert.length,
    skippedCount,
    campaign: updated
  };
}

export async function updateCampaignSpeed(
  mailingId: string,
  batchSize: number,
  delayMs: number
): Promise<MailingCampaignRecord | null> {
  await ensureMailingTablesReady();
  const nowIso = new Date().toISOString();
  await pgQuery(
    `UPDATE admin_mailings SET batch_size = $1, delay_ms = $2, updated_at = $3 WHERE id = $4`,
    [batchSize, delayMs, nowIso, mailingId],
    { safeMode: false, retries: 2 }
  );
  const db = await getPgDB();
  db.run(
    `UPDATE admin_mailings SET batch_size = ?, delay_ms = ?, updated_at = ? WHERE id = ?`,
    [batchSize, delayMs, nowIso, mailingId]
  );
  savePgDB();
  return getMailingCampaignById(mailingId);
}

export async function listRunningMailingCampaigns(): Promise<MailingCampaignRecord[]> {
  await ensureMailingTablesReady();
  try {
    const res = await pgQuery<any>(
      `SELECT * FROM admin_mailings WHERE status = 'running' ORDER BY created_at DESC LIMIT 20`,
      [],
      { safeMode: true, retries: 1 }
    );
    return (res.rows || []).map(mapCampaignRow);
  } catch {
    const db = await getPgDB();
    const res = db.exec(`SELECT * FROM admin_mailings WHERE status = 'running' ORDER BY created_at DESC LIMIT 20`);
    if (!res[0]) return [];
    const cols = res[0].columns;
    return res[0].values.map((vals) => {
      const obj: Record<string, any> = {};
      cols.forEach((c, idx) => { obj[c] = vals[idx]; });
      return mapCampaignRow(obj);
    });
  }
}

export async function markUserTelegramBotStatus(
  userId: string,
  telegramId: number,
  nextStatus: 'Блок' | 'Удален'
): Promise<void> {
  try {
    await pgQuery(
      `UPDATE users SET status = $1 WHERE id = $2 OR (telegram_id IS NOT NULL AND telegram_id = $3)`,
      [nextStatus, userId, telegramId],
      { safeMode: false, retries: 1 }
    ).catch(() => null);
    const db = await getPgDB();
    db.run(
      `UPDATE users SET status = ? WHERE id = ? OR telegram_id = ?`,
      [nextStatus, userId, telegramId]
    );
    DB.updateUser(userId, { status: nextStatus } as any);
  } catch {}
}

export function resolveMailingPublicSiteUrl(): string {
  const candidates = [
    process.env.PUBLIC_SITE_URL,
    process.env.PUBLIC_APP_URL,
    process.env.APP_URL,
    process.env.BASE_URL
  ];
  for (const raw of candidates) {
    const trimmed = String(raw || '').trim().replace(/\/+$/, '');
    if (
      trimmed &&
      /^https?:\/\//i.test(trimmed) &&
      !/^https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0)(?::\d+)?(?:\/|$)/i.test(trimmed)
    ) {
      return trimmed;
    }
  }
  return 'https://iismm.ru';
}

export async function getOrCreateUserEmailUnsubscribeToken(userId: string): Promise<string> {
  const cleanId = String(userId || '').trim();
  if (!cleanId) return '';

  try {
    const cloud = await pgQuery<{ email_unsubscribe_token?: string }>(
      `SELECT email_unsubscribe_token FROM users WHERE id = $1 LIMIT 1`,
      [cleanId],
      { safeMode: true, retries: 1 }
    );
    const tok = String(cloud.rows?.[0]?.email_unsubscribe_token || '').trim();
    if (tok.length >= 16) return tok;
  } catch {}

  const db = await getPgDB();
  try {
    const stmt = db.prepare(`SELECT email_unsubscribe_token FROM users WHERE id = ? LIMIT 1`);
    stmt.bind([cleanId]);
    let localTok = '';
    if (stmt.step()) localTok = String(stmt.getAsObject()?.email_unsubscribe_token || '').trim();
    stmt.free();
    if (localTok.length >= 16) return localTok;
  } catch {}

  const nextTok = crypto.randomBytes(18).toString('hex');
  await pgQuery(
    `UPDATE users SET email_unsubscribe_token = $1 WHERE id = $2`,
    [nextTok, cleanId],
    { safeMode: false, retries: 1 }
  ).catch(() => null);
  try {
    db.run(`UPDATE users SET email_unsubscribe_token = ? WHERE id = ?`, [nextTok, cleanId]);
    DB.updateUser(cleanId, { emailUnsubscribeToken: nextTok } as any);
    savePgDB();
  } catch {}
  return nextTok;
}

