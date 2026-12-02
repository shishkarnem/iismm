import crypto from 'crypto';
import { DB } from '../../db';
import { getPgDB, pgQuery, savePgDB } from '../../db/postgres';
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

export async function getMailingCampaignById(id: string): Promise<MailingCampaignRecord | null> {
  await ensureMailingTablesReady();
  try {
    const res = await pgQuery<any>(`SELECT * FROM admin_mailings WHERE id = $1 LIMIT 1`, [id], { safeMode: true, retries: 1 });
    if (res.rows?.[0]) return mapCampaignRow(res.rows[0]);
  } catch {}
  const db = await getPgDB();
  const stmt = db.prepare(`SELECT * FROM admin_mailings WHERE id = ? LIMIT 1`);
  stmt.bind([id]);
  let row: any = null;
  if (stmt.step()) row = stmt.getAsObject();
  stmt.free();
  return row ? mapCampaignRow(row) : null;
}

export async function listMailingCampaigns(limit = 40): Promise<MailingCampaignRecord[]> {
  await ensureMailingTablesReady();
  try {
    const res = await pgQuery<any>(
      `SELECT * FROM admin_mailings ORDER BY created_at DESC LIMIT $1`,
      [limit],
      { safeMode: true, retries: 1 }
    );
    return (res.rows || []).map(mapCampaignRow);
  } catch {
    const db = await getPgDB();
    const res = db.exec(`SELECT * FROM admin_mailings ORDER BY created_at DESC LIMIT ?`, [limit]);
    if (!res[0]) return [];
    const cols = res[0].columns;
    return res[0].values.map((vals) => {
      const obj: Record<string, any> = {};
      cols.forEach((c, idx) => { obj[c] = vals[idx]; });
      return mapCampaignRow(obj);
    });
  }
}

export async function getMailingRecipients(
  mailingId: string,
  statusFilter?: string,
  limit = 1000
): Promise<MailingRecipientRecord[]> {
  await ensureMailingTablesReady();
  try {
    const sql = statusFilter
      ? `SELECT * FROM admin_mailing_recipients WHERE mailing_id = $1 AND status = $2 ORDER BY id ASC LIMIT $3`
      : `SELECT * FROM admin_mailing_recipients WHERE mailing_id = $1 ORDER BY id ASC LIMIT $2`;
    const params = statusFilter ? [mailingId, statusFilter, limit] : [mailingId, limit];
    const res = await pgQuery<any>(sql, params, { safeMode: true, retries: 1 });
    return (res.rows || []).map(mapRecipientRow);
  } catch {
    const db = await getPgDB();
    const sql = statusFilter
      ? `SELECT * FROM admin_mailing_recipients WHERE mailing_id = ? AND status = ? ORDER BY id ASC LIMIT ?`
      : `SELECT * FROM admin_mailing_recipients WHERE mailing_id = ? ORDER BY id ASC LIMIT ?`;
    const params = statusFilter ? [mailingId, statusFilter, limit] : [mailingId, limit];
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
  const recipients = await getMailingRecipients(mailingId, undefined, 5000);
  let sentCount = 0;
  let failedCount = 0;
  let blockedCount = 0;
  let deletedCount = 0;
  let pendingCount = 0;

  for (const r of recipients) {
    if (r.status === 'sent') sentCount++;
    else if (r.status === 'blocked') blockedCount++;
    else if (r.status === 'deleted') deletedCount++;
    else if (r.status === 'failed') failedCount++;
    else pendingCount++;
  }

  const nowIso = new Date().toISOString();
  const nextStatus: MailingCampaignRecord['status'] =
    options?.forceStatus || (pendingCount === 0 ? 'completed' : 'running');
  const finishedAt = pendingCount === 0 || nextStatus === 'stopped' ? nowIso : '';

  const current = await getMailingCampaignById(mailingId);
  const nextBatchSize = options?.batchSize || current?.batchSize || 5;
  const nextDelayMs = options?.delayMs || current?.delayMs || 1000;

  await pgQuery(
    `UPDATE admin_mailings
     SET status = $1, batch_size = $2, delay_ms = $3,
         sent_count = $4, failed_count = $5, blocked_count = $6, deleted_count = $7,
         updated_at = $8, finished_at = CASE WHEN $9 != '' THEN $9 ELSE finished_at END
     WHERE id = $10`,
    [nextStatus, nextBatchSize, nextDelayMs, sentCount, failedCount, blockedCount, deletedCount, nowIso, finishedAt, mailingId],
    { safeMode: false, retries: 2 }
  );

  const db = await getPgDB();
  db.run(
    `UPDATE admin_mailings
     SET status = ?, batch_size = ?, delay_ms = ?, sent_count = ?, failed_count = ?, blocked_count = ?, deleted_count = ?, updated_at = ?, finished_at = CASE WHEN ? != '' THEN ? ELSE finished_at END
     WHERE id = ?`,
    [nextStatus, nextBatchSize, nextDelayMs, sentCount, failedCount, blockedCount, deletedCount, nowIso, finishedAt, finishedAt, mailingId]
  );
  savePgDB();

  return getMailingCampaignById(mailingId);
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

