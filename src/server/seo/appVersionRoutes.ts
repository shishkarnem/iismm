import type { Express, Request, Response } from 'express';
import type { PgCloudDatabase } from '../pg/cache/pgMemAdapter';
import { getPgDB, getSyncPgDB, isPgDbHydrated, refreshTableCacheFromCloud, savePgDB } from '../db/postgres';
import { pgQuery } from '../pg/client/pgHttpClient';

export const DEFAULT_APP_VERSION = 'v.1.56';
const VERSION_CACHE_TTL_MS = 10_000;
let cachedVersionEntry: { version: string; updatedAt: string; fetchedAt: number } | null = null;

export function normalizeAppVersionInput(raw: unknown): string {
  const trimmed = String(raw ?? '').trim().slice(0, 40);
  if (!trimmed) return DEFAULT_APP_VERSION;
  if (/^\d/.test(trimmed)) {
    return `v.${trimmed}`;
  }
  return trimmed;
}

export function initAppSettingsTable(_db: PgCloudDatabase): void {
  // Do NOT insert or overwrite app_version with a hardcoded fallback on startup.
  // Cloud PostgreSQL app_settings is the single source of truth.
}

function readVersionFromMemDb(db: PgCloudDatabase): { version: string; updatedAt: string } | null {
  try {
    const stmt = db.prepare(
      "SELECT setting_value, updated_at FROM app_settings WHERE setting_key = 'app_version' LIMIT 1"
    );
    let version = '';
    let updatedAt = new Date().toISOString();
    if (stmt.step()) {
      const row = stmt.getAsObject() as { setting_value?: string; updated_at?: string };
      if (row.setting_value && row.setting_value.trim()) {
        version = row.setting_value.trim();
      }
      if (row.updated_at) {
        updatedAt = String(row.updated_at);
      }
    }
    stmt.free();
    if (!version) return null;
    return { version, updatedAt };
  } catch {
    return null;
  }
}

async function fetchVersionFromCloudPg(): Promise<{ version: string; updatedAt: string } | null> {
  const cloudRes = await pgQuery<{ setting_value?: string; updated_at?: string }>(
    "SELECT setting_value, updated_at FROM app_settings WHERE setting_key = 'app_version' LIMIT 1",
    [],
    { retries: 1 }
  ).catch(() => null);
  const cloudRow = cloudRes?.rows?.[0];
  if (cloudRow?.setting_value && String(cloudRow.setting_value).trim()) {
    return {
      version: String(cloudRow.setting_value).trim(),
      updatedAt: cloudRow.updated_at ? String(cloudRow.updated_at) : new Date().toISOString()
    };
  }
  return null;
}

export async function getStoredAppVersion(): Promise<{ version: string; updatedAt: string }> {
  try {
    const now = Date.now();
    if (cachedVersionEntry && now - cachedVersionEntry.fetchedAt < VERSION_CACHE_TTL_MS) {
      return {
        version: cachedVersionEntry.version,
        updatedAt: cachedVersionEntry.updatedAt
      };
    }

    const cloudData = await fetchVersionFromCloudPg();
    if (cloudData) {
      cachedVersionEntry = { ...cloudData, fetchedAt: now };
      return cloudData;
    }

    if (isPgDbHydrated()) {
      const syncDb = getSyncPgDB();
      const memData = syncDb ? readVersionFromMemDb(syncDb) : null;
      if (memData) {
        cachedVersionEntry = { ...memData, fetchedAt: now };
        return memData;
      }
    } else {
      const db = await getPgDB().catch(() => null);
      const memData = db ? readVersionFromMemDb(db) : null;
      if (memData) {
        cachedVersionEntry = { ...memData, fetchedAt: now };
        return memData;
      }
    }

    return {
      version: cachedVersionEntry?.version || DEFAULT_APP_VERSION,
      updatedAt: cachedVersionEntry?.updatedAt || new Date().toISOString()
    };
  } catch (err) {
    console.error('[AppVersion] Ошибка чтения версии сборки:', err);
    return {
      version: cachedVersionEntry?.version || DEFAULT_APP_VERSION,
      updatedAt: cachedVersionEntry?.updatedAt || new Date().toISOString()
    };
  }
}

export async function getLiveAppVersionFromPg(): Promise<string> {
  const { version } = await getStoredAppVersion();
  return version || DEFAULT_APP_VERSION;
}

export function registerAppVersionRoutes(app: Express): void {
  app.get('/api/app-version', async (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const data = await getStoredAppVersion();
    res.json({
      success: true,
      version: data.version,
      updatedAt: data.updatedAt
    });
  });

  const handleUpdateVersion = async (req: Request, res: Response) => {
    try {
      const rawVersion = req.body?.version;
      if (typeof rawVersion !== 'string' || !rawVersion.trim()) {
        return res.status(400).json({
          success: false,
          error: 'Укажите корректное обозначение версии сборки (например, v.1.58)'
        });
      }

      const normalizedVersion = normalizeAppVersionInput(rawVersion);
      const nowIso = new Date().toISOString();

      await pgQuery(
        `INSERT INTO app_settings (setting_key, setting_value, updated_at)
         VALUES ('app_version', $1, $2)
         ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value, updated_at = EXCLUDED.updated_at`,
        [normalizedVersion, nowIso]
      );

      const db = await getPgDB();
      initAppSettingsTable(db);
      db.run(
        `INSERT OR REPLACE INTO app_settings (setting_key, setting_value, updated_at)
         VALUES ('app_version', ?, ?)`,
        [normalizedVersion, nowIso]
      );
      await refreshTableCacheFromCloud('app_settings').catch(() => null);
      savePgDB();
      cachedVersionEntry = {
        version: normalizedVersion,
        updatedAt: nowIso,
        fetchedAt: Date.now()
      };

      res.json({
        success: true,
        version: normalizedVersion,
        updatedAt: nowIso
      });
    } catch (err: any) {
      console.error('[AppVersion] Ошибка сохранения версии сборки:', err);
      res.status(500).json({
        success: false,
        error: 'Не удалось сохранить версию сборки в базе данных PostgreSQL'
      });
    }
  };

  app.put('/api/admin/app-version', handleUpdateVersion);
  app.post('/api/admin/app-version', handleUpdateVersion);
}
