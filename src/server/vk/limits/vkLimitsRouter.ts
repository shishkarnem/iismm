import { Router, Request, Response } from 'express';
import { pgQuery } from '../../pg/client/pgHttpClient';
import { listTeamVkTargetRows } from '../vkDb';
import { publishToVkTargets } from '../vkMediaAndPublisher';
import {
  VkDeferredJobPayload,
  VkDeferredJobRow,
  ensureVkLimitsTables,
  evaluateVkPublishBudget,
  getUserVkLimitsPolicy,
  listVkDeferredJobsForUsers,
  saveUserVkLimitsPolicy,
  updateVkDeferredJobStatus
} from './vkLimitsStore';
import { notifyVkDeferredResult } from './vkLimitsNotify';
import { formatMskDateTime } from './vkLimitsConfig';
import {
  clearVkTokenCooldown,
  formatVkCooldownLabel,
  getVkTokenCooldown
} from './vkProtection';

export const vkLimitsRouter = Router();

function resolveUserId(req: Request): string {
  return String(req.query?.userId || req.body?.userId || req.headers['x-user-id'] || '').trim();
}

function serializeDeferredJob(job: VkDeferredJobRow) {
  let payload: Partial<VkDeferredJobPayload> = {};
  try {
    payload = JSON.parse(job.payload_json || '{}');
  } catch {
    payload = {};
  }
  return {
    id: job.id,
    requesterUserId: job.requester_user_id,
    tokenOwnerId: job.token_owner_id,
    targetId: job.target_id,
    targetOwnerId: job.target_owner_id,
    targetName: job.target_name,
    targetType: job.target_type,
    source: job.source,
    textPreview: String(payload.text || '').replace(/\s+/g, ' ').trim().slice(0, 120),
    photosCount: Number(payload.photosCount || 0),
    videosCount: Number(payload.videosCount || 0),
    docsCount: Number(payload.docsCount || 0),
    reasonCode: job.reason_code,
    reasonText: job.reason_text,
    originalTimeIso: job.original_time_iso,
    scheduledForMs: Number(job.scheduled_for_ms || 0),
    scheduledForIso: job.scheduled_for_iso,
    scheduledForLabel: formatMskDateTime(Number(job.scheduled_for_ms || 0)),
    status: job.status,
    attempts: Number(job.attempts || 0),
    lastError: job.last_error || '',
    postUrl: job.post_url || ''
  };
}

// GET /api/vk/limits/overview — live rate-limit usage + deferred queue for user & team
vkLimitsRouter.get('/overview', async (req: Request, res: Response) => {
  try {
    const userId = resolveUserId(req);
    if (!userId) {
      res.status(400).json({ ok: false, error: 'Не указан пользователь кабинета.' });
      return;
    }

    await ensureVkLimitsTables();
    const [{ scope, rows }, policy] = await Promise.all([
      listTeamVkTargetRows(userId),
      getUserVkLimitsPolicy(userId)
    ]);

    const memberIds = scope.memberIds.length > 0 ? scope.memberIds : [userId];
    const jobs = await listVkDeferredJobsForUsers(memberIds);

    const uniqueOwnerIds = Array.from(new Set([userId, ...rows.map((t) => String(t.user_id || userId))]));
    const cooldownEntries = await Promise.all(
      uniqueOwnerIds.map(async (oid) => [oid, await getVkTokenCooldown(oid).catch(() => null)] as const)
    );
    const cooldownByOwner = new Map(cooldownEntries);
    const ownCooldown = cooldownByOwner.get(userId) || null;

    const targetStatuses = await Promise.all(
      rows.slice(0, 30).map(async (t) => {
        const tokenOwnerId = String(t.user_id);
        const ownerPolicy =
          tokenOwnerId === userId ? policy : await getUserVkLimitsPolicy(tokenOwnerId);
        const ownerCooldown = cooldownByOwner.get(tokenOwnerId) || null;
        const { metrics } = await evaluateVkPublishBudget({
          tokenOwnerId,
          targetOwnerId: String(t.owner_id),
          targetType: t.target_type === 'user' ? 'user' : 'group',
          photosCount: 0,
          videosCount: 0,
          docsCount: 0,
          policy: ownerPolicy
        });
        return {
          targetId: t.id,
          targetOwnerId: String(t.owner_id),
          name: t.name,
          targetType: t.target_type === 'user' ? 'user' : 'group',
          isOwn: tokenOwnerId === userId || (userId === '16926299042' && tokenOwnerId === '169262990'),
          ownerName: scope.memberNameById.get(tokenOwnerId) || '',
          limits: {
            postsPerDay: t.target_type === 'group' ? ownerPolicy.groupPostsPerDay : ownerPolicy.userPostsPerDay,
            postsPerHour: t.target_type === 'group' ? ownerPolicy.groupPostsPerHour : ownerPolicy.userPostsPerHour,
            videosPerDay: ownerPolicy.videosPerDay,
            videosPerHour: ownerPolicy.videosPerHour,
            photosPerDay: ownerPolicy.photosPerDay,
            photosPerHour: ownerPolicy.photosPerHour,
            storiesPerDay: ownerPolicy.storiesPerDay,
            storiesPerHour: ownerPolicy.storiesPerHour
          },
          usage: {
            postsLastHour: metrics.postsLastHour,
            postsLastDay: metrics.postsLastDay,
            videosLastHour: metrics.videosLastHour,
            videosLastDay: metrics.videosLastDay,
            photosLastHour: metrics.photosLastHour,
            photosLastDay: metrics.photosLastDay,
            storiesLastHour: metrics.storiesLastHour,
            storiesLastDay: metrics.storiesLastDay,
            queuedJobs: metrics.queuedJobsForTarget
          },
          isLimitedNow: metrics.isLimitedNow,
          limitNote: metrics.limitNote,
          tokenCooldownLabel: ownerCooldown ? formatVkCooldownLabel(ownerCooldown) : '',
          nextPostSlotLabel: metrics.nextPostSlotMs > Date.now() + 5000 ? formatMskDateTime(metrics.nextPostSlotMs) : 'Сейчас'
        };
      })
    );

    const activeQueueCount = jobs.filter((j) => j.status === 'queued' || j.status === 'processing').length;
    res.json({
      ok: true,
      policy,
      activeQueueCount,
      tokenCooldown: ownCooldown
        ? {
            active: true,
            untilMs: ownCooldown.untilMs,
            untilLabel: formatMskDateTime(ownCooldown.untilMs),
            reasonCode: ownCooldown.reasonCode,
            reasonText: ownCooldown.reasonText
          }
        : { active: false },
      targets: targetStatuses,
      queue: jobs.map(serializeDeferredJob)
    });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Ошибка загрузки лимитов ВКонтакте'
    });
  }
});

// PUT /api/vk/limits/settings — save user-defined safe VK limits
vkLimitsRouter.put('/settings', async (req: Request, res: Response) => {
  try {
    const userId = resolveUserId(req);
    if (!userId) {
      res.status(400).json({ ok: false, error: 'Не указан пользователь кабинета.' });
      return;
    }
    const saved = await saveUserVkLimitsPolicy(userId, req.body?.policy || req.body || {});
    res.json({ ok: true, policy: saved });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Не удалось сохранить лимиты ВКонтакте'
    });
  }
});

// POST /api/vk/limits/queue/:jobId/cancel — cancel a deferred VK post
vkLimitsRouter.post('/queue/:jobId/cancel', async (req: Request, res: Response) => {
  try {
    const userId = resolveUserId(req);
    const jobId = String(req.params?.jobId || '').trim();
    if (!userId || !jobId) {
      res.status(400).json({ ok: false, error: 'Не указаны пользователь или задача.' });
      return;
    }
    const { scope } = await listTeamVkTargetRows(userId);
    const allowed = new Set(scope.memberIds.length > 0 ? scope.memberIds : [userId]);
    const r = await pgQuery<VkDeferredJobRow>(`SELECT * FROM vk_deferred_jobs WHERE id = $1 LIMIT 1`, [jobId]);
    const job = r.rows?.[0];
    if (!job || (!allowed.has(job.requester_user_id) && !allowed.has(job.token_owner_id))) {
      res.status(404).json({ ok: false, error: 'Отложенная публикация не найдена.' });
      return;
    }
    await updateVkDeferredJobStatus(jobId, { status: 'cancelled' });
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Не удалось отменить публикацию'
    });
  }
});

// POST /api/vk/limits/queue/:jobId/retry-now — trigger a deferred job on the next worker tick
vkLimitsRouter.post('/queue/:jobId/retry-now', async (req: Request, res: Response) => {
  try {
    const userId = resolveUserId(req);
    const jobId = String(req.params?.jobId || '').trim();
    if (!userId || !jobId) {
      res.status(400).json({ ok: false, error: 'Не указаны пользователь или задача.' });
      return;
    }
    const { scope } = await listTeamVkTargetRows(userId);
    const allowed = new Set(scope.memberIds.length > 0 ? scope.memberIds : [userId]);
    const r = await pgQuery<VkDeferredJobRow>(`SELECT * FROM vk_deferred_jobs WHERE id = $1 LIMIT 1`, [jobId]);
    const job = r.rows?.[0];
    if (!job || (!allowed.has(job.requester_user_id) && !allowed.has(job.token_owner_id))) {
      res.status(404).json({ ok: false, error: 'Отложенная публикация не найдена.' });
      return;
    }
    if (req.body?.clearCooldown === true && job.token_owner_id) {
      await clearVkTokenCooldown(job.token_owner_id);
    }
    await updateVkDeferredJobStatus(jobId, {
      status: 'queued',
      scheduledForMs: Date.now()
    });
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Не удалось запустить публикацию'
    });
  }
});

// POST /api/vk/limits/queue/run-ready — trigger all ready/due queued VK jobs for user/team
vkLimitsRouter.post('/queue/run-ready', async (req: Request, res: Response) => {
  try {
    const userId = resolveUserId(req);
    if (!userId) {
      res.status(400).json({ ok: false, error: 'Не указан пользователь кабинета.' });
      return;
    }
    const { scope } = await listTeamVkTargetRows(userId);
    const allowed = Array.from(new Set(scope.memberIds.length > 0 ? scope.memberIds : [userId]));
    const jobs = await listVkDeferredJobsForUsers(allowed);
    const nowMs = Date.now();
    const ready = jobs.filter((j) => j.status === 'queued' && Number(j.scheduled_for_ms || 0) <= nowMs);
    const fallbackQueued = ready.length > 0 ? ready : jobs.filter((j) => j.status === 'queued').slice(0, 1);

    if (fallbackQueued.length === 0) {
      res.json({ ok: true, triggered: 0, processed: 0 });
      return;
    }

    for (const j of fallbackQueued) {
      await updateVkDeferredJobStatus(j.id, {
        status: 'queued',
        scheduledForMs: Math.min(Number(j.scheduled_for_ms || nowMs), nowMs)
      });
    }

    // Bypass internal 30s throttle for explicit manual trigger
    lastWorkerRunMs = 0;
    const processed = await processDueVkDeferredJobs();
    res.json({ ok: true, triggered: fallbackQueued.length, processed });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Не удалось запустить готовые публикации'
    });
  }
});

let lastWorkerRunMs = 0;
let isProcessingDeferred = false;

/**
 * Processes due VK deferred jobs from the centralized cron worker.
 * Throttled internally to run at most once every 30 seconds.
 */
export async function processDueVkDeferredJobs(): Promise<number> {
  const nowMs = Date.now();
  if (isProcessingDeferred || nowMs - lastWorkerRunMs < 30_000) return 0;
  isProcessingDeferred = true;
  lastWorkerRunMs = nowMs;
  let processed = 0;

  try {
    await ensureVkLimitsTables();
    const res = await pgQuery<VkDeferredJobRow>(
      `SELECT * FROM vk_deferred_jobs
       WHERE status = 'queued' AND scheduled_for_ms <= $1
       ORDER BY scheduled_for_ms ASC
       LIMIT 8`,
      [nowMs]
    );
    const due = res.rows || [];
    if (due.length === 0) return 0;

    // Limit execution to at most 1 deferred job per VK token owner per 30-second cron tick
    const processedOwners = new Set<string>();
    for (const job of due) {
      const ownerKey = String(job.token_owner_id || job.requester_user_id || '');
      if (ownerKey && processedOwners.has(ownerKey)) {
        continue;
      }
      if (ownerKey) processedOwners.add(ownerKey);

      await updateVkDeferredJobStatus(job.id, {
        status: 'processing',
        attempts: Number(job.attempts || 0) + 1
      });

      let payload: VkDeferredJobPayload;
      try {
        payload = JSON.parse(job.payload_json || '{}');
      } catch {
        await updateVkDeferredJobStatus(job.id, {
          status: 'failed',
          lastError: 'Повреждённые данные отложенного поста.'
        });
        continue;
      }

      try {
        const out = await publishToVkTargets({
          userId: job.requester_user_id,
          targetIds: [job.target_id],
          text: String(payload.text || ''),
          mediaUrls: Array.isArray(payload.mediaUrls) ? payload.mediaUrls : [],
          mediaItems: Array.isArray(payload.mediaItems) ? payload.mediaItems : undefined,
          videoTitle: payload.videoTitle,
          videoDescription: payload.videoDescription,
          primaryAttachmentsMode: payload.primaryAttachmentsMode,
          videoKindMode: payload.videoKindMode,
          autoConvertSquareToClip: payload.autoConvertSquareToClip,
          publishDate: payload.publishDate,
          tgChatId: payload.tgChatId,
          tgMessageId: payload.tgMessageId,
          source: 'deferred',
          deferOnLimit: false,
          reusableAttachments: payload.reusableAttachments
        });

        const first = out.results[0];
        if (first?.deferred) {
          // Still rate-limited: push forward silently to new window
          await updateVkDeferredJobStatus(job.id, {
            status: 'queued',
            scheduledForMs: first.deferredUntilMs || Date.now() + 15 * 60_000,
            reasonCode: first.deferredReasonCode || job.reason_code,
            reasonText: first.deferredReason || job.reason_text
          });
        } else if (first?.ok) {
          await updateVkDeferredJobStatus(job.id, {
            status: 'done',
            vkPostId: first.vkPostId || '',
            postUrl: first.postUrl || '',
            lastError: ''
          });
          await notifyVkDeferredResult({
            requesterUserId: job.requester_user_id,
            targetName: job.target_name || first.name,
            jobId: job.id,
            ok: true,
            postUrl: first.postUrl
          });
          processed += 1;
        } else {
          const attempts = Number(job.attempts || 0) + 1;
          const retryable = attempts < 3;
          await updateVkDeferredJobStatus(job.id, {
            status: retryable ? 'queued' : 'failed',
            scheduledForMs: retryable ? Date.now() + 20 * 60_000 : undefined,
            lastError: first?.error || 'Неизвестная ошибка публикации во ВКонтакте'
          });
          if (!retryable) {
            await notifyVkDeferredResult({
              requesterUserId: job.requester_user_id,
              targetName: job.target_name,
              jobId: job.id,
              ok: false,
              error: first?.error
            });
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const attempts = Number(job.attempts || 0) + 1;
        await updateVkDeferredJobStatus(job.id, {
          status: attempts < 3 ? 'queued' : 'failed',
          scheduledForMs: attempts < 3 ? Date.now() + 20 * 60_000 : undefined,
          lastError: msg
        });
      }
    }
  } catch (err) {
    console.warn('[VK Deferred Worker] tick error:', err instanceof Error ? err.message : String(err));
  } finally {
    isProcessingDeferred = false;
  }
  return processed;
}
