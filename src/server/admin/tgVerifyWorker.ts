import crypto from 'crypto';
import type { Express, Request, Response } from 'express';
import { getPgDB, getUserFromPg, normalizeUserId, pgQuery, fetchAllUsersFromPg } from '../db/postgres';
import { DB } from '../db';
import {
  computeUsersStatsFromRows,
  runMainUsersSyncBatch
} from './telegramUsersBatchRoutes';
import { getExternalBotById, getExternalTgBotStats } from './mailing/cold/coldTgBotsRepo';
import { runExternalBotCheckBatch } from './mailing/cold/coldTgCheckService';

export type TgVerifyJobKind = 'main_users' | 'cold_bot';
export type TgVerifyJobMode = 'all' | 'unchecked' | 'errors';
export type TgVerifyJobStatus = 'running' | 'paused' | 'completed' | 'stopped' | 'error';

export interface TgVerifyJobView {
  id: string;
  kind: TgVerifyJobKind;
  botId: string;
  mode: TgVerifyJobMode;
  syncPhotos: boolean;
  status: TgVerifyJobStatus;
  offsetIdx: number;
  batchSize: number;
  delayMs: number;
  totalCount: number;
  processedCount: number;
  percent: number;
  photosUpdatedCount: number;
  stats: Record<string, any>;
  recentLogs: any[];
  adaptiveRecommendation: any | null;
  lastError: string;
  createdAt: string;
  updatedAt: string;
}

const PRIMARY_ADMIN_IDS = new Set(['16926299042', '169262990']);
const activeLoopIds = new Set<string>();
const controlFlags = new Map<string, { pause: boolean; stop: boolean; batchSize: number; delayMs: number }>();
let tableEnsured = false;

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

function safeJsonParse<T>(raw: any, fallback: T): T {
  if (!raw) return fallback;
  if (typeof raw === 'object') return raw as T;
  try {
    return JSON.parse(String(raw)) as T;
  } catch {
    return fallback;
  }
}

async function ensureTgVerifyJobsTable(): Promise<void> {
  if (tableEnsured) return;
  const ddl = `CREATE TABLE IF NOT EXISTS tg_verify_jobs (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    bot_id TEXT DEFAULT '',
    mode TEXT NOT NULL DEFAULT 'all',
    sync_photos INT4 DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'running',
    offset_idx INT4 DEFAULT 0,
    batch_size INT4 DEFAULT 8,
    delay_ms INT4 DEFAULT 350,
    total_count INT4 DEFAULT 0,
    processed_count INT4 DEFAULT 0,
    percent INT4 DEFAULT 0,
    photos_updated_count INT4 DEFAULT 0,
    attempted_ids_json TEXT DEFAULT '[]',
    recent_logs_json TEXT DEFAULT '[]',
    adaptive_json TEXT DEFAULT 'null',
    stats_json TEXT DEFAULT '{}',
    last_error TEXT DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );`;
  const idx = `CREATE INDEX IF NOT EXISTS idx_tg_verify_jobs_lookup ON tg_verify_jobs(kind, bot_id, updated_at DESC);`;

  try {
    const db = await getPgDB();
    db.mem.public.none(ddl);
    try { db.mem.public.none(idx); } catch {}
  } catch {}

  try {
    await pgQuery(ddl, [], { safeMode: false, retries: 1 });
    await pgQuery(idx, [], { safeMode: false, retries: 1 }).catch(() => null);
    tableEnsured = true;
  } catch {}
}

function mapJobRow(r: any): TgVerifyJobView {
  return {
    id: String(r.id || ''),
    kind: (r.kind === 'cold_bot' ? 'cold_bot' : 'main_users') as TgVerifyJobKind,
    botId: String(r.bot_id || ''),
    mode: (r.mode === 'unchecked' || r.mode === 'errors' ? r.mode : 'all') as TgVerifyJobMode,
    syncPhotos: Boolean(Number(r.sync_photos ?? 1)),
    status: (['running', 'paused', 'completed', 'stopped', 'error'].includes(String(r.status))
      ? String(r.status)
      : 'paused') as TgVerifyJobStatus,
    offsetIdx: Number(r.offset_idx || 0),
    batchSize: Number(r.batch_size || 8),
    delayMs: Number(r.delay_ms || 350),
    totalCount: Number(r.total_count || 0),
    processedCount: Number(r.processed_count || 0),
    percent: Number(r.percent || 0),
    photosUpdatedCount: Number(r.photos_updated_count || 0),
    stats: safeJsonParse<Record<string, any>>(r.stats_json, {}),
    recentLogs: safeJsonParse<any[]>(r.recent_logs_json, []),
    adaptiveRecommendation: safeJsonParse<any | null>(r.adaptive_json, null),
    lastError: String(r.last_error || ''),
    createdAt: String(r.created_at || ''),
    updatedAt: String(r.updated_at || '')
  };
}

async function getJobRowById(id: string): Promise<any | null> {
  await ensureTgVerifyJobsTable();
  const res = await pgQuery<any>(`SELECT * FROM tg_verify_jobs WHERE id = $1 LIMIT 1`, [id], {
    safeMode: true,
    retries: 1
  });
  return res.rows?.[0] || null;
}

async function updateJobRow(id: string, patch: Record<string, any>): Promise<void> {
  await ensureTgVerifyJobsTable();
  const keys = Object.keys(patch);
  if (keys.length === 0) return;
  const sets = keys.map((k, i) => `${k} = $${i + 1}`);
  const vals = keys.map((k) => patch[k]);
  vals.push(id);
  await pgQuery(
    `UPDATE tg_verify_jobs SET ${sets.join(', ')} WHERE id = $${vals.length}`,
    vals,
    { safeMode: false, retries: 1 }
  );
}

async function runVerifyJobLoop(jobId: string): Promise<void> {
  if (activeLoopIds.has(jobId)) return;
  activeLoopIds.add(jobId);

  try {
    let row = await getJobRowById(jobId);
    if (!row) return;

    const existingCtrl = controlFlags.get(jobId);
    const ctrl = existingCtrl || {
      pause: false,
      stop: false,
      batchSize: Number(row.batch_size || (row.kind === 'cold_bot' ? 5 : 8)),
      delayMs: Number(row.delay_ms || 350)
    };
    ctrl.pause = false;
    ctrl.stop = false;
    controlFlags.set(jobId, ctrl);

    let offsetIdx = Number(row.offset_idx || 0);
    let photosUpdatedCount = Number(row.photos_updated_count || 0);
    let attemptedIds = new Set<number>(
      safeJsonParse<number[]>(row.attempted_ids_json, []).map(Number).filter(Number.isFinite)
    );
    let recentLogs = safeJsonParse<any[]>(row.recent_logs_json, []);

    while (true) {
      if (ctrl.stop) {
        await updateJobRow(jobId, { status: 'stopped', updated_at: new Date().toISOString() });
        break;
      }
      if (ctrl.pause) {
        await updateJobRow(jobId, { status: 'paused', updated_at: new Date().toISOString() });
        break;
      }

      row = await getJobRowById(jobId);
      if (!row || row.status === 'stopped') break;
      if (row.status === 'paused') break;

      if (row.kind === 'main_users') {
        const res = await runMainUsersSyncBatch({
          offset: offsetIdx,
          batchSize: ctrl.batchSize,
          delayMs: ctrl.delayMs,
          syncPhotos: Boolean(Number(row.sync_photos ?? 1)),
          shouldAbort: () => ctrl.pause || ctrl.stop
        });

        offsetIdx = res.nextOffset;
        const uploadedHere = res.batchLogs.filter((b) => b.photoUpdated).length;
        photosUpdatedCount += uploadedHere;
        recentLogs = [...res.batchLogs, ...recentLogs].slice(0, 120);

        const nextStatus: TgVerifyJobStatus = ctrl.stop
          ? 'stopped'
          : ctrl.pause
          ? 'paused'
          : res.hasMore
          ? 'running'
          : 'completed';

        await updateJobRow(jobId, {
          status: nextStatus,
          offset_idx: offsetIdx,
          batch_size: ctrl.batchSize,
          delay_ms: ctrl.delayMs,
          total_count: res.totalUsers,
          processed_count: res.nextOffset,
          percent: res.hasMore ? Math.min(99, res.percent) : 100,
          photos_updated_count: photosUpdatedCount,
          recent_logs_json: JSON.stringify(recentLogs),
          adaptive_json: JSON.stringify(res.adaptiveRecommendation || null),
          stats_json: JSON.stringify(res.stats),
          last_error: '',
          updated_at: new Date().toISOString()
        });

        if (nextStatus !== 'running') break;
        let sleepLeft = Math.min(90000, Math.max(120, ctrl.delayMs));
        while (sleepLeft > 0) {
          if (ctrl.pause || ctrl.stop) break;
          const step = Math.min(250, sleepLeft);
          await new Promise((r) => setTimeout(r, step));
          sleepLeft -= step;
        }
      } else {
        const botId = String(row.bot_id || '');
        const bot = await getExternalBotById(botId);
        if (!bot) {
          await updateJobRow(jobId, {
            status: 'error',
            last_error: 'Внешний бот не найден в базе',
            updated_at: new Date().toISOString()
          });
          break;
        }

        const mode = (row.mode || 'unchecked') as TgVerifyJobMode;
        const res = await runExternalBotCheckBatch({
          bot,
          batchSize: ctrl.batchSize,
          delayMs: ctrl.delayMs,
          onlyUnchecked: mode === 'unchecked',
          onlyErrors: mode === 'errors',
          excludeTelegramIds: mode === 'unchecked' ? undefined : Array.from(attemptedIds),
          shouldAbort: () => ctrl.pause || ctrl.stop
        });

        for (const id of res.attemptedTelegramIds) {
          if (Number.isFinite(id)) attemptedIds.add(id);
        }
        recentLogs = [...res.batchLogs, ...recentLogs].slice(0, 150);

        const nextStatus: TgVerifyJobStatus = ctrl.stop
          ? 'stopped'
          : ctrl.pause
          ? 'paused'
          : res.hasMore
          ? 'running'
          : 'completed';

        const processedCount =
          mode === 'unchecked'
            ? Math.max(0, (res.stats?.total || 0) - (res.stats?.unchecked || 0))
            : attemptedIds.size;

        await updateJobRow(jobId, {
          status: nextStatus,
          batch_size: ctrl.batchSize,
          delay_ms: ctrl.delayMs,
          total_count: res.stats?.total || 0,
          processed_count: processedCount,
          percent: res.hasMore ? Math.min(99, res.percent) : 100,
          attempted_ids_json: JSON.stringify(Array.from(attemptedIds).slice(-20000)),
          recent_logs_json: JSON.stringify(recentLogs),
          adaptive_json: JSON.stringify(res.adaptiveRecommendation || null),
          stats_json: JSON.stringify(res.stats || {}),
          last_error: '',
          updated_at: new Date().toISOString()
        });

        if (nextStatus !== 'running') break;
        let sleepLeft = Math.min(90000, Math.max(120, ctrl.delayMs));
        while (sleepLeft > 0) {
          if (ctrl.pause || ctrl.stop) break;
          const step = Math.min(250, sleepLeft);
          await new Promise((r) => setTimeout(r, step));
          sleepLeft -= step;
        }
      }
    }
  } catch (err: any) {
    console.error(`[TgVerifyWorker] Job ${jobId} failed:`, err);
    await updateJobRow(jobId, {
      status: 'error',
      last_error: String(err?.message || 'Ошибка фоновой проверки контактов'),
      updated_at: new Date().toISOString()
    }).catch(() => null);
  } finally {
    activeLoopIds.delete(jobId);
  }
}

export async function resumeInterruptedTgVerifyJobsOnStartup(): Promise<void> {
  await ensureTgVerifyJobsTable();
  try {
    const res = await pgQuery<any>(
      `SELECT id, kind, bot_id FROM tg_verify_jobs WHERE status = 'running' ORDER BY updated_at DESC LIMIT 10`,
      [],
      { safeMode: true, retries: 1 }
    );
    const rows = res.rows || [];
    if (rows.length > 0) {
      console.log(`[TgVerifyWorker] Resuming ${rows.length} interrupted background verification job(s)...`);
      for (const r of rows) {
        void runVerifyJobLoop(String(r.id));
      }
    }
  } catch (err) {
    console.warn('[TgVerifyWorker] Startup resume warning:', err);
  }
}

export function registerTgVerifyJobRoutes(app: Express): void {
  app.get('/api/admin/tg-verify-jobs/active', async (req: Request, res: Response) => {
    const actor = await requireAdminActor(req, res);
    if (!actor) return;
    try {
      await ensureTgVerifyJobsTable();
      const kind = String(req.query.kind || 'main_users') === 'cold_bot' ? 'cold_bot' : 'main_users';
      const botId = String(req.query.botId || '').trim();
      const query = await pgQuery<any>(
        `SELECT * FROM tg_verify_jobs
         WHERE kind = $1 AND bot_id = $2
         ORDER BY updated_at DESC
         LIMIT 1`,
        [kind, botId],
        { safeMode: true, retries: 1 }
      );
      const row = query.rows?.[0];
      res.json({ success: true, job: row ? mapJobRow(row) : null });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Ошибка чтения фоновой проверки' });
    }
  });

  app.get('/api/admin/tg-verify-jobs/:id', async (req: Request, res: Response) => {
    const actor = await requireAdminActor(req, res);
    if (!actor) return;
    try {
      const row = await getJobRowById(String(req.params.id || '').trim());
      if (!row) {
        res.status(404).json({ success: false, error: 'Задача проверки не найдена' });
        return;
      }
      res.json({ success: true, job: mapJobRow(row) });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Ошибка чтения задачи' });
    }
  });

  app.post('/api/admin/tg-verify-jobs/start', async (req: Request, res: Response) => {
    const actor = await requireAdminActor(req, res);
    if (!actor) return;
    try {
      await ensureTgVerifyJobsTable();
      const kind: TgVerifyJobKind = req.body?.kind === 'cold_bot' ? 'cold_bot' : 'main_users';
      const botId = kind === 'cold_bot' ? String(req.body?.botId || '').trim() : '';
      const modeRaw = String(req.body?.mode || (kind === 'cold_bot' ? 'unchecked' : 'all'));
      const mode: TgVerifyJobMode =
        modeRaw === 'unchecked' || modeRaw === 'errors' ? modeRaw : 'all';
      const syncPhotos = req.body?.syncPhotos !== false;
      const forceRestart = Boolean(req.body?.forceRestart);
      const batchSize = Math.min(
        100,
        Math.max(1, Number(req.body?.batchSize) || (kind === 'cold_bot' ? 5 : 8))
      );
      const delayMs = Math.min(90000, Math.max(150, Number(req.body?.delayMs) || 350));

      if (kind === 'cold_bot' && !botId) {
        res.status(400).json({ success: false, error: 'Не указан botId для проверки бота' });
        return;
      }
      if (kind === 'cold_bot') {
        const bot = await getExternalBotById(botId);
        if (!bot) {
          res.status(404).json({ success: false, error: 'Внешний бот не найден' });
          return;
        }
      }

      if (!forceRestart) {
        const existingRes = await pgQuery<any>(
          `SELECT * FROM tg_verify_jobs
           WHERE kind = $1 AND bot_id = $2 AND status = 'running'
           ORDER BY updated_at DESC LIMIT 1`,
          [kind, botId],
          { safeMode: true, retries: 1 }
        );
        if (existingRes.rows?.[0]) {
          const existing = existingRes.rows[0];
          if (!activeLoopIds.has(String(existing.id))) {
            void runVerifyJobLoop(String(existing.id));
          }
          res.json({ success: true, job: mapJobRow(existing), attached: true });
          return;
        }
      } else {
        const prevRunning = await pgQuery<any>(
          `SELECT id FROM tg_verify_jobs WHERE kind = $1 AND bot_id = $2 AND status IN ('running', 'paused')`,
          [kind, botId],
          { safeMode: true, retries: 1 }
        );
        for (const r of prevRunning.rows || []) {
          const c = controlFlags.get(String(r.id));
          if (c) c.stop = true;
          await updateJobRow(String(r.id), { status: 'stopped', updated_at: new Date().toISOString() }).catch(() => null);
        }
      }

      const id = `tgv_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      const nowIso = new Date().toISOString();
      let initialStats: Record<string, any> = {};
      let totalCount = 0;

      if (kind === 'main_users') {
        await getPgDB();
        const rows = fetchAllUsersFromPg();
        initialStats = computeUsersStatsFromRows(rows);
        totalCount = rows.length;
      } else {
        initialStats = await getExternalTgBotStats(botId);
        totalCount = Number(initialStats.total || 0);
      }

      await pgQuery(
        `INSERT INTO tg_verify_jobs (
          id, kind, bot_id, mode, sync_photos, status, offset_idx, batch_size, delay_ms,
          total_count, processed_count, percent, photos_updated_count,
          attempted_ids_json, recent_logs_json, adaptive_json, stats_json, last_error,
          created_at, updated_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)`,
        [
          id,
          kind,
          botId,
          mode,
          syncPhotos ? 1 : 0,
          'running',
          0,
          batchSize,
          delayMs,
          totalCount,
          0,
          0,
          0,
          '[]',
          '[]',
          'null',
          JSON.stringify(initialStats),
          '',
          nowIso,
          nowIso
        ],
        { safeMode: false, retries: 1 }
      );

      controlFlags.set(id, { pause: false, stop: false, batchSize, delayMs });
      const created = await getJobRowById(id);
      void runVerifyJobLoop(id);
      res.json({ success: true, job: created ? mapJobRow(created) : null, attached: false });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Ошибка запуска фоновой проверки' });
    }
  });

  app.patch('/api/admin/tg-verify-jobs/:id/config', async (req: Request, res: Response) => {
    const actor = await requireAdminActor(req, res);
    if (!actor) return;
    try {
      const id = String(req.params.id || '').trim();
      const row = await getJobRowById(id);
      if (!row) {
        res.status(404).json({ success: false, error: 'Задача проверки не найдена' });
        return;
      }
      const maxBatch = 100;
      const batchSize = Math.min(maxBatch, Math.max(1, Number(req.body?.batchSize) || Number(row.batch_size || 5)));
      const delayMs = Math.min(90000, Math.max(150, Number(req.body?.delayMs) || Number(row.delay_ms || 350)));
      const ctrl = controlFlags.get(id);
      if (ctrl) {
        ctrl.batchSize = batchSize;
        ctrl.delayMs = delayMs;
      } else {
        controlFlags.set(id, { pause: false, stop: false, batchSize, delayMs });
      }
      await updateJobRow(id, {
        batch_size: batchSize,
        delay_ms: delayMs,
        updated_at: new Date().toISOString()
      });
      res.json({ success: true, batchSize, delayMs });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Ошибка обновления параметров' });
    }
  });

  app.post('/api/admin/tg-verify-jobs/:id/pause', async (req: Request, res: Response) => {
    const actor = await requireAdminActor(req, res);
    if (!actor) return;
    try {
      const id = String(req.params.id || '').trim();
      const ctrl = controlFlags.get(id);
      if (ctrl) ctrl.pause = true;
      await updateJobRow(id, { status: 'paused', updated_at: new Date().toISOString() });
      const row = await getJobRowById(id);
      res.json({ success: true, job: row ? mapJobRow(row) : null });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Ошибка паузы' });
    }
  });

  app.post('/api/admin/tg-verify-jobs/:id/resume', async (req: Request, res: Response) => {
    const actor = await requireAdminActor(req, res);
    if (!actor) return;
    try {
      const id = String(req.params.id || '').trim();
      const row = await getJobRowById(id);
      if (!row) {
        res.status(404).json({ success: false, error: 'Задача проверки не найдена' });
        return;
      }
      const ctrl = controlFlags.get(id);
      if (ctrl) {
        ctrl.pause = false;
        ctrl.stop = false;
      }
      await updateJobRow(id, { status: 'running', last_error: '', updated_at: new Date().toISOString() });
      void runVerifyJobLoop(id);
      const updated = await getJobRowById(id);
      res.json({ success: true, job: updated ? mapJobRow(updated) : null });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Ошибка возобновления' });
    }
  });

  app.post('/api/admin/tg-verify-jobs/:id/stop', async (req: Request, res: Response) => {
    const actor = await requireAdminActor(req, res);
    if (!actor) return;
    try {
      const id = String(req.params.id || '').trim();
      const ctrl = controlFlags.get(id);
      if (ctrl) ctrl.stop = true;
      await updateJobRow(id, { status: 'stopped', updated_at: new Date().toISOString() });
      const row = await getJobRowById(id);
      res.json({ success: true, job: row ? mapJobRow(row) : null });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Ошибка остановки' });
    }
  });
}
