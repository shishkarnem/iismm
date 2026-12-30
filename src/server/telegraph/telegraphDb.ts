import crypto from 'crypto';
import { getPgDB, normalizeUserId, pgQuery, savePgDB } from '../db/postgres';
import { resolveUserTeamScope } from '../vk/vkDb';
import { decryptChannelSecret, encryptChannelSecret } from '../crosspost/platforms/platformTypes';

export interface TelegraphAccountRow {
  id: string;
  user_id: string;
  short_name: string;
  author_name: string;
  author_url: string;
  access_token_encrypted: string;
  auth_url: string;
  page_count: number;
  is_selected: number;
  status: 'active' | 'error';
  last_check_message: string;
  last_checked_at: string;
  created_at: string;
  updated_at: string;
}

export interface TelegraphPublicAccount {
  id: string;
  shortName: string;
  authorName: string;
  authorUrl: string;
  tokenHint: string;
  pageCount: number;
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

export interface TelegraphPostRow {
  id: string;
  account_id: string;
  user_id: string;
  path: string;
  url: string;
  title: string;
  plain_text: string;
  cover_url: string;
  views: number;
  source_type: 'editor' | 'scenario' | 'test';
  dedup_hash: string;
  status: 'published' | 'deleted';
  published_at: string;
  created_at: string;
  updated_at: string;
}

let telegraphTablesReady = false;

export function isSafeTelegraphUrl(url: string): boolean {
  const clean = String(url || '').trim();
  if (!clean) return false;
  try {
    const u = new URL(clean);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

export function buildTelegraphTokenHint(encryptedOrPlain: string): string {
  const dec = decryptChannelSecret(encryptedOrPlain);
  if (!dec || dec.length < 8) return 'Сохранён';
  return `••••${dec.slice(-6)}`;
}

export function decryptTelegraphToken(row: TelegraphAccountRow): string {
  return decryptChannelSecret(row.access_token_encrypted);
}

export async function ensureTelegraphTables(): Promise<void> {
  if (telegraphTablesReady) return;
  const ddls = [
    `CREATE TABLE IF NOT EXISTS telegraph_accounts (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      short_name TEXT NOT NULL,
      author_name TEXT DEFAULT '',
      author_url TEXT DEFAULT '',
      access_token_encrypted TEXT NOT NULL,
      auth_url TEXT DEFAULT '',
      page_count INT4 DEFAULT 0,
      is_selected INT4 DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'active',
      last_check_message TEXT DEFAULT '',
      last_checked_at TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );`,
    `CREATE TABLE IF NOT EXISTS telegraph_posts (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      path TEXT NOT NULL,
      url TEXT NOT NULL,
      title TEXT NOT NULL,
      plain_text TEXT DEFAULT '',
      cover_url TEXT DEFAULT '',
      views INT4 DEFAULT 0,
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
    telegraphTablesReady = true;
  } catch {}
}

export async function createTelegraphAccountRecord(params: {
  userId: string;
  shortName: string;
  authorName?: string;
  authorUrl?: string;
  accessToken: string;
  authUrl?: string;
  pageCount?: number;
  checkMessage?: string;
}): Promise<TelegraphAccountRow> {
  await ensureTelegraphTables();
  const nowIso = new Date().toISOString();
  const row: TelegraphAccountRow = {
    id: `tgph_${crypto.randomBytes(6).toString('hex')}`,
    user_id: normalizeUserId(params.userId),
    short_name: String(params.shortName || 'Telegraph').trim().slice(0, 32),
    author_name: String(params.authorName || '').trim().slice(0, 128),
    author_url: isSafeTelegraphUrl(params.authorUrl || '') ? String(params.authorUrl).trim().slice(0, 512) : '',
    access_token_encrypted: encryptChannelSecret(params.accessToken.trim()),
    auth_url: isSafeTelegraphUrl(params.authUrl || '') ? String(params.authUrl).trim().slice(0, 512) : '',
    page_count: Math.max(0, Number(params.pageCount || 0)),
    is_selected: 1,
    status: 'active',
    last_check_message: String(params.checkMessage || 'Подключён').slice(0, 240),
    last_checked_at: nowIso,
    created_at: nowIso,
    updated_at: nowIso
  };

  await pgQuery(
    `INSERT INTO telegraph_accounts (
      id, user_id, short_name, author_name, author_url, access_token_encrypted,
      auth_url, page_count, is_selected, status, last_check_message, last_checked_at, created_at, updated_at
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
    [
      row.id, row.user_id, row.short_name, row.author_name, row.author_url,
      row.access_token_encrypted, row.auth_url, row.page_count, row.is_selected,
      row.status, row.last_check_message, row.last_checked_at, row.created_at, row.updated_at
    ],
    { safeMode: false, retries: 2 }
  );

  try {
    const db = await getPgDB();
    db.runLocal(
      `INSERT OR REPLACE INTO telegraph_accounts (
        id, user_id, short_name, author_name, author_url, access_token_encrypted,
        auth_url, page_count, is_selected, status, last_check_message, last_checked_at, created_at, updated_at
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        row.id, row.user_id, row.short_name, row.author_name, row.author_url,
        row.access_token_encrypted, row.auth_url, row.page_count, row.is_selected,
        row.status, row.last_check_message, row.last_checked_at, row.created_at, row.updated_at
      ]
    );
    savePgDB();
  } catch {}

  return row;
}

export async function updateTelegraphAccountRecord(
  accountId: string,
  patch: Partial<{
    shortName: string;
    authorName: string;
    authorUrl: string;
    accessToken: string;
    authUrl: string;
    pageCount: number;
    isSelected: boolean;
    status: 'active' | 'error';
    lastCheckMessage: string;
    lastCheckedAt: string;
  }>
): Promise<TelegraphAccountRow | null> {
  await ensureTelegraphTables();
  const existing = await pgQuery<TelegraphAccountRow>(
    `SELECT * FROM telegraph_accounts WHERE id = $1 LIMIT 1`,
    [accountId],
    { safeMode: true, retries: 1 }
  ).catch(() => ({ rows: [] as TelegraphAccountRow[] }));
  const current = existing.rows?.[0];
  if (!current) return null;

  const next: TelegraphAccountRow = {
    ...current,
    short_name: patch.shortName !== undefined ? String(patch.shortName).trim().slice(0, 32) || current.short_name : current.short_name,
    author_name: patch.authorName !== undefined ? String(patch.authorName).trim().slice(0, 128) : current.author_name,
    author_url: patch.authorUrl !== undefined
      ? (isSafeTelegraphUrl(patch.authorUrl) ? String(patch.authorUrl).trim().slice(0, 512) : '')
      : current.author_url,
    access_token_encrypted: patch.accessToken !== undefined && patch.accessToken.trim()
      ? encryptChannelSecret(patch.accessToken.trim())
      : current.access_token_encrypted,
    auth_url: patch.authUrl !== undefined
      ? (isSafeTelegraphUrl(patch.authUrl) ? String(patch.authUrl).trim().slice(0, 512) : '')
      : current.auth_url,
    page_count: patch.pageCount !== undefined ? Math.max(0, Number(patch.pageCount || 0)) : current.page_count,
    is_selected: patch.isSelected !== undefined ? (patch.isSelected ? 1 : 0) : current.is_selected,
    status: patch.status || current.status,
    last_check_message: patch.lastCheckMessage !== undefined ? String(patch.lastCheckMessage).slice(0, 240) : current.last_check_message,
    last_checked_at: patch.lastCheckedAt || current.last_checked_at,
    updated_at: new Date().toISOString()
  };

  await pgQuery(
    `UPDATE telegraph_accounts SET
      short_name=$1, author_name=$2, author_url=$3, access_token_encrypted=$4,
      auth_url=$5, page_count=$6, is_selected=$7, status=$8, last_check_message=$9,
      last_checked_at=$10, updated_at=$11
     WHERE id=$12`,
    [
      next.short_name, next.author_name, next.author_url, next.access_token_encrypted,
      next.auth_url, next.page_count, next.is_selected, next.status, next.last_check_message,
      next.last_checked_at, next.updated_at, next.id
    ],
    { safeMode: false, retries: 2 }
  );

  try {
    const db = await getPgDB();
    db.runLocal(
      `UPDATE telegraph_accounts SET
        short_name=?, author_name=?, author_url=?, access_token_encrypted=?,
        auth_url=?, page_count=?, is_selected=?, status=?, last_check_message=?,
        last_checked_at=?, updated_at=?
       WHERE id=?`,
      [
        next.short_name, next.author_name, next.author_url, next.access_token_encrypted,
        next.auth_url, next.page_count, next.is_selected, next.status, next.last_check_message,
        next.last_checked_at, next.updated_at, next.id
      ]
    );
    savePgDB();
  } catch {}

  return next;
}

export async function deleteTelegraphAccountRecord(
  accountId: string,
  actorUserId: string
): Promise<{ ok: boolean; status?: number; error?: string }> {
  await ensureTelegraphTables();
  const userId = normalizeUserId(actorUserId);
  const existing = await pgQuery<TelegraphAccountRow>(
    `SELECT id, user_id FROM telegraph_accounts WHERE id = $1 LIMIT 1`,
    [accountId],
    { safeMode: true, retries: 1 }
  ).catch(() => ({ rows: [] as TelegraphAccountRow[] }));
  const current = existing.rows?.[0];
  if (!current) return { ok: false, status: 404, error: 'Аккаунт Telegraph не найден.' };
  if (normalizeUserId(current.user_id) !== userId) {
    return { ok: false, status: 403, error: 'Нет прав на удаление этого аккаунта Telegraph.' };
  }

  await pgQuery(`DELETE FROM telegraph_posts WHERE account_id = $1`, [accountId], { safeMode: false, retries: 1 }).catch(() => null);
  await pgQuery(`DELETE FROM telegraph_accounts WHERE id = $1`, [accountId], { safeMode: false, retries: 1 }).catch(() => null);
  try {
    const db = await getPgDB();
    db.runLocal(`DELETE FROM telegraph_posts WHERE account_id = ?`, [accountId]);
    db.runLocal(`DELETE FROM telegraph_accounts WHERE id = ?`, [accountId]);
    savePgDB();
  } catch {}
  return { ok: true };
}

export async function listTelegraphAccountsInScope(rawUserId: string): Promise<TelegraphPublicAccount[]> {
  await ensureTelegraphTables();
  const userId = normalizeUserId(rawUserId);
  if (!userId) return [];

  const scope = await resolveUserTeamScope(userId);
  const allowedIds = Array.from(new Set(scope.memberIds.map((id) => normalizeUserId(id)).filter(Boolean)));
  if (!allowedIds.length) return [];

  const placeholders = allowedIds.map((_, i) => `$${i + 1}`).join(',');
  const res = await pgQuery<TelegraphAccountRow>(
    `SELECT * FROM telegraph_accounts WHERE user_id IN (${placeholders}) ORDER BY created_at DESC`,
    allowedIds,
    { safeMode: true, retries: 1 }
  ).catch(() => ({ rows: [] as TelegraphAccountRow[] }));

  const rows = res.rows || [];
  if (!rows.length) return [];

  const ids = rows.map((r) => r.id);
  const idPh = ids.map((_, i) => `$${i + 1}`).join(',');
  const countsRes = await pgQuery<{ account_id: string; cnt: string }>(
    `SELECT account_id, COUNT(*)::text AS cnt FROM telegraph_posts
     WHERE account_id IN (${idPh}) AND status = 'published'
     GROUP BY account_id`,
    ids,
    { safeMode: true, retries: 0 }
  ).catch(() => ({ rows: [] as { account_id: string; cnt: string }[] }));

  const countMap = new Map<string, number>();
  for (const c of countsRes.rows || []) countMap.set(String(c.account_id), Number(c.cnt || 0));

  return rows.map((r) => {
    const isOwn = normalizeUserId(r.user_id) === userId;
    return {
      id: String(r.id),
      shortName: String(r.short_name),
      authorName: String(r.author_name || ''),
      authorUrl: String(r.author_url || ''),
      tokenHint: buildTelegraphTokenHint(r.access_token_encrypted),
      pageCount: Number(r.page_count || 0),
      isSelected: Number(r.is_selected) !== 0,
      status: r.status === 'error' ? 'error' : 'active',
      lastCheckMessage: String(r.last_check_message || ''),
      lastCheckedAt: String(r.last_checked_at || ''),
      ownerUserId: String(r.user_id),
      ownerName: isOwn ? 'Вы' : scope.memberNameById.get(String(r.user_id)) || 'Участник команды',
      isOwn,
      teamName: isOwn ? '' : scope.teamName,
      postsCount: countMap.get(String(r.id)) || 0,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at)
    };
  });
}

export async function getTelegraphAccountByIdInScope(
  rawUserId: string,
  accountId: string
): Promise<TelegraphAccountRow | null> {
  await ensureTelegraphTables();
  const userId = normalizeUserId(rawUserId);
  if (!userId || !accountId) return null;

  const scope = await resolveUserTeamScope(userId);
  const allowedSet = new Set(scope.memberIds.map((id) => normalizeUserId(id)));

  const res = await pgQuery<TelegraphAccountRow>(
    `SELECT * FROM telegraph_accounts WHERE id = $1 LIMIT 1`,
    [accountId],
    { safeMode: true, retries: 1 }
  ).catch(() => ({ rows: [] as TelegraphAccountRow[] }));

  const row = res.rows?.[0];
  if (!row) return null;
  if (!allowedSet.has(normalizeUserId(row.user_id))) return null;
  return row;
}

export function computeTelegraphDedupHash(accountId: string, title: string, plainText: string): string {
  return crypto
    .createHash('sha256')
    .update(`${accountId}|${String(title || '').toLowerCase()}|${String(plainText || '').slice(0, 300).toLowerCase()}`)
    .digest('hex')
    .slice(0, 24);
}

export async function findDuplicateTelegraphPost(
  accountId: string,
  dedupHash: string
): Promise<TelegraphPostRow | null> {
  await ensureTelegraphTables();
  const res = await pgQuery<TelegraphPostRow>(
    `SELECT * FROM telegraph_posts WHERE account_id = $1 AND dedup_hash = $2 AND status = 'published' LIMIT 1`,
    [accountId, dedupHash],
    { safeMode: true, retries: 0 }
  ).catch(() => ({ rows: [] as TelegraphPostRow[] }));
  return res.rows?.[0] || null;
}

export async function saveTelegraphPostRecord(params: {
  accountId: string;
  userId: string;
  path: string;
  url: string;
  title: string;
  plainText: string;
  coverUrl?: string;
  views?: number;
  sourceType?: 'editor' | 'scenario' | 'test';
  dedupHash: string;
}): Promise<TelegraphPostRow> {
  await ensureTelegraphTables();
  const nowIso = new Date().toISOString();
  const row: TelegraphPostRow = {
    id: `tgphp_${crypto.randomBytes(6).toString('hex')}`,
    account_id: params.accountId,
    user_id: normalizeUserId(params.userId),
    path: params.path,
    url: params.url,
    title: String(params.title || '').trim().slice(0, 256),
    plain_text: String(params.plainText || '').slice(0, 4000),
    cover_url: isSafeTelegraphUrl(params.coverUrl || '') ? String(params.coverUrl).trim().slice(0, 500) : '',
    views: Math.max(0, Number(params.views || 0)),
    source_type: params.sourceType || 'editor',
    dedup_hash: params.dedupHash,
    status: 'published',
    published_at: nowIso,
    created_at: nowIso,
    updated_at: nowIso
  };

  await pgQuery(
    `INSERT INTO telegraph_posts (
      id, account_id, user_id, path, url, title, plain_text, cover_url,
      views, source_type, dedup_hash, status, published_at, created_at, updated_at
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
    [
      row.id, row.account_id, row.user_id, row.path, row.url, row.title,
      row.plain_text, row.cover_url, row.views, row.source_type, row.dedup_hash,
      row.status, row.published_at, row.created_at, row.updated_at
    ],
    { safeMode: false, retries: 2 }
  );

  try {
    const db = await getPgDB();
    db.runLocal(
      `INSERT OR REPLACE INTO telegraph_posts (
        id, account_id, user_id, path, url, title, plain_text, cover_url,
        views, source_type, dedup_hash, status, published_at, created_at, updated_at
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        row.id, row.account_id, row.user_id, row.path, row.url, row.title,
        row.plain_text, row.cover_url, row.views, row.source_type, row.dedup_hash,
        row.status, row.published_at, row.created_at, row.updated_at
      ]
    );
    savePgDB();
  } catch {}

  return row;
}

export async function listTelegraphPostsForAccount(accountId: string, limit = 50): Promise<TelegraphPostRow[]> {
  await ensureTelegraphTables();
  const safeLimit = Math.min(200, Math.max(1, Number(limit) || 50));
  const res = await pgQuery<TelegraphPostRow>(
    `SELECT * FROM telegraph_posts
     WHERE account_id = $1 AND status = 'published'
     ORDER BY published_at DESC
     LIMIT $2`,
    [accountId, safeLimit],
    { safeMode: true, retries: 1 }
  ).catch(() => ({ rows: [] as TelegraphPostRow[] }));
  return res.rows || [];
}

export async function getTelegraphPostByIdInScope(rawUserId: string, postId: string): Promise<TelegraphPostRow | null> {
  await ensureTelegraphTables();
  const userId = normalizeUserId(rawUserId);
  if (!userId || !postId) return null;
  const scope = await resolveUserTeamScope(userId);
  const allowedSet = new Set(scope.memberIds.map((id) => normalizeUserId(id)));

  const res = await pgQuery<TelegraphPostRow>(
    `SELECT p.* FROM telegraph_posts p WHERE p.id = $1 AND p.status = 'published' LIMIT 1`,
    [postId],
    { safeMode: true, retries: 1 }
  ).catch(() => ({ rows: [] as TelegraphPostRow[] }));
  const row = res.rows?.[0];
  if (!row) return null;
  if (!allowedSet.has(normalizeUserId(row.user_id))) {
    const acc = await getTelegraphAccountByIdInScope(userId, row.account_id);
    if (!acc) return null;
  }
  return row;
}

export async function updateTelegraphPostStats(
  postId: string,
  patch: Partial<{ title: string; plainText: string; coverUrl: string; views: number; status: 'published' | 'deleted' }>
): Promise<void> {
  await ensureTelegraphTables();
  const sets: string[] = [];
  const params: any[] = [];
  let idx = 1;
  if (patch.title !== undefined) { sets.push(`title=$${idx++}`); params.push(patch.title.slice(0, 256)); }
  if (patch.plainText !== undefined) { sets.push(`plain_text=$${idx++}`); params.push(patch.plainText.slice(0, 4000)); }
  if (patch.coverUrl !== undefined) { sets.push(`cover_url=$${idx++}`); params.push(patch.coverUrl.slice(0, 500)); }
  if (patch.views !== undefined) { sets.push(`views=$${idx++}`); params.push(Math.max(0, Number(patch.views || 0))); }
  if (patch.status !== undefined) { sets.push(`status=$${idx++}`); params.push(patch.status); }
  sets.push(`updated_at=$${idx++}`);
  params.push(new Date().toISOString());
  params.push(postId);

  await pgQuery(`UPDATE telegraph_posts SET ${sets.join(', ')} WHERE id = $${idx}`, params, { safeMode: false, retries: 1 }).catch(() => null);
}
