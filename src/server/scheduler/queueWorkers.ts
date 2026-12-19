import {
  claimDuePostJobs,
  claimNextFairScenarioJobs,
  completeScheduledJob,
  failScheduledJob,
  renewJobHeartbeat,
  ScheduledJobRow
} from './jobQueueRepo';
import { extractTelegramRetryAfterSec, telegramRateGuard } from './concurrencyPools';
import { runFullScenarioGraphExecution } from '../scenarios/scenarioGraphRunner';
import { applyEventToLiveScenarioRun } from '../scenarios/live/liveScenarioRoutes';
import { getPgDB, normalizeUserId } from '../db/postgres';
import { createNotificationInDb } from '../db/notificationsTable';
import { escapeTgHtml, resolveUserTelegramId } from '../billing/balanceTelegramNotify';
import { sendPrivateTelegramNotification } from '../telegram';
import { buildActionDedupHash, buildTelegramCabinetButtons } from '../notifications/hourlyDedupGuard';
import { isScenarioAbortedError } from '../protalk/protalkBotTransport';
import { isGoogleAiStudioEnvironment } from '../pg/client/protalkConfig';
import { isScenarioPausedNow } from '../../shared/scenarios/pauseScheduleHelpers';
import { getScenarioByIdFromDb } from '../db/sceneriesTable';

const SCENARIO_WORKER_MAX_GLOBAL = Math.max(10, Number(process.env.SCENARIO_WORKER_CONCURRENCY || 200));
const SCENARIO_WORKER_MAX_PER_USER = Math.max(5, Number(process.env.SCENARIO_MAX_PER_USER || 50));
const POST_WORKER_MAX_CONCURRENCY = Math.max(8, Number(process.env.POST_WORKER_CONCURRENCY || 50));

let workersStarted = false;
let postPollingTimer: NodeJS.Timeout | null = null;
let scenarioPollingTimer: NodeJS.Timeout | null = null;
let isPumpingPosts = false;
let isPumpingScenarios = false;

const activePostJobs = new Map<string, Promise<void>>();
const activeScenarioJobs = new Map<string, Promise<void>>();
const activeScenarioEntityIds = new Set<string>();

export interface PostDeliveryExecutor {
  executePostJob: (job: ScheduledJobRow) => Promise<{ ok: boolean; error?: string; targetChannel?: string }>;
  executePubJob: (job: ScheduledJobRow) => Promise<{ ok: boolean; error?: string; targetChannel?: string }>;
}

let postDeliveryExecutor: PostDeliveryExecutor | null = null;

export function registerPostDeliveryExecutor(executor: PostDeliveryExecutor): void {
  postDeliveryExecutor = executor;
}

function safeParseJson(raw: any): Record<string, any> {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(String(raw));
  } catch {
    return {};
  }
}

async function runSinglePostJob(job: ScheduledJobRow): Promise<void> {
  const executor = postDeliveryExecutor;
  if (!executor) {
    await failScheduledJob(job.id, 'Post delivery executor not initialized', {
      retryAfterMs: 3000,
      currentAttempts: job.attempts,
      maxAttempts: job.max_attempts
    });
    return;
  }

  try {
    const res =
      job.job_type === 'post'
        ? await executor.executePostJob(job)
        : await executor.executePubJob(job);

    if (res.ok) {
      await completeScheduledJob(job.id);
      return;
    }

    const retryAfter = extractTelegramRetryAfterSec(res.error);
    if (retryAfter && job.attempts < job.max_attempts) {
      if (res.targetChannel) {
        telegramRateGuard.recordRetryAfter(res.targetChannel, retryAfter);
      }
      await failScheduledJob(job.id, res.error || 'Telegram 429 rate limit', {
        retryAfterMs: retryAfter * 1000 + 500,
        currentAttempts: job.attempts,
        maxAttempts: job.max_attempts
      });
      return;
    }

    await failScheduledJob(job.id, res.error || 'Ошибка отправки в Telegram');
  } catch (err: any) {
    const msg = String(err?.message || err || 'Ошибка доставки');
    const retryAfter = extractTelegramRetryAfterSec(msg);
    const isTransient = Boolean(
      retryAfter || /timeout|etimedout|econnreset|socket|502|503|504|429/i.test(msg)
    );

    if (isTransient && job.attempts < job.max_attempts) {
      await failScheduledJob(job.id, msg, {
        retryAfterMs: retryAfter ? retryAfter * 1000 + 500 : 10000,
        currentAttempts: job.attempts,
        maxAttempts: job.max_attempts
      });
    } else {
      await failScheduledJob(job.id, msg);
    }
  }
}

async function runSingleScenarioJob(job: ScheduledJobRow): Promise<void> {
  const payload = safeParseJson(job.payload_json);
  const scenarioId = String(job.entity_id || '').trim();
  const userId = String(job.user_id || '').trim() || undefined;

  const heartbeat = setInterval(() => {
    void renewJobHeartbeat(job.id);
  }, 25000);

  try {
    try {
      const dbCheck = await getPgDB();
      const scenLive = getScenarioByIdFromDb(dbCheck, scenarioId);
      if (scenLive && isScenarioPausedNow(scenLive)) {
        await completeScheduledJob(job.id);
        return;
      }
    } catch {}
    await runFullScenarioGraphExecution(
      scenarioId,
      userId,
      undefined,
      (evt) => {
        applyEventToLiveScenarioRun(scenarioId, evt);
      },
      {
        scheduledSlotKey: payload.scheduledSlotKey || job.slot_key,
        nextRunIsoAfter: payload.nextRunIsoAfter ?? undefined,
        runId: job.run_id,
        jobId: job.id,
        initialContext: payload.initialContext
      }
    );
    await completeScheduledJob(job.id);
  } catch (err: any) {
    const msg = String(err?.message || err || 'Ошибка выполнения сценария');
    console.error(`[ScenarioWorker] Job ${job.id} (${scenarioId}) failed:`, msg);
    if (!isScenarioAbortedError(err) && userId && err?.statusCode !== 402) {
      try {
        const db = await getPgDB();
        const { getScenarioByIdFromDb } = await import('../db/sceneriesTable');
        const scenObj = getScenarioByIdFromDb(db, scenarioId);
        const scenarioName = String(payload?.scenarioName || scenObj?.name || scenarioId || 'Сценарий').trim();
        const cleanUid = normalizeUserId(userId);
        const errHash = buildActionDedupHash([scenarioId, msg]);
        createNotificationInDb(db, {
          userId: cleanUid,
          type: 'publish',
          category: 'publish',
          title: `Ошибка сценария «${scenarioName}»`,
          message: `Сбой выполнения: ${msg}`,
          link: '/scenarios',
          dedupKey: `scen_err_bell:${scenarioId}:${errHash}`
        });
        const tgId = resolveUserTelegramId(db, cleanUid);
        if (tgId) {
          await sendPrivateTelegramNotification(
            Number(tgId),
            `<b>Ошибка выполнения сценария «${escapeTgHtml(scenarioName)}»</b>\n\nПричина ошибки: ${escapeTgHtml(msg)}`,
            buildTelegramCabinetButtons({ includeScenarios: true }),
            {
              userId: cleanUid,
              category: 'publish',
              type: 'publish',
              title: `Ошибка сценария «${scenarioName}»`,
              link: '/scenarios',
              dedupKey: `scen_err_tg:${scenarioId}:${errHash}`
            }
          ).catch(() => null);
        }
      } catch {}
    }
    await failScheduledJob(job.id, msg);
  } finally {
    clearInterval(heartbeat);
  }
}

function isQueueWorkerDisabledInPreview(): boolean {
  return isGoogleAiStudioEnvironment() && process.env.ALLOW_QUEUE_WORKERS_IN_PREVIEW !== '1';
}

export async function pumpPostWorkerPool(): Promise<void> {
  if (isQueueWorkerDisabledInPreview()) return;
  if (isPumpingPosts) return;
  isPumpingPosts = true;
  try {
    const freeSlots = POST_WORKER_MAX_CONCURRENCY - activePostJobs.size;
    if (freeSlots <= 0) return;

    const claimed = await claimDuePostJobs(freeSlots);
    for (const job of claimed) {
      const p = runSinglePostJob(job)
        .catch(() => null)
        .finally(() => {
          activePostJobs.delete(job.id);
          // Immediately re-pump if more posts are waiting
          setImmediate(() => {
            void pumpPostWorkerPool();
          });
        });
      activePostJobs.set(job.id, p);
    }
  } catch (err: any) {
    console.warn('[PostWorker] Pump warning:', err?.message || err);
  } finally {
    isPumpingPosts = false;
  }
}

export async function pumpScenarioWorkerPool(): Promise<void> {
  if (isQueueWorkerDisabledInPreview()) return;
  if (isPumpingScenarios) return;
  isPumpingScenarios = true;
  try {
    const freeLocalSlots = SCENARIO_WORKER_MAX_GLOBAL - activeScenarioJobs.size;
    if (freeLocalSlots <= 0) return;

    const claimed = await claimNextFairScenarioJobs({
      maxToClaim: freeLocalSlots,
      maxGlobalActive: SCENARIO_WORKER_MAX_GLOBAL,
      maxPerUser: SCENARIO_WORKER_MAX_PER_USER
    });

    for (const job of claimed) {
      const entityId = String(job.entity_id || '').trim();
      if (entityId && activeScenarioEntityIds.has(entityId)) {
        // Prevent the exact same scenario from double-firing concurrently
        continue;
      }
      if (entityId) {
        activeScenarioEntityIds.add(entityId);
      }
      const p = runSingleScenarioJob(job)
        .catch(() => null)
        .finally(() => {
          activeScenarioJobs.delete(job.id);
          if (entityId) {
            activeScenarioEntityIds.delete(entityId);
          }
          // Immediately pull next fair scenario when slot frees up
          setImmediate(() => {
            void pumpScenarioWorkerPool();
          });
        });
      activeScenarioJobs.set(job.id, p);
    }
  } catch (err: any) {
    console.warn('[ScenarioWorker] Pump warning:', err?.message || err);
  } finally {
    isPumpingScenarios = false;
  }
}

export function triggerWorkersWake(summary?: {
  enqueuedScenarios?: number;
  enqueuedPosts?: number;
  enqueuedPubs?: number;
}): void {
  if (isQueueWorkerDisabledInPreview()) return;
  if (!summary || (summary.enqueuedPosts || 0) + (summary.enqueuedPubs || 0) > 0) {
    void pumpPostWorkerPool();
  }
  if (!summary || (summary.enqueuedScenarios || 0) > 0) {
    void pumpScenarioWorkerPool();
  }
}

export function startQueueWorkerPools(): void {
  if (isQueueWorkerDisabledInPreview()) {
    console.log('[QueueWorkers] Preview sandbox detected; skipping background queue workers.');
    return;
  }
  if (workersStarted) return;
  workersStarted = true;

  postPollingTimer = setInterval(() => {
    void pumpPostWorkerPool();
  }, 4000);

  scenarioPollingTimer = setInterval(() => {
    void pumpScenarioWorkerPool();
  }, 5000);

  console.log(
    `[QueueWorkers] Started independent pools: posts=${POST_WORKER_MAX_CONCURRENCY}, scenarios=${SCENARIO_WORKER_MAX_GLOBAL} (max ${SCENARIO_WORKER_MAX_PER_USER} per user, Round-Robin).`
  );
}

export function getQueueWorkerStats() {
  return {
    activePostJobs: activePostJobs.size,
    maxPostJobs: POST_WORKER_MAX_CONCURRENCY,
    activeScenarioJobs: activeScenarioJobs.size,
    maxScenarioJobs: SCENARIO_WORKER_MAX_GLOBAL,
    maxScenariosPerUser: SCENARIO_WORKER_MAX_PER_USER
  };
}
