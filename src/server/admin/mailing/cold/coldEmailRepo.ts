import crypto from 'crypto';
import { DB } from '../../../db';
import { getPgDB, pgQuery, savePgDB } from '../../../db/postgres';
import { ensureColdMailingTablesReady } from './coldTgBotsRepo';

export type ColdEmailContactStatus = 'active' | 'sent' | 'unsubscribed' | 'bounced' | 'invalid';

export interface ColdEmailListRecord {
  id: string;
  name: string;
  totalCount: number;
  activeCount: number;
  unsubscribedCount: number;
  bouncedCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ColdEmailContactRecord {
  id: string;
  listId: string;
  email: string;
  displayName: string;
  status: ColdEmailContactStatus;
  unsubscribeToken: string;
  lastError: string;
  lastSentAt: string;
  createdAt: string;
  updatedAt: string;
}

const EMAIL_RE = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i;

function mapContactRow(r: any): ColdEmailContactRecord {
  return {
    id: String(r.id || ''),
    listId: String(r.list_id || ''),
    email: String(r.email || '').toLowerCase(),
    displayName: String(r.display_name || ''),
    status: (r.status || 'active') as ColdEmailContactStatus,
    unsubscribeToken: String(r.unsubscribe_token || ''),
    lastError: String(r.last_error || ''),
    lastSentAt: String(r.last_sent_at || ''),
    createdAt: String(r.created_at || ''),
    updatedAt: String(r.updated_at || '')
  };
}

export async function listColdEmailContacts(
  listId: string,
  statusFilter?: string,
  limit = 5000
): Promise<ColdEmailContactRecord[]> {
  await ensureColdMailingTablesReady();
  try {
    const sql = statusFilter && statusFilter !== 'all'
      ? `SELECT * FROM admin_cold_email_contacts WHERE list_id = $1 AND status = $2 ORDER BY created_at DESC LIMIT $3`
      : `SELECT * FROM admin_cold_email_contacts WHERE list_id = $1 ORDER BY created_at DESC LIMIT $2`;
    const params = statusFilter && statusFilter !== 'all' ? [listId, statusFilter, limit] : [listId, limit];
    const res = await pgQuery<any>(sql, params, { safeMode: true, retries: 1 });
    return (res.rows || []).map(mapContactRow);
  } catch {
    const db = await getPgDB();
    const sql = statusFilter && statusFilter !== 'all'
      ? `SELECT * FROM admin_cold_email_contacts WHERE list_id = ? AND status = ? ORDER BY created_at DESC LIMIT ?`
      : `SELECT * FROM admin_cold_email_contacts WHERE list_id = ? ORDER BY created_at DESC LIMIT ?`;
    const params = statusFilter && statusFilter !== 'all' ? [listId, statusFilter, limit] : [listId, limit];
    const res = db.exec(sql, params);
    if (!res[0]) return [];
    const cols = res[0].columns;
    return res[0].values.map((vals) => {
      const obj: Record<string, any> = {};
      cols.forEach((c, idx) => { obj[c] = vals[idx]; });
      return mapContactRow(obj);
    });
  }
}

export async function listColdEmailLists(): Promise<ColdEmailListRecord[]> {
  await ensureColdMailingTablesReady();
  let listRows: any[] = [];
  let contactRows: any[] = [];

  try {
    const resL = await pgQuery<any>(`SELECT * FROM admin_cold_email_lists ORDER BY created_at DESC`, [], { safeMode: true, retries: 1 });
    const resC = await pgQuery<any>(`SELECT list_id, status FROM admin_cold_email_contacts`, [], { safeMode: true, retries: 1 });
    listRows = resL.rows || [];
    contactRows = resC.rows || [];
  } catch {
    const db = await getPgDB();
    const resL = db.exec(`SELECT * FROM admin_cold_email_lists ORDER BY created_at DESC`);
    if (resL[0]) {
      const cols = resL[0].columns;
      listRows = resL[0].values.map((vals) => {
        const o: Record<string, any> = {};
        cols.forEach((c, i) => { o[c] = vals[i]; });
        return o;
      });
    }
    const resC = db.exec(`SELECT list_id, status FROM admin_cold_email_contacts`);
    if (resC[0]) {
      const cols = resC[0].columns;
      contactRows = resC[0].values.map((vals) => {
        const o: Record<string, any> = {};
        cols.forEach((c, i) => { o[c] = vals[i]; });
        return o;
      });
    }
  }

  const aggMap = new Map<string, { total: number; active: number; unsub: number; bounced: number }>();
  for (const c of contactRows) {
    const lid = String(c.list_id || '');
    const st = String(c.status || 'active');
    const cur = aggMap.get(lid) || { total: 0, active: 0, unsub: 0, bounced: 0 };
    cur.total++;
    if (st === 'active' || st === 'sent') cur.active++;
    else if (st === 'unsubscribed') cur.unsub++;
    else if (st === 'bounced') cur.bounced++;
    aggMap.set(lid, cur);
  }

  return listRows.map((r) => {
    const id = String(r.id || '');
    const stats = aggMap.get(id) || { total: 0, active: 0, unsub: 0, bounced: 0 };
    return {
      id,
      name: String(r.name || ''),
      totalCount: stats.total,
      activeCount: stats.active,
      unsubscribedCount: stats.unsub,
      bouncedCount: stats.bounced,
      createdAt: String(r.created_at || ''),
      updatedAt: String(r.updated_at || '')
    };
  });
}

export async function createColdEmailList(name: string): Promise<ColdEmailListRecord> {
  await ensureColdMailingTablesReady();
  const nowIso = new Date().toISOString();
  const id = `clist_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const cleanName = name.trim() || `Холодная база ${new Date().toLocaleDateString('ru-RU')}`;

  await pgQuery(
    `INSERT INTO admin_cold_email_lists (id, name, total_count, created_at, updated_at) VALUES ($1,$2,0,$3,$4)`,
    [id, cleanName, nowIso, nowIso],
    { safeMode: false, retries: 2 }
  );
  const db = await getPgDB();
  db.run(
    `INSERT INTO admin_cold_email_lists (id, name, total_count, created_at, updated_at) VALUES (?,?,0,?,?)`,
    [id, cleanName, nowIso, nowIso]
  );
  savePgDB();

  return {
    id,
    name: cleanName,
    totalCount: 0,
    activeCount: 0,
    unsubscribedCount: 0,
    bouncedCount: 0,
    createdAt: nowIso,
    updatedAt: nowIso
  };
}

export async function deleteColdEmailList(listId: string): Promise<void> {
  await ensureColdMailingTablesReady();
  await pgQuery(`DELETE FROM admin_cold_email_contacts WHERE list_id = $1`, [listId], { safeMode: false, retries: 1 }).catch(() => null);
  await pgQuery(`DELETE FROM admin_cold_email_lists WHERE id = $1`, [listId], { safeMode: false, retries: 1 }).catch(() => null);
  const db = await getPgDB();
  db.run(`DELETE FROM admin_cold_email_contacts WHERE list_id = ?`, [listId]);
  db.run(`DELETE FROM admin_cold_email_lists WHERE id = ?`, [listId]);
  savePgDB();
}

async function fetchGlobalSuppressedEmails(): Promise<Map<string, ColdEmailContactStatus>> {
  const map = new Map<string, ColdEmailContactStatus>();
  try {
    const res = await pgQuery<{ email?: string; status?: string }>(
      `SELECT email, status FROM admin_cold_email_contacts WHERE status IN ('unsubscribed', 'bounced')`,
      [],
      { safeMode: true, retries: 1 }
    );
    for (const r of res.rows || []) {
      if (r.email) map.set(String(r.email).toLowerCase(), r.status as ColdEmailContactStatus);
    }
    return map;
  } catch {
    const db = await getPgDB();
    const res = db.exec(`SELECT email, status FROM admin_cold_email_contacts WHERE status IN ('unsubscribed', 'bounced')`);
    if (res[0]) {
      for (const row of res[0].values) {
        if (row[0]) map.set(String(row[0]).toLowerCase(), String(row[1]) as ColdEmailContactStatus);
      }
    }
    return map;
  }
}

export async function parseAndImportColdEmails(params: {
  listId: string;
  rawText: string;
}): Promise<{
  totalParsed: number;
  addedCount: number;
  skippedDuplicates: number;
  suppressedCount: number;
  invalidLines: number;
}> {
  await ensureColdMailingTablesReady();
  const lines = String(params.rawText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const existingInList = await listColdEmailContacts(params.listId, undefined, 25000);
  const existingSet = new Set(existingInList.map((c) => c.email.toLowerCase()));
  const globalSuppressed = await fetchGlobalSuppressedEmails();
  const seenInImport = new Set<string>();

  let totalParsed = 0;
  let skippedDuplicates = 0;
  let suppressedCount = 0;
  let invalidLines = 0;

  const toInsert: Array<{ email: string; displayName: string; status: ColdEmailContactStatus }> = [];

  for (const rawLine of lines) {
    // Support comma/semicolon lists of bare emails on one line
    const segments = rawLine.includes('@') && !rawLine.includes('<') && (rawLine.match(/@/g) || []).length > 1
      ? rawLine.split(/[,\s;]+/).map((s) => s.trim()).filter(Boolean)
      : [rawLine];

    for (const seg of segments) {
      const cleaned = seg.replace(/["']/g, '').trim();
      if (!cleaned) continue;

      let email = '';
      let displayName = '';

      const angleMatch = cleaned.match(/^(.*?)<([^<>\s]+@[^<>\s]+)>/);
      if (angleMatch) {
        displayName = angleMatch[1].trim();
        email = angleMatch[2].trim().toLowerCase();
      } else {
        const tokens = cleaned.split(/[;\t,|]+/).map((t) => t.trim()).filter(Boolean);
        const emailToken = tokens.find((t) => EMAIL_RE.test(t));
        if (emailToken) {
          email = emailToken.toLowerCase();
          displayName = tokens.filter((t) => t !== emailToken).join(' ').trim();
        } else {
          const inlineMatch = cleaned.match(/[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+/i);
          if (inlineMatch) {
            email = inlineMatch[0].toLowerCase();
            displayName = cleaned.replace(inlineMatch[0], '').replace(/[;\t,|]+/g, ' ').trim();
          }
        }
      }

      if (!email || !EMAIL_RE.test(email)) {
        if (!/^email|^почта|^e-mail/i.test(cleaned)) {
          invalidLines++;
        }
        continue;
      }

      totalParsed++;
      if (existingSet.has(email) || seenInImport.has(email)) {
        skippedDuplicates++;
        continue;
      }
      seenInImport.add(email);

      const suppressedStatus = globalSuppressed.get(email);
      if (suppressedStatus) {
        suppressedCount++;
      }

      toInsert.push({
        email,
        displayName: displayName.slice(0, 120) || email.split('@')[0],
        status: suppressedStatus || 'active'
      });
    }
  }

  const nowIso = new Date().toISOString();
  const db = await getPgDB();
  const chunkSize = 80;

  for (let i = 0; i < toInsert.length; i += chunkSize) {
    const slice = toInsert.slice(i, i + chunkSize);
    const placeholders: string[] = [];
    const values: any[] = [];

    slice.forEach((item, j) => {
      const b = j * 10;
      const rowId = `cmail_${Date.now()}_${i + j}_${Math.random().toString(36).slice(2, 6)}`;
      const token = crypto.randomBytes(18).toString('hex');
      placeholders.push(
        `($${b + 1},$${b + 2},$${b + 3},$${b + 4},$${b + 5},$${b + 6},$${b + 7},$${b + 8},$${b + 9},$${b + 10})`
      );
      values.push(
        rowId,
        params.listId,
        item.email,
        item.displayName,
        item.status,
        token,
        '',
        '',
        nowIso,
        nowIso
      );

      db.run(
        `INSERT OR IGNORE INTO admin_cold_email_contacts (
          id, list_id, email, display_name, status, unsubscribe_token,
          last_error, last_sent_at, created_at, updated_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?)`,
        [rowId, params.listId, item.email, item.displayName, item.status, token, '', '', nowIso, nowIso]
      );
    });

    await pgQuery(
      `INSERT INTO admin_cold_email_contacts (
        id, list_id, email, display_name, status, unsubscribe_token,
        last_error, last_sent_at, created_at, updated_at
      ) VALUES ${placeholders.join(', ')}
      ON CONFLICT (list_id, email) DO NOTHING`,
      values,
      { safeMode: false, retries: 2 }
    );
  }

  const newTotal = existingInList.length + toInsert.length;
  await pgQuery(
    `UPDATE admin_cold_email_lists SET total_count = $1, updated_at = $2 WHERE id = $3`,
    [newTotal, nowIso, params.listId],
    { safeMode: false, retries: 1 }
  ).catch(() => null);
  db.run(
    `UPDATE admin_cold_email_lists SET total_count = ?, updated_at = ? WHERE id = ?`,
    [newTotal, nowIso, params.listId]
  );

  savePgDB();

  return {
    totalParsed,
    addedCount: toInsert.length,
    skippedDuplicates,
    suppressedCount,
    invalidLines
  };
}

export async function getColdEmailUnsubscribeToken(listId: string, email: string): Promise<string> {
  const cleanEmail = email.toLowerCase().trim();
  try {
    const res = await pgQuery<{ unsubscribe_token?: string }>(
      `SELECT unsubscribe_token FROM admin_cold_email_contacts WHERE list_id = $1 AND email = $2 LIMIT 1`,
      [listId, cleanEmail],
      { safeMode: true, retries: 1 }
    );
    if (res.rows?.[0]?.unsubscribe_token) return String(res.rows[0].unsubscribe_token);
  } catch {}
  const db = await getPgDB();
  const stmt = db.prepare(`SELECT unsubscribe_token FROM admin_cold_email_contacts WHERE list_id = ? AND email = ? LIMIT 1`);
  stmt.bind([listId, cleanEmail]);
  let tok = '';
  if (stmt.step()) tok = String(stmt.getAsObject()?.unsubscribe_token || '');
  stmt.free();
  return tok;
}

export async function markColdEmailContactResult(params: {
  listId: string;
  email: string;
  status: ColdEmailContactStatus;
  lastError?: string;
  sentAt?: string;
}): Promise<void> {
  const nowIso = new Date().toISOString();
  const cleanEmail = params.email.toLowerCase().trim();
  const errTxt = String(params.lastError || '').slice(0, 300);
  const sentAt = params.sentAt || (params.status === 'sent' ? nowIso : '');

  await pgQuery(
    `UPDATE admin_cold_email_contacts
     SET status = $1,
         last_error = $2,
         last_sent_at = CASE WHEN $3 != '' THEN $3 ELSE last_sent_at END,
         updated_at = $4
     WHERE list_id = $5 AND email = $6`,
    [params.status, errTxt, sentAt, nowIso, params.listId, cleanEmail],
    { safeMode: false, retries: 1 }
  ).catch(() => null);

  const db = await getPgDB();
  db.run(
    `UPDATE admin_cold_email_contacts
     SET status = ?,
         last_error = ?,
         last_sent_at = CASE WHEN ? != '' THEN ? ELSE last_sent_at END,
         updated_at = ?
     WHERE list_id = ? AND email = ?`,
    [params.status, errTxt, sentAt, sentAt, nowIso, params.listId, cleanEmail]
  );
  savePgDB();
}

export async function deleteColdEmailContacts(listId: string, ids?: string[]): Promise<void> {
  await ensureColdMailingTablesReady();
  const db = await getPgDB();
  if (Array.isArray(ids) && ids.length > 0) {
    for (const id of ids) {
      await pgQuery(`DELETE FROM admin_cold_email_contacts WHERE list_id = $1 AND id = $2`, [listId, id], { safeMode: false, retries: 1 }).catch(() => null);
      db.run(`DELETE FROM admin_cold_email_contacts WHERE list_id = ? AND id = ?`, [listId, id]);
    }
  } else {
    await pgQuery(`DELETE FROM admin_cold_email_contacts WHERE list_id = $1`, [listId], { safeMode: false, retries: 1 }).catch(() => null);
    db.run(`DELETE FROM admin_cold_email_contacts WHERE list_id = ?`, [listId]);
  }
  savePgDB();
}

export async function unsubscribeByToken(
  token: string
): Promise<{ ok: boolean; targetType?: 'cold' | 'user'; email?: string }> {
  await ensureColdMailingTablesReady();
  const cleanTok = String(token || '').trim();
  if (!cleanTok || cleanTok.length < 16) return { ok: false };

  let foundColdEmail = '';
  try {
    const res = await pgQuery<{ email?: string }>(
      `SELECT email FROM admin_cold_email_contacts WHERE unsubscribe_token = $1 LIMIT 1`,
      [cleanTok],
      { safeMode: true, retries: 1 }
    );
    if (res.rows?.[0]?.email) foundColdEmail = String(res.rows[0].email).toLowerCase();
  } catch {}

  if (!foundColdEmail) {
    const db = await getPgDB();
    try {
      const stmt = db.prepare(`SELECT email FROM admin_cold_email_contacts WHERE unsubscribe_token = ? LIMIT 1`);
      stmt.bind([cleanTok]);
      if (stmt.step()) foundColdEmail = String(stmt.getAsObject()?.email || '').toLowerCase();
      stmt.free();
    } catch {}
  }

  const nowIso = new Date().toISOString();
  if (foundColdEmail) {
    await pgQuery(
      `UPDATE admin_cold_email_contacts SET status = 'unsubscribed', updated_at = $1 WHERE email = $2`,
      [nowIso, foundColdEmail],
      { safeMode: false, retries: 2 }
    ).catch(() => null);

    const db = await getPgDB();
    db.run(
      `UPDATE admin_cold_email_contacts SET status = 'unsubscribed', updated_at = ? WHERE email = ?`,
      [nowIso, foundColdEmail]
    );
    savePgDB();
    return { ok: true, targetType: 'cold', email: foundColdEmail };
  }

  // Fallback: check registered users by email_unsubscribe_token
  let foundUser: { id: string; email: string } | null = null;
  try {
    const resU = await pgQuery<{ id?: string; email?: string }>(
      `SELECT id, email FROM users WHERE email_unsubscribe_token = $1 LIMIT 1`,
      [cleanTok],
      { safeMode: true, retries: 1 }
    );
    if (resU.rows?.[0]?.id) {
      foundUser = {
        id: String(resU.rows[0].id),
        email: String(resU.rows[0].email || '').toLowerCase()
      };
    }
  } catch {}

  if (!foundUser) {
    const db = await getPgDB();
    try {
      const stmt = db.prepare(`SELECT id, email FROM users WHERE email_unsubscribe_token = ? LIMIT 1`);
      stmt.bind([cleanTok]);
      if (stmt.step()) {
        const obj = stmt.getAsObject() as any;
        if (obj?.id) {
          foundUser = {
            id: String(obj.id),
            email: String(obj.email || '').toLowerCase()
          };
        }
      }
      stmt.free();
    } catch {}
  }

  if (!foundUser) return { ok: false };

  await pgQuery(
    `UPDATE users SET email_marketing_consent = 0 WHERE id = $1`,
    [foundUser.id],
    { safeMode: false, retries: 2 }
  ).catch(() => null);

  const db = await getPgDB();
  db.run(`UPDATE users SET email_marketing_consent = 0 WHERE id = ?`, [foundUser.id]);
  try {
    DB.updateUser(foundUser.id, { emailMarketingConsent: false, email_marketing_consent: 0 } as any);
  } catch {}
  savePgDB();

  return { ok: true, targetType: 'user', email: foundUser.email };
}

