import type { Express, Request, Response } from 'express';
import { getPgDB, getSyncPgDB, getUserFromPg, isPgDbHydrated, normalizeUserId, savePgDB } from '../db/postgres';
import { interpolatePgParams } from '../pg/cache/pgHydrator';
import { pgQuery, pgQueryOnHost } from '../pg/client/pgHttpClient';
import { PROTALK_DB_CONFIG } from '../pg/client/protalkConfig';
import { DB } from '../db';
import {
  DEFAULT_ECOSYSTEM_CONFIG,
  EcosystemProductsConfig,
  sanitizeEcosystemLayout,
  sanitizeEcosystemProductsConfig,
  sanitizeHttpUrl
} from '../../shared/ecosystemProductsConfig';

const ECOSYSTEM_SETTING_KEY = 'ecosystem_products_config';
const MIGRATION_RENTROP_SUPPORT_KEY = 'ecosystem_products_migrated_rentrop_support_v1';
const CACHE_TTL_MS = 10_000;
const PRIMARY_ADMIN_IDS = new Set(['16926299042', '169262990']);
const PRIMARY_ADMIN_EMAILS = new Set(['airoborent@gmail.com', 'shishkarnem@gmail.com']);

const UPSERT_APP_SETTING_SQL = `INSERT INTO app_settings (setting_key, setting_value, updated_at)
   VALUES ($1, $2, $3)
   ON CONFLICT (setting_key) DO UPDATE SET
     setting_value = EXCLUDED.setting_value,
     updated_at = EXCLUDED.updated_at`;

const INSERT_IF_MISSING_SETTING_SQL = `INSERT INTO app_settings (setting_key, setting_value, updated_at)
   VALUES ($1, $2, $3)
   ON CONFLICT (setting_key) DO NOTHING`;

let cachedEntry: {
  config: EcosystemProductsConfig;
  updatedAt: string;
  fetchedAt: number;
} | null = null;

let rentropMigrationChecked = false;

type HostFetchResult =
  | { status: 'found'; config: EcosystemProductsConfig; updatedAt: string }
  | { status: 'empty' }
  | { status: 'error' };

async function requireAdminActor(req: Request, res: Response): Promise<{ userId: string } | null> {
  await getPgDB().catch(() => null);
  const rawUid = String(
    req.headers['x-user-id'] || req.body?.userId || req.query?.userId || ''
  ).trim();
  const rawEmail = String(
    req.headers['x-user-email'] || req.body?.userEmail || req.query?.userEmail || ''
  )
    .trim()
    .toLowerCase();
  const normUid = rawUid ? normalizeUserId(rawUid) : '';

  if (!normUid && !rawEmail) {
    res.status(401).json({ success: false, error: 'Требуется авторизация администратора' });
    return null;
  }

  if (
    PRIMARY_ADMIN_IDS.has(normUid) ||
    PRIMARY_ADMIN_IDS.has(rawUid) ||
    (rawEmail && PRIMARY_ADMIN_EMAILS.has(rawEmail))
  ) {
    return { userId: normUid || '16926299042' };
  }

  const pgUser = normUid ? getUserFromPg(normUid) : null;
  const memUser =
    (normUid ? DB.getUserById(normUid) : null) ||
    (rawUid ? DB.getUserById(rawUid) : null) ||
    (rawEmail ? DB.getUsers().find((u) => String(u.email || '').toLowerCase() === rawEmail) : null);

  const memEmail = String(pgUser?.email || memUser?.email || '').trim().toLowerCase();
  if (memEmail && PRIMARY_ADMIN_EMAILS.has(memEmail)) {
    return { userId: normUid || String(pgUser?.id || memUser?.id || '16926299042') };
  }

  const role = String(pgUser?.role || memUser?.role || '').toLowerCase();
  if (role === 'admin' || role === 'superadmin') {
    return { userId: normUid || String(pgUser?.id || memUser?.id || '16926299042') };
  }

  try {
    const cloudUserRes = await pgQuery<{ id?: string; email?: string; role?: string }>(
      `SELECT id, email, role FROM users WHERE id = $1 OR LOWER(COALESCE(email, '')) = $2 LIMIT 1`,
      [normUid || rawUid, rawEmail],
      { safeMode: true, timeoutMs: 4000, retries: 0 }
    );
    const cUser = cloudUserRes?.rows?.[0];
    const cEmail = String(cUser?.email || '').trim().toLowerCase();
    const cRole = String(cUser?.role || '').trim().toLowerCase();
    if (
      (cEmail && PRIMARY_ADMIN_EMAILS.has(cEmail)) ||
      cRole === 'admin' ||
      cRole === 'superadmin'
    ) {
      return { userId: String(cUser?.id || normUid || '16926299042') };
    }
  } catch {}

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

async function fetchConfigFromHost(
  hostUrl: string,
  timeoutMs: number,
  retries: number
): Promise<HostFetchResult> {
  try {
    const res = await pgQueryOnHost<{ setting_value?: string; updated_at?: string }>(
      hostUrl,
      'SELECT setting_value, updated_at FROM app_settings WHERE setting_key = $1 LIMIT 1',
      [ECOSYSTEM_SETTING_KEY],
      { timeoutMs, retries }
    );
    const row = res?.rows?.[0];
    if (!row?.setting_value) {
      return { status: 'empty' };
    }
    const parsed = parseStoredConfig(String(row.setting_value));
    if (!parsed) {
      return { status: 'empty' };
    }
    return {
      status: 'found',
      config: parsed,
      updatedAt: row.updated_at ? String(row.updated_at) : new Date().toISOString()
    };
  } catch {
    return { status: 'error' };
  }
}

function readConfigFromMemDb(): {
  config: EcosystemProductsConfig;
  updatedAt: string;
} | null {
  try {
    const db = getSyncPgDB();
    if (!db?.mem?.public) return null;
    const rows = db.mem.public.many(
      interpolatePgParams(
        'SELECT setting_value, updated_at FROM app_settings WHERE setting_key = $1 LIMIT 1',
        [ECOSYSTEM_SETTING_KEY]
      )
    ) as Array<{ setting_value?: string; updated_at?: string }>;
    const row = rows?.[0];
    if (!row?.setting_value) return null;
    const parsed = parseStoredConfig(String(row.setting_value));
    if (!parsed) return null;
    return {
      config: parsed,
      updatedAt: row.updated_at ? String(row.updated_at) : new Date().toISOString()
    };
  } catch {
    return null;
  }
}

function writeConfigToMemDb(config: EcosystemProductsConfig, updatedAt: string): void {
  try {
    const db = getSyncPgDB();
    if (!db?.mem?.public) return;
    const serialized = JSON.stringify(config);
    db.mem.public.none(
      interpolatePgParams(UPSERT_APP_SETTING_SQL, [ECOSYSTEM_SETTING_KEY, serialized, updatedAt])
    );
    db.mem.public.none(
      interpolatePgParams(UPSERT_APP_SETTING_SQL, [MIGRATION_RENTROP_SUPPORT_KEY, 'done', updatedAt])
    );
    savePgDB();
  } catch (err) {
    console.warn('[EcosystemProducts] Local mem projection sync warning:', err);
  }
}

async function ensureRentropSupportMigrationOnce(
  current: { config: EcosystemProductsConfig; updatedAt: string }
): Promise<{ config: EcosystemProductsConfig; updatedAt: string }> {
  if (rentropMigrationChecked) return current;
  rentropMigrationChecked = true;

  try {
    const markerRes = await pgQuery<{ setting_value?: string }>(
      'SELECT setting_value FROM app_settings WHERE setting_key = $1 LIMIT 1',
      [MIGRATION_RENTROP_SUPPORT_KEY],
      { timeoutMs: 3500, retries: 0 }
    ).catch(() => null);

    if (!markerRes) {
      // Do not mutate if Cloud PG couldn't verify migration marker
      rentropMigrationChecked = false;
      return current;
    }

    if (markerRes.rows && markerRes.rows.length > 0) {
      return current;
    }

    const existingIds = new Set(current.config.products.map((p) => p.id));
    const existingHrefs = new Set(
      current.config.products.map((p) => p.href.replace(/\/+$/, '').toLowerCase())
    );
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
      await pgQuery(UPSERT_APP_SETTING_SQL, [ECOSYSTEM_SETTING_KEY, serialized, nowIso], {
        timeoutMs: 5000,
        retries: 1
      }).catch(() => null);
      writeConfigToMemDb(updatedConfig, nowIso);
      updatedAt = nowIso;
    }

    await pgQuery(
      INSERT_IF_MISSING_SETTING_SQL,
      [MIGRATION_RENTROP_SUPPORT_KEY, 'done', nowIso],
      { timeoutMs: 3500, retries: 0 }
    ).catch(() => null);

    return { config: updatedConfig, updatedAt };
  } catch {
    return current;
  }
}

async function seedDefaultConfigIfMissing(): Promise<{
  config: EcosystemProductsConfig;
  updatedAt: string;
}> {
  const nowIso = new Date().toISOString();
  const payloadJson = JSON.stringify(DEFAULT_ECOSYSTEM_CONFIG);

  await pgQuery(
    INSERT_IF_MISSING_SETTING_SQL,
    [ECOSYSTEM_SETTING_KEY, payloadJson, nowIso],
    { timeoutMs: 5000, retries: 1 }
  ).catch(() => null);

  await pgQuery(
    INSERT_IF_MISSING_SETTING_SQL,
    [MIGRATION_RENTROP_SUPPORT_KEY, 'done', nowIso],
    { timeoutMs: 3500, retries: 0 }
  ).catch(() => null);

  const recheck = await fetchConfigFromHost(PROTALK_DB_CONFIG.baseUrl, 4000, 0);
  if (recheck.status === 'found') {
    writeConfigToMemDb(recheck.config, recheck.updatedAt);
    return { config: recheck.config, updatedAt: recheck.updatedAt };
  }

  writeConfigToMemDb(DEFAULT_ECOSYSTEM_CONFIG, nowIso);
  return {
    config: DEFAULT_ECOSYSTEM_CONFIG,
    updatedAt: nowIso
  };
}

export async function getStoredEcosystemProductsConfig(forceRefresh = false): Promise<{
  config: EcosystemProductsConfig;
  updatedAt: string;
  isFallback?: boolean;
}> {
  const now = Date.now();
  if (!forceRefresh && cachedEntry && now - cachedEntry.fetchedAt < CACHE_TTL_MS) {
    return { config: cachedEntry.config, updatedAt: cachedEntry.updatedAt, isFallback: false };
  }

  const activeHost = PROTALK_DB_CONFIG.baseUrl;
  const peerHost = PROTALK_DB_CONFIG.mirrorBaseUrl;

  const primaryRes = await fetchConfigFromHost(
    activeHost,
    forceRefresh ? 6500 : 4500,
    forceRefresh ? 1 : 0
  );

  if (primaryRes.status === 'found') {
    const migrated = await ensureRentropSupportMigrationOnce({
      config: primaryRes.config,
      updatedAt: primaryRes.updatedAt
    });
    cachedEntry = { ...migrated, fetchedAt: now };
    writeConfigToMemDb(migrated.config, migrated.updatedAt);
    return { ...migrated, isFallback: false };
  }

  // If primary host was unavailable OR returned empty while peer has config, try peer host
  if (peerHost && peerHost !== activeHost) {
    const peerRes = await fetchConfigFromHost(peerHost, 3500, 0);
    if (peerRes.status === 'found') {
      const migrated = await ensureRentropSupportMigrationOnce({
        config: peerRes.config,
        updatedAt: peerRes.updatedAt
      });
      cachedEntry = { ...migrated, fetchedAt: now };
      writeConfigToMemDb(migrated.config, migrated.updatedAt);
      // Best-effort backfill active host if primary was empty
      if (primaryRes.status === 'empty') {
        void pgQueryOnHost(
          activeHost,
          UPSERT_APP_SETTING_SQL,
          [ECOSYSTEM_SETTING_KEY, JSON.stringify(migrated.config), migrated.updatedAt],
          { timeoutMs: 4000, retries: 0 }
        ).catch(() => null);
      }
      return { ...migrated, isFallback: false };
    }
  }

  // Check in-memory pg-mem projection (even before all 68 tables finish hydrating)
  const memData = readConfigFromMemDb();
  if (memData) {
    cachedEntry = { ...memData, fetchedAt: now };
    return { ...memData, isFallback: false };
  }

  if (forceRefresh && !isPgDbHydrated()) {
    await getPgDB().catch(() => null);
    const hydratedMemData = readConfigFromMemDb();
    if (hydratedMemData) {
      cachedEntry = { ...hydratedMemData, fetchedAt: now };
      return { ...hydratedMemData, isFallback: false };
    }
  }

  // Only seed default config when Cloud PG explicitly responded with empty (no transient network error)
  if (primaryRes.status === 'empty') {
    const seeded = await seedDefaultConfigIfMissing();
    rentropMigrationChecked = true;
    cachedEntry = { ...seeded, fetchedAt: now };
    return { ...seeded, isFallback: false };
  }

  // Cloud PG timed out/errored and pg-mem is not yet populated:
  // Return previously cached config if we have one, otherwise return fallback flag so clients don't overwrite local cache
  if (cachedEntry) {
    return { config: cachedEntry.config, updatedAt: cachedEntry.updatedAt, isFallback: false };
  }

  void getPgDB().catch(() => null);
  return {
    config: DEFAULT_ECOSYSTEM_CONFIG,
    updatedAt: new Date().toISOString(),
    isFallback: true
  };
}

export function registerEcosystemProductsRoutes(app: Express): void {
  // Public endpoint for LandingPage footer (active products only + layout config)
  app.get('/api/ecosystem-products', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    try {
      const force = req.query?.refresh === '1';
      const { config, updatedAt, isFallback } = await getStoredEcosystemProductsConfig(force);
      res.json({
        success: true,
        isFallback: Boolean(isFallback),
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
        isFallback: true,
        config: cachedEntry
          ? {
              products: cachedEntry.config.products.filter((item) => item.isActive),
              layout: cachedEntry.config.layout
            }
          : DEFAULT_ECOSYSTEM_CONFIG,
        updatedAt: cachedEntry?.updatedAt || new Date().toISOString()
      });
    }
  });

  // Admin read endpoint (returns both active and paused items for management)
  app.get('/api/admin/ecosystem-products', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const actor = await requireAdminActor(req, res);
    if (!actor) return;

    try {
      const { config, updatedAt, isFallback } = await getStoredEcosystemProductsConfig(true);
      res.json({
        success: true,
        isFallback: Boolean(isFallback),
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

      const activeHost = PROTALK_DB_CONFIG.baseUrl;
      const peerHost = PROTALK_DB_CONFIG.mirrorBaseUrl;

      // Primary save MUST succeed on active PostgreSQL database
      await pgQueryOnHost(
        activeHost,
        UPSERT_APP_SETTING_SQL,
        [ECOSYSTEM_SETTING_KEY, serialized, nowIso],
        { timeoutMs: 8000, retries: 1 }
      );
      await pgQueryOnHost(
        activeHost,
        UPSERT_APP_SETTING_SQL,
        [MIGRATION_RENTROP_SUPPORT_KEY, 'done', nowIso],
        { timeoutMs: 4000, retries: 0 }
      ).catch(() => null);
      rentropMigrationChecked = true;

      // Immediate dual-cluster sync to peer PostgreSQL host (db1 <-> db2) so live site & Studio match in real time
      let peerSynced = false;
      if (peerHost && peerHost !== activeHost) {
        try {
          await pgQueryOnHost(
            peerHost,
            UPSERT_APP_SETTING_SQL,
            [ECOSYSTEM_SETTING_KEY, serialized, nowIso],
            { timeoutMs: 4500, retries: 1 }
          );
          await pgQueryOnHost(
            peerHost,
            UPSERT_APP_SETTING_SQL,
            [MIGRATION_RENTROP_SUPPORT_KEY, 'done', nowIso],
            { timeoutMs: 3500, retries: 0 }
          ).catch(() => null);
          peerSynced = true;
        } catch (peerErr) {
          console.warn(`[EcosystemProducts] Peer sync warning (${peerHost}):`, peerErr);
        }
      }

      // Update local pg-mem cache immediately as well
      await getPgDB().catch(() => null);
      writeConfigToMemDb(sanitized, nowIso);

      cachedEntry = {
        config: sanitized,
        updatedAt: nowIso,
        fetchedAt: Date.now()
      };

      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.json({
        success: true,
        config: sanitized,
        updatedAt: nowIso,
        peerSynced,
        message: 'Продукты экосистемы и настройки компоновки сохранены в базе данных и применены на сайте'
      });
    } catch (err: any) {
      console.error('[EcosystemProducts] Ошибка сохранения настроек:', err);
      res.status(500).json({
        success: false,
        error: err?.message
          ? `Не удалось сохранить в базу данных PostgreSQL: ${err.message}`
          : 'Не удалось сохранить продукты экосистемы в базе данных PostgreSQL'
      });
    }
  };

  app.put('/api/admin/ecosystem-products', handleSave);
  app.post('/api/admin/ecosystem-products', handleSave);
}
