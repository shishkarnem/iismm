import crypto from 'crypto';
import { getPgDB, pgQuery } from '../db/postgres';
import { interpolatePgParams } from '../pg/cache/pgHydrator';
import { ensureQueueAndBillingSchema } from './queueSchema';

export type ScheduledJobType = 'scenario' | 'post' | 'pub';

export interface ScheduledJobRow {
  id: string;
  job_type: ScheduledJobType;
  entity_id: string;
  cron_id: string;
  user_id: string;
  slot_key: string;
  run_id: string;
  scheduled_for: string;
  enqueued_at: string;
  available_at: string;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  priority: number;
  attempts: number;
  max_attempts: number;
  locked_by: string;
  locked_until: string;
  last_heartbeat_at: string;
  payload_json: string;
  error_text: string;
  created_at: string;
  updated_at: string;
  finished_at: string;
}

export const WORKER_INSTANCE_ID = `srv_${process.pid}_${crypto.randomBytes(3).toString('hex')}`;
const SCENARIO_LEASE_MS = 120 * 1000;
const POST_LEASE_MS = 60 * 1000;
const MAX_QUEUE_AGE_SCENARIO_MS = 3 * 60 * 60 * 1000; // Once claimed on time, keep valid in queue for 3h
const MAX_QUEUE_AGE_POST_MS = 2 * 60 * 60 * 1000;

let lastUserServedCursor = '';

function safeParseJson(raw: any): Record<string, any> {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(String(raw));
  } catch {
    return {};
  }
}

export async function enqueueScheduledJob(params: {
  jobType: ScheduledJobType;
  entityId: string;
  cronId?: string;
  userId?: string;
  slotKey: string;
  runId: string;
  scheduledForIso: string;
  priority?: number;
  maxAttempts?: number;
  payload?: Record<string, any>;
}): Promise<{ inserted: boolean; jobId: string }> {
  await ensureQueueAndBillingSchema();

  const nowIso = new Date().toISOString();
  const jobId = `job_${params.jobType}_${crypto.createHash('sha1').update(params.runId).digest('hex').slice(0, 16)}`;
  const priority =
    params.priority ?? (params.jobType === 'post' || params.jobType === 'pub' ? 100 : 10);
  const maxAttempts = params.maxAttempts ?? (params.jobType === 'scenario' ? 1 : 2);
  const payloadJson = JSON.stringify(params.payload || {});

  const res = await pgQuery<{ id: string }>(
    `INSERT INTO scheduled_jobs (
       id, job_type, entity_id, cron_id, user_id, slot_key, run_id,
       scheduled_for, enqueued_at, available_at, status, priority,
       attempts, max_attempts, payload_json, created_at, updated_at
     ) VALUES (
       $1, $2, $3, $4, $5, $6, $7,
       $8, $9, $9, 'queued', $10,
       0, $11, $12, $9, $9
     )
     ON CONFLICT (run_id) DO NOTHING
     RETURNING id`,
    [
      jobId,
      params.jobType,
      params.entityId,
      params.cronId || '',
      String(params.userId || ''),
      params.slotKey,
      params.runId,
      params.scheduledForIso,
      nowIso,
      priority,
      maxAttempts,
      payloadJson
    ],
    { safeMode: false, retries: 2 }
  );

  const inserted = (res.rows || []).length > 0;
  if (inserted) {
    try {
      const db = await getPgDB();
      db.mem.public.none(
        interpolatePgParams(
          `INSERT INTO scheduled_jobs (
             id, job_type, entity_id, cron_id, user_id, slot_key, run_id,
             scheduled_for, enqueued_at, available_at, status, priority,
             attempts, max_attempts, payload_json, created_at, updated_at
           ) VALUES (
             $1, $2, $3, $4, $5, $6, $7,
             $8, $9, $9, 'queued', $10,
             0, $11, $12, $9, $9
           )
           ON CONFLICT (run_id) DO NOTHING`,
          [
            jobId,
            params.jobType,
            params.entityId,
            params.cronId || '',
            String(params.userId || ''),
            params.slotKey,
            params.runId,
            params.scheduledForIso,
            nowIso,
            priority,
            maxAttempts,
            payloadJson
          ]
        )
      );
    } catch {}
  }

  return { inserted, jobId };
}

/**
 * Claims due post/publication delivery jobs atomically using PostgreSQL SKIP LOCKED.
 */
export async function claimDuePostJobs(limit: number = 10): Promise<ScheduledJobRow[]> {
  await ensureQueueAndBillingSchema();
  const now = new Date();
  const nowIso = now.toISOString();
  const lockUntilIso = new Date(now.getTime() + POST_LEASE_MS).toISOString();
  const expiryCutoffIso = new Date(now.getTime() - MAX_QUEUE_AGE_POST_MS).toISOString();

  // Fail overly expired queued post jobs first so they don't clog the queue
  await pgQuery(
    `UPDATE scheduled_jobs
     SET status = 'failed',
         error_text = 'Истекло время ожидания в очереди доставки',
         finished_at = $1,
         updated_at = $1
     WHERE status = 'queued'
       AND job_type IN ('post', 'pub')
       AND enqueued_at < $2`,
    [nowIso, expiryCutoffIso],
    { safeMode: false, retries: 1 }
  ).catch(() => null);

  const sql = `
    WITH candidate AS (
      SELECT id
      FROM scheduled_jobs
      WHERE status = 'queued'
        AND job_type IN ('post', 'pub')
        AND available_at <= $1
      ORDER BY priority DESC, available_at ASC, created_at ASC
      LIMIT $2
      FOR UPDATE SKIP LOCKED
    )
    UPDATE scheduled_jobs j
    SET status = 'running',
        attempts = j.attempts + 1,
        locked_by = $3,
        locked_until = $4,
        last_heartbeat_at = $1,
        updated_at = $1
    FROM candidate c
    WHERE j.id = c.id
    RETURNING j.*
  `;

  const res = await pgQuery<ScheduledJobRow>(
    sql,
    [nowIso, Math.max(1, limit), WORKER_INSTANCE_ID, lockUntilIso],
    { safeMode: false, retries: 1 }
  );

  return res.rows || [];
}

/**
 * Fair Round-Robin scenario job claimer:
 * - Prevents a single account with 10+ simultaneous scenarios from starving hundreds of other accounts.
 * - Enforces per-user concurrent scenario cap (`maxPerUser`).
 * - Claims atomically with SKIP LOCKED in PostgreSQL.
 */
export async function claimNextFairScenarioJobs(params: {
  maxToClaim: number;
  maxGlobalActive: number;
  maxPerUser: number;
}): Promise<ScheduledJobRow[]> {
  await ensureQueueAndBillingSchema();
  const now = new Date();
  const nowIso = now.toISOString();
  const lockUntilIso = new Date(now.getTime() + SCENARIO_LEASE_MS).toISOString();
  const expiryCutoffIso = new Date(now.getTime() - MAX_QUEUE_AGE_SCENARIO_MS).toISOString();

  // Expire overly stale queued scenario jobs (> 3h waiting in queue)
  await pgQuery(
    `UPDATE scheduled_jobs
     SET status = 'failed',
         error_text = 'Превышено максимальное время ожидания сценария в очереди',
         finished_at = $1,
         updated_at = $1
     WHERE status = 'queued'
       AND job_type = 'scenario'
       AND enqueued_at < $2`,
    [nowIso, expiryCutoffIso],
    { safeMode: false, retries: 1 }
  ).catch(() => null);

  if (params.maxToClaim <= 0) return [];

  const stateRes = await pgQuery<{ id: string; user_id: string; status: string; available_at: string; enqueued_at: string; priority: number }>(
    `SELECT id, user_id, status, available_at, enqueued_at, priority
     FROM scheduled_jobs
     WHERE job_type = 'scenario'
       AND (status = 'running' OR (status = 'queued' AND available_at <= $1))
     ORDER BY priority DESC, available_at ASC, created_at ASC
     LIMIT 1000`,
    [nowIso],
    { safeMode: false, retries: 1 }
  );

  const rows = stateRes.rows || [];
  const runningGlobal = rows.filter((r) => r.status === 'running').length;
  const availableGlobalSlots = Math.max(0, Math.min(params.maxToClaim, params.maxGlobalActive - runningGlobal));
  if (availableGlobalSlots === 0) return [];

  const runningByUser = new Map<string, number>();
  const queuedByUser = new Map<string, typeof rows>();

  for (const r of rows) {
    const uid = String(r.user_id || 'anon');
    if (r.status === 'running') {
      runningByUser.set(uid, (runningByUser.get(uid) || 0) + 1);
    } else if (r.status === 'queued') {
      if (!queuedByUser.has(uid)) queuedByUser.set(uid, []);
      queuedByUser.get(uid)!.push(r);
    }
  }

  if (queuedByUser.size === 0) return [];

  const userKeys = Array.from(queuedByUser.keys()).sort();
  let startIdx = 0;
  if (lastUserServedCursor) {
    const cursorPos = userKeys.findIndex((k) => k > lastUserServedCursor);
    startIdx = cursorPos >= 0 ? cursorPos : 0;
  }
  const rotatedUsers = [...userKeys.slice(startIdx), ...userKeys.slice(0, startIdx)];

  const selectedIds: string[] = [];
  let madeProgress = true;

  while (selectedIds.length < availableGlobalSlots && madeProgress) {
    madeProgress = false;
    for (const uid of rotatedUsers) {
      if (selectedIds.length >= availableGlobalSlots) break;
      const currentRunningForUser = runningByUser.get(uid) || 0;
      if (currentRunningForUser >= params.maxPerUser) continue;

      const userQueue = queuedByUser.get(uid);
      if (!userQueue || userQueue.length === 0) continue;

      const nextJob = userQueue.shift()!;
      selectedIds.push(nextJob.id);
      runningByUser.set(uid, currentRunningForUser + 1);
      lastUserServedCursor = uid;
      madeProgress = true;
    }
  }

  if (selectedIds.length === 0) return [];

  const claimed: ScheduledJobRow[] = [];
  for (const id of selectedIds) {
    const claimRes = await pgQuery<ScheduledJobRow>(
      `UPDATE scheduled_jobs
       SET status = 'running',
           attempts = attempts + 1,
           locked_by = $2,
           locked_until = $3,
           last_heartbeat_at = $4,
           updated_at = $4
       WHERE id = $1 AND status = 'queued'
       RETURNING *`,
      [id, WORKER_INSTANCE_ID, lockUntilIso, nowIso],
      { safeMode: false, retries: 1 }
    );
    if (claimRes.rows?.[0]) {
      claimed.push(claimRes.rows[0]);
    }
  }

  return claimed;
}

export async function renewJobHeartbeat(jobId: string, leaseMs: number = SCENARIO_LEASE_MS): Promise<void> {
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const lockUntilIso = new Date(now + leaseMs).toISOString();
  await pgQuery(
    `UPDATE scheduled_jobs
     SET locked_until = $2, last_heartbeat_at = $3, updated_at = $3
     WHERE id = $1 AND status = 'running'`,
    [jobId, lockUntilIso, nowIso],
    { safeMode: false, retries: 1 }
  ).catch(() => null);
}

export async function completeScheduledJob(jobId: string): Promise<void> {
  const nowIso = new Date().toISOString();
  await pgQuery(
    `UPDATE scheduled_jobs
     SET status = 'completed', locked_until = '', finished_at = $2, updated_at = $2
     WHERE id = $1`,
    [jobId, nowIso],
    { safeMode: false, retries: 2 }
  ).catch(() => null);
}

export async function failScheduledJob(
  jobId: string,
  errorText: string,
  options?: { retryAfterMs?: number; currentAttempts?: number; maxAttempts?: number }
): Promise<void> {
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const canRetry =
    options?.retryAfterMs !== undefined &&
    options?.currentAttempts !== undefined &&
    options?.maxAttempts !== undefined &&
    options.currentAttempts < options.maxAttempts;

  if (canRetry) {
    const nextAvailIso = new Date(now + Math.max(1000, options!.retryAfterMs!)).toISOString();
    await pgQuery(
      `UPDATE scheduled_jobs
       SET status = 'queued', available_at = $2, locked_by = '', locked_until = '', error_text = $3, updated_at = $4
       WHERE id = $1`,
      [jobId, nextAvailIso, String(errorText || '').slice(0, 500), nowIso],
      { safeMode: false, retries: 2 }
    ).catch(() => null);
    return;
  }

  await pgQuery(
    `UPDATE scheduled_jobs
     SET status = 'failed', locked_until = '', error_text = $2, finished_at = $3, updated_at = $3
     WHERE id = $1`,
    [jobId, String(errorText || '').slice(0, 500), nowIso],
    { safeMode: false, retries: 2 }
  ).catch(() => null);
}

/**
 * Recovers jobs orphaned in 'running' state after an unexpected server restart/deploy.
 */
export async function recoverStaleRunningJobs(): Promise<number> {
  await ensureQueueAndBillingSchema();
  const nowIso = new Date().toISOString();
  const staleRes = await pgQuery<ScheduledJobRow>(
    `SELECT * FROM scheduled_jobs
     WHERE status = 'running'
       AND (locked_until = '' OR locked_until < $1)
     LIMIT 100`,
    [nowIso],
    { safeMode: false, retries: 1 }
  );

  let recovered = 0;
  for (const job of staleRes.rows || []) {
    const payload = safeParseJson(job.payload_json);
    let holdId = payload?.holdId ? String(payload.holdId) : '';
    if (!holdId && job.run_id) {
      try {
        const holdLookup = await pgQuery<{ hold_id: string }>(
          `SELECT hold_id FROM balance_holds WHERE idempotency_key = $1 AND status = 'held' LIMIT 1`,
          [job.run_id],
          { safeMode: false, retries: 1 }
        );
        if (holdLookup.rows?.[0]?.hold_id) {
          holdId = String(holdLookup.rows[0].hold_id);
        }
      } catch {}
    }
    if (holdId) {
      const { releaseIirkyHold } = await import('../billing/atomicIirkyLedger');
      await releaseIirkyHold(holdId, job.user_id).catch(() => null);
    }

    if (job.job_type === 'scenario') {
      const errText = 'Выполнение прервано перезапуском сервера. Иирки не списаны.';
      // Mark interrupted scenario runs failed rather than blind double-generating after deploy
      await failScheduledJob(job.id, errText);
      if (job.user_id) {
        try {
          const db = await getPgDB();
          const { normalizeUserId } = await import('../db/postgres');
          const { getScenarioByIdFromDb } = await import('../db/sceneriesTable');
          const { createNotificationInDb } = await import('../db/notificationsTable');
          const { escapeTgHtml, resolveUserTelegramId } = await import('../billing/balanceTelegramNotify');
          const { sendPrivateTelegramNotification } = await import('../telegram');
          const { buildActionDedupHash, buildTelegramCabinetButtons } = await import('../notifications/hourlyDedupGuard');

          const cleanUid = normalizeUserId(job.user_id);
          const scenObj = getScenarioByIdFromDb(db, job.entity_id);
          const scenarioName = String(payload?.scenarioName || scenObj?.name || job.entity_id || 'Сценарий').trim();
          const errHash = buildActionDedupHash([job.entity_id, 'server_restart_interrupted']);

          createNotificationInDb(db, {
            userId: cleanUid,
            type: 'publish',
            category: 'publish',
            title: `Сценарий «${scenarioName}» прерван`,
            message: errText,
            link: '/scenarios',
            dedupKey: `scen_restart_bell:${job.entity_id}:${errHash}`
          });

          const tgId = resolveUserTelegramId(db, cleanUid);
          if (tgId) {
            await sendPrivateTelegramNotification(
              Number(tgId),
              `<b>Сценарий «${escapeTgHtml(scenarioName)}» не завершился</b>\n\nПричина: ${escapeTgHtml(errText)}`,
              buildTelegramCabinetButtons({ includeScenarios: true }),
              {
                userId: cleanUid,
                category: 'publish',
                type: 'publish',
                title: `Сценарий «${scenarioName}» прерван`,
                link: '/scenarios',
                dedupKey: `scen_restart_tg:${job.entity_id}:${errHash}`
              }
            ).catch(() => null);
          }
        } catch {}
      }
    } else if (job.attempts < job.max_attempts) {
      await failScheduledJob(job.id, 'Повтор после перезапуска сервера', {
        retryAfterMs: 5000,
        currentAttempts: job.attempts,
        maxAttempts: job.max_attempts
      });
    } else {
      await failScheduledJob(job.id, 'Доставка прервана перезапуском сервера');
    }
    recovered++;
  }

  if (recovered > 0) {
    console.log(`[JobQueue] Recovered ${recovered} stale running job(s) after restart.`);
  }
  return recovered;
}
