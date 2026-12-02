import type { Express, Request, Response } from 'express';
import { getPgDB, getSyncPgDB, getUserFromPg, isPgDbHydrated, normalizeUserId, refreshTableCacheFromCloud, savePgDB } from '../db/postgres';
import { pgQuery } from '../pg/client/pgHttpClient';
import { DB } from '../db';
import {
  DEFAULT_ECOSYSTEM_CONFIG,
  EcosystemProductsConfig,
  sanitizeEcosystemLayout,
  sanitizeEcosystemProductsConfig,
  sanitizeHttpUrl
} from '../../shared/ecosystemProductsConfig';

const ECOSYSTEM_SETTING_KEY = 'ecosystem_products_config';
const CACHE_TTL_MS = 10_000;
const PRIMARY_ADMIN_IDS = new Set(['16926299042', '169262990']);

let cachedEntry: {
  config: EcosystemProductsConfig;
  updatedAt: string;
  fetchedAt: number;
} | null = null;

async function requireAdminActor(req: Request, res: Response): Promise<{ userId: string } | null> {
  await getPgDB();
  const rawUid = String(
    req.headers['x-user-id'] || req.body?.userId || req.query?.userId || ''
  ).trim();
  const normUid = rawUid ? normalizeUserId(rawUid) : '';
  if (!normUid) {
    res.status(401).json({ success: false, error: 'Требуется авторизация администратора' });
    return null;
  }
  if (PRIMARY_ADMIN_IDS.has(normUid) || PRIMARY_ADMIN_IDS.has(rawUid)) {
    return { userId: normUid };
  }
  const pgUser = getUserFromPg(normUid);
  const memUser = DB.getUserById(normUid) || DB.getUserById(rawUid);
  const role = String(pgUser?.role || memUser?.role || '').toLowerCase();
  if (role === 'admin' || role === 'superadmin') {
    return { userId: normUid };
  }
  res.status(403).json({ success: false, error: 'Доступ разрешён только администраторам' });
  return null;
}

function parseStoredConfig(rawJson: string): EcosystemProductsConfig | null {
  try {
    const parsed = JSON.parse(rawJson);
    return sanitizeEcosystemProductsConfig(parsed, { allowEmptyProducts: true });
  } catch {
    return null;
  }
}

async function fetchConfigFromCloudPg(): Promise<{
  config: EcosystemProductsConfig;
  updatedAt: string;
} | null> {
  const res = await pgQuery<{ setting_value?: string; updated_at?: string }>(
    'SELECT setting_value, updated_at FROM app_settings WHERE setting_key = $1 LIMIT 1',
    [ECOSYSTEM_SETTING_KEY],
    { retries: 1 }
  ).catch(() => null);

  const row = res?.rows?.[0];
  if (!row?.setting_value) return null;
  const parsed = parseStoredConfig(String(row.setting_value));
  if (!parsed) return null;
  return {
    config: parsed,
    updatedAt: row.updated_at ? String(row.updated_at) : new Date().toISOString()
  };
}

function readConfigFromMemDb(): {
  config: EcosystemProductsConfig;
  updatedAt: string;
} | null {
  try {
    const db = getSyncPgDB();
    if (!db) return null;
    const stmt = db.prepare(
      'SELECT setting_value, updated_at FROM app_settings WHERE setting_key = ? LIMIT 1'
    );
    stmt.bind([ECOSYSTEM_SETTING_KEY]);
    let result: { config: EcosystemProductsConfig; updatedAt: string } | null = null;
    if (stmt.step()) {
      const row = stmt.getAsObject() as { setting_value?: string; updated_at?: string };
      if (row.setting_value) {
        const parsed = parseStoredConfig(String(row.setting_value));
        if (parsed) {
          result = {
            config: parsed,
            updatedAt: row.updated_at ? String(row.updated_at) : new Date().toISOString()
          };
        }
      }
    }
    stmt.free();
    return result;
  } catch {
    return null;
  }
}

async function seedDefaultConfigIfMissing(): Promise<{
  config: EcosystemProductsConfig;
  updatedAt: string;
}> {
  const nowIso = new Date().toISOString();
  const payloadJson = JSON.stringify(DEFAULT_ECOSYSTEM_CONFIG);

  await pgQuery(
    `INSERT INTO app_settings (setting_key, setting_value, updated_at)
     VALUES ($1, $2, $3)
     ON CONFLICT (setting_key) DO NOTHING`,
    [ECOSYSTEM_SETTING_KEY, payloadJson, nowIso]
  ).catch(() => null);

  // Re-read from PostgreSQL in case another worker or previous run already populated it
  const existing = await fetchConfigFromCloudPg();
  if (existing) {
    return existing;
  }

  const db = await getPgDB().catch(() => null);
  if (db) {
    db.run(
      `INSERT OR IGNORE INTO app_settings (setting_key, setting_value, updated_at)
       VALUES (?, ?, ?)`,
      [ECOSYSTEM_SETTING_KEY, payloadJson, nowIso]
    );
    savePgDB();
  }

  return {
    config: DEFAULT_ECOSYSTEM_CONFIG,
    updatedAt: nowIso
  };
}

const MIGRATION_RENTROP_SUPPORT_KEY = 'ecosystem_products_migrated_rentrop_support_v1';
let rentropMigrationChecked = false;

async function ensureRentropSupportMigrationOnce(
  current: { config: EcosystemProductsConfig; updatedAt: string }
): Promise<{ config: EcosystemProductsConfig; updatedAt: string }> {
  if (rentropMigrationChecked) return current;
  rentropMigrationChecked = true;

  try {
    const markerRes = await pgQuery<{ setting_value?: string }>(
      'SELECT setting_value FROM app_settings WHERE setting_key = $1 LIMIT 1',
      [MIGRATION_RENTROP_SUPPORT_KEY],
      { retries: 1 }
    ).catch(() => null);

    if (markerRes?.rows && markerRes.rows.length > 0) {
      return current;
    }

    const existingIds = new Set(current.config.products.map((p) => p.id));
    const existingHrefs = new Set(current.config.products.map((p) => p.href.replace(/\/+$/, '').toLowerCase()));
    const toAppend = DEFAULT_ECOSYSTEM_CONFIG.products.filter(
      (item) =>
        (item.id === 'eco-rentrop' || item.id === 'eco-support-chat') &&
        !existingIds.has(item.id) &&
        !existingHrefs.has(item.href.replace(/\/+$/, '').toLowerCase())
    );

    const nowIso = new Date().toISOString();
    let updatedConfig = current.config;
    let updatedAt = current.updatedAt;

    if (toAppend.length > 0) {
      const mergedProducts = [...current.config.products, ...toAppend].map((item, idx) => ({
        ...item,
        order: idx
      }));
      updatedConfig = {
        ...current.config,
        products: mergedProducts
      };
      const serialized = JSON.stringify(updatedConfig);
      await pgQuery(
        `INSERT INTO app_settings (setting_key, setting_value, updated_at)
         VALUES ($1, $2, $3)
         ON CONFLICT (setting_key) DO UPDATE SET
           setting_value = EXCLUDED.setting_value,
           updated_at = EXCLUDED.updated_at`,
        [ECOSYSTEM_SETTING_KEY, serialized, nowIso]
      ).catch(() => null);

      const db = await getPgDB().catch(() => null);
      if (db) {
        db.run(
          `INSERT OR REPLACE INTO app_settings (setting_key, setting_value, updated_at)
           VALUES (?, ?, ?)`,
          [ECOSYSTEM_SETTING_KEY, serialized, nowIso]
        );
        savePgDB();
      }
      updatedAt = nowIso;
    }

    await pgQuery(
      `INSERT INTO app_settings (setting_key, setting_value, updated_at)
       VALUES ($1, $2, $3)
       ON CONFLICT (setting_key) DO NOTHING`,
      [MIGRATION_RENTROP_SUPPORT_KEY, 'done', nowIso]
    ).catch(() => null);

    return { config: updatedConfig, updatedAt };
  } catch {
    return current;
  }
}

export async function getStoredEcosystemProductsConfig(forceRefresh = false): Promise<{
  config: EcosystemProductsConfig;
  updatedAt: string;
}> {
  const now = Date.now();
  if (!forceRefresh && cachedEntry && now - cachedEntry.fetchedAt < CACHE_TTL_MS) {
    return { config: cachedEntry.config, updatedAt: cachedEntry.updatedAt };
  }

  const cloudData = await fetchConfigFromCloudPg();
  if (cloudData) {
    const migrated = await ensureRentropSupportMigrationOnce(cloudData);
    cachedEntry = { ...migrated, fetchedAt: now };
    return migrated;
  }

  if (isPgDbHydrated()) {
    const memData = readConfigFromMemDb();
    if (memData) {
      const migrated = await ensureRentropSupportMigrationOnce(memData);
      cachedEntry = { ...migrated, fetchedAt: now };
      return migrated;
    }
  } else {
    await getPgDB().catch(() => null);
    const memData = readConfigFromMemDb();
    if (memData) {
      const migrated = await ensureRentropSupportMigrationOnce(memData);
      cachedEntry = { ...migrated, fetchedAt: now };
      return migrated;
    }
  }

  const seeded = await seedDefaultConfigIfMissing();
  await pgQuery(
    `INSERT INTO app_settings (setting_key, setting_value, updated_at)
     VALUES ($1, $2, $3)
     ON CONFLICT (setting_key) DO NOTHING`,
    [MIGRATION_RENTROP_SUPPORT_KEY, 'done', new Date().toISOString()]
  ).catch(() => null);
  rentropMigrationChecked = true;
  cachedEntry = { ...seeded, fetchedAt: now };
  return seeded;
}

export function registerEcosystemProductsRoutes(app: Express): void {
  // Public endpoint for LandingPage footer (active products only + layout config)
  app.get('/api/ecosystem-products', async (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    try {
      const { config, updatedAt } = await getStoredEcosystemProductsConfig();
      res.json({
        success: true,
        config: {
          products: config.products.filter((item) => item.isActive),
          layout: config.layout
        },
        updatedAt
      });
    } catch (err) {
      console.error('[EcosystemProducts] Ошибка чтения настроек:', err);
      res.json({
        success: true,
        config: DEFAULT_ECOSYSTEM_CONFIG,
        updatedAt: new Date().toISOString()
      });
    }
  });

  // Admin read endpoint (returns both active and paused items for management)
  app.get('/api/admin/ecosystem-products', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const actor = await requireAdminActor(req, res);
    if (!actor) return;

    try {
      const { config, updatedAt } = await getStoredEcosystemProductsConfig(true);
      res.json({
        success: true,
        config,
        updatedAt
      });
    } catch (err) {
      console.error('[EcosystemProducts] Ошибка чтения админ-конфига:', err);
      res.status(500).json({
        success: false,
        error: 'Не удалось загрузить продукты экосистемы из базы данных'
      });
    }
  });

  const handleSave = async (req: Request, res: Response) => {
    const actor = await requireAdminActor(req, res);
    if (!actor) return;

    try {
      const bodyConfig = req.body?.config ?? req.body;
      if (!bodyConfig || typeof bodyConfig !== 'object') {
        return res.status(400).json({
          success: false,
          error: 'Передайте корректный объект настроек продуктов экосистемы'
        });
      }

      const rawProducts = Array.isArray(bodyConfig.products) ? bodyConfig.products : [];
      for (let i = 0; i < rawProducts.length; i++) {
        const entry = rawProducts[i] as Record<string, unknown>;
        const label = String(entry?.label ?? '').trim();
        const rawHref = String(entry?.href ?? '').trim();
        if (!label) {
          return res.status(400).json({
            success: false,
            error: `Укажите название кнопки №${i + 1}`
          });
        }
        if (!sanitizeHttpUrl(rawHref)) {
          return res.status(400).json({
            success: false,
            error: `Кнопка «${label}» содержит некорректную ссылку. Разрешены только ссылки http:// или https://`
          });
        }
      }

      const sanitized: EcosystemProductsConfig = {
        products: sanitizeEcosystemProductsConfig(
          { products: rawProducts, layout: bodyConfig.layout },
          { allowEmptyProducts: true }
        ).products,
        layout: sanitizeEcosystemLayout(bodyConfig.layout)
      };

      const nowIso = new Date().toISOString();
      const serialized = JSON.stringify(sanitized);

      await pgQuery(
        `INSERT INTO app_settings (setting_key, setting_value, updated_at)
         VALUES ($1, $2, $3)
         ON CONFLICT (setting_key) DO UPDATE SET
           setting_value = EXCLUDED.setting_value,
           updated_at = EXCLUDED.updated_at`,
        [ECOSYSTEM_SETTING_KEY, serialized, nowIso]
      );

      const db = await getPgDB();
      db.run(
        `INSERT OR REPLACE INTO app_settings (setting_key, setting_value, updated_at)
         VALUES (?, ?, ?)`,
        [ECOSYSTEM_SETTING_KEY, serialized, nowIso]
      );
      await refreshTableCacheFromCloud('app_settings').catch(() => null);
      savePgDB();

      cachedEntry = {
        config: sanitized,
        updatedAt: nowIso,
        fetchedAt: Date.now()
      };

      res.json({
        success: true,
        config: sanitized,
        updatedAt: nowIso,
        message: 'Продукты экосистемы и настройки компоновки сохранены в базе данных'
      });
    } catch (err) {
      console.error('[EcosystemProducts] Ошибка сохранения настроек:', err);
      res.status(500).json({
        success: false,
        error: 'Не удалось сохранить продукты экосистемы в базе данных PostgreSQL'
      });
    }
  };

  app.put('/api/admin/ecosystem-products', handleSave);
  app.post('/api/admin/ecosystem-products', handleSave);
}
