import crypto from 'crypto';
import { getPgDB, normalizeUserId, pgQuery, savePgDB } from '../db/postgres';
import { resolveUserTeamScope } from '../vk/vkDb';

export type DzenChannelMode = 'rss' | 'zen_sync_bot';

export interface DzenChannelRow {
  id: string;
  user_id: string;
  name: string;
  slug: string;
  description: string;
  author_name: string;
  category: string;
  adult: number;
  mode: DzenChannelMode;
  tg_channel_handle: string;
  dzen_channel_url: string;
  cover_url: string;
  is_selected: number;
  created_at: string;
  updated_at: string;
}

export interface DzenPublicChannel {
  id: string;
  name: string;
  slug: string;
  description: string;
  authorName: string;
  category: string;
  adult: boolean;
  mode: DzenChannelMode;
  tgChannelHandle: string;
  dzenChannelUrl: string;
  coverUrl: string;
  isSelected: boolean;
  ownerUserId: string;
  ownerName: string;
  isOwn: boolean;
  teamName: string;
  postsCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface DzenPostRow {
  id: string;
  channel_id: string;
  user_id: string;
  title: string;
  body_text: string;
  plain_text: string;
  cover_url: string;
  video_url: string;
  link_url: string;
  category: string;
  adult: number;
  source_type: 'editor' | 'scenario' | 'test';
  dedup_hash: string;
  status: 'published' | 'deleted';
  published_at: string;
  created_at: string;
}

export interface DzenVerificationConfig {
  metaToken: string;
  metaTagName: 'zen-verification' | 'yandex-verification';
  verificationFilename: string;
  verificationContent: string;
  updatedAt: string;
}

const DZEN_VERIFICATION_KEY = 'dzen_verification_config_v1';
let dzenTablesReady = false;

export const DZEN_DEFAULT_CATEGORIES = [
  'Новости',
  'Технологии',
  'Бизнес',
  'Маркетинг',
  'Психология',
  'Образование',
  'Юмор',
  'Здоровье',
  'Еда',
  'Путешествия',
  'Дом и уют',
  'Хобби',
  'Культура',
  'Наука'
];

export function sanitizeDzenSlug(raw: string): string {
  const map: Record<string, string> = {
    а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z',
    и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r',
    с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch',
    ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya'
  };
  const lowered = String(raw || '').toLowerCase().trim();
  let translit = '';
  for (const ch of lowered) {
    translit += map[ch] !== undefined ? map[ch] : ch;
  }
  const cleaned = translit
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return cleaned;
}

export function isValidDzenSlug(slug: string): boolean {
  return /^[a-z0-9][a-z0-9-]{2,60}$/.test(String(slug || ''));
}

export function isSafeHttpUrl(url: string): boolean {
  const clean = String(url || '').trim();
  if (!clean) return false;
  try {
    const parsed = new URL(clean);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function stripHtmlToPlainText(raw: string): string {
  return String(raw || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]+\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*_`#>~]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function sanitizeDzenTgHandle(raw: string): string {
  const cleaned = String(raw || '').trim().replace(/^https?:\/\/t\.me\//i, '').replace(/^@+/, '');
  return cleaned ? `@${cleaned.replace(/[^a-zA-Z0-9_]/g, '').slice(0, 64)}` : '';
}

export async function ensureDzenTables(): Promise<void> {
  if (dzenTablesReady) return;
  const ddls = [
    `CREATE TABLE IF NOT EXISTS dzen_channels (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      name TEXT NOT NULL,
      slug TEXT UNIQUE NOT NULL,
      description TEXT DEFAULT '',
      author_name TEXT DEFAULT '',
      category TEXT DEFAULT 'Новости',
      adult INT4 DEFAULT 0,
      mode TEXT NOT NULL DEFAULT 'rss',
      tg_channel_handle TEXT DEFAULT '',
      dzen_channel_url TEXT DEFAULT '',
      cover_url TEXT DEFAULT '',
      is_selected INT4 DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );`,
    `CREATE TABLE IF NOT EXISTS dzen_posts (
      id TEXT PRIMARY KEY,
      channel_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      title TEXT NOT NULL,
      body_text TEXT NOT NULL,
      plain_text TEXT DEFAULT '',
      cover_url TEXT DEFAULT '',
      video_url TEXT DEFAULT '',
      link_url TEXT DEFAULT '',
      category TEXT DEFAULT '',
      adult INT4 DEFAULT 0,
      source_type TEXT DEFAULT 'editor',
      dedup_hash TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'published',
      published_at TEXT NOT NULL,
      created_at TEXT NOT NULL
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
    dzenTablesReady = true;
  } catch {}
}

async function generateUniqueSlug(preferredBase: string): Promise<string> {
  let base = sanitizeDzenSlug(preferredBase);
  if (base.length < 3) base = `dzen-${crypto.randomBytes(3).toString('hex')}`;

  for (let attempt = 0; attempt < 8; attempt++) {
    const candidate = attempt === 0 ? base : `${base.slice(0, 40)}-${crypto.randomBytes(2).toString('hex')}`;
    const existing = await pgQuery<{ id: string }>(
      `SELECT id FROM dzen_channels WHERE slug = $1 LIMIT 1`,
      [candidate],
      { safeMode: true, retries: 0 }
    ).catch(() => ({ rows: [] as { id: string }[] }));
    if (!existing.rows?.length) return candidate;
  }
  return `dzen-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`;
}

export async function createDzenChannel(params: {
  userId: string;
  name: string;
  slug?: string;
  description?: string;
  authorName?: string;
  category?: string;
  adult?: boolean;
  mode?: DzenChannelMode;
  tgChannelHandle?: string;
  dzenChannelUrl?: string;
  coverUrl?: string;
}): Promise<DzenChannelRow> {
  await ensureDzenTables();
  const userId = normalizeUserId(params.userId);
  const nowIso = new Date().toISOString();
  const id = `dz_${crypto.randomBytes(6).toString('hex')}`;
  const cleanName = String(params.name || 'Мой канал Дзен').trim().slice(0, 120);
  const slug = await generateUniqueSlug(params.slug || cleanName);
  const mode: DzenChannelMode = params.mode === 'zen_sync_bot' ? 'zen_sync_bot' : 'rss';
  const coverUrl = isSafeHttpUrl(params.coverUrl || '') ? String(params.coverUrl).trim().slice(0, 500) : '';
  const dzenUrl = isSafeHttpUrl(params.dzenChannelUrl || '') ? String(params.dzenChannelUrl).trim().slice(0, 300) : '';

  const row: DzenChannelRow = {
    id,
    user_id: userId,
    name: cleanName,
    slug,
    description: String(params.description || `Публикации канала «${cleanName}»`).trim().slice(0, 300),
    author_name: String(params.authorName || cleanName).trim().slice(0, 100),
    category: String(params.category || 'Новости').trim().slice(0, 60),
    adult: params.adult ? 1 : 0,
    mode,
    tg_channel_handle: sanitizeDzenTgHandle(params.tgChannelHandle || ''),
    dzen_channel_url: dzenUrl,
    cover_url: coverUrl,
    is_selected: 1,
    created_at: nowIso,
    updated_at: nowIso
  };

  await pgQuery(
    `INSERT INTO dzen_channels (
      id, user_id, name, slug, description, author_name, category, adult,
      mode, tg_channel_handle, dzen_channel_url, cover_url, is_selected, created_at, updated_at
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
    [
      row.id, row.user_id, row.name, row.slug, row.description, row.author_name,
      row.category, row.adult, row.mode, row.tg_channel_handle, row.dzen_channel_url,
      row.cover_url, row.is_selected, row.created_at, row.updated_at
    ],
    { safeMode: false, retries: 2 }
  );

  try {
    const db = await getPgDB();
    db.runLocal(
      `INSERT OR REPLACE INTO dzen_channels (
        id, user_id, name, slug, description, author_name, category, adult,
        mode, tg_channel_handle, dzen_channel_url, cover_url, is_selected, created_at, updated_at
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        row.id, row.user_id, row.name, row.slug, row.description, row.author_name,
        row.category, row.adult, row.mode, row.tg_channel_handle, row.dzen_channel_url,
        row.cover_url, row.is_selected, row.created_at, row.updated_at
      ]
    );
    savePgDB();
  } catch {}

  return row;
}

export async function updateDzenChannel(
  channelId: string,
  actorUserId: string,
  patch: Partial<{
    name: string;
    description: string;
    authorName: string;
    category: string;
    adult: boolean;
    mode: DzenChannelMode;
    tgChannelHandle: string;
    dzenChannelUrl: string;
    coverUrl: string;
    isSelected: boolean;
  }>
): Promise<{ ok: boolean; row?: DzenChannelRow; status?: number; error?: string }> {
  await ensureDzenTables();
  const userId = normalizeUserId(actorUserId);
  const existing = await pgQuery<DzenChannelRow>(
    `SELECT * FROM dzen_channels WHERE id = $1 LIMIT 1`,
    [channelId],
    { safeMode: true, retries: 1 }
  ).catch(() => ({ rows: [] as DzenChannelRow[] }));

  const current = existing.rows?.[0];
  if (!current) return { ok: false, status: 404, error: 'Канал Дзена не найден.' };
  if (normalizeUserId(current.user_id) !== userId) {
    return { ok: false, status: 403, error: 'Нет прав на изменение этого канала Дзена.' };
  }

  const next: DzenChannelRow = {
    ...current,
    name: patch.name !== undefined ? String(patch.name).trim().slice(0, 120) || current.name : current.name,
    description: patch.description !== undefined ? String(patch.description).trim().slice(0, 300) : current.description,
    author_name: patch.authorName !== undefined ? String(patch.authorName).trim().slice(0, 100) : current.author_name,
    category: patch.category !== undefined ? String(patch.category).trim().slice(0, 60) : current.category,
    adult: patch.adult !== undefined ? (patch.adult ? 1 : 0) : current.adult,
    mode: patch.mode === 'zen_sync_bot' ? 'zen_sync_bot' : patch.mode === 'rss' ? 'rss' : current.mode,
    tg_channel_handle: patch.tgChannelHandle !== undefined ? sanitizeDzenTgHandle(patch.tgChannelHandle) : current.tg_channel_handle,
    dzen_channel_url: patch.dzenChannelUrl !== undefined
      ? (isSafeHttpUrl(patch.dzenChannelUrl) ? String(patch.dzenChannelUrl).trim().slice(0, 300) : '')
      : current.dzen_channel_url,
    cover_url: patch.coverUrl !== undefined
      ? (isSafeHttpUrl(patch.coverUrl) ? String(patch.coverUrl).trim().slice(0, 500) : '')
      : current.cover_url,
    is_selected: patch.isSelected !== undefined ? (patch.isSelected ? 1 : 0) : current.is_selected,
    updated_at: new Date().toISOString()
  };

  await pgQuery(
    `UPDATE dzen_channels SET
      name = $1, description = $2, author_name = $3, category = $4, adult = $5,
      mode = $6, tg_channel_handle = $7, dzen_channel_url = $8, cover_url = $9,
      is_selected = $10, updated_at = $11
     WHERE id = $12`,
    [
      next.name, next.description, next.author_name, next.category, next.adult,
      next.mode, next.tg_channel_handle, next.dzen_channel_url, next.cover_url,
      next.is_selected, next.updated_at, next.id
    ],
    { safeMode: false, retries: 2 }
  );

  try {
    const db = await getPgDB();
    db.runLocal(
      `UPDATE dzen_channels SET
        name = ?, description = ?, author_name = ?, category = ?, adult = ?,
        mode = ?, tg_channel_handle = ?, dzen_channel_url = ?, cover_url = ?,
        is_selected = ?, updated_at = ?
       WHERE id = ?`,
      [
        next.name, next.description, next.author_name, next.category, next.adult,
        next.mode, next.tg_channel_handle, next.dzen_channel_url, next.cover_url,
        next.is_selected, next.updated_at, next.id
      ]
    );
    savePgDB();
  } catch {}

  return { ok: true, row: next };
}

export async function deleteDzenChannel(
  channelId: string,
  actorUserId: string
): Promise<{ ok: boolean; status?: number; error?: string }> {
  await ensureDzenTables();
  const userId = normalizeUserId(actorUserId);
  const existing = await pgQuery<DzenChannelRow>(
    `SELECT id, user_id FROM dzen_channels WHERE id = $1 LIMIT 1`,
    [channelId],
    { safeMode: true, retries: 1 }
  ).catch(() => ({ rows: [] as DzenChannelRow[] }));

  const current = existing.rows?.[0];
  if (!current) return { ok: false, status: 404, error: 'Канал Дзена не найден.' };
  if (normalizeUserId(current.user_id) !== userId) {
    return { ok: false, status: 403, error: 'Нет прав на удаление этого канала Дзена.' };
  }

  await pgQuery(`DELETE FROM dzen_posts WHERE channel_id = $1`, [channelId], { safeMode: false, retries: 1 }).catch(() => null);
  await pgQuery(`DELETE FROM dzen_channels WHERE id = $1`, [channelId], { safeMode: false, retries: 1 }).catch(() => null);
  try {
    const db = await getPgDB();
    db.runLocal(`DELETE FROM dzen_posts WHERE channel_id = ?`, [channelId]);
    db.runLocal(`DELETE FROM dzen_channels WHERE id = ?`, [channelId]);
    savePgDB();
  } catch {}

  return { ok: true };
}

export async function listDzenChannelsInScope(rawUserId: string): Promise<DzenPublicChannel[]> {
  await ensureDzenTables();
  const userId = normalizeUserId(rawUserId);
  if (!userId) return [];

  const scope = await resolveUserTeamScope(userId);
  const allowedIds = Array.from(new Set(scope.memberIds.map((id) => normalizeUserId(id)).filter(Boolean)));
  if (!allowedIds.length) return [];

  const placeholders = allowedIds.map((_, i) => `$${i + 1}`).join(',');
  const res = await pgQuery<DzenChannelRow>(
    `SELECT * FROM dzen_channels WHERE user_id IN (${placeholders}) ORDER BY created_at DESC`,
    allowedIds,
    { safeMode: true, retries: 1 }
  ).catch(() => ({ rows: [] as DzenChannelRow[] }));

  const rows = res.rows || [];
  if (!rows.length) return [];

  const channelIds = rows.map((r) => r.id);
  const chPlaceholders = channelIds.map((_, i) => `$${i + 1}`).join(',');
  const countsRes = await pgQuery<{ channel_id: string; cnt: string }>(
    `SELECT channel_id, COUNT(*)::text AS cnt FROM dzen_posts
     WHERE channel_id IN (${chPlaceholders}) AND status = 'published'
     GROUP BY channel_id`,
    channelIds,
    { safeMode: true, retries: 0 }
  ).catch(() => ({ rows: [] as { channel_id: string; cnt: string }[] }));

  const countMap = new Map<string, number>();
  for (const c of countsRes.rows || []) {
    countMap.set(String(c.channel_id), Number(c.cnt || 0));
  }

  return rows.map((r) => {
    const isOwn = normalizeUserId(r.user_id) === userId;
    return {
      id: String(r.id),
      name: String(r.name),
      slug: String(r.slug),
      description: String(r.description || ''),
      authorName: String(r.author_name || r.name),
      category: String(r.category || 'Новости'),
      adult: Number(r.adult) === 1,
      mode: r.mode === 'zen_sync_bot' ? 'zen_sync_bot' : 'rss',
      tgChannelHandle: String(r.tg_channel_handle || ''),
      dzenChannelUrl: String(r.dzen_channel_url || ''),
      coverUrl: String(r.cover_url || ''),
      isSelected: Number(r.is_selected) !== 0,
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

export async function getDzenChannelByIdInScope(rawUserId: string, channelId: string): Promise<DzenChannelRow | null> {
  await ensureDzenTables();
  const userId = normalizeUserId(rawUserId);
  if (!userId || !channelId) return null;

  const scope = await resolveUserTeamScope(userId);
  const allowedSet = new Set(scope.memberIds.map((id) => normalizeUserId(id)));

  const res = await pgQuery<DzenChannelRow>(
    `SELECT * FROM dzen_channels WHERE id = $1 LIMIT 1`,
    [channelId],
    { safeMode: true, retries: 1 }
  ).catch(() => ({ rows: [] as DzenChannelRow[] }));

  const row = res.rows?.[0];
  if (!row) return null;
  if (!allowedSet.has(normalizeUserId(row.user_id))) return null;
  return row;
}

export async function getDzenChannelBySlug(slug: string): Promise<DzenChannelRow | null> {
  await ensureDzenTables();
  if (!isValidDzenSlug(slug)) return null;
  const res = await pgQuery<DzenChannelRow>(
    `SELECT * FROM dzen_channels WHERE slug = $1 LIMIT 1`,
    [slug],
    { safeMode: true, retries: 1 }
  ).catch(() => ({ rows: [] as DzenChannelRow[] }));
  return res.rows?.[0] || null;
}

export async function publishDzenPost(params: {
  channel: DzenChannelRow;
  actorUserId: string;
  title: string;
  bodyText: string;
  coverUrl?: string;
  videoUrl?: string;
  linkUrl?: string;
  category?: string;
  adult?: boolean;
  sourceType?: 'editor' | 'scenario' | 'test';
  skipDedup?: boolean;
}): Promise<{ row: DzenPostRow; duplicate: boolean }> {
  await ensureDzenTables();
  const nowIso = new Date().toISOString();
  const plainText = stripHtmlToPlainText(params.bodyText);
  const cleanTitle = String(params.title || plainText.slice(0, 90) || 'Публикация').trim().slice(0, 140);
  const dedupHash = crypto
    .createHash('sha256')
    .update(`${params.channel.id}|${cleanTitle.toLowerCase()}|${plainText.slice(0, 300).toLowerCase()}`)
    .digest('hex')
    .slice(0, 24);

  if (!params.skipDedup) {
    const dupRes = await pgQuery<DzenPostRow>(
      `SELECT * FROM dzen_posts WHERE channel_id = $1 AND dedup_hash = $2 AND status = 'published' LIMIT 1`,
      [params.channel.id, dedupHash],
      { safeMode: true, retries: 0 }
    ).catch(() => ({ rows: [] as DzenPostRow[] }));
    if (dupRes.rows?.[0]) {
      return { row: dupRes.rows[0], duplicate: true };
    }
  }

  const coverUrl = isSafeHttpUrl(params.coverUrl || '')
    ? String(params.coverUrl).trim().slice(0, 500)
    : params.channel.cover_url || '';
  const videoUrl = isSafeHttpUrl(params.videoUrl || '') ? String(params.videoUrl).trim().slice(0, 500) : '';
  const linkUrl = isSafeHttpUrl(params.linkUrl || '') ? String(params.linkUrl).trim().slice(0, 500) : '';

  const row: DzenPostRow = {
    id: `dzp_${crypto.randomBytes(6).toString('hex')}`,
    channel_id: params.channel.id,
    user_id: normalizeUserId(params.actorUserId),
    title: cleanTitle,
    body_text: String(params.bodyText || '').trim().slice(0, 40_000),
    plain_text: plainText.slice(0, 4000),
    cover_url: coverUrl,
    video_url: videoUrl,
    link_url: linkUrl,
    category: String(params.category || params.channel.category || 'Новости').trim().slice(0, 60),
    adult: params.adult !== undefined ? (params.adult ? 1 : 0) : params.channel.adult,
    source_type: params.sourceType || 'editor',
    dedup_hash: dedupHash,
    status: 'published',
    published_at: nowIso,
    created_at: nowIso
  };

  await pgQuery(
    `INSERT INTO dzen_posts (
      id, channel_id, user_id, title, body_text, plain_text, cover_url, video_url,
      link_url, category, adult, source_type, dedup_hash, status, published_at, created_at
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
    [
      row.id, row.channel_id, row.user_id, row.title, row.body_text, row.plain_text,
      row.cover_url, row.video_url, row.link_url, row.category, row.adult,
      row.source_type, row.dedup_hash, row.status, row.published_at, row.created_at
    ],
    { safeMode: false, retries: 2 }
  );

  try {
    const db = await getPgDB();
    db.runLocal(
      `INSERT OR REPLACE INTO dzen_posts (
        id, channel_id, user_id, title, body_text, plain_text, cover_url, video_url,
        link_url, category, adult, source_type, dedup_hash, status, published_at, created_at
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        row.id, row.channel_id, row.user_id, row.title, row.body_text, row.plain_text,
        row.cover_url, row.video_url, row.link_url, row.category, row.adult,
        row.source_type, row.dedup_hash, row.status, row.published_at, row.created_at
      ]
    );
    savePgDB();
  } catch {}

  return { row, duplicate: false };
}

export async function listDzenPostsForChannel(channelId: string, limit = 50): Promise<DzenPostRow[]> {
  await ensureDzenTables();
  const safeLimit = Math.min(200, Math.max(1, Number(limit) || 50));
  const res = await pgQuery<DzenPostRow>(
    `SELECT * FROM dzen_posts
     WHERE channel_id = $1 AND status = 'published'
     ORDER BY published_at DESC
     LIMIT $2`,
    [channelId, safeLimit],
    { safeMode: true, retries: 1 }
  ).catch(() => ({ rows: [] as DzenPostRow[] }));
  return res.rows || [];
}

export async function getDzenPostByIdForChannel(channelId: string, postId: string): Promise<DzenPostRow | null> {
  await ensureDzenTables();
  const res = await pgQuery<DzenPostRow>(
    `SELECT * FROM dzen_posts WHERE channel_id = $1 AND id = $2 AND status = 'published' LIMIT 1`,
    [channelId, postId],
    { safeMode: true, retries: 1 }
  ).catch(() => ({ rows: [] as DzenPostRow[] }));
  return res.rows?.[0] || null;
}

export async function deleteDzenPost(
  postId: string,
  actorUserId: string
): Promise<{ ok: boolean; status?: number; error?: string }> {
  await ensureDzenTables();
  const userId = normalizeUserId(actorUserId);
  const existing = await pgQuery<DzenPostRow>(
    `SELECT p.id, p.user_id, c.user_id AS channel_owner
     FROM dzen_posts p
     LEFT JOIN dzen_channels c ON c.id = p.channel_id
     WHERE p.id = $1 LIMIT 1`,
    [postId],
    { safeMode: true, retries: 1 }
  ).catch(() => ({ rows: [] as any[] }));

  const row = existing.rows?.[0] as any;
  if (!row) return { ok: false, status: 404, error: 'Публикация не найдена.' };
  const isOwner =
    normalizeUserId(row.user_id) === userId || normalizeUserId(row.channel_owner) === userId;
  if (!isOwner) return { ok: false, status: 403, error: 'Нет прав на удаление публикации.' };

  await pgQuery(`UPDATE dzen_posts SET status = 'deleted' WHERE id = $1`, [postId], { safeMode: false, retries: 1 }).catch(() => null);
  try {
    const db = await getPgDB();
    db.runLocal(`UPDATE dzen_posts SET status = 'deleted' WHERE id = ?`, [postId]);
    savePgDB();
  } catch {}
  return { ok: true };
}

const DZEN_VERIFICATION_CACHE_TTL_MS = 15_000;
let dzenVerificationCache: { value: DzenVerificationConfig; expiresAt: number } | null = null;

export function extractDzenVerificationToken(raw: string): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  const contentMatch = s.match(/content\s*=\s*["']([a-zA-Z0-9_-]{4,140})["']/i);
  if (contentMatch?.[1]) return contentMatch[1];
  const fileMatch = s.match(/^zen_([a-zA-Z0-9_-]{4,140})\.html$/i);
  if (fileMatch?.[1]) return fileMatch[1];
  const plain = s.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 140);
  return /^[a-zA-Z0-9_-]{4,140}$/.test(plain) ? plain : '';
}

export function buildCanonicalDzenMetaTag(
  metaTagName: 'zen-verification' | 'yandex-verification',
  token: string
): string {
  const safeTag = metaTagName === 'yandex-verification' ? 'yandex-verification' : 'zen-verification';
  const safeToken = String(token || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 140);
  return safeToken ? `<meta name="${safeTag}" content="${safeToken}" />` : '';
}

export async function getDzenVerificationConfig(opts?: { bypassCache?: boolean }): Promise<DzenVerificationConfig> {
  if (!opts?.bypassCache && dzenVerificationCache && dzenVerificationCache.expiresAt > Date.now()) {
    return dzenVerificationCache.value;
  }
  const empty: DzenVerificationConfig = {
    metaToken: '',
    metaTagName: 'zen-verification',
    verificationFilename: '',
    verificationContent: '',
    updatedAt: ''
  };
  try {
    const res = await pgQuery<{ setting_value: string }>(
      `SELECT setting_value FROM app_settings WHERE setting_key = $1 LIMIT 1`,
      [DZEN_VERIFICATION_KEY],
      { safeMode: true, retries: 0 }
    );
    const raw = res.rows?.[0]?.setting_value;
    if (!raw) {
      dzenVerificationCache = { value: empty, expiresAt: Date.now() + DZEN_VERIFICATION_CACHE_TTL_MS };
      return empty;
    }
    const parsed = JSON.parse(raw);
    const metaTagName: 'zen-verification' | 'yandex-verification' =
      parsed?.metaTagName === 'yandex-verification' ? 'yandex-verification' : 'zen-verification';
    const rawFilename = String(parsed?.verificationFilename || '').trim();
    const validFilename = /^[a-zA-Z0-9_-]{3,140}\.html$/.test(rawFilename) ? rawFilename : '';
    const token =
      extractDzenVerificationToken(parsed?.metaToken || '') ||
      extractDzenVerificationToken(parsed?.verificationContent || '') ||
      extractDzenVerificationToken(validFilename);
    const resolvedFilename = validFilename || (token ? `zen_${token}.html` : '');
    const cfg: DzenVerificationConfig = {
      metaToken: token,
      metaTagName,
      verificationFilename: resolvedFilename,
      verificationContent: token ? buildCanonicalDzenMetaTag(metaTagName, token) : '',
      updatedAt: String(parsed?.updatedAt || '')
    };
    dzenVerificationCache = { value: cfg, expiresAt: Date.now() + DZEN_VERIFICATION_CACHE_TTL_MS };
    return cfg;
  } catch {
    return dzenVerificationCache?.value || empty;
  }
}

export async function saveDzenVerificationConfig(
  input: Partial<DzenVerificationConfig>
): Promise<{ ok: boolean; config?: DzenVerificationConfig; error?: string }> {
  const rawTagInput = String(input.verificationContent || '').trim();
  const detectedTagName: 'zen-verification' | 'yandex-verification' =
    /yandex-verification/i.test(rawTagInput) || input.metaTagName === 'yandex-verification'
      ? 'yandex-verification'
      : 'zen-verification';

  const rawFilename = String(input.verificationFilename || '').trim();
  if (rawFilename && !/^[a-zA-Z0-9_-]{3,140}\.html$/.test(rawFilename)) {
    return { ok: false, error: 'Имя файла подтверждения должно быть вида zen_xxxxxx.html (без слэшей и спецсимволов).' };
  }

  const rawMetaToken = String(input.metaToken || '').trim();
  const metaToken =
    extractDzenVerificationToken(rawMetaToken) ||
    extractDzenVerificationToken(rawTagInput) ||
    extractDzenVerificationToken(rawFilename);

  if ((rawMetaToken || rawTagInput) && !metaToken) {
    return {
      ok: false,
      error: 'Не удалось распознать код подтверждения. Вставьте код из content="..." или весь тег <meta name="zen-verification" content="..." />.'
    };
  }

  const resolvedFilename = rawFilename || (metaToken ? `zen_${metaToken}.html` : '');
  const canonicalMetaTag = metaToken ? buildCanonicalDzenMetaTag(detectedTagName, metaToken) : '';

  const cfg: DzenVerificationConfig = {
    metaToken,
    metaTagName: detectedTagName,
    verificationFilename: resolvedFilename,
    verificationContent: canonicalMetaTag,
    updatedAt: new Date().toISOString()
  };

  await pgQuery(
    `INSERT INTO app_settings (setting_key, setting_value, updated_at)
     VALUES ($1, $2, $3)
     ON CONFLICT (setting_key) DO UPDATE SET
       setting_value = EXCLUDED.setting_value,
       updated_at = EXCLUDED.updated_at`,
    [DZEN_VERIFICATION_KEY, JSON.stringify(cfg), cfg.updatedAt],
    { safeMode: false, retries: 2 }
  );

  dzenVerificationCache = { value: cfg, expiresAt: Date.now() + DZEN_VERIFICATION_CACHE_TTL_MS };
  return { ok: true, config: cfg };
}

