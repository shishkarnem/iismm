import crypto from 'crypto';
import { getPgDB, normalizeUserId, pgQuery, savePgDB } from '../db/postgres';
import { resolveUserTeamScope } from '../vk/vkDb';
import { decryptChannelSecret, encryptChannelSecret } from '../crosspost/platforms/platformTypes';
import { buildBastyonProfileUrl } from './bastyonRpc';

export type BastyonPublishMode = 'converter' | 'webhook';

export interface BastyonAccountRow {
  id: string;
  user_id: string;
  handle: string;
  address: string;
  display_name: string;
  about: string;
  avatar_url: string;
  subscribers_count: number;
  reputation: number;
  post_count: number;
  publish_mode: BastyonPublishMode;
  rpc_url: string;
  webhook_url: string;
  webhook_secret_encrypted: string;
  default_tags: string;
  default_lang: 'ru' | 'en';
  default_include_source: number;
  is_selected: number;
  status: 'active' | 'error';
  last_check_message: string;
  last_checked_at: string;
  created_at: string;
  updated_at: string;
}

export interface BastyonPublicAccount {
  id: string;
  handle: string;
  address: string;
  displayName: string;
  about: string;
  avatarUrl: string;
  profileUrl: string;
  subscribersCount: number;
  reputation: number;
  postCount: number;
  publishMode: BastyonPublishMode;
  rpcUrl: string;
  webhookUrl: string;
  hasWebhookSecret: boolean;
  defaultTags: string;
  defaultLang: 'ru' | 'en';
  defaultIncludeSource: boolean;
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

export interface BastyonPostRow {
  id: string;
  account_id: string;
  user_id: string;
  handle: string;
  txid: string;
  url: string;
  caption: string;
  message_markdown: string;
  cover_url: string;
  images_json: string;
  tags: string;
  lang: 'ru' | 'en';
  source_type: 'editor' | 'scenario' | 'test';
  publish_mode: BastyonPublishMode;
  dedup_hash: string;
  status: 'published' | 'prepared' | 'deleted';
  published_at: string;
  created_at: string;
  updated_at: string;
}

let bastyonTablesReady = false;

export function decryptBastyonSecret(row: BastyonAccountRow): string {
  if (!row.webhook_secret_encrypted) return '';
  return decryptChannelSecret(row.webhook_secret_encrypted);
}

export async function ensureBastyonTables(): Promise<void> {
  if (bastyonTablesReady) return;
  const ddls = [
    `CREATE TABLE IF NOT EXISTS bastyon_accounts (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      handle TEXT NOT NULL,
      address TEXT DEFAULT '',
      display_name TEXT DEFAULT '',
      about TEXT DEFAULT '',
      avatar_url TEXT DEFAULT '',
      subscribers_count INT4 DEFAULT 0,
      reputation REAL DEFAULT 0,
      post_count INT4 DEFAULT 0,
      publish_mode TEXT NOT NULL DEFAULT 'converter',
      rpc_url TEXT DEFAULT '',
      webhook_url TEXT DEFAULT '',
      webhook_secret_encrypted TEXT DEFAULT '',
      default_tags TEXT DEFAULT '',
      default_lang TEXT NOT NULL DEFAULT 'ru',
      default_include_source INT4 DEFAULT 0,
      is_selected INT4 DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'active',
      last_check_message TEXT DEFAULT '',
      last_checked_at TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );`,
    `CREATE TABLE IF NOT EXISTS bastyon_posts (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      handle TEXT NOT NULL,
      txid TEXT DEFAULT '',
      url TEXT DEFAULT '',
      caption TEXT NOT NULL,
      message_markdown TEXT DEFAULT '',
      cover_url TEXT DEFAULT '',
      images_json TEXT DEFAULT '[]',
      tags TEXT DEFAULT '',
      lang TEXT NOT NULL DEFAULT 'ru',
      source_type TEXT DEFAULT 'editor',
      publish_mode TEXT NOT NULL DEFAULT 'converter',
      dedup_hash TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'prepared',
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
    bastyonTablesReady = true;
  } catch {}
}

export function mapBastyonRowToPublic(
  r: BastyonAccountRow,
  userId: string,
  postsCount: number,
  memberNameById?: Map<string, string>,
  teamName?: string
): BastyonPublicAccount {
  const isOwn = normalizeUserId(r.user_id) === normalizeUserId(userId);
  return {
    id: String(r.id),
    handle: String(r.handle || ''),
    address: String(r.address || ''),
    displayName: String(r.display_name || r.handle || r.address || 'Bastyon'),
    about: String(r.about || ''),
    avatarUrl: String(r.avatar_url || ''),
    profileUrl: buildBastyonProfileUrl(r.handle, r.address),
    subscribersCount: Number(r.subscribers_count || 0),
    reputation: Number(r.reputation || 0),
    postCount: Number(r.post_count || 0),
    publishMode: r.publish_mode === 'webhook' ? 'webhook' : 'converter',
    rpcUrl: String(r.rpc_url || ''),
    webhookUrl: String(r.webhook_url || ''),
    hasWebhookSecret: Boolean(r.webhook_secret_encrypted),
    defaultTags: String(r.default_tags || ''),
    defaultLang: r.default_lang === 'en' ? 'en' : 'ru',
    defaultIncludeSource: Number(r.default_include_source) === 1,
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

export async function createBastyonAccountRecord(params: {
  userId: string;
  handle: string;
  address?: string;
  displayName?: string;
  about?: string;
  avatarUrl?: string;
  subscribersCount?: number;
  reputation?: number;
  postCount?: number;
  publishMode?: BastyonPublishMode;
  rpcUrl?: string;
  webhookUrl?: string;
  webhookSecret?: string;
  defaultTags?: string;
  defaultLang?: 'ru' | 'en';
  defaultIncludeSource?: boolean;
  lastCheckMessage?: string;
}): Promise<BastyonAccountRow> {
  await ensureBastyonTables();
  const nowIso = new Date().toISOString();
  const publishMode: BastyonPublishMode =
    params.publishMode === 'webhook' && params.webhookUrl ? 'webhook' : 'converter';
  const row: BastyonAccountRow = {
    id: `bst_${crypto.randomBytes(6).toString('hex')}`,
    user_id: normalizeUserId(params.userId),
    handle: String(params.handle || params.address || '').trim().slice(0, 60),
    address: String(params.address || '').trim().slice(0, 60),
    display_name: String(params.displayName || params.handle || params.address || 'Bastyon').trim().slice(0, 120),
    about: String(params.about || '').trim().slice(0, 500),
    avatar_url: String(params.avatarUrl || '').trim().slice(0, 500),
    subscribers_count: Number(params.subscribersCount || 0) || 0,
    reputation: Number(params.reputation || 0) || 0,
    post_count: Number(params.postCount || 0) || 0,
    publish_mode: publishMode,
    rpc_url: String(params.rpcUrl || '').trim().slice(0, 300),
    webhook_url: String(params.webhookUrl || '').trim().slice(0, 400),
    webhook_secret_encrypted: params.webhookSecret?.trim()
      ? encryptChannelSecret(params.webhookSecret.trim())
      : '',
    default_tags: String(params.defaultTags || '').trim().slice(0, 200),
    default_lang: params.defaultLang === 'en' ? 'en' : 'ru',
    default_include_source: params.defaultIncludeSource ? 1 : 0,
    is_selected: 1,
    status: 'active',
    last_check_message: String(
      params.lastCheckMessage ||
        (publishMode === 'webhook' ? 'Подключён (автопостинг через Webhook)' : 'Подключён (быстрый режим + конвертер)')
    ).slice(0, 240),
    last_checked_at: nowIso,
    created_at: nowIso,
    updated_at: nowIso
  };

  await pgQuery(
    `INSERT INTO bastyon_accounts (
      id, user_id, handle, address, display_name, about, avatar_url,
      subscribers_count, reputation, post_count, publish_mode, rpc_url, webhook_url,
      webhook_secret_encrypted, default_tags, default_lang, default_include_source,
      is_selected, status, last_check_message, last_checked_at, created_at, updated_at
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23)`,
    [
      row.id, row.user_id, row.handle, row.address, row.display_name, row.about, row.avatar_url,
      row.subscribers_count, row.reputation, row.post_count, row.publish_mode, row.rpc_url, row.webhook_url,
      row.webhook_secret_encrypted, row.default_tags, row.default_lang, row.default_include_source,
      row.is_selected, row.status, row.last_check_message, row.last_checked_at, row.created_at, row.updated_at
    ],
    { safeMode: false, retries: 2 }
  );

  try {
    const db = await getPgDB();
    db.runLocal(
      `INSERT OR REPLACE INTO bastyon_accounts (
        id, user_id, handle, address, display_name, about, avatar_url,
        subscribers_count, reputation, post_count, publish_mode, rpc_url, webhook_url,
        webhook_secret_encrypted, default_tags, default_lang, default_include_source,
        is_selected, status, last_check_message, last_checked_at, created_at, updated_at
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        row.id, row.user_id, row.handle, row.address, row.display_name, row.about, row.avatar_url,
        row.subscribers_count, row.reputation, row.post_count, row.publish_mode, row.rpc_url, row.webhook_url,
        row.webhook_secret_encrypted, row.default_tags, row.default_lang, row.default_include_source,
        row.is_selected, row.status, row.last_check_message, row.last_checked_at, row.created_at, row.updated_at
      ]
    );
    savePgDB();
  } catch {}

  return row;
}

export async function updateBastyonAccountRecord(
  accountId: string,
  patch: Partial<{
    handle: string;
    address: string;
    displayName: string;
    about: string;
    avatarUrl: string;
    subscribersCount: number;
    reputation: number;
    postCount: number;
    publishMode: BastyonPublishMode;
    rpcUrl: string;
    webhookUrl: string;
    webhookSecret: string;
    clearWebhookSecret: boolean;
    defaultTags: string;
    defaultLang: 'ru' | 'en';
    defaultIncludeSource: boolean;
    isSelected: boolean;
    status: 'active' | 'error';
    lastCheckMessage: string;
    lastCheckedAt: string;
  }>
): Promise<BastyonAccountRow | null> {
  await ensureBastyonTables();
  const res = await pgQuery<BastyonAccountRow>(`SELECT * FROM bastyon_accounts WHERE id = $1 LIMIT 1`, [accountId], {
    safeMode: true,
    retries: 1
  }).catch(() => ({ rows: [] as BastyonAccountRow[] }));
  const current = res.rows?.[0];
  if (!current) return null;

  const nextWebhookUrl = patch.webhookUrl !== undefined ? String(patch.webhookUrl).trim().slice(0, 400) : current.webhook_url;
  const nextPublishMode: BastyonPublishMode =
    patch.publishMode === 'webhook' && nextWebhookUrl
      ? 'webhook'
      : patch.publishMode === 'converter'
      ? 'converter'
      : current.publish_mode;

  const next: BastyonAccountRow = {
    ...current,
    handle: patch.handle !== undefined ? String(patch.handle).trim().slice(0, 60) : current.handle,
    address: patch.address !== undefined ? String(patch.address).trim().slice(0, 60) : current.address,
    display_name: patch.displayName !== undefined ? String(patch.displayName).trim().slice(0, 120) : current.display_name,
    about: patch.about !== undefined ? String(patch.about).trim().slice(0, 500) : current.about,
    avatar_url: patch.avatarUrl !== undefined ? String(patch.avatarUrl).trim().slice(0, 500) : current.avatar_url,
    subscribers_count: patch.subscribersCount !== undefined ? Number(patch.subscribersCount || 0) : current.subscribers_count,
    reputation: patch.reputation !== undefined ? Number(patch.reputation || 0) : current.reputation,
    post_count: patch.postCount !== undefined ? Number(patch.postCount || 0) : current.post_count,
    publish_mode: nextPublishMode,
    rpc_url: patch.rpcUrl !== undefined ? String(patch.rpcUrl).trim().slice(0, 300) : current.rpc_url,
    webhook_url: nextWebhookUrl,
    webhook_secret_encrypted: patch.clearWebhookSecret
      ? ''
      : patch.webhookSecret !== undefined && patch.webhookSecret.trim()
      ? encryptChannelSecret(patch.webhookSecret.trim())
      : current.webhook_secret_encrypted,
    default_tags: patch.defaultTags !== undefined ? String(patch.defaultTags).trim().slice(0, 200) : current.default_tags,
    default_lang: patch.defaultLang === 'en' ? 'en' : patch.defaultLang === 'ru' ? 'ru' : current.default_lang,
    default_include_source:
      patch.defaultIncludeSource !== undefined ? (patch.defaultIncludeSource ? 1 : 0) : current.default_include_source,
    is_selected: patch.isSelected !== undefined ? (patch.isSelected ? 1 : 0) : current.is_selected,
    status: patch.status || current.status,
    last_check_message:
      patch.lastCheckMessage !== undefined ? String(patch.lastCheckMessage).slice(0, 240) : current.last_check_message,
    last_checked_at: patch.lastCheckedAt || current.last_checked_at,
    updated_at: new Date().toISOString()
  };

  await pgQuery(
    `UPDATE bastyon_accounts SET
      handle=$1, address=$2, display_name=$3, about=$4, avatar_url=$5,
      subscribers_count=$6, reputation=$7, post_count=$8, publish_mode=$9, rpc_url=$10,
      webhook_url=$11, webhook_secret_encrypted=$12, default_tags=$13, default_lang=$14,
      default_include_source=$15, is_selected=$16, status=$17, last_check_message=$18,
      last_checked_at=$19, updated_at=$20
     WHERE id=$21`,
    [
      next.handle, next.address, next.display_name, next.about, next.avatar_url,
      next.subscribers_count, next.reputation, next.post_count, next.publish_mode, next.rpc_url,
      next.webhook_url, next.webhook_secret_encrypted, next.default_tags, next.default_lang,
      next.default_include_source, next.is_selected, next.status, next.last_check_message,
      next.last_checked_at, next.updated_at, next.id
    ],
    { safeMode: false, retries: 2 }
  );

  try {
    const db = await getPgDB();
    db.runLocal(
      `UPDATE bastyon_accounts SET
        handle=?, address=?, display_name=?, about=?, avatar_url=?,
        subscribers_count=?, reputation=?, post_count=?, publish_mode=?, rpc_url=?,
        webhook_url=?, webhook_secret_encrypted=?, default_tags=?, default_lang=?,
        default_include_source=?, is_selected=?, status=?, last_check_message=?,
        last_checked_at=?, updated_at=?
       WHERE id=?`,
      [
        next.handle, next.address, next.display_name, next.about, next.avatar_url,
        next.subscribers_count, next.reputation, next.post_count, next.publish_mode, next.rpc_url,
        next.webhook_url, next.webhook_secret_encrypted, next.default_tags, next.default_lang,
        next.default_include_source, next.is_selected, next.status, next.last_check_message,
        next.last_checked_at, next.updated_at, next.id
      ]
    );
    savePgDB();
  } catch {}

  return next;
}

export async function deleteBastyonAccountRecord(
  accountId: string,
  actorUserId: string
): Promise<{ ok: boolean; status?: number; error?: string }> {
  await ensureBastyonTables();
  const userId = normalizeUserId(actorUserId);
  const res = await pgQuery<BastyonAccountRow>(`SELECT id, user_id FROM bastyon_accounts WHERE id = $1 LIMIT 1`, [accountId], {
    safeMode: true,
    retries: 1
  }).catch(() => ({ rows: [] as BastyonAccountRow[] }));
  const current = res.rows?.[0];
  if (!current) return { ok: false, status: 404, error: 'Аккаунт Bastyon не найден.' };
  if (normalizeUserId(current.user_id) !== userId) {
    return { ok: false, status: 403, error: 'Удалять аккаунт может только владелец.' };
  }
  await pgQuery(`DELETE FROM bastyon_posts WHERE account_id = $1`, [accountId], { safeMode: false, retries: 1 }).catch(() => null);
  await pgQuery(`DELETE FROM bastyon_accounts WHERE id = $1`, [accountId], { safeMode: false, retries: 1 }).catch(() => null);
  try {
    const db = await getPgDB();
    db.runLocal(`DELETE FROM bastyon_posts WHERE account_id = ?`, [accountId]);
    db.runLocal(`DELETE FROM bastyon_accounts WHERE id = ?`, [accountId]);
    savePgDB();
  } catch {}
  return { ok: true };
}

export async function listBastyonAccountsInScope(rawUserId: string): Promise<BastyonPublicAccount[]> {
  await ensureBastyonTables();
  const userId = normalizeUserId(rawUserId);
  if (!userId) return [];

  const scope = await resolveUserTeamScope(userId);
  const allowedIds = Array.from(new Set(scope.memberIds.map((id) => normalizeUserId(id)).filter(Boolean)));
  if (!allowedIds.length) return [];

  const ph = allowedIds.map((_, i) => `$${i + 1}`).join(',');
  const res = await pgQuery<BastyonAccountRow>(
    `SELECT * FROM bastyon_accounts WHERE user_id IN (${ph}) ORDER BY created_at DESC`,
    allowedIds,
    { safeMode: true, retries: 1 }
  ).catch(() => ({ rows: [] as BastyonAccountRow[] }));

  const rows = res.rows || [];
  if (!rows.length) return [];

  const ids = rows.map((r) => r.id);
  const idPh = ids.map((_, i) => `$${i + 1}`).join(',');
  const cntRes = await pgQuery<{ account_id: string; cnt: string }>(
    `SELECT account_id, COUNT(*)::text AS cnt FROM bastyon_posts
     WHERE account_id IN (${idPh}) AND status IN ('published', 'prepared')
     GROUP BY account_id`,
    ids,
    { safeMode: true, retries: 0 }
  ).catch(() => ({ rows: [] as { account_id: string; cnt: string }[] }));

  const countMap = new Map<string, number>();
  for (const c of cntRes.rows || []) countMap.set(String(c.account_id), Number(c.cnt || 0));

  return rows.map((r) =>
    mapBastyonRowToPublic(r, userId, countMap.get(String(r.id)) || 0, scope.memberNameById, scope.teamName)
  );
}

export async function getBastyonAccountByIdInScope(rawUserId: string, accountId: string): Promise<BastyonAccountRow | null> {
  await ensureBastyonTables();
  const userId = normalizeUserId(rawUserId);
  if (!userId || !accountId) return null;
  const scope = await resolveUserTeamScope(userId);
  const allowedSet = new Set(scope.memberIds.map((id) => normalizeUserId(id)));

  const res = await pgQuery<BastyonAccountRow>(`SELECT * FROM bastyon_accounts WHERE id = $1 LIMIT 1`, [accountId], {
    safeMode: true,
    retries: 1
  }).catch(() => ({ rows: [] as BastyonAccountRow[] }));
  const row = res.rows?.[0];
  if (!row || !allowedSet.has(normalizeUserId(row.user_id))) return null;
  return row;
}

export function computeBastyonDedupHash(accountId: string, caption: string, plainText: string): string {
  return crypto
    .createHash('sha256')
    .update(`${accountId}|${caption.toLowerCase()}|${plainText.slice(0, 300).toLowerCase()}`)
    .digest('hex')
    .slice(0, 24);
}

export async function findDuplicateBastyonPost(accountId: string, dedupHash: string): Promise<BastyonPostRow | null> {
  await ensureBastyonTables();
  const res = await pgQuery<BastyonPostRow>(
    `SELECT * FROM bastyon_posts WHERE account_id = $1 AND dedup_hash = $2 AND status IN ('published', 'prepared') LIMIT 1`,
    [accountId, dedupHash],
    { safeMode: true, retries: 0 }
  ).catch(() => ({ rows: [] as BastyonPostRow[] }));
  return res.rows?.[0] || null;
}

export async function saveBastyonPostRecord(params: {
  accountId: string;
  userId: string;
  handle: string;
  txid?: string;
  url?: string;
  caption: string;
  messageMarkdown: string;
  coverUrl?: string;
  images?: string[];
  tags?: string;
  lang?: 'ru' | 'en';
  sourceType?: 'editor' | 'scenario' | 'test';
  publishMode: BastyonPublishMode;
  status: 'published' | 'prepared';
  dedupHash: string;
}): Promise<BastyonPostRow> {
  await ensureBastyonTables();
  const nowIso = new Date().toISOString();
  const row: BastyonPostRow = {
    id: `bstp_${crypto.randomBytes(6).toString('hex')}`,
    account_id: params.accountId,
    user_id: normalizeUserId(params.userId),
    handle: String(params.handle || '').slice(0, 60),
    txid: String(params.txid || '').slice(0, 120),
    url: String(params.url || '').slice(0, 500),
    caption: String(params.caption || '').slice(0, 200),
    message_markdown: String(params.messageMarkdown || '').slice(0, 16000),
    cover_url: String(params.coverUrl || '').slice(0, 500),
    images_json: JSON.stringify(Array.isArray(params.images) ? params.images.slice(0, 10) : []),
    tags: String(params.tags || '').slice(0, 200),
    lang: params.lang === 'en' ? 'en' : 'ru',
    source_type: params.sourceType || 'editor',
    publish_mode: params.publishMode,
    dedup_hash: params.dedupHash,
    status: params.status,
    published_at: nowIso,
    created_at: nowIso,
    updated_at: nowIso
  };

  await pgQuery(
    `INSERT INTO bastyon_posts (
      id, account_id, user_id, handle, txid, url, caption, message_markdown,
      cover_url, images_json, tags, lang, source_type, publish_mode,
      dedup_hash, status, published_at, created_at, updated_at
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)`,
    [
      row.id, row.account_id, row.user_id, row.handle, row.txid, row.url, row.caption, row.message_markdown,
      row.cover_url, row.images_json, row.tags, row.lang, row.source_type, row.publish_mode,
      row.dedup_hash, row.status, row.published_at, row.created_at, row.updated_at
    ],
    { safeMode: false, retries: 2 }
  );

  try {
    const db = await getPgDB();
    db.runLocal(
      `INSERT OR REPLACE INTO bastyon_posts (
        id, account_id, user_id, handle, txid, url, caption, message_markdown,
        cover_url, images_json, tags, lang, source_type, publish_mode,
        dedup_hash, status, published_at, created_at, updated_at
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        row.id, row.account_id, row.user_id, row.handle, row.txid, row.url, row.caption, row.message_markdown,
        row.cover_url, row.images_json, row.tags, row.lang, row.source_type, row.publish_mode,
        row.dedup_hash, row.status, row.published_at, row.created_at, row.updated_at
      ]
    );
    savePgDB();
  } catch {}

  return row;
}

export async function listBastyonPostsForAccount(accountId: string, limit = 50): Promise<BastyonPostRow[]> {
  await ensureBastyonTables();
  const safeLimit = Math.min(200, Math.max(1, Number(limit) || 50));
  const res = await pgQuery<BastyonPostRow>(
    `SELECT * FROM bastyon_posts WHERE account_id = $1 AND status IN ('published', 'prepared') ORDER BY published_at DESC LIMIT $2`,
    [accountId, safeLimit],
    { safeMode: true, retries: 1 }
  ).catch(() => ({ rows: [] as BastyonPostRow[] }));
  return res.rows || [];
}

export async function getBastyonPostByIdInScope(rawUserId: string, postId: string): Promise<BastyonPostRow | null> {
  await ensureBastyonTables();
  const userId = normalizeUserId(rawUserId);
  if (!userId || !postId) return null;
  const scope = await resolveUserTeamScope(userId);
  const allowedSet = new Set(scope.memberIds.map((id) => normalizeUserId(id)));

  const res = await pgQuery<BastyonPostRow>(
    `SELECT * FROM bastyon_posts WHERE id = $1 AND status IN ('published', 'prepared') LIMIT 1`,
    [postId],
    { safeMode: true, retries: 1 }
  ).catch(() => ({ rows: [] as BastyonPostRow[] }));
  const row = res.rows?.[0];
  if (!row) return null;
  if (!allowedSet.has(normalizeUserId(row.user_id))) {
    const acc = await getBastyonAccountByIdInScope(userId, row.account_id);
    if (!acc) return null;
  }
  return row;
}

export async function deleteBastyonPostSoft(postId: string): Promise<void> {
  await ensureBastyonTables();
  await pgQuery(`UPDATE bastyon_posts SET status='deleted', updated_at=$1 WHERE id=$2`, [
    new Date().toISOString(),
    postId
  ], { safeMode: false, retries: 1 }).catch(() => null);
}
