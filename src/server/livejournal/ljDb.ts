import crypto from 'crypto';
import { getPgDB, normalizeUserId, pgQuery, savePgDB } from '../db/postgres';
import { resolveUserTeamScope } from '../vk/vkDb';
import { decryptChannelSecret, encryptChannelSecret } from '../crosspost/platforms/platformTypes';

export type LjSecurityMode = 'public' | 'friends' | 'private';

export interface LjAccountRow {
  id: string;
  user_id: string;
  username: string;
  fullname: string;
  password_hash_encrypted: string;
  usejournals_json: string;
  default_journal: string;
  default_security: LjSecurityMode;
  default_tags: string;
  default_no_comments: number;
  avatar_url: string;
  is_selected: number;
  status: 'active' | 'error';
  last_check_message: string;
  last_checked_at: string;
  created_at: string;
  updated_at: string;
}

export interface LjPublicAccount {
  id: string;
  username: string;
  fullname: string;
  journalUrl: string;
  usejournals: string[];
  defaultJournal: string;
  defaultSecurity: LjSecurityMode;
  defaultTags: string;
  defaultNoComments: boolean;
  avatarUrl: string;
  isSelected: boolean;
  status: 'active' | 'error';
  lastCheckMessage: string;
  lastCheckedAt: string;
  ownerUserId: string;
  ownerName: string;
  isOwn: boolean;
  teamName: string;
  postsCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface LjPostRow {
  id: string;
  account_id: string;
  user_id: string;
  journal: string;
  itemid: number;
  anum: number;
  url: string;
  subject: string;
  plain_text: string;
  cover_url: string;
  security: LjSecurityMode;
  tags: string;
  source_type: 'editor' | 'scenario' | 'test';
  dedup_hash: string;
  status: 'published' | 'deleted';
  published_at: string;
  created_at: string;
  updated_at: string;
}

let ljTablesReady = false;

export function buildLjJournalUrl(username: string): string {
  const host = String(username || '').trim().toLowerCase().replace(/_/g, '-');
  return host ? `https://${host}.livejournal.com/` : '';
}

export function sanitizeLjUsername(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\.livejournal\.com.*$/i, '')
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, 40);
}

export function parseUseJournals(jsonStr: string): string[] {
  try {
    const parsed = JSON.parse(jsonStr || '[]');
    return Array.isArray(parsed) ? parsed.map((x) => String(x || '').trim()).filter(Boolean) : [];
  } catch {
    return [];
  }
}

export function decryptLjPasswordHash(row: LjAccountRow): string {
  return decryptChannelSecret(row.password_hash_encrypted);
}

export async function ensureLjTables(): Promise<void> {
  if (ljTablesReady) return;
  const ddls = [
    `CREATE TABLE IF NOT EXISTS lj_accounts (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      username TEXT NOT NULL,
      fullname TEXT DEFAULT '',
      password_hash_encrypted TEXT NOT NULL,
      usejournals_json TEXT DEFAULT '[]',
      default_journal TEXT DEFAULT '',
      default_security TEXT NOT NULL DEFAULT 'public',
      default_tags TEXT DEFAULT '',
      default_no_comments INT4 DEFAULT 0,
      avatar_url TEXT DEFAULT '',
      is_selected INT4 DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'active',
      last_check_message TEXT DEFAULT '',
      last_checked_at TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );`,
    `CREATE TABLE IF NOT EXISTS lj_posts (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      journal TEXT NOT NULL,
      itemid INT4 DEFAULT 0,
      anum INT4 DEFAULT 0,
      url TEXT NOT NULL,
      subject TEXT NOT NULL,
      plain_text TEXT DEFAULT '',
      cover_url TEXT DEFAULT '',
      security TEXT NOT NULL DEFAULT 'public',
      tags TEXT DEFAULT '',
      source_type TEXT DEFAULT 'editor',
      dedup_hash TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'published',
      published_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );`
  ];

  try {
    const db = await getPgDB();
    for (const ddl of ddls) {
      try {
        db.mem.public.none(ddl);
      } catch {}
    }
  } catch {}

  try {
    for (const ddl of ddls) {
      await pgQuery(ddl, [], { safeMode: false, retries: 1 }).catch(() => null);
    }
    ljTablesReady = true;
  } catch {}
}

export function mapLjRowToPublic(
  r: LjAccountRow,
  userId: string,
  postsCount: number,
  memberNameById?: Map<string, string>,
  teamName?: string
): LjPublicAccount {
  const isOwn = normalizeUserId(r.user_id) === normalizeUserId(userId);
  return {
    id: String(r.id),
    username: String(r.username),
    fullname: String(r.fullname || r.username),
    journalUrl: buildLjJournalUrl(r.username),
    usejournals: parseUseJournals(r.usejournals_json),
    defaultJournal: String(r.default_journal || ''),
    defaultSecurity:
      r.default_security === 'friends' || r.default_security === 'private' ? r.default_security : 'public',
    defaultTags: String(r.default_tags || ''),
    defaultNoComments: Number(r.default_no_comments) === 1,
    avatarUrl: String(r.avatar_url || ''),
    isSelected: Number(r.is_selected) !== 0,
    status: r.status === 'error' ? 'error' : 'active',
    lastCheckMessage: String(r.last_check_message || ''),
    lastCheckedAt: String(r.last_checked_at || ''),
    ownerUserId: String(r.user_id),
    ownerName: isOwn ? 'Вы' : memberNameById?.get(String(r.user_id)) || 'Участник команды',
    isOwn,
    teamName: isOwn ? '' : teamName || '',
    postsCount,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at)
  };
}

export async function createLjAccountRecord(params: {
  userId: string;
  username: string;
  fullname: string;
  passwordMd5Hex: string;
  usejournals: string[];
  defaultJournal?: string;
  defaultSecurity?: LjSecurityMode;
  defaultTags?: string;
  defaultNoComments?: boolean;
  avatarUrl?: string;
}): Promise<LjAccountRow> {
  await ensureLjTables();
  const nowIso = new Date().toISOString();
  const cleanUser = sanitizeLjUsername(params.username);
  const row: LjAccountRow = {
    id: `lj_${crypto.randomBytes(6).toString('hex')}`,
    user_id: normalizeUserId(params.userId),
    username: cleanUser,
    fullname: String(params.fullname || cleanUser).trim().slice(0, 120),
    password_hash_encrypted: encryptChannelSecret(params.passwordMd5Hex),
    usejournals_json: JSON.stringify(params.usejournals || []),
    default_journal: sanitizeLjUsername(params.defaultJournal || ''),
    default_security:
      params.defaultSecurity === 'friends' || params.defaultSecurity === 'private'
        ? params.defaultSecurity
        : 'public',
    default_tags: String(params.defaultTags || '').trim().slice(0, 250),
    default_no_comments: params.defaultNoComments ? 1 : 0,
    avatar_url: String(params.avatarUrl || '').trim().slice(0, 500),
    is_selected: 1,
    status: 'active',
    last_check_message: `Подключён · сообществ: ${(params.usejournals || []).length}`,
    last_checked_at: nowIso,
    created_at: nowIso,
    updated_at: nowIso
  };

  await pgQuery(
    `INSERT INTO lj_accounts (
      id, user_id, username, fullname, password_hash_encrypted, usejournals_json,
      default_journal, default_security, default_tags, default_no_comments, avatar_url,
      is_selected, status, last_check_message, last_checked_at, created_at, updated_at
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
    [
      row.id, row.user_id, row.username, row.fullname, row.password_hash_encrypted, row.usejournals_json,
      row.default_journal, row.default_security, row.default_tags, row.default_no_comments, row.avatar_url,
      row.is_selected, row.status, row.last_check_message, row.last_checked_at, row.created_at, row.updated_at
    ],
    { safeMode: false, retries: 2 }
  );

  try {
    const db = await getPgDB();
    db.runLocal(
      `INSERT OR REPLACE INTO lj_accounts (
        id, user_id, username, fullname, password_hash_encrypted, usejournals_json,
        default_journal, default_security, default_tags, default_no_comments, avatar_url,
        is_selected, status, last_check_message, last_checked_at, created_at, updated_at
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        row.id, row.user_id, row.username, row.fullname, row.password_hash_encrypted, row.usejournals_json,
        row.default_journal, row.default_security, row.default_tags, row.default_no_comments, row.avatar_url,
        row.is_selected, row.status, row.last_check_message, row.last_checked_at, row.created_at, row.updated_at
      ]
    );
    savePgDB();
  } catch {}

  return row;
}

export async function updateLjAccountRecord(
  accountId: string,
  patch: Partial<{
    fullname: string;
    passwordMd5Hex: string;
    usejournals: string[];
    defaultJournal: string;
    defaultSecurity: LjSecurityMode;
    defaultTags: string;
    defaultNoComments: boolean;
    avatarUrl: string;
    isSelected: boolean;
    status: 'active' | 'error';
    lastCheckMessage: string;
    lastCheckedAt: string;
  }>
): Promise<LjAccountRow | null> {
  await ensureLjTables();
  const res = await pgQuery<LjAccountRow>(`SELECT * FROM lj_accounts WHERE id = $1 LIMIT 1`, [accountId], {
    safeMode: true,
    retries: 1
  }).catch(() => ({ rows: [] as LjAccountRow[] }));
  const current = res.rows?.[0];
  if (!current) return null;

  const next: LjAccountRow = {
    ...current,
    fullname: patch.fullname !== undefined ? String(patch.fullname).trim().slice(0, 120) : current.fullname,
    password_hash_encrypted:
      patch.passwordMd5Hex !== undefined && patch.passwordMd5Hex
        ? encryptChannelSecret(patch.passwordMd5Hex)
        : current.password_hash_encrypted,
    usejournals_json:
      patch.usejournals !== undefined ? JSON.stringify(patch.usejournals) : current.usejournals_json,
    default_journal:
      patch.defaultJournal !== undefined ? sanitizeLjUsername(patch.defaultJournal) : current.default_journal,
    default_security: patch.defaultSecurity || current.default_security,
    default_tags: patch.defaultTags !== undefined ? String(patch.defaultTags).trim().slice(0, 250) : current.default_tags,
    default_no_comments:
      patch.defaultNoComments !== undefined ? (patch.defaultNoComments ? 1 : 0) : current.default_no_comments,
    avatar_url: patch.avatarUrl !== undefined ? String(patch.avatarUrl).trim().slice(0, 500) : current.avatar_url,
    is_selected: patch.isSelected !== undefined ? (patch.isSelected ? 1 : 0) : current.is_selected,
    status: patch.status || current.status,
    last_check_message:
      patch.lastCheckMessage !== undefined ? String(patch.lastCheckMessage).slice(0, 240) : current.last_check_message,
    last_checked_at: patch.lastCheckedAt || current.last_checked_at,
    updated_at: new Date().toISOString()
  };

  await pgQuery(
    `UPDATE lj_accounts SET
      fullname=$1, password_hash_encrypted=$2, usejournals_json=$3, default_journal=$4,
      default_security=$5, default_tags=$6, default_no_comments=$7, avatar_url=$8,
      is_selected=$9, status=$10, last_check_message=$11, last_checked_at=$12, updated_at=$13
     WHERE id=$14`,
    [
      next.fullname, next.password_hash_encrypted, next.usejournals_json, next.default_journal,
      next.default_security, next.default_tags, next.default_no_comments, next.avatar_url,
      next.is_selected, next.status, next.last_check_message, next.last_checked_at, next.updated_at, next.id
    ],
    { safeMode: false, retries: 2 }
  );

  try {
    const db = await getPgDB();
    db.runLocal(
      `UPDATE lj_accounts SET
        fullname=?, password_hash_encrypted=?, usejournals_json=?, default_journal=?,
        default_security=?, default_tags=?, default_no_comments=?, avatar_url=?,
        is_selected=?, status=?, last_check_message=?, last_checked_at=?, updated_at=?
       WHERE id=?`,
      [
        next.fullname, next.password_hash_encrypted, next.usejournals_json, next.default_journal,
        next.default_security, next.default_tags, next.default_no_comments, next.avatar_url,
        next.is_selected, next.status, next.last_check_message, next.last_checked_at, next.updated_at, next.id
      ]
    );
    savePgDB();
  } catch {}

  return next;
}

export async function deleteLjAccountRecord(
  accountId: string,
  actorUserId: string
): Promise<{ ok: boolean; status?: number; error?: string }> {
  await ensureLjTables();
  const userId = normalizeUserId(actorUserId);
  const res = await pgQuery<LjAccountRow>(`SELECT id, user_id FROM lj_accounts WHERE id = $1 LIMIT 1`, [accountId], {
    safeMode: true,
    retries: 1
  }).catch(() => ({ rows: [] as LjAccountRow[] }));
  const current = res.rows?.[0];
  if (!current) return { ok: false, status: 404, error: 'Аккаунт LiveJournal не найден.' };
  if (normalizeUserId(current.user_id) !== userId) {
    return { ok: false, status: 403, error: 'Удалять аккаунт может только владелец.' };
  }
  await pgQuery(`DELETE FROM lj_posts WHERE account_id = $1`, [accountId], { safeMode: false, retries: 1 }).catch(() => null);
  await pgQuery(`DELETE FROM lj_accounts WHERE id = $1`, [accountId], { safeMode: false, retries: 1 }).catch(() => null);
  try {
    const db = await getPgDB();
    db.runLocal(`DELETE FROM lj_posts WHERE account_id = ?`, [accountId]);
    db.runLocal(`DELETE FROM lj_accounts WHERE id = ?`, [accountId]);
    savePgDB();
  } catch {}
  return { ok: true };
}

export async function listLjAccountsInScope(rawUserId: string): Promise<LjPublicAccount[]> {
  await ensureLjTables();
  const userId = normalizeUserId(rawUserId);
  if (!userId) return [];

  const scope = await resolveUserTeamScope(userId);
  const allowedIds = Array.from(new Set(scope.memberIds.map((id) => normalizeUserId(id)).filter(Boolean)));
  if (!allowedIds.length) return [];

  const ph = allowedIds.map((_, i) => `$${i + 1}`).join(',');
  const res = await pgQuery<LjAccountRow>(
    `SELECT * FROM lj_accounts WHERE user_id IN (${ph}) ORDER BY created_at DESC`,
    allowedIds,
    { safeMode: true, retries: 1 }
  ).catch(() => ({ rows: [] as LjAccountRow[] }));

  const rows = res.rows || [];
  if (!rows.length) return [];

  const ids = rows.map((r) => r.id);
  const idPh = ids.map((_, i) => `$${i + 1}`).join(',');
  const cntRes = await pgQuery<{ account_id: string; cnt: string }>(
    `SELECT account_id, COUNT(*)::text AS cnt FROM lj_posts
     WHERE account_id IN (${idPh}) AND status = 'published'
     GROUP BY account_id`,
    ids,
    { safeMode: true, retries: 0 }
  ).catch(() => ({ rows: [] as { account_id: string; cnt: string }[] }));

  const countMap = new Map<string, number>();
  for (const c of cntRes.rows || []) countMap.set(String(c.account_id), Number(c.cnt || 0));

  return rows.map((r) => mapLjRowToPublic(r, userId, countMap.get(String(r.id)) || 0, scope.memberNameById, scope.teamName));
}

export async function getLjAccountByIdInScope(rawUserId: string, accountId: string): Promise<LjAccountRow | null> {
  await ensureLjTables();
  const userId = normalizeUserId(rawUserId);
  if (!userId || !accountId) return null;
  const scope = await resolveUserTeamScope(userId);
  const allowedSet = new Set(scope.memberIds.map((id) => normalizeUserId(id)));

  const res = await pgQuery<LjAccountRow>(`SELECT * FROM lj_accounts WHERE id = $1 LIMIT 1`, [accountId], {
    safeMode: true,
    retries: 1
  }).catch(() => ({ rows: [] as LjAccountRow[] }));
  const row = res.rows?.[0];
  if (!row || !allowedSet.has(normalizeUserId(row.user_id))) return null;
  return row;
}

export function computeLjDedupHash(accountId: string, journal: string, subject: string, plainText: string): string {
  return crypto
    .createHash('sha256')
    .update(`${accountId}|${journal.toLowerCase()}|${subject.toLowerCase()}|${plainText.slice(0, 300).toLowerCase()}`)
    .digest('hex')
    .slice(0, 24);
}

export async function findDuplicateLjPost(accountId: string, dedupHash: string): Promise<LjPostRow | null> {
  await ensureLjTables();
  const res = await pgQuery<LjPostRow>(
    `SELECT * FROM lj_posts WHERE account_id = $1 AND dedup_hash = $2 AND status = 'published' LIMIT 1`,
    [accountId, dedupHash],
    { safeMode: true, retries: 0 }
  ).catch(() => ({ rows: [] as LjPostRow[] }));
  return res.rows?.[0] || null;
}

export async function saveLjPostRecord(params: {
  accountId: string;
  userId: string;
  journal: string;
  itemid: number;
  anum: number;
  url: string;
  subject: string;
  plainText: string;
  coverUrl?: string;
  security: LjSecurityMode;
  tags?: string;
  sourceType?: 'editor' | 'scenario' | 'test';
  dedupHash: string;
}): Promise<LjPostRow> {
  await ensureLjTables();
  const nowIso = new Date().toISOString();
  const row: LjPostRow = {
    id: `ljp_${crypto.randomBytes(6).toString('hex')}`,
    account_id: params.accountId,
    user_id: normalizeUserId(params.userId),
    journal: params.journal,
    itemid: params.itemid,
    anum: params.anum,
    url: params.url,
    subject: String(params.subject || '').trim().slice(0, 250),
    plain_text: String(params.plainText || '').slice(0, 4000),
    cover_url: String(params.coverUrl || '').trim().slice(0, 500),
    security: params.security,
    tags: String(params.tags || '').trim().slice(0, 250),
    source_type: params.sourceType || 'editor',
    dedup_hash: params.dedupHash,
    status: 'published',
    published_at: nowIso,
    created_at: nowIso,
    updated_at: nowIso
  };

  await pgQuery(
    `INSERT INTO lj_posts (
      id, account_id, user_id, journal, itemid, anum, url, subject, plain_text,
      cover_url, security, tags, source_type, dedup_hash, status, published_at, created_at, updated_at
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
    [
      row.id, row.account_id, row.user_id, row.journal, row.itemid, row.anum, row.url,
      row.subject, row.plain_text, row.cover_url, row.security, row.tags, row.source_type,
      row.dedup_hash, row.status, row.published_at, row.created_at, row.updated_at
    ],
    { safeMode: false, retries: 2 }
  );

  try {
    const db = await getPgDB();
    db.runLocal(
      `INSERT OR REPLACE INTO lj_posts (
        id, account_id, user_id, journal, itemid, anum, url, subject, plain_text,
        cover_url, security, tags, source_type, dedup_hash, status, published_at, created_at, updated_at
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        row.id, row.account_id, row.user_id, row.journal, row.itemid, row.anum, row.url,
        row.subject, row.plain_text, row.cover_url, row.security, row.tags, row.source_type,
        row.dedup_hash, row.status, row.published_at, row.created_at, row.updated_at
      ]
    );
    savePgDB();
  } catch {}

  return row;
}

export async function listLjPostsForAccount(accountId: string, limit = 50): Promise<LjPostRow[]> {
  await ensureLjTables();
  const safeLimit = Math.min(200, Math.max(1, Number(limit) || 50));
  const res = await pgQuery<LjPostRow>(
    `SELECT * FROM lj_posts WHERE account_id = $1 AND status = 'published' ORDER BY published_at DESC LIMIT $2`,
    [accountId, safeLimit],
    { safeMode: true, retries: 1 }
  ).catch(() => ({ rows: [] as LjPostRow[] }));
  return res.rows || [];
}

export async function getLjPostByIdInScope(rawUserId: string, postId: string): Promise<LjPostRow | null> {
  await ensureLjTables();
  const userId = normalizeUserId(rawUserId);
  if (!userId || !postId) return null;
  const scope = await resolveUserTeamScope(userId);
  const allowedSet = new Set(scope.memberIds.map((id) => normalizeUserId(id)));

  const res = await pgQuery<LjPostRow>(`SELECT * FROM lj_posts WHERE id = $1 AND status = 'published' LIMIT 1`, [postId], {
    safeMode: true,
    retries: 1
  }).catch(() => ({ rows: [] as LjPostRow[] }));
  const row = res.rows?.[0];
  if (!row) return null;
  if (!allowedSet.has(normalizeUserId(row.user_id))) {
    const acc = await getLjAccountByIdInScope(userId, row.account_id);
    if (!acc) return null;
  }
  return row;
}

export async function updateLjPostRecord(
  postId: string,
  patch: Partial<{ subject: string; plainText: string; tags: string; security: LjSecurityMode; status: 'published' | 'deleted' }>
): Promise<void> {
  await ensureLjTables();
  const sets: string[] = [];
  const params: any[] = [];
  let idx = 1;
  if (patch.subject !== undefined) { sets.push(`subject=$${idx++}`); params.push(patch.subject.slice(0, 250)); }
  if (patch.plainText !== undefined) { sets.push(`plain_text=$${idx++}`); params.push(patch.plainText.slice(0, 4000)); }
  if (patch.tags !== undefined) { sets.push(`tags=$${idx++}`); params.push(patch.tags.slice(0, 250)); }
  if (patch.security !== undefined) { sets.push(`security=$${idx++}`); params.push(patch.security); }
  if (patch.status !== undefined) { sets.push(`status=$${idx++}`); params.push(patch.status); }
  sets.push(`updated_at=$${idx++}`);
  params.push(new Date().toISOString());
  params.push(postId);
  await pgQuery(`UPDATE lj_posts SET ${sets.join(', ')} WHERE id = $${idx}`, params, { safeMode: false, retries: 1 }).catch(() => null);
}
