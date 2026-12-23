import crypto from 'crypto';
import {
  releaseIirkyHold,
  reserveIirkyHold,
  settleIirkyHold
} from '../billing/atomicIirkyLedger';
import { downloadMediaToTempFile, safeUnlink } from '../vk/media/vkVideoProbe';
import { TG_SAFE_VIDEO_TARGET_MB } from './s3TtlClient';
import {
  CompressedVideoWorkflowResult,
  processAndStoreCompressedVideo
} from './videoCompressService';

export const PRIORITY_COMPRESS_COST_IIRKY = 10;
const MAX_CONCURRENT_JOBS = 1;
const ESTIMATED_SEC_PER_JOB = 35;
const FINISHED_JOB_TTL_MS = 2 * 60 * 60 * 1000;
const MAX_REMOTE_INPUT_BYTES = 1024 * 1024 * 1024; // 1 GB input max

export type VideoJobStatus =
  | 'queued'
  | 'downloading'
  | 'uploading_original'
  | 'compressing'
  | 'uploading_permanent'
  | 'done'
  | 'failed';

export interface VideoCompressJobPublic {
  jobId: string;
  status: VideoJobStatus;
  priority: boolean;
  priorityCost: number;
  queuePosition: number; // 0 when running or finished
  queueLength: number;
  estimatedWaitSec: number;
  progressText: string;
  targetMb: number;
  result?: CompressedVideoWorkflowResult;
  error?: string;
  createdAt: number;
  startedAt?: number;
  finishedAt?: number;
}

interface InternalVideoJob {
  jobId: string;
  userId: string;
  sourceUrl?: string;
  localFilePath?: string;
  originalFilename: string;
  targetMb: number;
  priority: boolean;
  holdId?: string;
  status: VideoJobStatus;
  progressText: string;
  result?: CompressedVideoWorkflowResult;
  error?: string;
  createdAt: number;
  startedAt?: number;
  finishedAt?: number;
}

const jobsById = new Map<string, InternalVideoJob>();
const pendingQueue: string[] = [];
let activeCount = 0;

function sortPendingQueue(): void {
  pendingQueue.sort((aId, bId) => {
    const a = jobsById.get(aId);
    const b = jobsById.get(bId);
    if (!a || !b) return 0;
    if (a.priority !== b.priority) {
      return a.priority ? -1 : 1; // Priority jobs always ahead of free jobs
    }
    return a.createdAt - b.createdAt;
  });
}

function pruneOldFinishedJobs(): void {
  const cutoff = Date.now() - FINISHED_JOB_TTL_MS;
  for (const [id, job] of jobsById.entries()) {
    if ((job.status === 'done' || job.status === 'failed') && (job.finishedAt || job.createdAt) < cutoff) {
      jobsById.delete(id);
    }
  }
}

function toPublicJob(job: InternalVideoJob): VideoCompressJobPublic {
  const idx = pendingQueue.indexOf(job.jobId);
  const queuePosition = idx >= 0 ? idx + 1 : 0;
  const isQueued = job.status === 'queued' && queuePosition > 0;
  const estimatedWaitSec = isQueued
    ? (activeCount > 0 ? Math.ceil(ESTIMATED_SEC_PER_JOB * 0.6) : 0) +
      (queuePosition - 1) * ESTIMATED_SEC_PER_JOB
    : 0;

  return {
    jobId: job.jobId,
    status: job.status,
    priority: job.priority,
    priorityCost: job.priority ? PRIORITY_COMPRESS_COST_IIRKY : 0,
    queuePosition,
    queueLength: pendingQueue.length,
    estimatedWaitSec,
    progressText: job.progressText,
    targetMb: job.targetMb,
    result: job.result,
    error: job.error,
    createdAt: job.createdAt,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt
  };
}

export function getQueueOverview(): {
  running: number;
  queuedFree: number;
  queuedPriority: number;
  totalQueued: number;
  estimatedWaitSec: number;
  priorityCost: number;
} {
  pruneOldFinishedJobs();
  let queuedFree = 0;
  let queuedPriority = 0;
  for (const id of pendingQueue) {
    const job = jobsById.get(id);
    if (!job) continue;
    if (job.priority) queuedPriority++;
    else queuedFree++;
  }
  const totalQueued = queuedFree + queuedPriority;
  const estimatedWaitSec =
    (activeCount > 0 ? Math.ceil(ESTIMATED_SEC_PER_JOB * 0.7) : 0) + totalQueued * ESTIMATED_SEC_PER_JOB;

  return {
    running: activeCount,
    queuedFree,
    queuedPriority,
    totalQueued,
    estimatedWaitSec,
    priorityCost: PRIORITY_COMPRESS_COST_IIRKY
  };
}

export function getVideoCompressJob(jobId: string): VideoCompressJobPublic | null {
  pruneOldFinishedJobs();
  const job = jobsById.get(String(jobId || '').trim());
  return job ? toPublicJob(job) : null;
}

async function runJob(job: InternalVideoJob): Promise<void> {
  job.startedAt = Date.now();
  let workingInputPath = job.localFilePath || '';
  let downloadedTemp = '';

  try {
    if (!workingInputPath && job.sourceUrl) {
      job.status = 'downloading';
      job.progressText = 'Скачиваем исходное видео для сжатия...';
      const dl = await downloadMediaToTempFile(job.sourceUrl, MAX_REMOTE_INPUT_BYTES);
      downloadedTemp = dl.filePath;
      workingInputPath = dl.filePath;
      if (!job.originalFilename) {
        job.originalFilename = dl.filename;
      }
    }

    if (!workingInputPath) {
      throw new Error('Не найден исходный видеофайл.');
    }

    const workflowResult = await processAndStoreCompressedVideo({
      inputPath: workingInputPath,
      originalFilename: job.originalFilename || 'video.mp4',
      userId: job.userId || undefined,
      targetMb: job.targetMb,
      onProgress: (stage, text) => {
        job.status = stage;
        job.progressText = text;
      }
    });

    if (job.holdId && job.userId) {
      await settleIirkyHold({
        holdId: job.holdId,
        idempotencyKey: `vid_prio_settle_${job.jobId}`,
        userId: job.userId,
        actualCost: PRIORITY_COMPRESS_COST_IIRKY,
        description: 'Ускоренное сжатие видео (приоритет в очереди)'
      }).catch(() => null);
      job.holdId = undefined;
    }

    job.result = workflowResult;
    job.status = 'done';
    job.progressText = workflowResult.isPermanent
      ? 'Готово! Сжатая версия сохранена в постоянное хранилище.'
      : 'Готово! Сжатая версия сохранена во временное хранилище на 60 мин.';
    job.finishedAt = Date.now();
  } catch (err: any) {
    // Refund priority hold if job failed unexpectedly
    if (job.holdId && job.userId) {
      await releaseIirkyHold(job.holdId, job.userId).catch(() => null);
      job.holdId = undefined;
    }
    job.status = 'failed';
    job.error = err?.message || 'Не удалось выполнить сжатие видео.';
    job.progressText = job.error || 'Ошибка сжатия';
    job.finishedAt = Date.now();
  } finally {
    await safeUnlink(downloadedTemp);
    await safeUnlink(job.localFilePath);
    job.localFilePath = undefined;
  }
}

function drainQueue(): void {
  sortPendingQueue();
  while (activeCount < MAX_CONCURRENT_JOBS && pendingQueue.length > 0) {
    const nextId = pendingQueue.shift();
    if (!nextId) break;
    const job = jobsById.get(nextId);
    if (!job || job.status !== 'queued') continue;

    activeCount++;
    void runJob(job).finally(() => {
      activeCount = Math.max(0, activeCount - 1);
      drainQueue();
    });
  }
}

export async function enqueueVideoCompressJob(params: {
  userId?: string;
  sourceUrl?: string;
  localFilePath?: string;
  originalFilename?: string;
  targetMb?: number;
  priority?: boolean;
}): Promise<{ ok: boolean; job?: VideoCompressJobPublic; statusCode?: number; error?: string }> {
  pruneOldFinishedJobs();

  const cleanUid = String(params.userId || '').trim();
  const wantsPriority = Boolean(params.priority);
  const jobId = `vc_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  let holdId: string | undefined;

  if (wantsPriority) {
    if (!cleanUid) {
      return {
        ok: false,
        statusCode: 401,
        error: 'Войдите в кабинет, чтобы ускорить сжатие за 10 ИИрок.'
      };
    }
    const reserve = await reserveIirkyHold({
      idempotencyKey: `vid_prio_hold_${jobId}`,
      userId: cleanUid,
      entityType: 'video_compress',
      entityId: jobId,
      amount: PRIORITY_COMPRESS_COST_IIRKY,
      description: 'Резерв: приоритетное сжатие видео'
    });
    if (!reserve.ok) {
      return {
        ok: false,
        statusCode: reserve.insufficientBalance ? 402 : 400,
        error: reserve.insufficientBalance
          ? `Недостаточно ИИрок для приоритетной очереди (нужно ${PRIORITY_COMPRESS_COST_IIRKY}).`
          : reserve.error || 'Не удалось зарезервировать оплату приоритета.'
      };
    }
    holdId = reserve.holdId;
  }

  const job: InternalVideoJob = {
    jobId,
    userId: cleanUid,
    sourceUrl: params.sourceUrl,
    localFilePath: params.localFilePath,
    originalFilename: String(params.originalFilename || 'video.mp4'),
    targetMb: Math.min(100, Math.max(2, Number(params.targetMb) || TG_SAFE_VIDEO_TARGET_MB)),
    priority: wantsPriority,
    holdId,
    status: 'queued',
    progressText: wantsPriority ? 'В приоритетной очереди...' : 'В бесплатной очереди...',
    createdAt: Date.now()
  };

  jobsById.set(jobId, job);
  pendingQueue.push(jobId);
  sortPendingQueue();
  drainQueue();

  return { ok: true, job: toPublicJob(job) };
}

/**
 * Upgrades an existing queued free job to priority (10 Iirky) and moves it ahead of free jobs.
 */
export async function boostJobToPriority(
  jobId: string,
  requesterUserId: string
): Promise<{ ok: boolean; job?: VideoCompressJobPublic; statusCode?: number; error?: string }> {
  const job = jobsById.get(String(jobId || '').trim());
  if (!job) {
    return { ok: false, statusCode: 404, error: 'Задача сжатия не найдена.' };
  }
  const cleanUid = String(requesterUserId || '').trim();
  if (!cleanUid) {
    return { ok: false, statusCode: 401, error: 'Войдите в кабинет для ускорения очереди.' };
  }
  if (job.userId && job.userId !== cleanUid) {
    return { ok: false, statusCode: 403, error: 'Можно ускорить только собственную задачу сжатия.' };
  }
  if (job.priority) {
    return { ok: true, job: toPublicJob(job) };
  }
  if (job.status !== 'queued') {
    return { ok: true, job: toPublicJob(job) };
  }

  const reserve = await reserveIirkyHold({
    idempotencyKey: `vid_prio_boost_${job.jobId}_${cleanUid}`,
    userId: cleanUid,
    entityType: 'video_compress',
    entityId: job.jobId,
    amount: PRIORITY_COMPRESS_COST_IIRKY,
    description: 'Ускорение очереди сжатия видео'
  });

  if (!reserve.ok) {
    return {
      ok: false,
      statusCode: reserve.insufficientBalance ? 402 : 400,
      error: reserve.insufficientBalance
        ? `Недостаточно ИИрок для ускорения (нужно ${PRIORITY_COMPRESS_COST_IIRKY}).`
        : reserve.error || 'Не удалось списать оплату ускорения.'
    };
  }

  job.userId = job.userId || cleanUid;
  job.priority = true;
  job.holdId = reserve.holdId;
  job.progressText = 'Перемещено в начало очереди (приоритет)!';
  sortPendingQueue();

  return { ok: true, job: toPublicJob(job) };
}
