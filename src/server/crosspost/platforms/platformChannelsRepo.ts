import { getPgDB, pgQuery, savePgDB } from '../../db/postgres';
import {
  buildEndpointHint,
  buildSecretHint,
  encryptChannelSecret,
  parseChannelConfig,
  type CrosspostChannelConfig,
  type CrosspostChannelRecord,
  type CrosspostJobRecord,
  type CrosspostPlatform,
  type SafeCrosspostChannelView
} from './platformTypes';

let tablesReady = false;

export async function ensureCrosspostPlatformTables(): Promise<void> {
  if (tablesReady) return;

  const ddls = [
    `CREATE TABLE IF NOT EXISTS crosspost_channels (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      platform TEXT NOT NULL,
      name TEXT NOT NULL,
      endpoint_url TEXT DEFAULT '',
      secret_token_enc TEXT DEFAULT '',
      config_json TEXT DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'pending',
      last_check_message TEXT DEFAULT '',
      last_checked_at TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );`,
    `CREATE TABLE IF NOT EXISTS crosspost_jobs (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      post_id TEXT DEFAULT '',
      channel_id TEXT NOT NULL,
      channel_name TEXT DEFAULT '',
      platform TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      title TEXT DEFAULT '',
      formatted_text TEXT DEFAULT '',
      media_urls_json TEXT DEFAULT '[]',
      external_post_id TEXT DEFAULT '',
      external_post_url TEXT DEFAULT '',
      error_text TEXT DEFAULT '',
      attempts INT4 DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      published_at TEXT DEFAULT ''
    );`
  ];

  const indexes = [
    `CREATE INDEX IF NOT EXISTS idx_xp_channels_user ON crosspost_channels(user_id, platform);`,
    `CREATE INDEX IF NOT EXISTS idx_xp_jobs_user_created ON crosspost_jobs(user_id, created_at DESC);`,
    `CREATE INDEX IF NOT EXISTS idx_xp_jobs_post ON crosspost_jobs(post_id);`
  ];

  try {
    const db = await getPgDB();
    for (const ddl of ddls) db.mem.public.none(ddl);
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
    tablesReady = true;
  } catch {}
}

function mapChannelRow(r: any): CrosspostChannelRecord {
  return {
    id: String(r.id || ''),
    userId: String(r.user_id || ''),
    platform: String(r.platform || 'discord') as CrosspostPlatform,
    name: String(r.name || ''),
    endpointUrl: String(r.endpoint_url || ''),
    secretTokenEncrypted: String(r.secret_token_enc || ''),
    configJson: String(r.config_json || '{}'),
    status: (r.status || 'pending') as CrosspostChannelRecord['status'],
    lastCheckMessage: String(r.last_check_message || ''),
    lastCheckedAt: String(r.last_checked_at || ''),
    createdAt: String(r.created_at || ''),
    updatedAt: String(r.updated_at || '')
  };
}

function mapJobRow(r: any): CrosspostJobRecord {
  return {
    id: String(r.id || ''),
    userId: String(r.user_id || ''),
    postId: String(r.post_id || ''),
    channelId: String(r.channel_id || ''),
    channelName: String(r.channel_name || ''),
    platform: String(r.platform || 'discord') as CrosspostPlatform,
    status: (r.status || 'pending') as CrosspostJobRecord['status'],
    title: String(r.title || ''),
    formattedText: String(r.formatted_text || ''),
    mediaUrlsJson: String(r.media_urls_json || '[]'),
    externalPostId: String(r.external_post_id || ''),
    externalPostUrl: String(r.external_post_url || ''),
    errorText: String(r.error_text || ''),
    attempts: Number(r.attempts || 1),
    createdAt: String(r.created_at || ''),
    updatedAt: String(r.updated_at || ''),
    publishedAt: String(r.published_at || '')
  };
}

export function toSafeChannelView(ch: CrosspostChannelRecord): SafeCrosspostChannelView {
  const hasSecret = Boolean(ch.secretTokenEncrypted && ch.secretTokenEncrypted.trim().length > 0);
  return {
    id: ch.id,
    userId: ch.userId,
    platform: ch.platform,
    name: ch.name,
    endpointHint: buildEndpointHint(ch.platform, ch.endpointUrl),
    hasSecret,
    secretHint: buildSecretHint(hasSecret, ch.secretTokenEncrypted),
    config: parseChannelConfig(ch.configJson),
    status: ch.status,
    lastCheckMessage: ch.lastCheckMessage,
    lastCheckedAt: ch.lastCheckedAt,
    createdAt: ch.createdAt,
    updatedAt: ch.updatedAt
  };
}

export async function listCrosspostChannels(userId: string): Promise<CrosspostChannelRecord[]> {
  await ensureCrosspostPlatformTables();
  try {
    const collected: CrosspostChannelRecord[] = [];
    const pageSize = 100;
    for (let offset = 0; offset < 500; offset += pageSize) {
      const res = await pgQuery<any>(
        `SELECT * FROM crosspost_channels WHERE user_id = $1 ORDER BY created_at DESC, id ASC LIMIT $2 OFFSET $3`,
        [userId, pageSize, offset],
        { safeMode: true, retries: 1 }
      );
      const rows = (res.rows || []).map(mapChannelRow);
      collected.push(...rows);
      if (rows.length < pageSize) break;
    }
    return collected;
  } catch {
    const db = await getPgDB();
    const res = db.exec(
      `SELECT * FROM crosspost_channels WHERE user_id = ? ORDER BY created_at DESC, id ASC`,
      [userId]
    );
    if (!res[0]) return [];
    const cols = res[0].columns;
    return res[0].values.map((vals) => {
      const obj: Record<string, any> = {};
      cols.forEach((c, idx) => { obj[c] = vals[idx]; });
      return mapChannelRow(obj);
    });
  }
}

export async function getCrosspostChannelById(id: string, userId: string): Promise<CrosspostChannelRecord | null> {
  await ensureCrosspostPlatformTables();
  try {
    const res = await pgQuery<any>(
      `SELECT * FROM crosspost_channels WHERE id = $1 AND user_id = $2 LIMIT 1`,
      [id, userId],
      { safeMode: true, retries: 1 }
    );
    if (res.rows?.[0]) return mapChannelRow(res.rows[0]);
  } catch {}
  const db = await getPgDB();
  const stmt = db.prepare(`SELECT * FROM crosspost_channels WHERE id = ? AND user_id = ? LIMIT 1`);
  stmt.bind([id, userId]);
  let row: any = null;
  if (stmt.step()) row = stmt.getAsObject();
  stmt.free();
  return row ? mapChannelRow(row) : null;
}

export async function upsertCrosspostChannel(params: {
  id?: string;
  userId: string;
  platform: CrosspostPlatform;
  name: string;
  endpointUrl?: string;
  secretToken?: string;
  config?: CrosspostChannelConfig;
  status?: CrosspostChannelRecord['status'];
  lastCheckMessage?: string;
}): Promise<CrosspostChannelRecord> {
  await ensureCrosspostPlatformTables();
  const existing = params.id ? await getCrosspostChannelById(params.id, params.userId) : null;
  const nowIso = new Date().toISOString();
  const id = existing?.id || `xpc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

  const nextSecretEnc =
    params.secretToken && params.secretToken.trim().length > 0
      ? encryptChannelSecret(params.secretToken.trim())
      : existing?.secretTokenEncrypted || '';

  const nextEndpoint =
    params.endpointUrl !== undefined && params.endpointUrl.trim().length > 0
      ? params.endpointUrl.trim()
      : existing?.endpointUrl || '';

  const mergedConfig: CrosspostChannelConfig = {
    ...parseChannelConfig(existing?.configJson || '{}'),
    ...(params.config || {})
  };

  const record: CrosspostChannelRecord = {
    id,
    userId: params.userId,
    platform: params.platform,
    name: params.name.trim() || `${params.platform.toUpperCase()} канал`,
    endpointUrl: nextEndpoint,
    secretTokenEncrypted: nextSecretEnc,
    configJson: JSON.stringify(mergedConfig),
    status: params.status || existing?.status || (params.platform === 'max' && !nextSecretEnc ? 'future' : 'pending'),
    lastCheckMessage: params.lastCheckMessage ?? existing?.lastCheckMessage ?? '',
    lastCheckedAt: existing?.lastCheckedAt || '',
    createdAt: existing?.createdAt || nowIso,
    updatedAt: nowIso
  };

  await pgQuery(
    `INSERT INTO crosspost_channels (
      id, user_id, platform, name, endpoint_url, secret_token_enc, config_json,
      status, last_check_message, last_checked_at, created_at, updated_at
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
    ON CONFLICT (id) DO UPDATE SET
      platform = EXCLUDED.platform,
      name = EXCLUDED.name,
      endpoint_url = EXCLUDED.endpoint_url,
      secret_token_enc = EXCLUDED.secret_token_enc,
      config_json = EXCLUDED.config_json,
      status = EXCLUDED.status,
      last_check_message = EXCLUDED.last_check_message,
      updated_at = EXCLUDED.updated_at`,
    [
      record.id, record.userId, record.platform, record.name, record.endpointUrl,
      record.secretTokenEncrypted, record.configJson, record.status,
      record.lastCheckMessage, record.lastCheckedAt, record.createdAt, record.updatedAt
    ],
    { safeMode: false, retries: 2 }
  );

  const db = await getPgDB();
  db.runLocal(
    `INSERT OR REPLACE INTO crosspost_channels (
      id, user_id, platform, name, endpoint_url, secret_token_enc, config_json,
      status, last_check_message, last_checked_at, created_at, updated_at
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      record.id, record.userId, record.platform, record.name, record.endpointUrl,
      record.secretTokenEncrypted, record.configJson, record.status,
      record.lastCheckMessage, record.lastCheckedAt, record.createdAt, record.updatedAt
    ]
  );
  savePgDB();
  return record;
}

export async function updateCrosspostChannelCheck(params: {
  id: string;
  userId: string;
  status: CrosspostChannelRecord['status'];
  message: string;
  configPatch?: Partial<CrosspostChannelConfig>;
}): Promise<CrosspostChannelRecord | null> {
  const existing = await getCrosspostChannelById(params.id, params.userId);
  if (!existing) return null;
  const nowIso = new Date().toISOString();
  const nextConfigJson = params.configPatch
    ? JSON.stringify({ ...parseChannelConfig(existing.configJson), ...params.configPatch })
    : existing.configJson;

  await pgQuery(
    `UPDATE crosspost_channels
     SET status = $1, last_check_message = $2, last_checked_at = $3, config_json = $4, updated_at = $5
     WHERE id = $6 AND user_id = $7`,
    [params.status, params.message.slice(0, 400), nowIso, nextConfigJson, nowIso, params.id, params.userId],
    { safeMode: false, retries: 1 }
  ).catch(() => null);

  const db = await getPgDB();
  db.runLocal(
    `UPDATE crosspost_channels
     SET status = ?, last_check_message = ?, last_checked_at = ?, config_json = ?, updated_at = ?
     WHERE id = ? AND user_id = ?`,
    [params.status, params.message.slice(0, 400), nowIso, nextConfigJson, nowIso, params.id, params.userId]
  );
  savePgDB();
  return getCrosspostChannelById(params.id, params.userId);
}

export async function deleteCrosspostChannel(id: string, userId: string): Promise<void> {
  await ensureCrosspostPlatformTables();
  await pgQuery(`DELETE FROM crosspost_channels WHERE id = $1 AND user_id = $2`, [id, userId], { safeMode: false, retries: 1 }).catch(() => null);
  const db = await getPgDB();
  db.runLocal(`DELETE FROM crosspost_channels WHERE id = ? AND user_id = ?`, [id, userId]);
  savePgDB();
}

export async function createCrosspostJob(params: {
  userId: string;
  postId?: string;
  channelId: string;
  channelName: string;
  platform: CrosspostPlatform;
  title?: string;
  formattedText: string;
  mediaUrls: string[];
}): Promise<CrosspostJobRecord> {
  await ensureCrosspostPlatformTables();
  const nowIso = new Date().toISOString();
  const job: CrosspostJobRecord = {
    id: `xpj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    userId: params.userId,
    postId: String(params.postId || ''),
    channelId: params.channelId,
    channelName: params.channelName,
    platform: params.platform,
    status: 'pending',
    title: String(params.title || ''),
    formattedText: params.formattedText,
    mediaUrlsJson: JSON.stringify(params.mediaUrls || []),
    externalPostId: '',
    externalPostUrl: '',
    errorText: '',
    attempts: 1,
    createdAt: nowIso,
    updatedAt: nowIso,
    publishedAt: ''
  };

  await pgQuery(
    `INSERT INTO crosspost_jobs (
      id, user_id, post_id, channel_id, channel_name, platform, status, title,
      formatted_text, media_urls_json, external_post_id, external_post_url,
      error_text, attempts, created_at, updated_at, published_at
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
    ON CONFLICT (id) DO NOTHING`,
    [
      job.id, job.userId, job.postId, job.channelId, job.channelName, job.platform, job.status, job.title,
      job.formattedText, job.mediaUrlsJson, job.externalPostId, job.externalPostUrl,
      job.errorText, job.attempts, job.createdAt, job.updatedAt, job.publishedAt
    ],
    { safeMode: false, retries: 2 }
  );

  const db = await getPgDB();
  db.runLocal(
    `INSERT OR REPLACE INTO crosspost_jobs (
      id, user_id, post_id, channel_id, channel_name, platform, status, title,
      formatted_text, media_urls_json, external_post_id, external_post_url,
      error_text, attempts, created_at, updated_at, published_at
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      job.id, job.userId, job.postId, job.channelId, job.channelName, job.platform, job.status, job.title,
      job.formattedText, job.mediaUrlsJson, job.externalPostId, job.externalPostUrl,
      job.errorText, job.attempts, job.createdAt, job.updatedAt, job.publishedAt
    ]
  );
  savePgDB();
  return job;
}

export async function updateCrosspostJobResult(params: {
  id: string;
  userId: string;
  status: 'published' | 'failed';
  externalPostId?: string;
  externalPostUrl?: string;
  errorText?: string;
  attempts?: number;
}): Promise<CrosspostJobRecord | null> {
  const nowIso = new Date().toISOString();
  const publishedAt = params.status === 'published' ? nowIso : '';
  const errTxt = String(params.errorText || '').slice(0, 600);

  await pgQuery(
    `UPDATE crosspost_jobs
     SET status = $1, external_post_id = $2, external_post_url = $3, error_text = $4,
         attempts = COALESCE($5, attempts), updated_at = $6, published_at = $7
     WHERE id = $8 AND user_id = $9`,
    [
      params.status, params.externalPostId || '', params.externalPostUrl || '', errTxt,
      params.attempts ?? null, nowIso, publishedAt, params.id, params.userId
    ],
    { safeMode: false, retries: 1 }
  ).catch(() => null);

  const db = await getPgDB();
  db.runLocal(
    `UPDATE crosspost_jobs
     SET status = ?, external_post_id = ?, external_post_url = ?, error_text = ?,
         attempts = COALESCE(?, attempts), updated_at = ?, published_at = ?
     WHERE id = ? AND user_id = ?`,
    [
      params.status, params.externalPostId || '', params.externalPostUrl || '', errTxt,
      params.attempts ?? null, nowIso, publishedAt, params.id, params.userId
    ]
  );
  savePgDB();
  return getCrosspostJobById(params.id, params.userId);
}

export async function getCrosspostJobById(id: string, userId: string): Promise<CrosspostJobRecord | null> {
  await ensureCrosspostPlatformTables();
  try {
    const res = await pgQuery<any>(
      `SELECT * FROM crosspost_jobs WHERE id = $1 AND user_id = $2 LIMIT 1`,
      [id, userId],
      { safeMode: true, retries: 1 }
    );
    if (res.rows?.[0]) return mapJobRow(res.rows[0]);
  } catch {}
  const db = await getPgDB();
  const stmt = db.prepare(`SELECT * FROM crosspost_jobs WHERE id = ? AND user_id = ? LIMIT 1`);
  stmt.bind([id, userId]);
  let row: any = null;
  if (stmt.step()) row = stmt.getAsObject();
  stmt.free();
  return row ? mapJobRow(row) : null;
}

export async function listCrosspostJobs(userId: string, limit = 60): Promise<CrosspostJobRecord[]> {
  await ensureCrosspostPlatformTables();
  const safeLimit = Math.max(1, Math.min(200, Number(limit) || 60));
  try {
    const res = await pgQuery<any>(
      `SELECT * FROM crosspost_jobs WHERE user_id = $1 ORDER BY created_at DESC, id ASC LIMIT $2`,
      [userId, Math.min(100, safeLimit)],
      { safeMode: true, retries: 1 }
    );
    return (res.rows || []).map(mapJobRow);
  } catch {
    const db = await getPgDB();
    const res = db.exec(
      `SELECT * FROM crosspost_jobs WHERE user_id = ? ORDER BY created_at DESC, id ASC LIMIT ?`,
      [userId, safeLimit]
    );
    if (!res[0]) return [];
    const cols = res[0].columns;
    return res[0].values.map((vals) => {
      const obj: Record<string, any> = {};
      cols.forEach((c, idx) => { obj[c] = vals[idx]; });
      return mapJobRow(obj);
    });
  }
}
