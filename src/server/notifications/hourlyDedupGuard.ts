import crypto from 'crypto';
import type { PgCloudDatabase as Database } from '../pg/cache/pgMemAdapter';
import { pgQuery } from '../db/postgres';

function resolveCabinetBaseUrl(): string {
  const envUrl = String(process.env.APP_URL || process.env.PUBLIC_APP_URL || '').trim().replace(/\/+$/, '');
  if (envUrl && !/localhost|127\.0\.0\.1/i.test(envUrl)) {
    return envUrl;
  }
  return 'https://iismm.ru';
}

export const DEFAULT_HOURLY_DEDUP_MS = 60 * 60 * 1000; // 1 час
const DEFAULT_IN_PROGRESS_TTL_MS = 3 * 60 * 1000;

interface LocalDedupEntry {
  status: 'in_progress' | 'completed' | 'failed';
  expiresAtMs: number;
  updatedAtMs: number;
  payloadJson?: string | null;
}

const localSlots = new Map<string, LocalDedupEntry>();
let pgTableReadyPromise: Promise<void> | null = null;
const ensuredLocalDbs = new WeakSet<object>();

export function buildActionDedupHash(parts: unknown[]): string {
  const raw = parts.map((p) => (p === undefined || p === null ? '' : String(p))).join('|');
  return crypto.createHash('sha256').update(raw).digest('hex').slice(0, 32);
}

export function normalizeHourlyDedupKey(rawKey: string): string {
  const cleaned = String(rawKey || '').trim();
  if (!cleaned) return '';
  if (cleaned.length <= 180) return cleaned;
  return `${cleaned.slice(0, 120)}:${buildActionDedupHash([cleaned])}`;
}

export function ensureHourlyDedupLocalTable(db?: Database | null): void {
  if (!db || ensuredLocalDbs.has(db)) return;
  try {
    db.run(`
      CREATE TABLE IF NOT EXISTS hourly_action_dedup (
        dedup_key TEXT PRIMARY KEY,
        category TEXT NOT NULL DEFAULT 'general',
        status TEXT NOT NULL DEFAULT 'in_progress',
        expires_at_ms BIGINT NOT NULL DEFAULT 0,
        last_error TEXT,
        payload_json TEXT,
        updated_at TEXT NOT NULL
      );
    `);
    ensuredLocalDbs.add(db);
  } catch {
    // Ignore if table already exists or DDL is queued
  }
}

export async function ensureHourlyDedupPgTable(): Promise<void> {
  if (!pgTableReadyPromise) {
    pgTableReadyPromise = (async () => {
      try {
        await pgQuery(
          `CREATE TABLE IF NOT EXISTS hourly_action_dedup (
            dedup_key TEXT PRIMARY KEY,
            category TEXT NOT NULL DEFAULT 'general',
            status TEXT NOT NULL DEFAULT 'in_progress',
            expires_at_ms BIGINT NOT NULL DEFAULT 0,
            last_error TEXT,
            payload_json TEXT,
            updated_at TEXT NOT NULL
          )`,
          [],
          { safeMode: true, retries: 1 }
        );
        await pgQuery(
          `ALTER TABLE hourly_action_dedup ADD COLUMN IF NOT EXISTS payload_json TEXT`,
          [],
          { safeMode: true, retries: 1 }
        );
      } catch {
        pgTableReadyPromise = null;
      }
    })();
  }
  await pgTableReadyPromise;
}

function readLocalDbSlot(db: Database | null | undefined, key: string): LocalDedupEntry | null {
  if (!db) return null;
  ensureHourlyDedupLocalTable(db);
  try {
    const stmt = db.prepare(
      `SELECT status, expires_at_ms, updated_at, payload_json
       FROM hourly_action_dedup
       WHERE dedup_key = ?
       LIMIT 1`
    );
    stmt.bind([key]);
    if (stmt.step()) {
      const row = stmt.getAsObject() as any;
      stmt.free();
      const updatedMs = Date.parse(String(row.updated_at || '')) || 0;
      const statusRaw = String(row.status || 'completed');
      const status: 'in_progress' | 'completed' | 'failed' =
        statusRaw === 'in_progress' ? 'in_progress' : statusRaw === 'failed' ? 'failed' : 'completed';
      return {
        status,
        expiresAtMs: Number(row.expires_at_ms || 0),
        updatedAtMs: updatedMs,
        payloadJson: row.payload_json ? String(row.payload_json) : null
      };
    }
    stmt.free();
  } catch {
    // Fallback gracefully
  }
  return null;
}

function writeLocalDbSlot(
  db: Database | null | undefined,
  params: {
    key: string;
    category: string;
    status: 'in_progress' | 'completed' | 'failed';
    expiresAtMs: number;
    lastError?: string | null;
    payloadJson?: string | null;
    updatedAtIso: string;
  }
): void {
  if (!db) return;
  ensureHourlyDedupLocalTable(db);
  try {
    db.run(
      `INSERT INTO hourly_action_dedup (dedup_key, category, status, expires_at_ms, last_error, payload_json, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (dedup_key) DO UPDATE SET
         category = EXCLUDED.category,
         status = EXCLUDED.status,
         expires_at_ms = EXCLUDED.expires_at_ms,
         last_error = EXCLUDED.last_error,
         payload_json = COALESCE(EXCLUDED.payload_json, hourly_action_dedup.payload_json),
         updated_at = EXCLUDED.updated_at`,
      [
        params.key,
        params.category,
        params.status,
        params.expiresAtMs,
        params.lastError ?? null,
        params.payloadJson ?? null,
        params.updatedAtIso
      ]
    );
  } catch {
    // Ignore local write errors cleanly
  }
}

function isSlotBlocked(
  entry: LocalDedupEntry | null | undefined,
  nowMs: number,
  inProgressTtlMs: number
): boolean {
  if (!entry) return false;
  // Exception: failed slots NEVER block immediate restart/retry
  if (entry.status === 'failed') return false;
  if (entry.status === 'completed') {
    return entry.expiresAtMs > nowMs;
  }
  if (entry.status === 'in_progress') {
    return nowMs - entry.updatedAtMs < inProgressTtlMs;
  }
  return false;
}

export function claimHourlyActionSlotSync(
  db: Database | null | undefined,
  params: {
    dedupKey: string;
    category?: string;
    windowMs?: number;
    inProgressTtlMs?: number;
  }
): { claimed: boolean; reason?: string; cachedPayloadJson?: string | null } {
  const key = normalizeHourlyDedupKey(params.dedupKey);
  if (!key) return { claimed: true };

  const nowMs = Date.now();
  const windowMs = Math.max(1000, Number(params.windowMs ?? DEFAULT_HOURLY_DEDUP_MS));
  const inProgressTtlMs = Math.max(5000, Number(params.inProgressTtlMs ?? DEFAULT_IN_PROGRESS_TTL_MS));
  const category = String(params.category || 'general');

  const memEntry = localSlots.get(key);
  if (isSlotBlocked(memEntry, nowMs, inProgressTtlMs)) {
    return {
      claimed: false,
      reason: `hourly_dedup_mem_${memEntry!.status}`,
      cachedPayloadJson: memEntry?.payloadJson || null
    };
  }

  const dbEntry = readLocalDbSlot(db, key);
  if (isSlotBlocked(dbEntry, nowMs, inProgressTtlMs)) {
    localSlots.set(key, dbEntry!);
    return {
      claimed: false,
      reason: `hourly_dedup_db_${dbEntry!.status}`,
      cachedPayloadJson: dbEntry?.payloadJson || null
    };
  }

  const expiresAtMs = nowMs + windowMs;
  const updatedAtIso = new Date(nowMs).toISOString();
  localSlots.set(key, {
    status: 'in_progress',
    expiresAtMs,
    updatedAtMs: nowMs,
    payloadJson: null
  });
  writeLocalDbSlot(db, {
    key,
    category,
    status: 'in_progress',
    expiresAtMs,
    lastError: null,
    payloadJson: null,
    updatedAtIso
  });

  return { claimed: true };
}

export function finalizeHourlyActionSlotSync(
  db: Database | null | undefined,
  params: {
    dedupKey: string;
    category?: string;
    status: 'completed' | 'failed';
    windowMs?: number;
    errorMsg?: string;
    payloadJson?: string | null;
  }
): void {
  const key = normalizeHourlyDedupKey(params.dedupKey);
  if (!key) return;

  const nowMs = Date.now();
  const windowMs = Math.max(1000, Number(params.windowMs ?? DEFAULT_HOURLY_DEDUP_MS));
  const isFailed = params.status === 'failed';
  // On failure: immediately expire lock so error restart / retry always executes
  const expiresAtMs = isFailed ? nowMs : nowMs + windowMs;
  const updatedAtIso = new Date(nowMs).toISOString();
  const category = String(params.category || 'general');
  const errSnippet = params.errorMsg ? String(params.errorMsg).slice(0, 500) : null;

  localSlots.set(key, {
    status: params.status,
    expiresAtMs,
    updatedAtMs: nowMs,
    payloadJson: isFailed ? null : (params.payloadJson ?? null)
  });

  writeLocalDbSlot(db, {
    key,
    category,
    status: params.status,
    expiresAtMs,
    lastError: errSnippet,
    payloadJson: isFailed ? null : (params.payloadJson ?? null),
    updatedAtIso
  });
}

export async function claimHourlyActionSlot(params: {
  dedupKey: string;
  category?: string;
  windowMs?: number;
  inProgressTtlMs?: number;
  db?: Database | null;
}): Promise<{ claimed: boolean; reason?: string; cachedPayloadJson?: string | null }> {
  const key = normalizeHourlyDedupKey(params.dedupKey);
  if (!key) return { claimed: true };

  const nowMs = Date.now();
  const windowMs = Math.max(1000, Number(params.windowMs ?? DEFAULT_HOURLY_DEDUP_MS));
  const inProgressTtlMs = Math.max(5000, Number(params.inProgressTtlMs ?? DEFAULT_IN_PROGRESS_TTL_MS));
  const category = String(params.category || 'general');

  const memEntry = localSlots.get(key);
  if (isSlotBlocked(memEntry, nowMs, inProgressTtlMs)) {
    return {
      claimed: false,
      reason: `hourly_dedup_mem_${memEntry!.status}`,
      cachedPayloadJson: memEntry?.payloadJson || null
    };
  }

  const localEntry = readLocalDbSlot(params.db, key);
  if (isSlotBlocked(localEntry, nowMs, inProgressTtlMs)) {
    localSlots.set(key, localEntry!);
    return {
      claimed: false,
      reason: `hourly_dedup_local_${localEntry!.status}`,
      cachedPayloadJson: localEntry?.payloadJson || null
    };
  }

  try {
    await ensureHourlyDedupPgTable();
    const pgCheck = await pgQuery(
      `SELECT status, expires_at_ms, updated_at, payload_json
       FROM hourly_action_dedup
       WHERE dedup_key = $1
       LIMIT 1`,
      [key],
      { safeMode: true, retries: 1 }
    );
    const row = pgCheck?.rows?.[0];
    if (row) {
      const statusRaw = String(row.status || 'completed');
      const pgEntry: LocalDedupEntry = {
        status:
          statusRaw === 'in_progress'
            ? 'in_progress'
            : statusRaw === 'failed'
            ? 'failed'
            : 'completed',
        expiresAtMs: Number(row.expires_at_ms || 0),
        updatedAtMs: Date.parse(String(row.updated_at || '')) || 0,
        payloadJson: row.payload_json ? String(row.payload_json) : null
      };
      if (isSlotBlocked(pgEntry, nowMs, inProgressTtlMs)) {
        localSlots.set(key, pgEntry);
        return {
          claimed: false,
          reason: `hourly_dedup_pg_${pgEntry.status}`,
          cachedPayloadJson: pgEntry.payloadJson || null
        };
      }
    }
  } catch {
    // Non-fatal: continue with memory protection if PG check times out
  }

  const expiresAtMs = nowMs + windowMs;
  const updatedAtIso = new Date(nowMs).toISOString();
  localSlots.set(key, {
    status: 'in_progress',
    expiresAtMs,
    updatedAtMs: nowMs,
    payloadJson: null
  });

  if (params.db) {
    ensureHourlyDedupLocalTable(params.db);
    try {
      const memTbl = params.db.mem.public;
      const stmt = `INSERT INTO hourly_action_dedup (dedup_key, category, status, expires_at_ms, last_error, payload_json, updated_at)
        VALUES ('${key.replace(/'/g, "''")}', '${category.replace(/'/g, "''")}', 'in_progress', ${expiresAtMs}, NULL, NULL, '${updatedAtIso}')
        ON CONFLICT (dedup_key) DO UPDATE SET
          category = EXCLUDED.category,
          status = 'in_progress',
          expires_at_ms = EXCLUDED.expires_at_ms,
          last_error = NULL,
          updated_at = EXCLUDED.updated_at`;
      memTbl.query(stmt);
    } catch {}
  }

  await pgQuery(
    `INSERT INTO hourly_action_dedup (dedup_key, category, status, expires_at_ms, last_error, payload_json, updated_at)
     VALUES ($1, $2, 'in_progress', $3, NULL, NULL, $4)
     ON CONFLICT (dedup_key) DO UPDATE SET
       category = EXCLUDED.category,
       status = 'in_progress',
       expires_at_ms = EXCLUDED.expires_at_ms,
       last_error = NULL,
       updated_at = EXCLUDED.updated_at`,
    [key, category, expiresAtMs, updatedAtIso],
    { safeMode: true, retries: 1 }
  ).catch(() => null);

  return { claimed: true };
}

export async function finalizeHourlyActionSlot(params: {
  dedupKey: string;
  category?: string;
  status: 'completed' | 'failed';
  windowMs?: number;
  errorMsg?: string;
  payloadJson?: string | null;
  db?: Database | null;
}): Promise<void> {
  const key = normalizeHourlyDedupKey(params.dedupKey);
  if (!key) return;

  const nowMs = Date.now();
  const windowMs = Math.max(1000, Number(params.windowMs ?? DEFAULT_HOURLY_DEDUP_MS));
  const isFailed = params.status === 'failed';
  const expiresAtMs = isFailed ? nowMs : nowMs + windowMs;
  const updatedAtIso = new Date(nowMs).toISOString();
  const category = String(params.category || 'general');
  const errSnippet = params.errorMsg ? String(params.errorMsg).slice(0, 500) : null;
  const payloadVal = isFailed ? null : (params.payloadJson ?? null);

  localSlots.set(key, {
    status: params.status,
    expiresAtMs,
    updatedAtMs: nowMs,
    payloadJson: payloadVal
  });

  if (params.db) {
    ensureHourlyDedupLocalTable(params.db);
    try {
      const esc = (s: string) => s.replace(/'/g, "''");
      const errSql = errSnippet ? `'${esc(errSnippet)}'` : 'NULL';
      const paySql = payloadVal ? `'${esc(payloadVal)}'` : 'NULL';
      params.db.mem.public.query(
        `INSERT INTO hourly_action_dedup (dedup_key, category, status, expires_at_ms, last_error, payload_json, updated_at)
         VALUES ('${esc(key)}', '${esc(category)}', '${params.status}', ${expiresAtMs}, ${errSql}, ${paySql}, '${updatedAtIso}')
         ON CONFLICT (dedup_key) DO UPDATE SET
           category = EXCLUDED.category,
           status = EXCLUDED.status,
           expires_at_ms = EXCLUDED.expires_at_ms,
           last_error = EXCLUDED.last_error,
           payload_json = COALESCE(EXCLUDED.payload_json, hourly_action_dedup.payload_json),
           updated_at = EXCLUDED.updated_at`
      );
    } catch {}
  }

  await ensureHourlyDedupPgTable().catch(() => null);
  await pgQuery(
    `INSERT INTO hourly_action_dedup (dedup_key, category, status, expires_at_ms, last_error, payload_json, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (dedup_key) DO UPDATE SET
       category = EXCLUDED.category,
       status = EXCLUDED.status,
       expires_at_ms = EXCLUDED.expires_at_ms,
       last_error = EXCLUDED.last_error,
       payload_json = COALESCE(EXCLUDED.payload_json, hourly_action_dedup.payload_json),
       updated_at = EXCLUDED.updated_at`,
    [key, category, params.status, expiresAtMs, errSnippet, payloadVal, updatedAtIso],
    { safeMode: true, retries: 1 }
  ).catch(() => null);
}

/**
 * Builds Telegram inline keyboard buttons linking to the specific post and/or scenarios in the user cabinet.
 */
export function buildTelegramCabinetButtons(options: {
  postId?: string | null;
  externalPostUrl?: string | null;
  externalPostLabel?: string | null;
  includeScenarios?: boolean;
  includeHistoryFallback?: boolean;
  includeTarifs?: boolean;
  baseUrl?: string;
}): { inline_keyboard: Array<Array<{ text: string; url: string }>> } | undefined {
  const baseUrl = String(options.baseUrl || resolveCabinetBaseUrl()).replace(/\/+$/, '');
  const cleanPostId = String(options.postId || '').trim();
  const cleanExternalUrl = String(options.externalPostUrl || '').trim();
  const rows: Array<Array<{ text: string; url: string }>> = [];

  if (cleanExternalUrl && /^https?:\/\//i.test(cleanExternalUrl)) {
    rows.push([
      {
        text: String(options.externalPostLabel || '').trim() || '🔗 Открыть пост',
        url: cleanExternalUrl
      }
    ]);
  }

  if (cleanPostId && /^req_[a-zA-Z0-9_-]+$/.test(cleanPostId)) {
    rows.push([{ text: '📝 Открыть пост в кабинете', url: `${baseUrl}/posts/${cleanPostId}` }]);
  } else if (options.includeHistoryFallback) {
    rows.push([{ text: '📜 Открыть историю постов', url: `${baseUrl}/history` }]);
  }

  if (options.includeScenarios) {
    rows.push([{ text: '🎯 Открыть сценарии', url: `${baseUrl}/scenarios` }]);
  }

  if (options.includeTarifs) {
    rows.push([{ text: '💳 Пополнить баланс', url: `${baseUrl}/tarif` }]);
  }

  return rows.length > 0 ? { inline_keyboard: rows } : undefined;
}
