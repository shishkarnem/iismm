import crypto from 'crypto';
import { getPgDB, pgQuery, savePgDB } from '../../db/postgres';
import {
  registerCrosspostEncryptionKeyProvider,
  decryptChannelSecret,
  encryptChannelSecret
} from './platformTypes';

export interface CrosspostRuntimeSettings {
  encryptionKey: string;
  previousEncryptionKey: string;
  okAppKey: string;
  okAppSecret: string;
  sources: {
    encryptionKey: 'db' | 'env' | 'none';
    okAppKey: 'db' | 'env' | 'none';
    okAppSecret: 'db' | 'env' | 'none';
  };
  loadedFromDb: boolean;
  updatedAt: string;
}

export interface CrosspostAdminSettingsPublicView {
  hasEncryptionKey: boolean;
  encryptionKeyHint: string;
  encryptionKeySource: 'db' | 'env' | 'none';
  okAppKey: string;
  okAppKeySource: 'db' | 'env' | 'none';
  hasOkAppSecret: boolean;
  okAppSecretHint: string;
  okAppSecretSource: 'db' | 'env' | 'none';
  updatedAt: string;
}

const SETTING_KEYS = {
  encryptionKey: 'crosspost_encryption_key',
  previousEncryptionKey: 'crosspost_prev_encryption_key',
  okAppKey: 'ok_app_key',
  okAppSecret: 'ok_app_secret',
  updatedAt: 'crosspost_settings_updated_at'
} as const;

const ALL_DB_KEYS = Object.values(SETTING_KEYS);

let dbSettingsMap: Record<string, string> = {};
let cacheLoadedFromDb = false;

function buildHint(value: string): string {
  const clean = String(value || '').trim();
  if (!clean) return 'Не задан';
  if (clean.length >= 6) return `Сохранён (...${clean.slice(-4)})`;
  return 'Сохранён';
}

function buildRuntimeFromMap(map: Record<string, string>): CrosspostRuntimeSettings {
  const dbEnc = String(map[SETTING_KEYS.encryptionKey] || '').trim();
  const envEnc = String(process.env.CROSSPOST_ENCRYPTION_KEY || '').trim();
  const dbPrevEnc = String(map[SETTING_KEYS.previousEncryptionKey] || '').trim();

  const dbOkKey = String(map[SETTING_KEYS.okAppKey] || '').trim();
  const envOkKey = String(process.env.OK_APP_KEY || '').trim();

  const dbOkSecret = String(map[SETTING_KEYS.okAppSecret] || '').trim();
  const envOkSecret = String(process.env.OK_APP_SECRET || '').trim();

  return {
    encryptionKey: dbEnc || envEnc,
    previousEncryptionKey: dbPrevEnc || (dbEnc && envEnc && dbEnc !== envEnc ? envEnc : ''),
    okAppKey: dbOkKey || envOkKey,
    okAppSecret: dbOkSecret || envOkSecret,
    sources: {
      encryptionKey: dbEnc ? 'db' : envEnc ? 'env' : 'none',
      okAppKey: dbOkKey ? 'db' : envOkKey ? 'env' : 'none',
      okAppSecret: dbOkSecret ? 'db' : envOkSecret ? 'env' : 'none'
    },
    loadedFromDb: cacheLoadedFromDb,
    updatedAt: String(map[SETTING_KEYS.updatedAt] || '')
  };
}

let runtimeSnapshot: CrosspostRuntimeSettings = buildRuntimeFromMap({});

registerCrosspostEncryptionKeyProvider(() => ({
  activeKey: runtimeSnapshot.encryptionKey,
  previousKeys: [
    runtimeSnapshot.previousEncryptionKey,
    String(process.env.CROSSPOST_ENCRYPTION_KEY || '').trim(),
    String(process.env.SESSION_SECRET || '').trim()
  ].filter(Boolean)
}));

function refreshRuntimeSnapshot(): CrosspostRuntimeSettings {
  runtimeSnapshot = buildRuntimeFromMap(dbSettingsMap);
  return runtimeSnapshot;
}

export function getCrosspostRuntimeSettings(): CrosspostRuntimeSettings {
  return runtimeSnapshot;
}

export function getCrosspostAdminSettingsPublicView(): CrosspostAdminSettingsPublicView {
  const s = getCrosspostRuntimeSettings();
  return {
    hasEncryptionKey: Boolean(s.encryptionKey),
    encryptionKeyHint: buildHint(s.encryptionKey),
    encryptionKeySource: s.sources.encryptionKey,
    okAppKey: s.okAppKey,
    okAppKeySource: s.sources.okAppKey,
    hasOkAppSecret: Boolean(s.okAppSecret),
    okAppSecretHint: buildHint(s.okAppSecret),
    okAppSecretSource: s.sources.okAppSecret,
    updatedAt: s.updatedAt
  };
}

async function ensureAppSettingsTable(): Promise<void> {
  const ddl = `CREATE TABLE IF NOT EXISTS app_settings (
    setting_key TEXT PRIMARY KEY,
    setting_value TEXT,
    updated_at TEXT
  );`;
  try {
    const db = await getPgDB();
    db.mem.public.none(ddl);
  } catch {}
  try {
    await pgQuery(ddl, [], { safeMode: false, retries: 1 });
  } catch {}
}

export async function loadCrosspostSettingsFromDb(): Promise<CrosspostRuntimeSettings> {
  await ensureAppSettingsTable();
  const nextMap: Record<string, string> = {};
  let loaded = false;

  try {
    const placeholders = ALL_DB_KEYS.map((_, idx) => `$${idx + 1}`).join(', ');
    const res = await pgQuery<{ setting_key: string; setting_value: string }>(
      `SELECT setting_key, setting_value FROM app_settings WHERE setting_key IN (${placeholders})`,
      ALL_DB_KEYS,
      { safeMode: true, retries: 1 }
    );
    for (const row of res.rows || []) {
      if (row?.setting_key) {
        nextMap[String(row.setting_key)] = String(row.setting_value ?? '').trim();
      }
    }
    loaded = true;
  } catch {
    try {
      const db = await getPgDB();
      const placeholders = ALL_DB_KEYS.map(() => '?').join(', ');
      const res = db.exec(
        `SELECT setting_key, setting_value FROM app_settings WHERE setting_key IN (${placeholders})`,
        ALL_DB_KEYS
      );
      if (res[0]) {
        const cols = res[0].columns;
        const kIdx = cols.indexOf('setting_key');
        const vIdx = cols.indexOf('setting_value');
        for (const vals of res[0].values) {
          const k = String(vals[kIdx] || '').trim();
          if (k) nextMap[k] = String(vals[vIdx] ?? '').trim();
        }
      }
      loaded = true;
    } catch {}
  }

  dbSettingsMap = nextMap;
  cacheLoadedFromDb = loaded;
  return refreshRuntimeSnapshot();
}

async function upsertAppSetting(key: string, value: string, nowIso: string): Promise<void> {
  await pgQuery(
    `INSERT INTO app_settings (setting_key, setting_value, updated_at)
     VALUES ($1, $2, $3)
     ON CONFLICT (setting_key) DO UPDATE SET
       setting_value = EXCLUDED.setting_value,
       updated_at = EXCLUDED.updated_at`,
    [key, value, nowIso],
    { safeMode: false, retries: 2 }
  );
  const db = await getPgDB();
  db.runLocal(
    `INSERT OR REPLACE INTO app_settings (setting_key, setting_value, updated_at)
     VALUES (?, ?, ?)`,
    [key, value, nowIso]
  );
}

async function reencryptExistingChannelTokens(previousKey: string): Promise<number> {
  if (!previousKey) return 0;
  let updated = 0;
  try {
    const res = await pgQuery<{ id: string; secret_token_enc: string }>(
      `SELECT id, secret_token_enc FROM crosspost_channels WHERE COALESCE(secret_token_enc, '') != '' LIMIT 100`,
      [],
      { safeMode: true, retries: 1 }
    );
    for (const row of res.rows || []) {
      const id = String(row.id || '');
      const enc = String(row.secret_token_enc || '').trim();
      if (!id || !enc) continue;
      const plain = decryptChannelSecret(enc);
      if (!plain) continue;
      const reenc = encryptChannelSecret(plain);
      if (!reenc || reenc === enc) continue;
      await pgQuery(
        `UPDATE crosspost_channels SET secret_token_enc = $1, updated_at = $2 WHERE id = $3`,
        [reenc, new Date().toISOString(), id],
        { safeMode: false, retries: 1 }
      ).catch(() => null);
      try {
        const db = await getPgDB();
        db.runLocal(
          `UPDATE crosspost_channels SET secret_token_enc = ?, updated_at = ? WHERE id = ?`,
          [reenc, new Date().toISOString(), id]
        );
      } catch {}
      updated += 1;
    }
    if (updated > 0) savePgDB();
  } catch {}
  return updated;
}

export async function saveCrosspostAdminSettings(input: {
  encryptionKey?: string;
  clearEncryptionKey?: boolean;
  okAppKey?: string;
  okAppSecret?: string;
  clearOkAppSecret?: boolean;
}): Promise<{
  settings: CrosspostAdminSettingsPublicView;
  reencryptedCount: number;
}> {
  await ensureAppSettingsTable();
  const nowIso = new Date().toISOString();
  const prevActiveEncKey = runtimeSnapshot.encryptionKey;
  let encryptionKeyChanged = false;

  const updates: Array<{ key: string; value: string }> = [];

  if (input.clearEncryptionKey) {
    if (prevActiveEncKey) {
      updates.push({ key: SETTING_KEYS.previousEncryptionKey, value: prevActiveEncKey });
    }
    updates.push({ key: SETTING_KEYS.encryptionKey, value: '' });
    encryptionKeyChanged = true;
  } else if (typeof input.encryptionKey === 'string' && input.encryptionKey.trim().length > 0) {
    const cleanKey = input.encryptionKey.trim();
    if (cleanKey.length < 16) {
      throw new Error('Ключ шифрования CROSSPOST_ENCRYPTION_KEY должен быть не короче 16 символов');
    }
    if (prevActiveEncKey && prevActiveEncKey !== cleanKey) {
      updates.push({ key: SETTING_KEYS.previousEncryptionKey, value: prevActiveEncKey });
      encryptionKeyChanged = true;
    }
    updates.push({ key: SETTING_KEYS.encryptionKey, value: cleanKey });
  }

  if (typeof input.okAppKey === 'string') {
    updates.push({ key: SETTING_KEYS.okAppKey, value: input.okAppKey.trim() });
  }

  if (input.clearOkAppSecret) {
    updates.push({ key: SETTING_KEYS.okAppSecret, value: '' });
  } else if (typeof input.okAppSecret === 'string' && input.okAppSecret.trim().length > 0) {
    updates.push({ key: SETTING_KEYS.okAppSecret, value: input.okAppSecret.trim() });
  }

  updates.push({ key: SETTING_KEYS.updatedAt, value: nowIso });

  for (const item of updates) {
    await upsertAppSetting(item.key, item.value, nowIso);
  }
  savePgDB();

  for (const item of updates) {
    dbSettingsMap[item.key] = item.value;
  }
  cacheLoadedFromDb = true;
  refreshRuntimeSnapshot();

  let reencryptedCount = 0;
  if (encryptionKeyChanged && prevActiveEncKey) {
    reencryptedCount = await reencryptExistingChannelTokens(prevActiveEncKey);
  }

  return {
    settings: getCrosspostAdminSettingsPublicView(),
    reencryptedCount
  };
}

export function generateStrongEncryptionKey(): string {
  return crypto.randomBytes(32).toString('hex');
}
