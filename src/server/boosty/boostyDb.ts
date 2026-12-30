import crypto from 'crypto';
import { getPgDB, normalizeUserId, pgQuery, savePgDB } from '../db/postgres';
import { resolveUserTeamScope } from '../vk/vkDb';
import { decryptChannelSecret, encryptChannelSecret } from '../crosspost/platforms/platformTypes';
import { buildBoostyNewPostUrl, buildBoostyProfileUrl } from './boostyClient';
import type { BoostyAccessLevel } from './boostyContentBuilder';

export type BoostyPublishMode = 'converter' | 'webhook';

export interface BoostyAccountRow {
  id: string;
  user_id: string;
  slug: string;
  display_name: string;
  description: string;
  avatar_url: string;
  cover_url: string;
  followers_count: number;
  subscribers_count: number;
  post_count: number;
  publish_mode: BoostyPublishMode;
  webhook_url: string;
  webhook_secret_encrypted: string;
  default_tags: string;
  default_access_level: BoostyAccessLevel;
  default_price_rub: number;
  default_include_source: number;
  default_disable_comments: number;
  is_selected: number;
  status: 'active' | 'error';
  last_check_message: string;
  last_checked_at: string;
  created_at: string;
  updated_at: string;
}

export interface BoostyPublicAccount {
  id: string;
  slug: string;
  displayName: string;
  description: string;
  avatarUrl: string;
  coverUrl: string;
  profileUrl: string;
  newPostUrl: string;
  followersCount: number;
  subscribersCount: number;
  postCount: number;
  publishMode: BoostyPublishMode;
  webhookUrl: string;
  hasWebhookSecret: boolean;
  defaultTags: string;
  defaultAccessLevel: BoostyAccessLevel;
  defaultPriceRub: number;
  defaultIncludeSource: boolean;
  defaultDisableComments: boolean;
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

export interface BoostyPostRow {
  id: string;
  account_id: string;
  user_id: string;
  slug: string;
  remote_post_id: string;
  url: string;
  title: string;
  body_text: string;
  teaser_text: string;
  cover_url: string;
  images_json: string;
  tags: string;
  access_level: BoostyAccessLevel;
  price_rub: number;
  source_type: 'editor' | 'scenario' | 'test';
  publish_mode: BoostyPublishMode;
  dedup_hash: string;
  status: 'published' | 'prepared' | 'deleted';
  published_at: string;
  created_at: string;
  updated_at: string;
}

let boostyTablesReady = false;

export function decryptBoostySecret(row: BoostyAccountRow): string {
  if (!row.webhook_secret_encrypted) return '';
  return decryptChannelSecret(row.webhook_secret_encrypted);
}

function normalizeAccessLevel(raw: unknown): BoostyAccessLevel {
  return raw === 'subscribers' || raw === 'paid' ? raw : 'public';
}

export async function ensureBoostyTables(): Promise<void> {
  if (boostyTablesReady) return;
  const ddls = [
    `CREATE TABLE IF NOT EXISTS boosty_accounts (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      slug TEXT NOT NULL,
      display_name TEXT DEFAULT '',
      description TEXT DEFAULT '',
      avatar_url TEXT DEFAULT '',
      cover_url TEXT DEFAULT '',
      followers_count INT4 DEFAULT 0,
      subscribers_count INT4 DEFAULT 0,
      post_count INT4 DEFAULT 0,
      publish_mode TEXT NOT NULL DEFAULT 'converter',
      webhook_url TEXT DEFAULT '',
      webhook_secret_encrypted TEXT DEFAULT '',
      default_tags TEXT DEFAULT '',
      default_access_level TEXT NOT NULL DEFAULT 'public',
      default_price_rub INT4 DEFAULT 0,
      default_include_source INT4 DEFAULT 0,
      default_disable_comments INT4 DEFAULT 0,
      is_selected INT4 DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'active',
      last_check_message TEXT DEFAULT '',
      last_checked_at TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );`,
    `CREATE TABLE IF NOT EXISTS boosty_posts (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      slug TEXT NOT NULL,
      remote_post_id TEXT DEFAULT '',
      url TEXT DEFAULT '',
      title TEXT NOT NULL,
      body_text TEXT DEFAULT '',
      teaser_text TEXT DEFAULT '',
      cover_url TEXT DEFAULT '',
      images_json TEXT DEFAULT '[]',
      tags TEXT DEFAULT '',
      access_level TEXT NOT NULL DEFAULT 'public',
      price_rub INT4 DEFAULT 0,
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
    boostyTablesReady = true;
  } catch {}
}

export function mapBoostyRowToPublic(
  r: BoostyAccountRow,
  userId: string,
  postsCount: number,
  memberNameById?: Map<string, string>,
  teamName?: string
): BoostyPublicAccount {
  const isOwn = normalizeUserId(r.user_id) === normalizeUserId(userId);
  return {
    id: String(r.id),
    slug: String(r.slug || ''),
    displayName: String(r.display_name || r.slug || 'Boosty'),
    description: String(r.description || ''),
    avatarUrl: String(r.avatar_url || ''),
    coverUrl: String(r.cover_url || ''),
    profileUrl: buildBoostyProfileUrl(r.slug),
    newPostUrl: buildBoostyNewPostUrl(r.slug),
    followersCount: Number(r.followers_count || 0),
    subscribersCount: Number(r.subscribers_count || 0),
    postCount: Number(r.post_count || 0),
    publishMode: r.publish_mode === 'webhook' ? 'webhook' : 'converter',
    webhookUrl: String(r.webhook_url || ''),
    hasWebhookSecret: Boolean(r.webhook_secret_encrypted),
    defaultTags: String(r.default_tags || ''),
    defaultAccessLevel: normalizeAccessLevel(r.default_access_level),
    defaultPriceRub: Number(r.default_price_rub || 0),
    defaultIncludeSource: Number(r.default_include_source) === 1,
    defaultDisableComments: Number(r.default_disable_comments) === 1,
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

export async function createBoostyAccountRecord(params: {
  userId: string;
  slug: string;
  displayName?: string;
  description?: string;
  avatarUrl?: string;
  coverUrl?: string;
  followersCount?: number;
  subscribersCount?: number;
  postCount?: number;
  publishMode?: BoostyPublishMode;
  webhookUrl?: string;
  webhookSecret?: string;
  defaultTags?: string;
  defaultAccessLevel?: BoostyAccessLevel;
  defaultPriceRub?: number;
  defaultIncludeSource?: boolean;
  defaultDisableComments?: boolean;
  lastCheckMessage?: string;
}): Promise<BoostyAccountRow> {
  await ensureBoostyTables();
  const nowIso = new Date().toISOString();
  const publishMode: BoostyPublishMode =
    params.publishMode === 'webhook' && params.webhookUrl ? 'webhook' : 'converter';
  const defaultAccessLevel = normalizeAccessLevel(params.defaultAccessLevel);
  const row: BoostyAccountRow = {
    id: `bsty_${crypto.randomBytes(6).toString('hex')}`,
    user_id: normalizeUserId(params.userId),
    slug: String(params.slug || '').trim().slice(0, 80),
    display_name: String(params.displayName || params.slug || 'Boosty').trim().slice(0, 120),
    description: String(params.description || '').trim().slice(0, 500),
    avatar_url: String(params.avatarUrl || '').trim().slice(0, 500),
    cover_url: String(params.coverUrl || '').trim().slice(0, 500),
    followers_count: Number(params.followersCount || 0) || 0,
    subscribers_count: Number(params.subscribersCount || 0) || 0,
    post_count: Number(params.postCount || 0) || 0,
    publish_mode: publishMode,
    webhook_url: String(params.webhookUrl || '').trim().slice(0, 400),
    webhook_secret_encrypted: params.webhookSecret?.trim()
      ? encryptChannelSecret(params.webhookSecret.trim())
      : '',
    default_tags: String(params.defaultTags || '').trim().slice(0, 240),
    default_access_level: defaultAccessLevel,
    default_price_rub:
      defaultAccessLevel === 'paid' && Number(params.defaultPriceRub) > 0
        ? Math.min(100000, Math.round(Number(params.defaultPriceRub)))
        : 0,
    default_include_source: params.defaultIncludeSource ? 1 : 0,
    default_disable_comments: params.defaultDisableComments ? 1 : 0,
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
    `INSERT INTO boosty_accounts (
      id, user_id, slug, display_name, description, avatar_url, cover_url,
      followers_count, subscribers_count, post_count, publish_mode, webhook_url,
      webhook_secret_encrypted, default_tags, default_access_level, default_price_rub,
      default_include_source, default_disable_comments, is_selected, status,
      last_check_message, last_checked_at, created_at, updated_at
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24)`,
    [
      row.id, row.user_id, row.slug, row.display_name, row.description, row.avatar_url, row.cover_url,
      row.followers_count, row.subscribers_count, row.post_count, row.publish_mode, row.webhook_url,
      row.webhook_secret_encrypted, row.default_tags, row.default_access_level, row.default_price_rub,
      row.default_include_source, row.default_disable_comments, row.is_selected, row.status,
      row.last_check_message, row.last_checked_at, row.created_at, row.updated_at
    ],
    { safeMode: false, retries: 2 }
  );

  try {
    const db = await getPgDB();
    db.runLocal(
      `INSERT OR REPLACE INTO boosty_accounts (
        id, user_id, slug, display_name, description, avatar_url, cover_url,
        followers_count, subscribers_count, post_count, publish_mode, webhook_url,
        webhook_secret_encrypted, default_tags, default_access_level, default_price_rub,
        default_include_source, default_disable_comments, is_selected, status,
        last_check_message, last_checked_at, created_at, updated_at
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        row.id, row.user_id, row.slug, row.display_name, row.description, row.avatar_url, row.cover_url,
        row.followers_count, row.subscribers_count, row.post_count, row.publish_mode, row.webhook_url,
        row.webhook_secret_encrypted, row.default_tags, row.default_access_level, row.default_price_rub,
        row.default_include_source, row.default_disable_comments, row.is_selected, row.status,
        row.last_check_message, row.last_checked_at, row.created_at, row.updated_at
      ]
    );
    savePgDB();
  } catch {}

  return row;
}

export async function updateBoostyAccountRecord(
  accountId: string,
  patch: Partial<{
    displayName: string;
    description: string;
    avatarUrl: string;
    coverUrl: string;
    followersCount: number;
    subscribersCount: number;
    postCount: number;
    publishMode: BoostyPublishMode;
    webhookUrl: string;
    webhookSecret: string;
    clearWebhookSecret: boolean;
    defaultTags: string;
    defaultAccessLevel: BoostyAccessLevel;
    defaultPriceRub: number;
    defaultIncludeSource: boolean;
    defaultDisableComments: boolean;
    isSelected: boolean;
    status: 'active' | 'error';
    lastCheckMessage: string;
    lastCheckedAt: string;
  }>
): Promise<BoostyAccountRow | null> {
  await ensureBoostyTables();
  const res = await pgQuery<BoostyAccountRow>(`SELECT * FROM boosty_accounts WHERE id = $1 LIMIT 1`, [accountId], {
    safeMode: true,
    retries: 1
  }).catch(() => ({ rows: [] as BoostyAccountRow[] }));
  const current = res.rows?.[0];
  if (!current) return null;

  const nextWebhookUrl = patch.webhookUrl !== undefined ? String(patch.webhookUrl).trim().slice(0, 400) : current.webhook_url;
  const nextPublishMode: BoostyPublishMode =
    patch.publishMode === 'webhook' && nextWebhookUrl
      ? 'webhook'
      : patch.publishMode === 'converter'
      ? 'converter'
      : current.publish_mode;
  const nextAccessLevel =
    patch.defaultAccessLevel !== undefined
      ? normalizeAccessLevel(patch.defaultAccessLevel)
      : normalizeAccessLevel(current.default_access_level);

  const next: BoostyAccountRow = {
    ...current,
    display_name: patch.displayName !== undefined ? String(patch.displayName).trim().slice(0, 120) : current.display_name,
    description: patch.description !== undefined ? String(patch.description).trim().slice(0, 500) : current.description,
    avatar_url: patch.avatarUrl !== undefined ? String(patch.avatarUrl).trim().slice(0, 500) : current.avatar_url,
    cover_url: patch.coverUrl !== undefined ? String(patch.coverUrl).trim().slice(0, 500) : current.cover_url,
    followers_count: patch.followersCount !== undefined ? Number(patch.followersCount || 0) : current.followers_count,
    subscribers_count: patch.subscribersCount !== undefined ? Number(patch.subscribersCount || 0) : current.subscribers_count,
    post_count: patch.postCount !== undefined ? Number(patch.postCount || 0) : current.post_count,
    publish_mode: nextPublishMode,
    webhook_url: nextWebhookUrl,
    webhook_secret_encrypted: patch.clearWebhookSecret
      ? ''
      : patch.webhookSecret !== undefined && patch.webhookSecret.trim()
      ? encryptChannelSecret(patch.webhookSecret.trim())
      : current.webhook_secret_encrypted,
    default_tags: patch.defaultTags !== undefined ? String(patch.defaultTags).trim().slice(0, 240) : current.default_tags,
    default_access_level: nextAccessLevel,
    default_price_rub:
      nextAccessLevel === 'paid'
        ? Math.min(100000, Math.max(0, Math.round(Number(patch.defaultPriceRub ?? current.default_price_rub) || 0)))
        : 0,
    default_include_source:
      patch.defaultIncludeSource !== undefined ? (patch.defaultIncludeSource ? 1 : 0) : current.default_include_source,
    default_disable_comments:
      patch.defaultDisableComments !== undefined ? (patch.defaultDisableComments ? 1 : 0) : current.default_disable_comments,
    is_selected: patch.isSelected !== undefined ? (patch.isSelected ? 1 : 0) : current.is_selected,
    status: patch.status || current.status,
    last_check_message:
      patch.lastCheckMessage !== undefined ? String(patch.lastCheckMessage).slice(0, 240) : current.last_check_message,
    last_checked_at: patch.lastCheckedAt || current.last_checked_at,
    updated_at: new Date().toISOString()
  };

  await pgQuery(
    `UPDATE boosty_accounts SET
      display_name=$1, description=$2, avatar_url=$3, cover_url=$4,
      followers_count=$5, subscribers_count=$6, post_count=$7, publish_mode=$8,
      webhook_url=$9, webhook_secret_encrypted=$10, default_tags=$11,
      default_access_level=$12, default_price_rub=$13, default_include_source=$14,
      default_disable_comments=$15, is_selected=$16, status=$17,
      last_check_message=$18, last_checked_at=$19, updated_at=$20
     WHERE id=$21`,
    [
      next.display_name, next.description, next.avatar_url, next.cover_url,
      next.followers_count, next.subscribers_count, next.post_count, next.publish_mode,
      next.webhook_url, next.webhook_secret_encrypted, next.default_tags,
      next.default_access_level, next.default_price_rub, next.default_include_source,
      next.default_disable_comments, next.is_selected, next.status,
      next.last_check_message, next.last_checked_at, next.updated_at, next.id
    ],
    { safeMode: false, retries: 2 }
  );

  try {
    const db = await getPgDB();
    db.runLocal(
      `UPDATE boosty_accounts SET
        display_name=?, description=?, avatar_url=?, cover_url=?,
        followers_count=?, subscribers_count=?, post_count=?, publish_mode=?,
        webhook_url=?, webhook_secret_encrypted=?, default_tags=?,
        default_access_level=?, default_price_rub=?, default_include_source=?,
        default_disable_comments=?, is_selected=?, status=?,
        last_check_message=?, last_checked_at=?, updated_at=?
       WHERE id=?`,
      [
        next.display_name, next.description, next.avatar_url, next.cover_url,
        next.followers_count, next.subscribers_count, next.post_count, next.publish_mode,
        next.webhook_url, next.webhook_secret_encrypted, next.default_tags,
        next.default_access_level, next.default_price_rub, next.default_include_source,
        next.default_disable_comments, next.is_selected, next.status,
        next.last_check_message, next.last_checked_at, next.updated_at, next.id
      ]
    );
    savePgDB();
  } catch {}

  return next;
}

export async function deleteBoostyAccountRecord(
  accountId: string,
  actorUserId: string
): Promise<{ ok: boolean; status?: number; error?: string }> {
  await ensureBoostyTables();
  const userId = normalizeUserId(actorUserId);
  const res = await pgQuery<BoostyAccountRow>(`SELECT id, user_id FROM boosty_accounts WHERE id = $1 LIMIT 1`, [accountId], {
    safeMode: true,
    retries: 1
  }).catch(() => ({ rows: [] as BoostyAccountRow[] }));
  const current = res.rows?.[0];
  if (!current) return { ok: false, status: 404, error: 'Блог Boosty не найден.' };
  if (normalizeUserId(current.user_id) !== userId) {
    return { ok: false, status: 403, error: 'Удалять блог может только владелец.' };
  }
  await pgQuery(`DELETE FROM boosty_posts WHERE account_id = $1`, [accountId], { safeMode: false, retries: 1 }).catch(() => null);
  await pgQuery(`DELETE FROM boosty_accounts WHERE id = $1`, [accountId], { safeMode: false, retries: 1 }).catch(() => null);
  try {
    const db = await getPgDB();
    db.runLocal(`DELETE FROM boosty_posts WHERE account_id = ?`, [accountId]);
    db.runLocal(`DELETE FROM boosty_accounts WHERE id = ?`, [accountId]);
    savePgDB();
  } catch {}
  return { ok: true };
}

export async function listBoostyAccountsInScope(rawUserId: string): Promise<BoostyPublicAccount[]> {
  await ensureBoostyTables();
  const userId = normalizeUserId(rawUserId);
  if (!userId) return [];

  const scope = await resolveUserTeamScope(userId);
  const allowedIds = Array.from(new Set(scope.memberIds.map((id) => normalizeUserId(id)).filter(Boolean)));
  if (!allowedIds.length) return [];

  const ph = allowedIds.map((_, i) => `$${i + 1}`).join(',');
  const res = await pgQuery<BoostyAccountRow>(
    `SELECT * FROM boosty_accounts WHERE user_id IN (${ph}) ORDER BY created_at DESC`,
    allowedIds,
    { safeMode: true, retries: 1 }
  ).catch(() => ({ rows: [] as BoostyAccountRow[] }));

  const rows = res.rows || [];
  if (!rows.length) return [];

  const ids = rows.map((r) => r.id);
  const idPh = ids.map((_, i) => `$${i + 1}`).join(',');
  const cntRes = await pgQuery<{ account_id: string; cnt: string }>(
    `SELECT account_id, COUNT(*)::text AS cnt FROM boosty_posts
     WHERE account_id IN (${idPh}) AND status IN ('published', 'prepared')
     GROUP BY account_id`,
    ids,
    { safeMode: true, retries: 0 }
  ).catch(() => ({ rows: [] as { account_id: string; cnt: string }[] }));

  const countMap = new Map<string, number>();
  for (const c of cntRes.rows || []) countMap.set(String(c.account_id), Number(c.cnt || 0));

  return rows.map((r) =>
    mapBoostyRowToPublic(r, userId, countMap.get(String(r.id)) || 0, scope.memberNameById, scope.teamName)
  );
}

export async function getBoostyAccountByIdInScope(rawUserId: string, accountId: string): Promise<BoostyAccountRow | null> {
  await ensureBoostyTables();
  const userId = normalizeUserId(rawUserId);
  if (!userId || !accountId) return null;
  const scope = await resolveUserTeamScope(userId);
  const allowedSet = new Set(scope.memberIds.map((id) => normalizeUserId(id)));

  const res = await pgQuery<BoostyAccountRow>(`SELECT * FROM boosty_accounts WHERE id = $1 LIMIT 1`, [accountId], {
    safeMode: true,
    retries: 1
  }).catch(() => ({ rows: [] as BoostyAccountRow[] }));
  const row = res.rows?.[0];
  if (!row || !allowedSet.has(normalizeUserId(row.user_id))) return null;
  return row;
}

export function computeBoostyDedupHash(accountId: string, title: string, plainText: string): string {
  return crypto
    .createHash('sha256')
    .update(`${accountId}|${title.toLowerCase()}|${plainText.slice(0, 300).toLowerCase()}`)
    .digest('hex')
    .slice(0, 24);
}

export async function findDuplicateBoostyPost(accountId: string, dedupHash: string): Promise<BoostyPostRow | null> {
  await ensureBoostyTables();
  const res = await pgQuery<BoostyPostRow>(
    `SELECT * FROM boosty_posts WHERE account_id = $1 AND dedup_hash = $2 AND status IN ('published', 'prepared') LIMIT 1`,
    [accountId, dedupHash],
    { safeMode: true, retries: 0 }
  ).catch(() => ({ rows: [] as BoostyPostRow[] }));
  return res.rows?.[0] || null;
}

export async function saveBoostyPostRecord(params: {
  accountId: string;
  userId: string;
  slug: string;
  remotePostId?: string;
  url?: string;
  title: string;
  bodyText: string;
  teaserText?: string;
  coverUrl?: string;
  images?: string[];
  tags?: string;
  accessLevel: BoostyAccessLevel;
  priceRub?: number;
  sourceType?: 'editor' | 'scenario' | 'test';
  publishMode: BoostyPublishMode;
  status: 'published' | 'prepared';
  dedupHash: string;
}): Promise<BoostyPostRow> {
  await ensureBoostyTables();
  const nowIso = new Date().toISOString();
  const row: BoostyPostRow = {
    id: `bstyp_${crypto.randomBytes(6).toString('hex')}`,
    account_id: params.accountId,
    user_id: normalizeUserId(params.userId),
    slug: String(params.slug || '').slice(0, 80),
    remote_post_id: String(params.remotePostId || '').slice(0, 120),
    url: String(params.url || '').slice(0, 500),
    title: String(params.title || '').slice(0, 240),
    body_text: String(params.bodyText || '').slice(0, 20000),
    teaser_text: String(params.teaserText || '').slice(0, 800),
    cover_url: String(params.coverUrl || '').slice(0, 500),
    images_json: JSON.stringify(Array.isArray(params.images) ? params.images.slice(0, 20) : []),
    tags: String(params.tags || '').slice(0, 240),
    access_level: normalizeAccessLevel(params.accessLevel),
    price_rub: Number(params.priceRub || 0) || 0,
    source_type: params.sourceType || 'editor',
    publish_mode: params.publishMode,
    dedup_hash: params.dedupHash,
    status: params.status,
    published_at: nowIso,
    created_at: nowIso,
    updated_at: nowIso
  };

  await pgQuery(
    `INSERT INTO boosty_posts (
      id, account_id, user_id, slug, remote_post_id, url, title, body_text, teaser_text,
      cover_url, images_json, tags, access_level, price_rub, source_type, publish_mode,
      dedup_hash, status, published_at, created_at, updated_at
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)`,
    [
      row.id, row.account_id, row.user_id, row.slug, row.remote_post_id, row.url, row.title,
      row.body_text, row.teaser_text, row.cover_url, row.images_json, row.tags, row.access_level,
      row.price_rub, row.source_type, row.publish_mode, row.dedup_hash, row.status,
      row.published_at, row.created_at, row.updated_at
    ],
    { safeMode: false, retries: 2 }
  );

  try {
    const db = await getPgDB();
    db.runLocal(
      `INSERT OR REPLACE INTO boosty_posts (
        id, account_id, user_id, slug, remote_post_id, url, title, body_text, teaser_text,
        cover_url, images_json, tags, access_level, price_rub, source_type, publish_mode,
        dedup_hash, status, published_at, created_at, updated_at
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        row.id, row.account_id, row.user_id, row.slug, row.remote_post_id, row.url, row.title,
        row.body_text, row.teaser_text, row.cover_url, row.images_json, row.tags, row.access_level,
        row.price_rub, row.source_type, row.publish_mode, row.dedup_hash, row.status,
        row.published_at, row.created_at, row.updated_at
      ]
    );
    savePgDB();
  } catch {}

  return row;
}

export async function listBoostyPostsForAccount(accountId: string, limit = 50): Promise<BoostyPostRow[]> {
  await ensureBoostyTables();
  const safeLimit = Math.min(200, Math.max(1, Number(limit) || 50));
  const res = await pgQuery<BoostyPostRow>(
    `SELECT * FROM boosty_posts WHERE account_id = $1 AND status IN ('published', 'prepared') ORDER BY published_at DESC LIMIT $2`,
    [accountId, safeLimit],
    { safeMode: true, retries: 1 }
  ).catch(() => ({ rows: [] as BoostyPostRow[] }));
  return res.rows || [];
}

export async function getBoostyPostByIdInScope(rawUserId: string, postId: string): Promise<BoostyPostRow | null> {
  await ensureBoostyTables();
  const userId = normalizeUserId(rawUserId);
  if (!userId || !postId) return null;
  const scope = await resolveUserTeamScope(userId);
  const allowedSet = new Set(scope.memberIds.map((id) => normalizeUserId(id)));

  const res = await pgQuery<BoostyPostRow>(
    `SELECT * FROM boosty_posts WHERE id = $1 AND status IN ('published', 'prepared') LIMIT 1`,
    [postId],
    { safeMode: true, retries: 1 }
  ).catch(() => ({ rows: [] as BoostyPostRow[] }));
  const row = res.rows?.[0];
  if (!row) return null;
  if (!allowedSet.has(normalizeUserId(row.user_id))) {
    const acc = await getBoostyAccountByIdInScope(userId, row.account_id);
    if (!acc) return null;
  }
  return row;
}

export async function deleteBoostyPostSoft(postId: string): Promise<void> {
  await ensureBoostyTables();
  await pgQuery(`UPDATE boosty_posts SET status='deleted', updated_at=$1 WHERE id=$2`, [
    new Date().toISOString(),
    postId
  ], { safeMode: false, retries: 1 }).catch(() => null);
}
