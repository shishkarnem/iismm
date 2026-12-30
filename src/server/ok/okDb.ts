import { getPgDB, normalizeUserId, pgQuery, savePgDB } from '../db/postgres';
import {
  decryptChannelSecret,
  encryptChannelSecret
} from '../crosspost/platforms/platformTypes';
import {
  getCrosspostRuntimeSettings,
  loadCrosspostSettingsFromDb
} from '../crosspost/platforms/platformSettingsRepo';
import { resolveUserTeamScope } from '../vk/vkDb';
import { refreshOkAccessToken } from './okApi';

export interface OkAccountRow {
  user_id: string;
  ok_user_id: string;
  full_name: string;
  avatar_url: string;
  access_token_enc: string;
  refresh_token_enc: string;
  expires_at: number;
  updated_at: string;
  created_at: string;
}

export interface OkTargetRow {
  id: string;
  user_id: string;
  ok_user_id: string;
  target_type: 'user' | 'group';
  group_id: string;
  name: string;
  short_name: string;
  avatar_url: string;
  role: string;
  is_selected: number;
  crosspost_tg_to_ok: number;
  crosspost_ok_to_tg: number;
  tg_channel_id: string;
  source_channel_id: string;
  updated_at: string;
}

export interface OkPublicAccount {
  id: string;
  okUserId: string;
  fullName: string;
  avatarUrl: string;
  expiresAt: number;
  updatedAt: string;
  ownerUserId: string;
  ownerName: string;
  isOwn: boolean;
  teamName: string;
}

export interface OkPublicTarget {
  id: string;
  okUserId: string;
  targetType: 'user' | 'group';
  groupId: string;
  name: string;
  shortName: string;
  avatarUrl: string;
  role: string;
  isSelected: boolean;
  crosspostTgToOk: boolean;
  crosspostOkToTg: boolean;
  tgChannelId: string;
  ownerUserId: string;
  ownerName: string;
  isOwn: boolean;
  teamName: string;
}

let okTablesReady = false;

export async function ensureOkTables(): Promise<void> {
  if (okTablesReady) return;
  const ddls = [
    `CREATE TABLE IF NOT EXISTS ok_accounts (
      user_id TEXT PRIMARY KEY,
      ok_user_id TEXT DEFAULT '',
      full_name TEXT DEFAULT '',
      avatar_url TEXT DEFAULT '',
      access_token_enc TEXT DEFAULT '',
      refresh_token_enc TEXT DEFAULT '',
      expires_at INT8 DEFAULT 0,
      updated_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );`,
    `CREATE TABLE IF NOT EXISTS ok_targets (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      ok_user_id TEXT DEFAULT '',
      target_type TEXT NOT NULL DEFAULT 'user',
      group_id TEXT DEFAULT '',
      name TEXT NOT NULL,
      short_name TEXT DEFAULT '',
      avatar_url TEXT DEFAULT '',
      role TEXT DEFAULT 'admin',
      is_selected INT4 DEFAULT 1,
      crosspost_tg_to_ok INT4 DEFAULT 0,
      crosspost_ok_to_tg INT4 DEFAULT 0,
      tg_channel_id TEXT DEFAULT '',
      source_channel_id TEXT DEFAULT '',
      updated_at TEXT NOT NULL
    );`,
    `CREATE TABLE IF NOT EXISTS ok_limits_policy (
      user_id TEXT PRIMARY KEY,
      policy_json TEXT DEFAULT '{}',
      updated_at TEXT NOT NULL
    );`,
    `CREATE TABLE IF NOT EXISTS ok_rate_events (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      target_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      count INT4 DEFAULT 1,
      created_ms INT8 NOT NULL
    );`,
    `CREATE TABLE IF NOT EXISTS ok_deferred_jobs (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      target_id TEXT NOT NULL,
      target_name TEXT DEFAULT '',
      target_type TEXT DEFAULT 'user',
      source TEXT DEFAULT 'manual',
      payload_json TEXT DEFAULT '{}',
      reason_text TEXT DEFAULT '',
      scheduled_for_ms INT8 NOT NULL,
      status TEXT NOT NULL DEFAULT 'queued',
      last_error TEXT DEFAULT '',
      post_url TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );`,
    `CREATE TABLE IF NOT EXISTS ok_group_poll_cursors (
      key_id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      group_id TEXT NOT NULL,
      last_topic_id TEXT DEFAULT '',
      last_polled_ms INT8 DEFAULT 0,
      updated_at TEXT NOT NULL
    );`
  ];

  try {
    const db = await getPgDB();
    for (const ddl of ddls) {
      try { db.mem.public.none(ddl); } catch {}
    }
  } catch {}
  try {
    for (const ddl of ddls) {
      await pgQuery(ddl, [], { safeMode: false, retries: 1 }).catch(() => null);
    }
    okTablesReady = true;
  } catch {}
}

export async function getFreshOkRuntimeKeys(): Promise<{ appKey: string; appSecret: string }> {
  let s = getCrosspostRuntimeSettings();
  if (!s.loadedFromDb || !s.okAppKey || !s.okAppSecret) {
    s = await loadCrosspostSettingsFromDb().catch(() => s);
  }
  return {
    appKey: String(s.okAppKey || '').trim(),
    appSecret: String(s.okAppSecret || '').trim()
  };
}

export function extractOkSecretToken(encrypted: string): { accessToken: string; appSecret: string } {
  const plain = decryptChannelSecret(encrypted);
  if (!plain) return { accessToken: '', appSecret: '' };
  if (plain.startsWith('{')) {
    try {
      const parsed = JSON.parse(plain);
      return {
        accessToken: String(parsed?.accessToken || '').trim(),
        appSecret: String(parsed?.appSecret || '').trim()
      };
    } catch {}
  }
  return { accessToken: plain.trim(), appSecret: '' };
}

/**
 * Seamlessly imports already-connected OK.ru crosspost_channels rows for the user into ok_accounts/ok_targets
 * so existing connections (like personal wall connected via Crossposting) appear immediately everywhere.
 */
export async function syncLegacyCrosspostOkChannelsForUser(rawUserId: string): Promise<void> {
  const userId = normalizeUserId(rawUserId);
  if (!userId) return;
  await ensureOkTables();
  try {
    const res = await pgQuery<any>(
      `SELECT * FROM crosspost_channels WHERE user_id = $1 AND platform = 'okru' ORDER BY updated_at DESC LIMIT 50`,
      [userId],
      { safeMode: true, retries: 1 }
    );
    const rows = res.rows || [];
    if (rows.length === 0) return;

    const existingAcc = await getOkAccountRaw(userId);
    const nowIso = new Date().toISOString();

    for (const r of rows) {
      const cfg = (() => {
        try { return JSON.parse(String(r.config_json || '{}')); } catch { return {}; }
      })();
      const groupId = String(cfg?.okGroupId || '').replace(/\D+/g, '');
      const targetType: 'user' | 'group' = groupId ? 'group' : 'user';
      const targetId = groupId ? `ok_g_${userId}_${groupId}` : `ok_u_${userId}`;
      const cleanName = String(r.name || (groupId ? `Группа OK ${groupId}` : 'Личный профиль OK.ru')).trim();

      const msgMatch = String(r.last_check_message || '').match(/:\s*([^:\n]{2,80})$/);
      const parsedProfileName = msgMatch?.[1]?.trim() || '';
      const resolvedFullName = parsedProfileName || cleanName.replace(/^Моя личка$/i, 'Профиль OK.ru');

      if ((!existingAcc || existingAcc.full_name === 'Профиль OK.ru') && r.secret_token_enc) {
        const extracted = extractOkSecretToken(String(r.secret_token_enc));
        if (extracted.accessToken && (!existingAcc || (parsedProfileName && parsedProfileName !== existingAcc.full_name))) {
          await upsertOkAccount({
            userId,
            okUserId: existingAcc?.ok_user_id || '',
            fullName: resolvedFullName,
            avatarUrl: existingAcc?.avatar_url || '',
            accessToken: extracted.accessToken,
            refreshToken: '',
            expiresAt: existingAcc?.expires_at || 0
          });
        }
      }

      const existingTarget = await pgQuery<any>(
        `SELECT id FROM ok_targets WHERE id = $1 LIMIT 1`,
        [targetId],
        { safeMode: true, retries: 0 }
      ).catch(() => ({ rows: [] as any[] }));

      if (!existingTarget.rows?.length) {
        await upsertOkTarget({
          id: targetId,
          userId,
          okUserId: existingAcc?.ok_user_id || '',
          targetType,
          groupId,
          name: cleanName,
          shortName: '',
          avatarUrl: '',
          role: 'admin',
          isSelected: 1,
          crosspostTgToOk: 0,
          crosspostOkToTg: 0,
          tgChannelId: '',
          sourceChannelId: String(r.id || '')
        });
      }
      void nowIso;
    }
  } catch {}
}

export async function getOkAccountRaw(rawUserId: string): Promise<OkAccountRow | null> {
  const userId = normalizeUserId(rawUserId);
  if (!userId) return null;
  await ensureOkTables();
  try {
    const res = await pgQuery<OkAccountRow>(
      `SELECT * FROM ok_accounts WHERE user_id = $1 LIMIT 1`,
      [userId],
      { safeMode: true, retries: 1 }
    );
    if (res.rows?.[0]) return res.rows[0];
  } catch {}
  try {
    const db = await getPgDB();
    const res = db.exec(`SELECT * FROM ok_accounts WHERE user_id = ? LIMIT 1`, [userId]);
    if (res[0]?.values?.[0]) {
      const cols = res[0].columns;
      const obj: any = {};
      cols.forEach((c, i) => { obj[c] = res[0].values[0][i]; });
      return obj as OkAccountRow;
    }
  } catch {}
  return null;
}

export async function upsertOkAccount(params: {
  userId: string;
  okUserId: string;
  fullName: string;
  avatarUrl: string;
  accessToken: string;
  refreshToken?: string;
  expiresAt?: number;
}): Promise<OkAccountRow> {
  await ensureOkTables();
  const userId = normalizeUserId(params.userId);
  const nowIso = new Date().toISOString();
  const existing = await getOkAccountRaw(userId);
  const accessEnc = params.accessToken
    ? encryptChannelSecret(JSON.stringify({ accessToken: params.accessToken }))
    : existing?.access_token_enc || '';
  const refreshEnc = params.refreshToken
    ? encryptChannelSecret(params.refreshToken)
    : existing?.refresh_token_enc || '';

  const row: OkAccountRow = {
    user_id: userId,
    ok_user_id: params.okUserId || existing?.ok_user_id || '',
    full_name: params.fullName || existing?.full_name || 'Профиль OK.ru',
    avatar_url: params.avatarUrl || existing?.avatar_url || '',
    access_token_enc: accessEnc,
    refresh_token_enc: refreshEnc,
    expires_at: params.expiresAt ?? existing?.expires_at ?? 0,
    updated_at: nowIso,
    created_at: existing?.created_at || nowIso
  };

  await pgQuery(
    `INSERT INTO ok_accounts (user_id, ok_user_id, full_name, avatar_url, access_token_enc, refresh_token_enc, expires_at, updated_at, created_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
     ON CONFLICT (user_id) DO UPDATE SET
       ok_user_id = EXCLUDED.ok_user_id,
       full_name = EXCLUDED.full_name,
       avatar_url = EXCLUDED.avatar_url,
       access_token_enc = EXCLUDED.access_token_enc,
       refresh_token_enc = EXCLUDED.refresh_token_enc,
       expires_at = EXCLUDED.expires_at,
       updated_at = EXCLUDED.updated_at`,
    [row.user_id, row.ok_user_id, row.full_name, row.avatar_url, row.access_token_enc, row.refresh_token_enc, row.expires_at, row.updated_at, row.created_at],
    { safeMode: false, retries: 2 }
  );

  const db = await getPgDB();
  db.runLocal(
    `INSERT OR REPLACE INTO ok_accounts (user_id, ok_user_id, full_name, avatar_url, access_token_enc, refresh_token_enc, expires_at, updated_at, created_at)
     VALUES (?,?,?,?,?,?,?,?,?)`,
    [row.user_id, row.ok_user_id, row.full_name, row.avatar_url, row.access_token_enc, row.refresh_token_enc, row.expires_at, row.updated_at, row.created_at]
  );
  savePgDB();
  return row;
}

export async function deleteOkAccountAndTargets(rawUserId: string): Promise<void> {
  const userId = normalizeUserId(rawUserId);
  if (!userId) return;
  await ensureOkTables();
  await pgQuery(`DELETE FROM ok_accounts WHERE user_id = $1`, [userId], { safeMode: false, retries: 1 }).catch(() => null);
  await pgQuery(`DELETE FROM ok_targets WHERE user_id = $1`, [userId], { safeMode: false, retries: 1 }).catch(() => null);
  const db = await getPgDB();
  db.runLocal(`DELETE FROM ok_accounts WHERE user_id = ?`, [userId]);
  db.runLocal(`DELETE FROM ok_targets WHERE user_id = ?`, [userId]);
  savePgDB();
}

export async function getValidOkAuthForOwner(rawOwnerUserId: string): Promise<{
  ok: boolean;
  auth?: { accessToken: string; appKey: string; appSecret: string };
  okUserId?: string;
  error?: string;
}> {
  const ownerId = normalizeUserId(rawOwnerUserId);
  const keys = await getFreshOkRuntimeKeys();
  if (!keys.appKey || !keys.appSecret) {
    return { ok: false, error: 'В админке не настроены ключи OK.ru (Application Key / Secret Key).' };
  }
  const acc = await getOkAccountRaw(ownerId);
  if (!acc || !acc.access_token_enc) {
    return { ok: false, error: 'Профиль Одноклассников не привязан.' };
  }
  const parsed = extractOkSecretToken(acc.access_token_enc);
  let accessToken = parsed.accessToken;
  const appSecret = parsed.appSecret || keys.appSecret;

  // Auto-refresh OAuth token if nearing expiry
  if (acc.expires_at && acc.expires_at > 0 && Date.now() > acc.expires_at - 60_000 && acc.refresh_token_enc) {
    const refreshToken = decryptChannelSecret(acc.refresh_token_enc);
    if (refreshToken) {
      const refreshed = await refreshOkAccessToken({
        refreshToken,
        clientId: String(process.env.OK_APP_ID || '').trim() || keys.appKey,
        clientSecret: keys.appSecret
      });
      if (refreshed.ok && refreshed.accessToken) {
        accessToken = refreshed.accessToken;
        await upsertOkAccount({
          userId: ownerId,
          okUserId: acc.ok_user_id,
          fullName: acc.full_name,
          avatarUrl: acc.avatar_url,
          accessToken: refreshed.accessToken,
          refreshToken: refreshed.refreshToken,
          expiresAt: refreshed.expiresIn ? Date.now() + refreshed.expiresIn * 1000 : 0
        });
      }
    }
  }

  if (!accessToken) {
    return { ok: false, error: 'Не удалось расшифровать токен OK.ru. Переподключите профиль.' };
  }

  return {
    ok: true,
    okUserId: acc.ok_user_id || '',
    auth: { accessToken, appKey: keys.appKey, appSecret }
  };
}

export async function upsertOkTarget(params: {
  id?: string;
  userId: string;
  okUserId?: string;
  targetType: 'user' | 'group';
  groupId?: string;
  name: string;
  shortName?: string;
  avatarUrl?: string;
  role?: string;
  isSelected?: number;
  crosspostTgToOk?: number;
  crosspostOkToTg?: number;
  tgChannelId?: string;
  sourceChannelId?: string;
}): Promise<OkTargetRow> {
  await ensureOkTables();
  const userId = normalizeUserId(params.userId);
  const gid = String(params.groupId || '').replace(/\D+/g, '');
  const id = params.id || (params.targetType === 'group' && gid ? `ok_g_${userId}_${gid}` : `ok_u_${userId}`);
  const nowIso = new Date().toISOString();

  const row: OkTargetRow = {
    id,
    user_id: userId,
    ok_user_id: String(params.okUserId || ''),
    target_type: params.targetType,
    group_id: gid,
    name: String(params.name || (gid ? `Группа ${gid}` : 'Личный профиль OK.ru')).trim().slice(0, 140),
    short_name: String(params.shortName || '').slice(0, 80),
    avatar_url: String(params.avatarUrl || '').slice(0, 400),
    role: String(params.role || 'admin').slice(0, 40),
    is_selected: params.isSelected ?? 1,
    crosspost_tg_to_ok: params.crosspostTgToOk ?? 0,
    crosspost_ok_to_tg: params.crosspostOkToTg ?? 0,
    tg_channel_id: String(params.tgChannelId || ''),
    source_channel_id: String(params.sourceChannelId || ''),
    updated_at: nowIso
  };

  await pgQuery(
    `INSERT INTO ok_targets (
      id, user_id, ok_user_id, target_type, group_id, name, short_name, avatar_url, role,
      is_selected, crosspost_tg_to_ok, crosspost_ok_to_tg, tg_channel_id, source_channel_id, updated_at
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
    ON CONFLICT (id) DO UPDATE SET
      ok_user_id = EXCLUDED.ok_user_id,
      name = EXCLUDED.name,
      short_name = EXCLUDED.short_name,
      avatar_url = EXCLUDED.avatar_url,
      role = EXCLUDED.role,
      is_selected = EXCLUDED.is_selected,
      crosspost_tg_to_ok = EXCLUDED.crosspost_tg_to_ok,
      crosspost_ok_to_tg = EXCLUDED.crosspost_ok_to_tg,
      tg_channel_id = EXCLUDED.tg_channel_id,
      source_channel_id = EXCLUDED.source_channel_id,
      updated_at = EXCLUDED.updated_at`,
    [
      row.id, row.user_id, row.ok_user_id, row.target_type, row.group_id, row.name,
      row.short_name, row.avatar_url, row.role, row.is_selected, row.crosspost_tg_to_ok,
      row.crosspost_ok_to_tg, row.tg_channel_id, row.source_channel_id, row.updated_at
    ],
    { safeMode: false, retries: 2 }
  );

  const db = await getPgDB();
  db.runLocal(
    `INSERT OR REPLACE INTO ok_targets (
      id, user_id, ok_user_id, target_type, group_id, name, short_name, avatar_url, role,
      is_selected, crosspost_tg_to_ok, crosspost_ok_to_tg, tg_channel_id, source_channel_id, updated_at
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      row.id, row.user_id, row.ok_user_id, row.target_type, row.group_id, row.name,
      row.short_name, row.avatar_url, row.role, row.is_selected, row.crosspost_tg_to_ok,
      row.crosspost_ok_to_tg, row.tg_channel_id, row.source_channel_id, row.updated_at
    ]
  );
  savePgDB();
  return row;
}

export async function listOkTargetsInTeamScope(rawUserId: string): Promise<{
  accounts: OkPublicAccount[];
  targets: OkPublicTarget[];
  memberIds: string[];
}> {
  const userId = normalizeUserId(rawUserId);
  if (!userId) return { accounts: [], targets: [], memberIds: [] };

  await syncLegacyCrosspostOkChannelsForUser(userId);
  const scope = await resolveUserTeamScope(userId);
  const allowedIds = Array.from(new Set(scope.memberIds.map((id) => normalizeUserId(id)).filter(Boolean)));
  if (allowedIds.length === 0) return { accounts: [], targets: [], memberIds: [] };

  const placeholders = allowedIds.map((_, idx) => `$${idx + 1}`).join(',');

  const accRes = await pgQuery<OkAccountRow>(
    `SELECT * FROM ok_accounts WHERE user_id IN (${placeholders})`,
    allowedIds,
    { safeMode: true, retries: 1 }
  ).catch(() => ({ rows: [] as OkAccountRow[] }));

  const tgtRes = await pgQuery<OkTargetRow>(
    `SELECT * FROM ok_targets WHERE user_id IN (${placeholders}) ORDER BY target_type ASC, name ASC`,
    allowedIds,
    { safeMode: true, retries: 1 }
  ).catch(() => ({ rows: [] as OkTargetRow[] }));

  const accounts: OkPublicAccount[] = (accRes.rows || []).map((a) => {
    const isOwn = normalizeUserId(a.user_id) === userId;
    return {
      id: `${String(a.user_id)}_${String(a.ok_user_id || 'ok')}`,
      okUserId: String(a.ok_user_id || ''),
      fullName: String(a.full_name || 'Профиль OK.ru'),
      avatarUrl: String(a.avatar_url || ''),
      expiresAt: Number(a.expires_at || 0),
      updatedAt: String(a.updated_at || ''),
      ownerUserId: String(a.user_id),
      ownerName: isOwn ? 'Вы' : scope.memberNameById.get(String(a.user_id)) || 'Участник команды',
      isOwn,
      teamName: isOwn ? '' : scope.teamName
    };
  });

  const targets: OkPublicTarget[] = (tgtRes.rows || []).map((t) => {
    const isOwn = normalizeUserId(t.user_id) === userId;
    return {
      id: String(t.id),
      okUserId: String(t.ok_user_id || ''),
      targetType: t.target_type === 'group' ? 'group' : 'user',
      groupId: String(t.group_id || ''),
      name: String(t.name || 'Цель OK.ru'),
      shortName: String(t.short_name || ''),
      avatarUrl: String(t.avatar_url || ''),
      role: String(t.role || 'admin'),
      isSelected: Number(t.is_selected) !== 0,
      crosspostTgToOk: Number(t.crosspost_tg_to_ok) !== 0,
      crosspostOkToTg: Number(t.crosspost_ok_to_tg) !== 0,
      tgChannelId: String(t.tg_channel_id || ''),
      ownerUserId: String(t.user_id),
      ownerName: isOwn ? 'Вы' : scope.memberNameById.get(String(t.user_id)) || 'Участник команды',
      isOwn,
      teamName: isOwn ? '' : scope.teamName
    };
  });

  return { accounts, targets, memberIds: allowedIds };
}

export async function getOkTargetByIdInScope(rawUserId: string, targetId: string): Promise<OkTargetRow | null> {
  const userId = normalizeUserId(rawUserId);
  if (!userId || !targetId) return null;
  await syncLegacyCrosspostOkChannelsForUser(userId);
  const scope = await resolveUserTeamScope(userId);
  const allowedSet = new Set(scope.memberIds.map((id) => normalizeUserId(id)));
  const res = await pgQuery<OkTargetRow>(
    `SELECT * FROM ok_targets WHERE id = $1 LIMIT 1`,
    [targetId],
    { safeMode: true, retries: 1 }
  ).catch(() => ({ rows: [] as OkTargetRow[] }));
  const row = res.rows?.[0];
  if (!row) return null;
  if (!allowedSet.has(normalizeUserId(row.user_id))) return null;
  return row;
}
