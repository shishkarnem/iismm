import crypto from 'crypto';
import { pgQuery } from '../pg/client/pgHttpClient';

export interface VkAccountRow {
  user_id: string;
  vk_user_id: string;
  full_name: string;
  first_name: string;
  last_name: string;
  avatar_url: string;
  email: string;
  access_token: string;
  refresh_token: string;
  device_id: string;
  expires_at: number;
  scopes: string;
  updated_at: string;
  created_at: string;
}

export interface VkTargetRow {
  id: string;
  user_id: string;
  vk_user_id: string;
  target_type: 'user' | 'group';
  owner_id: string;
  group_id: string | null;
  name: string;
  screen_name: string;
  avatar_url: string;
  role: string;
  is_selected: number;
  crosspost_tg_to_vk: number;
  crosspost_vk_to_tg: number;
  tg_channel_id: string;
  callback_secret: string;
  updated_at: string;
}

export interface VkPublicAccount {
  vkUserId: string;
  fullName: string;
  firstName: string;
  lastName: string;
  avatarUrl: string;
  email: string;
  scopes: string[];
  hasExtendedScopes: {
    groups: boolean;
    wall: boolean;
    photos: boolean;
    video: boolean;
    docs: boolean;
  };
  expiresAt: number;
  updatedAt: string;
}

export interface VkPublicTarget {
  id: string;
  targetType: 'user' | 'group';
  ownerId: string;
  groupId: string | null;
  name: string;
  screenName: string;
  avatarUrl: string;
  role: string;
  isSelected: boolean;
  crosspostTgToVk: boolean;
  crosspostVkToTg: boolean;
  tgChannelId: string;
  callbackSecret?: string;
  confirmationCode?: string;
}

let ensurePromise: Promise<void> | null = null;

export async function ensureVkTables(): Promise<void> {
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    await pgQuery(`
      CREATE TABLE IF NOT EXISTS vk_accounts (
        user_id TEXT PRIMARY KEY,
        vk_user_id TEXT NOT NULL,
        full_name TEXT DEFAULT '',
        first_name TEXT DEFAULT '',
        last_name TEXT DEFAULT '',
        avatar_url TEXT DEFAULT '',
        email TEXT DEFAULT '',
        access_token TEXT NOT NULL DEFAULT '',
        refresh_token TEXT NOT NULL DEFAULT '',
        device_id TEXT DEFAULT '',
        expires_at BIGINT DEFAULT 0,
        scopes TEXT DEFAULT '',
        updated_at TEXT NOT NULL,
        created_at TEXT NOT NULL
      )
    `);
    await pgQuery(`
      CREATE TABLE IF NOT EXISTS vk_targets (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        vk_user_id TEXT NOT NULL,
        target_type TEXT NOT NULL,
        owner_id TEXT NOT NULL,
        group_id TEXT,
        name TEXT NOT NULL DEFAULT '',
        screen_name TEXT DEFAULT '',
        avatar_url TEXT DEFAULT '',
        role TEXT DEFAULT '',
        is_selected INT4 DEFAULT 0,
        crosspost_tg_to_vk INT4 DEFAULT 0,
        crosspost_vk_to_tg INT4 DEFAULT 0,
        tg_channel_id TEXT DEFAULT '',
        callback_secret TEXT DEFAULT '',
        updated_at TEXT NOT NULL
      )
    `);
    await pgQuery(`CREATE INDEX IF NOT EXISTS idx_vk_targets_user ON vk_targets (user_id)`);
    await pgQuery(`CREATE INDEX IF NOT EXISTS idx_vk_targets_group ON vk_targets (group_id)`);
    await pgQuery(`
      CREATE TABLE IF NOT EXISTS vk_crosspost_links (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        target_owner_id TEXT NOT NULL,
        vk_post_id TEXT DEFAULT '',
        tg_chat_id TEXT DEFAULT '',
        tg_message_id TEXT DEFAULT '',
        direction TEXT NOT NULL,
        content_hash TEXT DEFAULT '',
        created_at TEXT NOT NULL
      )
    `);
    await pgQuery(`CREATE INDEX IF NOT EXISTS idx_vk_crosspost_lookup ON vk_crosspost_links (target_owner_id, vk_post_id)`);
    await pgQuery(`
      CREATE TABLE IF NOT EXISTS vk_oauth_states (
        state TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        code_verifier TEXT NOT NULL,
        nonce_hash TEXT NOT NULL,
        redirect_uri TEXT NOT NULL,
        origin TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        result_json TEXT DEFAULT '',
        expires_at BIGINT NOT NULL,
        created_at TEXT NOT NULL
      )
    `);
    await pgQuery(`CREATE INDEX IF NOT EXISTS idx_vk_oauth_states_exp ON vk_oauth_states (expires_at)`);
  })().catch((err) => {
    ensurePromise = null;
    throw err;
  });
  return ensurePromise;
}

export function parseScopeList(raw?: string): string[] {
  return Array.from(
    new Set(
      String(raw || '')
        .split(/[\s,]+/)
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
    )
  );
}

export function toPublicVkAccount(row: VkAccountRow): VkPublicAccount {
  const scopes = parseScopeList(row.scopes);
  const scopeSet = new Set(scopes);
  return {
    vkUserId: String(row.vk_user_id),
    fullName: row.full_name || [row.first_name, row.last_name].filter(Boolean).join(' ') || `VK #${row.vk_user_id}`,
    firstName: row.first_name || '',
    lastName: row.last_name || '',
    avatarUrl: row.avatar_url || '',
    email: row.email || '',
    scopes,
    hasExtendedScopes: {
      groups: scopeSet.has('groups'),
      wall: scopeSet.has('wall'),
      photos: scopeSet.has('photos'),
      video: scopeSet.has('video'),
      docs: scopeSet.has('docs')
    },
    expiresAt: Number(row.expires_at || 0),
    updatedAt: row.updated_at || ''
  };
}

export function toPublicVkTarget(row: VkTargetRow): VkPublicTarget {
  return {
    id: row.id,
    targetType: row.target_type === 'user' ? 'user' : 'group',
    ownerId: String(row.owner_id),
    groupId: row.group_id ? String(row.group_id) : null,
    name: row.name || '',
    screenName: row.screen_name || '',
    avatarUrl: row.avatar_url || '',
    role: row.role || '',
    isSelected: Number(row.is_selected || 0) === 1,
    crosspostTgToVk: Number(row.crosspost_tg_to_vk || 0) === 1,
    crosspostVkToTg: Number(row.crosspost_vk_to_tg || 0) === 1,
    tgChannelId: row.tg_channel_id || '',
    ...(row.target_type === 'group' && row.callback_secret ? { callbackSecret: row.callback_secret } : {})
  };
}

export async function getVkCallbackConfirmMap(groupIds: string[]): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  const cleanIds = Array.from(new Set(groupIds.map((id) => String(id).replace(/\D/g, '')).filter(Boolean)));
  if (cleanIds.length === 0) return map;
  for (const gid of cleanIds) {
    const res = await pgQuery<{ value: string }>(
      `SELECT value FROM app_settings WHERE key = $1 LIMIT 1`,
      [`vk_callback_confirm_${gid}`]
    ).catch(() => ({ rows: [] as Array<{ value: string }> }));
    const val = String(res.rows?.[0]?.value || '').trim();
    if (val) map.set(gid, val);
  }
  return map;
}

export async function saveVkCallbackConfirmCode(groupId: string, code: string): Promise<void> {
  const gid = String(groupId || '').replace(/\D/g, '');
  if (!gid) return;
  const key = `vk_callback_confirm_${gid}`;
  const cleanVal = String(code || '').trim().slice(0, 128);
  await pgQuery(
    `INSERT INTO app_settings (key, value, updated_at)
     VALUES ($1, $2, $3)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at`,
    [key, cleanVal, new Date().toISOString()]
  );
}

export async function deleteVkTargetById(userId: string, targetId: string): Promise<boolean> {
  await ensureVkTables();
  await pgQuery(`DELETE FROM vk_targets WHERE id = $1 AND user_id = $2`, [String(targetId), String(userId)]);
  return true;
}

export async function getVkAccount(userId: string): Promise<VkAccountRow | null> {
  await ensureVkTables();
  const res = await pgQuery<VkAccountRow>(
    `SELECT * FROM vk_accounts WHERE user_id = $1 LIMIT 1`,
    [String(userId)]
  );
  return res.rows?.[0] || null;
}

export async function upsertVkAccount(input: {
  userId: string;
  vkUserId: string;
  fullName: string;
  firstName: string;
  lastName: string;
  avatarUrl: string;
  email: string;
  accessToken: string;
  refreshToken: string;
  deviceId: string;
  expiresAt: number;
  scopes: string;
}): Promise<void> {
  await ensureVkTables();
  const now = new Date().toISOString();
  await pgQuery(
    `INSERT INTO vk_accounts (
       user_id, vk_user_id, full_name, first_name, last_name, avatar_url, email,
       access_token, refresh_token, device_id, expires_at, scopes, updated_at, created_at
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
     ON CONFLICT (user_id) DO UPDATE SET
       vk_user_id = EXCLUDED.vk_user_id,
       full_name = EXCLUDED.full_name,
       first_name = EXCLUDED.first_name,
       last_name = EXCLUDED.last_name,
       avatar_url = CASE WHEN EXCLUDED.avatar_url <> '' THEN EXCLUDED.avatar_url ELSE vk_accounts.avatar_url END,
       email = CASE WHEN EXCLUDED.email <> '' THEN EXCLUDED.email ELSE vk_accounts.email END,
       access_token = EXCLUDED.access_token,
       refresh_token = CASE WHEN EXCLUDED.refresh_token <> '' THEN EXCLUDED.refresh_token ELSE vk_accounts.refresh_token END,
       device_id = CASE WHEN EXCLUDED.device_id <> '' THEN EXCLUDED.device_id ELSE vk_accounts.device_id END,
       expires_at = EXCLUDED.expires_at,
       scopes = EXCLUDED.scopes,
       updated_at = EXCLUDED.updated_at`,
    [
      String(input.userId),
      String(input.vkUserId),
      input.fullName || '',
      input.firstName || '',
      input.lastName || '',
      input.avatarUrl || '',
      input.email || '',
      input.accessToken || '',
      input.refreshToken || '',
      input.deviceId || '',
      Math.max(0, Math.floor(Number(input.expiresAt || 0))),
      input.scopes || '',
      now,
      now
    ]
  );
}

export async function updateVkTokens(
  userId: string,
  accessToken: string,
  refreshToken: string,
  expiresAt: number,
  deviceId?: string,
  scopes?: string
): Promise<void> {
  await ensureVkTables();
  const now = new Date().toISOString();
  await pgQuery(
    `UPDATE vk_accounts
     SET access_token = $2,
         refresh_token = CASE WHEN $3 <> '' THEN $3 ELSE refresh_token END,
         expires_at = $4,
         device_id = CASE WHEN $5 <> '' THEN $5 ELSE device_id END,
         scopes = CASE WHEN $6 <> '' THEN $6 ELSE scopes END,
         updated_at = $7
     WHERE user_id = $1`,
    [
      String(userId),
      accessToken,
      refreshToken || '',
      Math.max(0, Math.floor(Number(expiresAt || 0))),
      deviceId || '',
      scopes || '',
      now
    ]
  );
}

export async function deleteVkAccount(userId: string): Promise<void> {
  await ensureVkTables();
  await pgQuery(`DELETE FROM vk_targets WHERE user_id = $1`, [String(userId)]);
  await pgQuery(`DELETE FROM vk_accounts WHERE user_id = $1`, [String(userId)]);
}

export async function listVkTargets(userId: string): Promise<VkTargetRow[]> {
  await ensureVkTables();
  const res = await pgQuery<VkTargetRow>(
    `SELECT * FROM vk_targets WHERE user_id = $1 ORDER BY CASE WHEN target_type = 'user' THEN 0 ELSE 1 END, name ASC`,
    [String(userId)]
  );
  return res.rows || [];
}

export async function upsertVkTargetsFromSync(
  userId: string,
  vkUserId: string,
  items: Array<{
    targetType: 'user' | 'group';
    ownerId: string;
    groupId: string | null;
    name: string;
    screenName: string;
    avatarUrl: string;
    role: string;
  }>
): Promise<VkTargetRow[]> {
  await ensureVkTables();
  const now = new Date().toISOString();
  for (const item of items) {
    const id = `vk_${userId}_${item.targetType}_${item.ownerId}`;
    const defaultSelected = item.targetType === 'user' ? 1 : 0;
    const secret = crypto.randomBytes(16).toString('hex');
    await pgQuery(
      `INSERT INTO vk_targets (
         id, user_id, vk_user_id, target_type, owner_id, group_id, name, screen_name, avatar_url,
         role, is_selected, crosspost_tg_to_vk, crosspost_vk_to_tg, tg_channel_id, callback_secret, updated_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,0,0,'',$12,$13)
       ON CONFLICT (id) DO UPDATE SET
         vk_user_id = EXCLUDED.vk_user_id,
         name = EXCLUDED.name,
         screen_name = EXCLUDED.screen_name,
         avatar_url = EXCLUDED.avatar_url,
         role = EXCLUDED.role,
         updated_at = EXCLUDED.updated_at`,
      [
        id,
        String(userId),
        String(vkUserId),
        item.targetType,
        String(item.ownerId),
        item.groupId ? String(item.groupId) : null,
        item.name || '',
        item.screenName || '',
        item.avatarUrl || '',
        item.role || '',
        defaultSelected,
        secret,
        now
      ]
    );
  }
  return listVkTargets(userId);
}

export async function saveVkTargetsSelection(
  userId: string,
  updates: Array<{
    id: string;
    isSelected?: boolean;
    crosspostTgToVk?: boolean;
    crosspostVkToTg?: boolean;
    tgChannelId?: string;
  }>
): Promise<VkTargetRow[]> {
  await ensureVkTables();
  const now = new Date().toISOString();
  for (const u of updates) {
    if (!u?.id) continue;
    await pgQuery(
      `UPDATE vk_targets
       SET is_selected = COALESCE($3, is_selected),
           crosspost_tg_to_vk = COALESCE($4, crosspost_tg_to_vk),
           crosspost_vk_to_tg = COALESCE($5, crosspost_vk_to_tg),
           tg_channel_id = COALESCE($6, tg_channel_id),
           updated_at = $7
       WHERE id = $1 AND user_id = $2`,
      [
        String(u.id),
        String(userId),
        u.isSelected !== undefined ? (u.isSelected ? 1 : 0) : null,
        u.crosspostTgToVk !== undefined ? (u.crosspostTgToVk ? 1 : 0) : null,
        u.crosspostVkToTg !== undefined ? (u.crosspostVkToTg ? 1 : 0) : null,
        u.tgChannelId !== undefined ? String(u.tgChannelId).trim() : null,
        now
      ]
    );
  }
  return listVkTargets(userId);
}

export async function findVkTargetsByGroupId(groupId: string): Promise<VkTargetRow[]> {
  await ensureVkTables();
  const cleanGroupId = String(groupId).replace(/\D/g, '');
  if (!cleanGroupId) return [];
  const res = await pgQuery<VkTargetRow>(
    `SELECT * FROM vk_targets WHERE group_id = $1`,
    [cleanGroupId]
  );
  return res.rows || [];
}

export async function hasCrosspostLink(
  targetOwnerId: string,
  vkPostId: string,
  contentHash?: string
): Promise<boolean> {
  await ensureVkTables();
  if (vkPostId) {
    const r = await pgQuery<{ id: string }>(
      `SELECT id FROM vk_crosspost_links WHERE target_owner_id = $1 AND vk_post_id = $2 LIMIT 1`,
      [String(targetOwnerId), String(vkPostId)]
    );
    if ((r.rows || []).length > 0) return true;
  }
  if (contentHash) {
    const r2 = await pgQuery<{ id: string }>(
      `SELECT id FROM vk_crosspost_links WHERE target_owner_id = $1 AND content_hash = $2 AND created_at > $3 LIMIT 1`,
      [String(targetOwnerId), contentHash, new Date(Date.now() - 24 * 3600_000).toISOString()]
    );
    if ((r2.rows || []).length > 0) return true;
  }
  return false;
}

export async function recordCrosspostLink(params: {
  userId: string;
  targetOwnerId: string;
  vkPostId?: string;
  tgChatId?: string;
  tgMessageId?: string;
  direction: 'tg_to_vk' | 'vk_to_tg';
  contentHash?: string;
}): Promise<void> {
  await ensureVkTables();
  const id = `vkxl_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  await pgQuery(
    `INSERT INTO vk_crosspost_links (id, user_id, target_owner_id, vk_post_id, tg_chat_id, tg_message_id, direction, content_hash, created_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [
      id,
      String(params.userId),
      String(params.targetOwnerId),
      String(params.vkPostId || ''),
      String(params.tgChatId || ''),
      String(params.tgMessageId || ''),
      params.direction,
      String(params.contentHash || ''),
      new Date().toISOString()
    ]
  );
}

export interface VkOAuthStateRow {
  state: string;
  user_id: string;
  code_verifier: string;
  nonce_hash: string;
  redirect_uri: string;
  origin: string;
  status: string;
  result_json: string;
  expires_at: number;
  created_at: string;
}

export async function saveVkOAuthStateRow(row: {
  state: string;
  userId: string;
  codeVerifier: string;
  nonceHash: string;
  redirectUri: string;
  origin: string;
  expiresAt: number;
}): Promise<void> {
  await ensureVkTables();
  const now = new Date().toISOString();
  // Best-effort cleanup of expired rows
  await pgQuery(`DELETE FROM vk_oauth_states WHERE expires_at < $1`, [Date.now() - 60_000]).catch(() => null);
  await pgQuery(
    `INSERT INTO vk_oauth_states (
       state, user_id, code_verifier, nonce_hash, redirect_uri, origin, status, result_json, expires_at, created_at
     ) VALUES ($1,$2,$3,$4,$5,$6,'pending','',$7,$8)
     ON CONFLICT (state) DO UPDATE SET
       user_id = EXCLUDED.user_id,
       code_verifier = EXCLUDED.code_verifier,
       nonce_hash = EXCLUDED.nonce_hash,
       redirect_uri = EXCLUDED.redirect_uri,
       origin = EXCLUDED.origin,
       status = 'pending',
       result_json = '',
       expires_at = EXCLUDED.expires_at,
       created_at = EXCLUDED.created_at`,
    [
      row.state,
      String(row.userId),
      row.codeVerifier,
      row.nonceHash,
      row.redirectUri,
      row.origin,
      Math.floor(row.expiresAt),
      now
    ]
  );
}

export async function getVkOAuthStateRow(state: string): Promise<VkOAuthStateRow | null> {
  await ensureVkTables();
  const res = await pgQuery<VkOAuthStateRow>(
    `SELECT * FROM vk_oauth_states WHERE state = $1 LIMIT 1`,
    [state]
  );
  return res.rows?.[0] || null;
}

export async function updateVkOAuthStateStatus(
  state: string,
  status: 'processing' | 'done' | 'error',
  resultJson: string,
  keepUntilMs: number
): Promise<void> {
  await ensureVkTables();
  await pgQuery(
    `UPDATE vk_oauth_states SET status = $2, result_json = $3, expires_at = $4 WHERE state = $1`,
    [state, status, resultJson, Math.floor(keepUntilMs)]
  );
}

export async function deleteVkOAuthStateRow(state: string): Promise<void> {
  await ensureVkTables();
  await pgQuery(`DELETE FROM vk_oauth_states WHERE state = $1`, [state]);
}

