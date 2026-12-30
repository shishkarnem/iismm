import { getPgDB, normalizeUserId, savePgDB } from './db/postgres';
import { DB, DayRequest, detectMessageFormat, getDefaultChannelIdentifier } from './db';
import { sendPromptToTelegram, sendPrivateTelegramNotification } from './telegram';
import { resolveUserTelegramId } from './billing/balanceTelegramNotify';
import { buildActionDedupHash, buildTelegramCabinetButtons } from './notifications/hourlyDedupGuard';
import { renewAllActiveSchedules } from './scheduleGenerator';
import { executeDatabaseBackup } from './backup';
import { getNextMsk0600Iso } from './db/cronTable';
import { processDuePromoFoldersAndSelections } from './promoCron';
import {
  resolveFreshScheduledPublicationPayload,
  sharedScheduledPubLock
} from './scenarios/scenarioCronSync';
import { syncPublishedPostToPlatformBlog } from './social/blogFeedSyncHelper';
import {
  getZonedPartsInTimezone,
  isOneOffScheduleFrequency,
  isPublishedPostStatus,
  parseScheduleDateTimeInTimezone
} from './domains/posts/postStatusHelpers';
import { createNotificationInDb } from './db/notificationsTable';
import {
  acquireEntityPublishSlot,
  canonicalizeTelegramTarget,
  finalizePublishDedup,
  isDefiniteClientFailure,
  isPostRecentlyPublished
} from './telegram/publishDedupGuard';
import { ensureQueueAndBillingSchema } from './scheduler/queueSchema';
import { recoverStaleRunningJobs, ScheduledJobRow } from './scheduler/jobQueueRepo';
import { dispatchDueCronAndPostsToQueue } from './scheduler/queueDispatcher';
import {
  registerPostDeliveryExecutor,
  startQueueWorkerPools,
  triggerWorkersWake
} from './scheduler/queueWorkers';
import { releaseStaleOrphanedHolds } from './billing/atomicIirkyLedger';
import { isGoogleAiStudioEnvironment } from './pg/client/protalkConfig';

let lastScheduleHorizonRenewalMs = 0;
let isWorkerRunning = false;
let workerInterval: NodeJS.Timeout | null = null;
let queueInitialized = false;
const inProgressPostCronIds = new Set<string>();
const inProgressPubIds = new Set<string>();

function parseJobPayload(raw: any): Record<string, any> {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(String(raw));
  } catch {
    return {};
  }
}

/**
 * Calculates the next run ISO timestamp for a cron schedule
 */
export function computeNextRunTimestamp(
  schedule: any,
  userTimezone: string = 'Europe/Moscow'
): { nextRunIso: string; isCompleted: boolean } {
  const now = new Date();
  if (!schedule || schedule.enabled === false) {
    return { nextRunIso: now.toISOString(), isCompleted: true };
  }

  const frequency = String(
    schedule.frequency || (schedule.exactDateTime ? 'once' : 'daily')
  ).toLowerCase().trim();
  const tz = String(schedule.timezone || userTimezone || 'Europe/Moscow');
  const pad = (n: number) => String(n).padStart(2, '0');

  if (isOneOffScheduleFrequency(frequency)) {
    const parsedDt = parseScheduleDateTimeInTimezone(schedule.exactDateTime, tz);
    return { nextRunIso: (parsedDt || now).toISOString(), isCompleted: true };
  }

  if (frequency === 'interval_minutes' || frequency === 'minutes') {
    const mins = Math.max(1, Number(schedule.intervalMinutes || 15));
    let nextDate = new Date(now.getTime() + mins * 60 * 1000);

    if (schedule.sleepModeEnabled && schedule.sleepStartTime && schedule.sleepEndTime) {
      const [sH, sM] = String(schedule.sleepStartTime).split(':').map(Number);
      const [eH, eM] = String(schedule.sleepEndTime).split(':').map(Number);
      const zNext = getZonedPartsInTimezone(nextDate, tz);
      const curTotal = zNext.hours * 60 + zNext.minutes;
      const sTotal = (sH || 23) * 60 + (sM || 0);
      const eTotal = (eH || 8) * 60 + (eM || 0);

      const inSleep = sTotal <= eTotal
        ? (curTotal >= sTotal && curTotal < eTotal)
        : (curTotal >= sTotal || curTotal < eTotal);

      if (inSleep) {
        let wakeSlot = parseScheduleDateTimeInTimezone(
          `${zNext.year}-${pad(zNext.month)}-${pad(zNext.day)}T${pad(eH || 8)}:${pad(eM || 0)}`,
          tz
        );
        if (wakeSlot && wakeSlot.getTime() <= now.getTime()) {
          wakeSlot = new Date(wakeSlot.getTime() + 24 * 60 * 60 * 1000);
        }
        if (wakeSlot) nextDate = wakeSlot;
      }
    }

    return { nextRunIso: nextDate.toISOString(), isCompleted: false };
  }

  if (frequency === 'interval_hours' || frequency === 'hours') {
    const hrs = Math.max(1, Number(schedule.intervalHours || 2));
    const nextDate = new Date(now.getTime() + hrs * 3600 * 1000);
    return { nextRunIso: nextDate.toISOString(), isCompleted: false };
  }

  if (frequency === 'daily' || frequency === 'dayofweek' || frequency === 'weekly') {
    const timeStr = String(schedule.time || '09:00');
    const [hh, mm] = timeStr.split(':').map(Number);
    const h = Number.isNaN(hh) ? 9 : hh;
    const m = Number.isNaN(mm) ? 0 : mm;
    const zNow = getZonedPartsInTimezone(now, tz);
    let slot = parseScheduleDateTimeInTimezone(
      `${zNow.year}-${pad(zNow.month)}-${pad(zNow.day)}T${pad(h)}:${pad(m)}`,
      tz
    );
    const stepDays = frequency === 'daily' ? 1 : 7;
    if (slot && slot.getTime() <= now.getTime()) {
      slot = new Date(slot.getTime() + stepDays * 24 * 60 * 60 * 1000);
    }
    return { nextRunIso: (slot || new Date(now.getTime() + 86400000)).toISOString(), isCompleted: false };
  }

  if (frequency === 'monthly') {
    const timeStr = String(schedule.time || '09:00');
    const dom = Math.min(28, Math.max(1, Number(schedule.dayOfMonth || 1)));
    const [hh, mm] = timeStr.split(':').map(Number);
    const h = Number.isNaN(hh) ? 9 : hh;
    const m = Number.isNaN(mm) ? 0 : mm;
    const zNow = getZonedPartsInTimezone(now, tz);
    let targetMonth = zNow.month;
    let targetYear = zNow.year;
    let slot = parseScheduleDateTimeInTimezone(
      `${targetYear}-${pad(targetMonth)}-${pad(dom)}T${pad(h)}:${pad(m)}`,
      tz
    );
    if (slot && slot.getTime() <= now.getTime()) {
      targetMonth += 1;
      if (targetMonth > 12) {
        targetMonth = 1;
        targetYear += 1;
      }
      slot = parseScheduleDateTimeInTimezone(
        `${targetYear}-${pad(targetMonth)}-${pad(dom)}T${pad(h)}:${pad(m)}`,
        tz
      );
    }
    return { nextRunIso: (slot || new Date(now.getTime() + 86400000)).toISOString(), isCompleted: false };
  }

  return { nextRunIso: new Date(now.getTime() + 86400000).toISOString(), isCompleted: false };
}

/**
 * Executes a database backup cron job strictly inside the 06:00-06:30 MSK window
 */
async function processDueBackupTask(cronRow: any, db: any) {
  const cronId = cronRow.id;
  const now = new Date();
  const utcHour = now.getUTCHours();
  const utcMinute = now.getUTCMinutes();
  // 06:00 MSK == 03:00 UTC. Only allow automatic cron firing inside 03:00..03:29 UTC.
  const isInsideScheduledWindow = utcHour === 3 && utcMinute < 30;
  const nextRunIso = getNextMsk0600Iso();

  if (!isInsideScheduledWindow) {
    try {
      db.run(
        "UPDATE cron SET next_run = ?, status = 'active' WHERE id = ?",
        [nextRunIso, cronId]
      );
      savePgDB();
      console.log(`[Centralized Cron Worker] Skipped overdue backup outside 06:00 MSK window; rescheduled to ${nextRunIso}`);
    } catch {}
    return;
  }

  try {
    console.log(`[Centralized Cron Worker] Executing scheduled daily 06:00 MSK Telegram database backup (ID: ${cronId})...`);
    const startedIso = now.toISOString();
    db.run(
      "UPDATE cron SET status = 'active', next_run = ? WHERE id = ?",
      [nextRunIso, cronId]
    );
    savePgDB();

    const backupRes = await executeDatabaseBackup('Автоматический ежедневный бэкап по расписанию 06:00 МСК');

    if (backupRes.success && !backupRes.skipped) {
      db.run(
        "UPDATE cron SET last_run = ?, next_run = ?, status = 'active' WHERE id = ?",
        [startedIso, nextRunIso, cronId]
      );
      savePgDB();
      console.log(`[Centralized Cron Worker] Backup successfully sent! Next run scheduled at: ${nextRunIso}`);
    }
  } catch (err) {
    console.error(`[Centralized Cron Worker] Error executing backup cron task ${cronId}:`, err);
    try {
      db.run(
        "UPDATE cron SET status = 'active', next_run = ? WHERE id = ?",
        [nextRunIso, cronId]
      );
      savePgDB();
    } catch {}
  }
}

/**
 * Checks tariffs expiration, charges renewals, and sends notifications
 */
export async function processDueTariffsTask(cronRow?: any) {
  try {
    const db = await getPgDB();
    const { processTariffsCronLifecycle } = await import('./tariffs/tariffLifecycle');
    const { checkAndApplyMonthlyTariffs } = await import('./db/index');

    const lifecycleRes = await processTariffsCronLifecycle(
      db,
      (tgId, htmlText, meta) => sendPrivateTelegramNotification(Number(tgId), htmlText, undefined, meta)
    );
    checkAndApplyMonthlyTariffs(db);

    const processedCount = lifecycleRes.renewed + lifecycleRes.downgraded + lifecycleRes.warned;
    const { getNextMskTimeIso } = await import('./db/cronTable');
    const nextRun = getNextMskTimeIso(0, 5);
    if (cronRow) {
      db.run(
        "UPDATE cron SET last_run = datetime('now'), next_run = ?, status = 'active' WHERE id = ?",
        [nextRun, cronRow.id]
      );
    }
    savePgDB();
    return {
      success: true,
      processedCount,
      ...lifecycleRes,
      message: `Проверены тарифы: продлено ${lifecycleRes.renewed}, переведено на Старт ${lifecycleRes.downgraded}, предупреждений ${lifecycleRes.warned}.`
    };
  } catch (err) {
    console.error('[Centralized Cron Worker] Error in processDueTariffsTask:', err);
    return { success: false, error: String(err) };
  }
}

/**
 * Independent worker executor for queued post delivery jobs (cron_post_*)
 */
async function executeQueuedPostJob(
  job: ScheduledJobRow
): Promise<{ ok: boolean; error?: string; targetChannel?: string }> {
  const postId = String(job.entity_id || '').trim();
  const cronId = String(job.cron_id || `cron_post_${postId}`);
  const payload = parseJobPayload(job.payload_json);

  if (inProgressPostCronIds.has(postId)) {
    return { ok: true };
  }
  inProgressPostCronIds.add(postId);

  try {
    const db = await getPgDB();
    const post = DB.getDayRequests().find((p) => String(p.id) === postId);
    if (!post) {
      db.run("UPDATE cron SET status = 'error_not_found' WHERE id = ?", [cronId]);
      savePgDB();
      return { ok: false, error: 'Пост не найден' };
    }

    const schedule: any = post.triggerSchedule || {};
    const postStatusLower = String(post.status || '').toLowerCase().trim();
    const isFailedOneOff =
      (postStatusLower === 'ошибка' || postStatusLower === 'failed' || postStatusLower === 'error') &&
      isOneOffScheduleFrequency(schedule.frequency);
    const alreadyFinishedOneOff =
      (isPublishedPostStatus(post.status) || isFailedOneOff) && isOneOffScheduleFrequency(schedule.frequency);

    if (schedule.enabled !== true || alreadyFinishedOneOff) {
      db.run("UPDATE cron SET status = 'paused' WHERE id = ?", [cronId]);
      savePgDB();
      return { ok: true };
    }

    const schedMs = Number(payload.schedMs || Date.parse(job.scheduled_for) || Date.now());
    const isCompleted = Boolean(payload.isCompleted ?? isOneOffScheduleFrequency(schedule.frequency));
    const hasExplicitV2 =
      Number(schedule?.destinationsVersion || 0) >= 2 ||
      (post as any).publishToRss !== undefined ||
      (post as any).publishToAdminDm !== undefined ||
      schedule?.publishToAdminDm !== undefined;
    const rawChannels =
      post.channels && post.channels.length > 0
        ? post.channels
        : hasExplicitV2
        ? []
        : post.channel
        ? [post.channel]
        : ['@SAV_AI'];
    const wantAdminDm = Boolean((post as any).publishToAdminDm ?? schedule?.publishToAdminDm);
    const adminDmChatId = wantAdminDm && post.userId ? resolveUserTelegramId(db, String(post.userId)) : undefined;
    const channels = Array.from(new Set([...rawChannels, ...(adminDmChatId ? [String(adminDmChatId)] : [])]));
    const canonicalChannelList = (channels.length > 0 ? channels : ['internal']).map((c) => canonicalizeTelegramTarget(c)).sort().join(',');
    const slotStamp = Math.floor(schedMs / 60000);
    const entitySlotKey = isCompleted ? `post_once:${postId}` : `post_slot:${postId}:${slotStamp}`;

    const entitySlot = await acquireEntityPublishSlot({
      slotKey: entitySlotKey,
      entityType: 'post',
      entityId: postId,
      channelKey: canonicalChannelList
    });
    if (!entitySlot.claimed) {
      if (isCompleted) {
        db.run("UPDATE cron SET status = 'paused' WHERE id = ?", [cronId]);
        savePgDB();
      }
      return { ok: true };
    }

    const text = post.postText || post.requestTemplate || '';
    const title = post.title || 'Автопубликация';
    const format = detectMessageFormat(text, post.messageFormat);

    console.log(`[PostWorker] Executing post "${title}" (ID: ${postId}) -> [${channels.join(', ') || 'RSS/Лента'}]`);

    let pubResult: any = { ok: false, error: 'Не удалось выполнить отправку' };
    try {
      pubResult =
        channels.length > 0
          ? await sendPromptToTelegram(
              title,
              text,
              post,
              {
                messageFormat: format,
                uppercaseHeader: post.uppercaseHeader !== false,
                signature: post.signature || '',
                linkPreviewEnabled: post.linkPreviewEnabled !== false,
                linkPreviewAboveText: post.linkPreviewAboveText === true,
                includeTitleInPost: post.includeTitleInPost === true,
                protectContent: Boolean((post as any).protectContent),
                attachmentType: (post.attachmentType as any) || 'none',
                audioFormat: (post as any).audioFormat || (post.attachmentType === 'voice' ? 'voice' : 'audio'),
                audioTitle: (post as any).audioTitle,
                audioPerformer: (post as any).audioPerformer,
                attachmentUrl: post.attachmentUrl,
                attachmentUrls: post.attachmentUrls,
                mediaItems: Array.isArray((post as any)?.styleMeta?.mediaItems)
                  ? (post as any).styleMeta.mediaItems
                  : undefined,
                inlineButtons: post.inlineButtons,
                channels
              }
            )
          : { ok: true };
    } finally {
      const outcome = pubResult?.ok
        ? 'sent'
        : isCompleted
        ? 'ambiguous_timeout'
        : isDefiniteClientFailure(pubResult?.error || '')
        ? 'definite_failure'
        : 'ambiguous_timeout';
      await finalizePublishDedup([entitySlot.dedupKey], outcome, pubResult?.messageId);
    }

    const isDup = Boolean(pubResult?.duplicatePrevented || pubResult?.messageId === 'duplicate_prevented');
    const deliveredOk = Boolean(pubResult?.ok && !pubResult?.simulated && !isDup);

    const nowIso = new Date().toISOString();

    await DB.updateDayRequestAsync(postId, {
      status: deliveredOk ? (isCompleted ? 'опубликован' : 'запланирован') : (isCompleted ? 'ошибка' : 'запланирован'),
      publishedAt: deliveredOk ? nowIso : undefined,
      triggerSchedule: isCompleted ? { ...schedule, enabled: false } : schedule
    });

    if (isCompleted) {
      try {
        DB.getPublications()
          .filter((p) => (String(p.id) === postId || String(p.promptId) === postId) && p.statusType === 'scheduled')
          .forEach((p) => {
            DB.updatePublication(p.id, {
              status: deliveredOk,
              statusType: deliveredOk ? 'published' : isDup ? 'cancelled' : 'failed',
              publishedAt: nowIso,
              messageId: pubResult.messageId,
              response: deliveredOk
                ? 'Успешно опубликовано по расписанию'
                : (pubResult.error || (pubResult.simulated ? 'Отправка не выполнена (нет токена)' : 'Ошибка отправки'))
            });
          });
      } catch {}
    }

    DB.addPublication({
      id: `pub_cron_${postId}_${Date.now()}`,
      userId: post.userId || '',
      promptId: postId,
      promptTitle: title,
      category: post.category || 'автопостинг',
      text,
      channel: channels.join(', '),
      messageId: pubResult.messageId ? String(pubResult.messageId) : undefined,
      status: deliveredOk,
      statusType: (deliveredOk ? 'published' : 'failed') as 'published' | 'failed',
      publishedAt: nowIso,
      response: deliveredOk
        ? 'Успешно опубликовано по расписанию'
        : (pubResult.error || (pubResult.simulated ? 'Отправка не выполнена (нет токена)' : 'Ошибка отправки')),
      messageFormat: format,
      attachmentType: (post.attachmentType as any) || 'none',
      audioFormat: (post as any).audioFormat || (post.attachmentType === 'voice' ? 'voice' : 'audio'),
      audioTitle: (post as any).audioTitle,
      audioPerformer: (post as any).audioPerformer,
      protectContent: Boolean((post as any).protectContent),
      linkPreviewEnabled: post.linkPreviewEnabled !== false,
      linkPreviewAboveText: post.linkPreviewAboveText === true,
      includeTitleInPost: post.includeTitleInPost === true,
      attachmentUrl: post.attachmentUrl,
      attachmentUrls: post.attachmentUrls,
      inlineButtons: post.inlineButtons,
      signature: post.signature,
      uppercaseHeader: post.uppercaseHeader !== false,
      triggerSchedule: { enabled: false },
      publishToSocialFeed: post.publishToSocialFeed
    });

    if (deliveredOk && post.publishToSocialFeed !== false) {
      syncPublishedPostToPlatformBlog({
        sourcePostId: postId,
        userId: post.userId,
        title,
        content: text,
        attachmentType: post.attachmentType,
        attachmentUrl: post.attachmentUrl,
        attachmentUrls: post.attachmentUrls,
        inlineButtons: post.inlineButtons,
        messageFormat: format,
        category: post.category || 'news',
        channel: channels[0] || ((post as any).publishToRss !== false ? 'all' : 'ИИSMM'),
        prompt: post.requestTemplate || title,
        includeTitleInPost: post.includeTitleInPost === true,
        styleMeta: { ...((post as any).styleMeta || {}), publishToRss: (post as any).publishToRss !== false }
      });
    }

    if (post.userId) {
      const uidNorm = normalizeUserId(String(post.userId));
      const statusTag = pubResult.ok ? 'ok' : `err_${buildActionDedupHash([pubResult.error || ''])}`;
      try {
        createNotificationInDb(db, {
          userId: uidNorm,
          type: 'publish',
          title: pubResult.ok
            ? `Пост «${title}» опубликован`
            : `Ошибка отправки поста «${title}»`,
          message: pubResult.ok
            ? `Публикация отправлена по расписанию в каналы: ${channels.join(', ')}.`
            : `Не удалось отправить пост по расписанию (${channels.join(', ')}): ${pubResult.error || 'Ошибка отправки'}.`,
          link: `/posts/${postId}`,
          dedupKey: `post_autopub_bell:${postId}:${statusTag}`
        });
      } catch {}

      if ((schedule as any).notifyUser !== false || !pubResult.ok) {
        const tgId = resolveUserTelegramId(db, uidNorm);
        if (tgId) {
          const replyMarkup = buildTelegramCabinetButtons({
            postId,
            includeHistoryFallback: true
          });
          const statusLine = pubResult.ok
            ? 'Успешно'
            : `Ошибка (${pubResult.error || 'Не удалось отправить'})`;
          sendPrivateTelegramNotification(
            tgId,
            `<b>${pubResult.ok ? 'Автопубликация выполнена' : 'Ошибка автопубликации'}</b>\n\nПост: «${title}»\nКаналы: ${channels.join(', ')}\nФормат: ${format === 'rich' ? 'Rich HTML' : 'Markdown v2'}\nСтатус: ${statusLine}`,
            replyMarkup,
            {
              userId: uidNorm,
              category: 'publish',
              type: 'publish',
              title: pubResult.ok ? 'Автопубликация выполнена' : 'Ошибка автопубликации',
              link: `/posts/${postId}`,
              dedupKey: `post_autopub_tg:${postId}:${statusTag}`
            }
          ).catch(() => null);
        }
      }
    }

    savePgDB();
    return {
      ok: Boolean(pubResult?.ok),
      error: pubResult?.error,
      targetChannel: channels[0]
    };
  } finally {
    inProgressPostCronIds.delete(postId);
  }
}

/**
 * Independent worker executor for queued scheduled publications (Calendar / delayed scenario posts)
 */
async function executeQueuedPubJob(
  job: ScheduledJobRow
): Promise<{ ok: boolean; error?: string; targetChannel?: string }> {
  const pubId = String(job.entity_id || '').trim();
  const pub = DB.getPublications().find((p) => String(p.id) === pubId);
  if (!pub || pub.statusType !== 'scheduled') {
    return { ok: true };
  }

  if (inProgressPubIds.has(pub.id) || sharedScheduledPubLock.has(pub.id)) {
    return { ok: true };
  }

  const candidatePostId = pub.promptId || pub.id;
  if (candidatePostId && (await isPostRecentlyPublished(String(candidatePostId), 15 * 60 * 1000))) {
    DB.updatePublication(pub.id, {
      status: false,
      statusType: 'cancelled',
      response: 'Дубликат: пост уже недавно опубликован'
    });
    return { ok: true };
  }

  const pubSlot = await acquireEntityPublishSlot({
    slotKey: `pub_exec:${pub.id}`,
    entityType: 'pub',
    entityId: String(candidatePostId || pub.id),
    channelKey: String(pub.channel || '')
  });
  if (!pubSlot.claimed) {
    DB.updatePublication(pub.id, {
      status: false,
      statusType: 'cancelled',
      response: 'Дубликат публикации заблокирован защитой'
    });
    return { ok: true };
  }

  inProgressPubIds.add(pub.id);
  sharedScheduledPubLock.add(pub.id);

  try {
    const fresh = resolveFreshScheduledPublicationPayload(pub);
    if (fresh.cancelled) {
      await finalizePublishDedup([pubSlot.dedupKey], 'definite_failure');
      DB.updatePublication(pub.id, {
        status: false,
        statusType: 'cancelled',
        response: fresh.cancelReason || 'Отменено автором'
      });
      return { ok: true };
    }

    if (!fresh.text.trim() && !fresh.attachmentUrl.trim() && fresh.attachmentUrls.length === 0) {
      await finalizePublishDedup([pubSlot.dedupKey], 'definite_failure');
      DB.updatePublication(pub.id, {
        status: false,
        statusType: 'cancelled',
        response: 'Текст и вложения публикации пусты'
      });
      return { ok: true };
    }

    const pubOwnerUid = String(fresh.parentPost?.userId || pub.userId || '').trim();
    const adminDmChat = (fresh as any).publishToAdminDm && pubOwnerUid
      ? resolveUserTelegramId(await getPgDB().catch(() => null), pubOwnerUid)
      : undefined;
    const effectivePubTargets = Array.from(
      new Set([...(fresh.targetChannels || []), ...(adminDmChat ? [String(adminDmChat)] : [])])
    );

    const format = detectMessageFormat(fresh.text, fresh.messageFormat);
    console.log(`[PostWorker] Publishing queued item "${fresh.title}" (ID: ${pub.id}) -> [${effectivePubTargets.join(', ') || 'RSS/Лента'}]`);

    const effectiveReq: DayRequest = fresh.parentPost || {
      id: pub.promptId || pub.id,
      title: fresh.title,
      category: (pub as any).category || 'автопостинг',
      dayOfWeek: 'Сегодня',
      requestTemplate: fresh.text,
      channel: effectivePubTargets[0] || '',
      channels: effectivePubTargets,
      messageFormat: format,
      signature: fresh.signature
    };

    let res: any = { ok: false, error: 'Не удалось отправить' };
    try {
      res =
        effectivePubTargets.length > 0
          ? await sendPromptToTelegram(
              fresh.title,
              fresh.text,
              effectiveReq,
              {
                messageFormat: format,
                uppercaseHeader: fresh.uppercaseHeader,
                signature: fresh.signature,
                linkPreviewEnabled: fresh.parentPost?.linkPreviewEnabled ?? (pub as any).linkPreviewEnabled ?? true,
                linkPreviewAboveText: fresh.parentPost?.linkPreviewAboveText ?? (pub as any).linkPreviewAboveText ?? false,
                includeTitleInPost: fresh.includeTitleInPost === true,
                protectContent: Boolean((fresh.parentPost as any)?.protectContent ?? (pub as any).protectContent),
                attachmentType: fresh.attachmentType as any,
                audioFormat: fresh.audioFormat,
                audioTitle: (fresh.parentPost as any)?.audioTitle ?? (pub as any).audioTitle,
                audioPerformer: (fresh.parentPost as any)?.audioPerformer ?? (pub as any).audioPerformer,
                attachmentUrl: fresh.attachmentUrl,
                attachmentUrls: fresh.attachmentUrls,
                mediaItems: fresh.mediaItems,
                inlineButtons: fresh.inlineButtons,
                channels: effectivePubTargets
              }
            )
          : { ok: true };
    } finally {
      await finalizePublishDedup(
        [pubSlot.dedupKey],
        res?.ok ? 'sent' : 'ambiguous_timeout',
        res?.messageId
      );
    }

    const isPubDup = Boolean(res?.duplicatePrevented || res?.messageId === 'duplicate_prevented');
    const pubDeliveredOk = Boolean(res?.ok && !res?.simulated && !isPubDup);

    const nowIso = new Date().toISOString();
    DB.updatePublication(pub.id, {
      promptTitle: fresh.title,
      text: fresh.text,
      channel: fresh.targetChannels.join(', '),
      status: pubDeliveredOk,
      statusType: pubDeliveredOk ? 'published' : isPubDup ? 'cancelled' : 'failed',
      publishedAt: nowIso,
      messageId: res.messageId,
      response: pubDeliveredOk
        ? 'Успешно отправлено по расписанию'
        : (res.error || (res.simulated ? 'Отправка не выполнена (нет токена)' : 'Ошибка отправки')),
      messageFormat: format,
      attachmentType: fresh.attachmentType as any,
      audioFormat: fresh.audioFormat,
      attachmentUrl: fresh.attachmentUrl,
      attachmentUrls: fresh.attachmentUrls,
      inlineButtons: fresh.inlineButtons,
      signature: fresh.signature
    });

    if (pubDeliveredOk && fresh.parentPost) {
      const parentFreq = fresh.parentPost.triggerSchedule?.frequency;
      const parentOneOff = !parentFreq || isOneOffScheduleFrequency(parentFreq);
      await DB.updateDayRequestAsync(fresh.parentPost.id, {
        publishedAt: nowIso,
        status: parentOneOff ? 'опубликован' : 'запланирован'
      });
    }

    if (res.ok && fresh.publishToSocialFeed !== false) {
      syncPublishedPostToPlatformBlog({
        sourcePostId: fresh.parentPost?.id || pub.promptId || pub.id,
        userId: fresh.parentPost?.userId || pub.userId,
        title: fresh.title,
        content: fresh.text,
        attachmentType: fresh.attachmentType,
        attachmentUrl: fresh.attachmentUrl,
        attachmentUrls: fresh.attachmentUrls,
        inlineButtons: fresh.inlineButtons,
        messageFormat: format,
        category: fresh.parentPost?.category || (pub as any).category || 'Сценарии',
        channel: fresh.targetChannels[0] || ((fresh as any).publishToRss !== false ? 'all' : 'ИИSMM'),
        prompt: fresh.parentPost?.requestTemplate || fresh.title,
        includeTitleInPost: fresh.includeTitleInPost === true,
        styleMeta: { ...((fresh.parentPost as any)?.styleMeta || {}), publishToRss: (fresh as any).publishToRss !== false }
      });
    }

    const ownerRawUid = String(fresh.parentPost?.userId || pub.userId || '').trim();
    if (ownerRawUid) {
      const ownerUid = normalizeUserId(ownerRawUid);
      const db = await getPgDB();
      const postLinkId = String(fresh.parentPost?.id || pub.promptId || pub.id || '').trim();
      const postHref = postLinkId.startsWith('req_') ? `/posts/${postLinkId}` : '/history';
      const statusTag = res.ok ? 'ok' : `err_${buildActionDedupHash([res.error || ''])}`;
      const isScenarioPost = Boolean(
        (fresh.parentPost as any)?.styleMeta?.scenarioId ||
          String(fresh.parentPost?.requestTemplate || '').startsWith('Сгенерировано сценарием:')
      );

      try {
        createNotificationInDb(db, {
          userId: ownerUid,
          type: 'publish',
          title: res.ok
            ? `Пост «${fresh.title}» опубликован`
            : `Ошибка отправки поста «${fresh.title}»`,
          message: res.ok
            ? `Отложенная автопубликация отправлена в каналы: ${fresh.targetChannels.join(', ')}.`
            : `Не удалось отправить отложенный пост (${fresh.targetChannels.join(', ')}): ${res.error || 'Ошибка отправки'}.`,
          link: postHref,
          dedupKey: `post_autopub_bell:${postLinkId}:${statusTag}`
        });
      } catch {}

      const parentNotify = (fresh.parentPost?.triggerSchedule as any)?.notifyUser;
      if (parentNotify !== false || !res.ok) {
        const tgId = resolveUserTelegramId(db, ownerUid);
        if (tgId) {
          const replyMarkup = buildTelegramCabinetButtons({
            postId: postLinkId,
            includeHistoryFallback: true,
            includeScenarios: isScenarioPost
          });
          sendPrivateTelegramNotification(
            tgId,
            `<b>${res.ok ? 'Автопубликация выполнена' : 'Ошибка автопубликации'}</b>\n\n` +
              `Пост: «${fresh.title}»\n` +
              `Каналы: ${fresh.targetChannels.join(', ')}\n` +
              `Формат: ${format === 'rich' ? 'Rich HTML' : 'Markdown v2'}\n` +
              `Статус: ${res.ok ? 'Успешно' : `Ошибка (${res.error || 'Не удалось отправить'})`}`,
            replyMarkup,
            {
              userId: ownerUid,
              category: 'publish',
              type: 'publish',
              title: res.ok ? 'Автопубликация выполнена' : 'Ошибка автопубликации',
              link: postHref,
              dedupKey: `post_autopub_tg:${postLinkId}:${statusTag}`
            }
          ).catch(() => null);
        }
      }
    }

    savePgDB();
    return {
      ok: Boolean(res?.ok),
      error: res?.error,
      targetChannel: fresh.targetChannels[0]
    };
  } finally {
    inProgressPubIds.delete(pub.id);
    sharedScheduledPubLock.delete(pub.id);
  }
}

async function ensureQueueSystemReady(): Promise<void> {
  if (isGoogleAiStudioEnvironment() && process.env.ALLOW_CRON_WORKER_IN_PREVIEW !== '1') {
    return;
  }
  if (queueInitialized) return;
  queueInitialized = true;
  await ensureQueueAndBillingSchema();
  await recoverStaleRunningJobs().catch(() => 0);
  await releaseStaleOrphanedHolds().catch(() => 0);
  registerPostDeliveryExecutor({
    executePostJob: executeQueuedPostJob,
    executePubJob: executeQueuedPubJob
  });
  startQueueWorkerPools();
}

/**
 * Main Centralized Cron Dispatcher Heartbeat Tick:
 * - Enqueues due cron tasks & delayed posts without blocking on execution.
 * - Immediately wakes independent post & fair Round-Robin scenario worker pools.
 */
export async function tickCentralizedCronWorker(options?: { force?: boolean }) {
  if (
    !options?.force &&
    isGoogleAiStudioEnvironment() &&
    process.env.ALLOW_CRON_WORKER_IN_PREVIEW !== '1'
  ) {
    return;
  }
  if (isWorkerRunning) return;
  isWorkerRunning = true;

  try {
    await ensureQueueSystemReady();
    const db = await getPgDB();

    const summary = await dispatchDueCronAndPostsToQueue({
      runBackupTask: processDueBackupTask,
      runTariffsTask: processDueTariffsTask
    });

    triggerWorkersWake(summary);

    // Auto-renew 30-day schedule horizon every 30 minutes
    if (Date.now() - lastScheduleHorizonRenewalMs > 30 * 60 * 1000) {
      lastScheduleHorizonRenewalMs = Date.now();
      try {
        renewAllActiveSchedules();
      } catch {}
    }

    // Process Promo Folders & Selections
    await processDuePromoFoldersAndSelections(db);

    // Poll external RSS feed trigger scenarios in 'on_update' mode (~every 5 minutes)
    import('./rss/rssTriggerService')
      .then((m) => m.processDueRssPollers())
      .catch(() => 0);

    // Process due deferred VK publications rescheduled due to rate limits
    import('./vk/limits/vkLimitsRouter')
      .then((m) => m.processDueVkDeferredJobs())
      .catch(() => 0);

    // Process due deferred OK.ru publications and reverse group trigger pollers
    import('./ok/okLimits')
      .then((m) => m.processDueOkDeferredJobs())
      .catch(() => 0);
    import('./ok/okScenarioHelper')
      .then((m) => m.processDueOkGroupPollers())
      .catch(() => 0);

    // Reconcile bidirectional mirror outbox (db1 <-> db2) and hot-refresh local cache
    import('./pg/mirror/mirrorRelayWorker')
      .then((m) => m.runMirrorSyncCycle({ refreshLocalCache: true }))
      .catch(() => null);
  } catch (err) {
    console.error('[Centralized Cron Worker] Heartbeat tick error:', err);
  } finally {
    isWorkerRunning = false;
  }
}

/**
 * Initializes the unified central cron dispatcher and independent worker pools
 */
export function startCentralizedCronWorker(intervalMs: number = 15000) {
  if (workerInterval) {
    clearInterval(workerInterval);
  }

  if (isGoogleAiStudioEnvironment() && process.env.ALLOW_CRON_WORKER_IN_PREVIEW !== '1') {
    console.log(
      '[Centralized Cron Worker] Preview sandbox detected; skipping background cron & queue workers so production (iismm.ru) never runs duplicate jobs.'
    );
    return;
  }

  registerPostDeliveryExecutor({
    executePostJob: executeQueuedPostJob,
    executePubJob: executeQueuedPubJob
  });

  console.log(`[Centralized Cron Worker] Started! Dispatcher running every ${intervalMs / 1000}s with independent fair worker pools.`);

  // Prepare queue tables, release any crashed server holds, and launch worker pools immediately
  setTimeout(() => {
    ensureQueueSystemReady()
      .then(() => tickCentralizedCronWorker())
      .catch((err) => console.warn('[Centralized Cron Worker] Initial startup tick warning:', err));
  }, 2500);

  // Recurring lightweight enqueue tick
  workerInterval = setInterval(() => {
    tickCentralizedCronWorker().catch(() => null);
  }, intervalMs);
}
