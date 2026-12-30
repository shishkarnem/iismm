import { DB } from '../../db';
import { pgQuery } from '../../pg/client/pgHttpClient';
import { computeDynamicPublishSchedule } from '../../scenarios/schedule/scenarioPublishSchedule';
import { extractAndSanitizeForVk } from '../media/vkTextSanitizer';
import { publishToVkTargets } from '../vkMediaAndPublisher';
import { ScenarioPublishTimingMode } from '../../../types';

function parseHhMm(raw: unknown, fallbackH: number, fallbackM: number): { h: number; m: number } {
  const s = String(raw || '').trim();
  const m = s.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return { h: fallbackH, m: fallbackM };
  return {
    h: Math.min(23, Math.max(0, Number(m[1]))),
    m: Math.min(59, Math.max(0, Number(m[2])))
  };
}

function formatMskDateTime(ms: number): string {
  return new Date(ms).toLocaleString('ru-RU', {
    timeZone: 'Europe/Moscow',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function alignIntoMskWindow(
  candidateMs: number,
  windowStart: { h: number; m: number },
  windowEnd: { h: number; m: number }
): number {
  // Moscow is permanently UTC+3 (no DST)
  const mskOffsetMs = 3 * 3600_000;
  const shifted = new Date(candidateMs + mskOffsetMs);
  const startMin = windowStart.h * 60 + windowStart.m;
  const endMin = windowEnd.h * 60 + windowEnd.m;
  const curMin = shifted.getUTCHours() * 60 + shifted.getUTCMinutes();

  if (startMin >= endMin) return candidateMs;

  if (curMin < startMin) {
    shifted.setUTCHours(windowStart.h, windowStart.m, 0, 0);
    return shifted.getTime() - mskOffsetMs;
  }
  if (curMin > endMin) {
    shifted.setUTCDate(shifted.getUTCDate() + 1);
    shifted.setUTCHours(windowStart.h, windowStart.m, 0, 0);
    return shifted.getTime() - mskOffsetMs;
  }
  return candidateMs;
}

async function computeNextVkQueueSlotMs(params: {
  targetIds?: string[];
  intervalHours: number;
  windowStartStr: string;
  windowEndStr: string;
  nowMs: number;
}): Promise<number> {
  const intervalMs = Math.max(0.5, Math.min(72, params.intervalHours || 4)) * 3600_000;
  const wStart = parseHhMm(params.windowStartStr, 9, 0);
  const wEnd = parseHhMm(params.windowEndStr, 21, 0);

  let latestOccupiedMs = 0;

  try {
    const cleanIds = (params.targetIds || []).map((id) => String(id || '').trim()).filter(Boolean);
    if (cleanIds.length > 0) {
      const ph = cleanIds.map((_, i) => `$${i + 1}`).join(',');
      const dj = await pgQuery<{ max_ms: string | number | null }>(
        `SELECT MAX(scheduled_for_ms) AS max_ms
         FROM vk_deferred_jobs
         WHERE (target_id IN (${ph}) OR target_owner_id IN (${ph}))
         AND status IN ('queued', 'processing')`,
        cleanIds,
        { safeMode: true, retries: 1 }
      ).catch(() => ({ rows: [] as any[] }));
      latestOccupiedMs = Math.max(latestOccupiedMs, Number(dj.rows?.[0]?.max_ms || 0));

      const re = await pgQuery<{ max_ms: string | number | null }>(
        `SELECT MAX(created_at_ms) AS max_ms
         FROM vk_rate_events
         WHERE event_type = 'post' AND target_owner_id IN (${ph})`,
        cleanIds,
        { safeMode: true, retries: 1 }
      ).catch(() => ({ rows: [] as any[] }));
      latestOccupiedMs = Math.max(latestOccupiedMs, Number(re.rows?.[0]?.max_ms || 0));
    } else {
      const dj = await pgQuery<{ max_ms: string | number | null }>(
        `SELECT MAX(scheduled_for_ms) AS max_ms
         FROM vk_deferred_jobs
         WHERE status IN ('queued', 'processing')`,
        [],
        { safeMode: true, retries: 1 }
      ).catch(() => ({ rows: [] as any[] }));
      latestOccupiedMs = Math.max(latestOccupiedMs, Number(dj.rows?.[0]?.max_ms || 0));

      const re = await pgQuery<{ max_ms: string | number | null }>(
        `SELECT MAX(created_at_ms) AS max_ms
         FROM vk_rate_events
         WHERE event_type = 'post'`,
        [],
        { safeMode: true, retries: 1 }
      ).catch(() => ({ rows: [] as any[] }));
      latestOccupiedMs = Math.max(latestOccupiedMs, Number(re.rows?.[0]?.max_ms || 0));
    }
  } catch {
    // Non-fatal fallback to now + 5m aligned into window
  }

  const baseCandidate =
    latestOccupiedMs > 0 && latestOccupiedMs + intervalMs > params.nowMs + 120_000
      ? latestOccupiedMs + intervalMs
      : params.nowMs + 180_000;

  return alignIntoMskWindow(baseCandidate, wStart, wEnd);
}

function inferVkAttachmentType(
  urls: string[],
  mediaItems: Array<{ url?: string; posterUrl?: string; type?: string }>
): 'none' | 'photo' | 'video' | 'album' | 'audio' | 'document' {
  if (!urls || urls.length === 0) return 'none';
  if (urls.length > 1) return 'album';
  const only = String(urls[0] || '').trim();
  const clean = only.split('?')[0].split('#')[0].toLowerCase();
  const metaMatch = (mediaItems || []).find(
    (m) => String(m?.url || '').trim() === only || String(m?.posterUrl || '').trim() === only
  );
  const metaType = String(metaMatch?.type || '').toLowerCase();
  if (metaType === 'video' || metaType === 'animation' || /\.(mp4|mov|webm|mkv|avi|m4v)$/.test(clean)) {
    return 'video';
  }
  if (metaType === 'audio' || metaType === 'voice' || /\.(mp3|ogg|wav|m4a|flac)$/.test(clean)) {
    return 'audio';
  }
  if (metaType === 'document' || /\.(pdf|doc|docx|xls|xlsx|zip|rar|txt|csv)$/.test(clean)) {
    return 'document';
  }
  return 'photo';
}

export async function executeVkPublishScenarioNode(params: {
  config: Record<string, any>;
  runningContext: Record<string, any>;
  cleanUserId: string;
  isTestRun: boolean;
  allowLivePublishInTest: boolean;
  runStartedAt?: Date;
}): Promise<{ output: Record<string, any>; message: string; actualCost: number }> {
  const { config, runningContext, cleanUserId, isTestRun, allowLivePublishInTest } = params;
  const rawText = String(runningContext.text || runningContext.parsedText || '').trim();
  const collectedMedia: string[] = [];
  const seenMedia = new Set<string>();
  const ctxMediaItems: Array<{ url?: string; posterUrl?: string; type?: string; [k: string]: any }> =
    Array.isArray(runningContext.mediaItems) ? runningContext.mediaItems : [];
  const pushUrl = (u: unknown) => {
    const s = String(u || '').trim();
    if (s && /^https?:\/\//i.test(s) && !seenMedia.has(s)) {
      seenMedia.add(s);
      collectedMedia.push(s);
    }
  };
  if (Array.isArray(runningContext.imageUrls)) runningContext.imageUrls.forEach(pushUrl);
  if (Array.isArray(runningContext.attachmentUrls)) runningContext.attachmentUrls.forEach(pushUrl);
  if (Array.isArray(runningContext.albumUrls)) runningContext.albumUrls.forEach(pushUrl);
  ctxMediaItems.forEach((m: any) => {
    if (m?.url) pushUrl(m.url);
    else if (m?.posterUrl) pushUrl(m.posterUrl);
  });
  pushUrl(runningContext.imageUrl);
  pushUrl(runningContext.attachmentUrl);

  const targetIds = Array.isArray(config.vkTargetIds)
    ? config.vkTargetIds.map((id: any) => String(id || '').trim()).filter(Boolean)
    : undefined;
  const primaryAttachmentsMode = config.vkPrimaryAttachmentsMode === 'grid' ? 'grid' : 'carousel';
  const videoKindMode = ['auto', 'video', 'clip'].includes(String(config.vkVideoKindMode))
    ? (String(config.vkVideoKindMode) as 'auto' | 'video' | 'clip')
    : 'auto';
  const autoConvertSquareToClip = config.vkAutoConvertSquare !== false;

  const timingMode: ScenarioPublishTimingMode = (
    ['immediate', 'draft_only', 'delay_after_start', 'same_day_time', 'offset_days_time', 'channel_queue'].includes(
      String(config.vkPublishTimingMode || config.publishTimingMode || '')
    )
      ? String(config.vkPublishTimingMode || config.publishTimingMode)
      : 'immediate'
  ) as ScenarioPublishTimingMode;

  const publishToSocialFeed = Boolean(config.vkPublishToSocialFeed);
  const saveToDrafts = Boolean(config.vkSaveToDrafts) || timingMode === 'draft_only';

  const preview = extractAndSanitizeForVk(rawText, collectedMedia);
  const nowDate = params.runStartedAt && !Number.isNaN(params.runStartedAt.getTime())
    ? params.runStartedAt
    : new Date();

  let scheduledForMs = 0;
  let timingSummary = 'Сразу после запуска';

  if (timingMode === 'draft_only') {
    timingSummary = 'Только черновик (без отправки во ВКонтакте)';
  } else if (timingMode === 'channel_queue') {
    const intervalHours = Number(config.vkQueueIntervalHours ?? 4);
    const wStart = String(config.vkQueueWindowStart || '09:00');
    const wEnd = String(config.vkQueueWindowEnd || '21:00');
    scheduledForMs = await computeNextVkQueueSlotMs({
      targetIds,
      intervalHours,
      windowStartStr: wStart,
      windowEndStr: wEnd,
      nowMs: nowDate.getTime()
    });
    timingSummary = `По очереди ВК (каждые ${intervalHours} ч., окно ${wStart}–${wEnd} МСК) → ${formatMskDateTime(scheduledForMs)} МСК`;
  } else if (timingMode !== 'immediate') {
    const sched = computeDynamicPublishSchedule(
      {
        publishTimingMode: timingMode,
        delayHours: Number(config.vkDelayHours ?? config.delayHours ?? 2),
        delayMinutesAfterStart: Number(config.vkDelayMinutes ?? config.delayMinutesAfterStart ?? 0),
        publishTimeOfDay: String(config.vkPublishTimeOfDay || config.publishTimeOfDay || '14:00'),
        offsetDays: Number(config.vkOffsetDays ?? config.offsetDays ?? 1),
        sameDayFallback: 'plus_15m'
      },
      nowDate,
      'Europe/Moscow'
    );
    if (sched.scheduledForIso) {
      const parsedMs = new Date(sched.scheduledForIso).getTime();
      if (!Number.isNaN(parsedMs) && parsedMs > Date.now() + 60_000) {
        scheduledForMs = parsedMs;
        timingSummary = `Отложено на ${formatMskDateTime(scheduledForMs)} МСК`;
      }
    }
  }

  if (isTestRun && !allowLivePublishInTest) {
    return {
      output: {
        dryRun: true,
        platform: 'vk',
        targetIds: targetIds || [],
        publishTimingMode: timingMode,
        scheduledFor: scheduledForMs ? new Date(scheduledForMs).toISOString() : undefined,
        timingSummary,
        publishToSocialFeed,
        saveToDrafts,
        textPreview: preview.text.slice(0, 600),
        mediaCount: preview.mediaUrls.length,
        mediaUrls: preview.mediaUrls.slice(0, 10)
      },
      message: `Тестовый предпросмотр ВК готов (${preview.text.length} симв., вложений: ${preview.mediaUrls.length}). ${timingSummary}. Реальная публикация в тесте отключена.`,
      actualCost: 0
    };
  }

  // Optional save to drafts and/or IIsMM social feed
  let draftId = '';
  const postTitle = String(
    runningContext.title ||
      runningContext.topic ||
      preview.text.split('\n')[0]?.slice(0, 90) ||
      'Публикация ВКонтакте'
  ).trim();

  let skippedDuplicatePost = false;
  if (saveToDrafts || publishToSocialFeed) {
    try {
      const { findExistingDuplicatePost } = await import('../../dedup/contentDedupGuard');
      const dup = await findExistingDuplicatePost({
        text: rawText || preview.text,
        title: postTitle,
        mediaUrl: preview.mediaUrls[0] || '',
        sourceUrl: String(runningContext.sourceUrl || runningContext.postUrl || ''),
        userId: cleanUserId,
        publishToSocialFeed: timingMode !== 'draft_only' && publishToSocialFeed,
        checkAllAccounts: true,
        lookbackHours: 72
      }).catch(() => null);

      if (dup) {
        skippedDuplicatePost = true;
        draftId = dup.id;
        if (!runningContext.draftId) runningContext.draftId = dup.id;
      } else {
        const postStatus =
          timingMode === 'draft_only'
            ? 'черновик'
            : scheduledForMs > Date.now() + 60_000
            ? 'запланирован'
            : 'опубликован';
        const resolvedVkAttachmentType = inferVkAttachmentType(preview.mediaUrls, ctxMediaItems);
        const created = await DB.addDayRequestAsync({
          title: postTitle,
          category: 'ВКонтакте',
          requestTemplate: `Сценарий ВКонтакте: ${postTitle}`,
          postText: rawText || preview.text,
          channel: 'ВКонтакте',
          channels: [],
          messageFormat: runningContext.messageFormat === 'rich' ? 'rich' : 'v2',
          attachmentType: resolvedVkAttachmentType,
          attachmentUrl: preview.mediaUrls[0] || '',
          attachmentUrls: preview.mediaUrls,
          albumUrls: preview.mediaUrls,
          scheduledTime: scheduledForMs ? new Date(scheduledForMs).toISOString() : undefined,
          publishToSocialFeed: timingMode === 'draft_only' ? false : publishToSocialFeed,
          publishToRss: false,
          publishToAdminDm: false,
          styleMeta: {
            ...(runningContext.styleMeta && typeof runningContext.styleMeta === 'object' ? runningContext.styleMeta : {}),
            platform: 'vk',
            vkTargetIds: targetIds || [],
            ...(ctxMediaItems.length > 0 ? { mediaItems: ctxMediaItems } : {})
          },
          status: postStatus,
          userId: cleanUserId
        });
        draftId = String(created?.id || '');
        if (draftId) runningContext.draftId = draftId;
      }
    } catch (draftErr: any) {
      console.warn('[VkScenarioPublish] Failed saving draft/social feed copy:', draftErr?.message || draftErr);
    }
  }

  if (timingMode === 'draft_only') {
    return {
      output: {
        platform: 'vk',
        draftId,
        published: false,
        scheduled: false,
        savedDraft: true,
        publishTimingMode: 'draft_only',
        timingSummary,
        publishToSocialFeed: false,
        title: postTitle,
        text: rawText,
        total: 0,
        succeeded: 0,
        deferred: 0,
        failed: 0,
        results: [],
        vkPostUrl: ''
      },
      message: draftId
        ? `Сохранено в черновики (${draftId}) без отправки во ВКонтакте`
        : 'Режим черновика: отправка во ВКонтакте пропущена',
      actualCost: 0
    };
  }

  const isFutureScheduled = scheduledForMs > Date.now() + 90_000;
  const result = await publishToVkTargets({
    userId: cleanUserId,
    targetIds,
    text: rawText,
    mediaUrls: collectedMedia,
    mediaItems: ctxMediaItems,
    videoTitle: config.vkSharedVideoTitle || runningContext.title || undefined,
    videoDescription: config.vkSharedVideoDescription || undefined,
    primaryAttachmentsMode,
    videoKindMode,
    autoConvertSquareToClip,
    publishDate: isFutureScheduled ? Math.floor(scheduledForMs / 1000) : undefined,
    tgChatId: runningContext.sourceChatId || runningContext.sourceChannel || undefined,
    tgMessageId: runningContext.sourceMessageId ? String(runningContext.sourceMessageId) : undefined,
    source: 'scenario'
  });

  // Optional VK Stories publishing from scenario block
  const storyResults: Array<{ targetName: string; ok: boolean; storyUrl?: string; error?: string }> = [];
  if (config.vkPublishStory && collectedMedia.length > 0 && !isFutureScheduled) {
    const [{ listTeamVkTargetRows }, { publishVkStoryForTarget }] = await Promise.all([
      import('../vkDb'),
      import('../stories/vkStoriesPublisher')
    ]);
    const { rows: availableTargets } = await listTeamVkTargetRows(cleanUserId);
    const chosenIds = new Set(result.results.map((r) => r.targetId));
    const storyTargets = availableTargets.filter((t) => chosenIds.has(t.id));
    for (const t of storyTargets) {
      const postUrl = result.results.find((r) => r.targetId === t.id && r.postUrl)?.postUrl;
      const sr = await publishVkStoryForTarget({
        tokenOwnerId: String(t.user_id || cleanUserId),
        targetId: t.id,
        targetOwnerId: String(t.owner_id),
        groupId: t.target_type === 'group' ? t.group_id : null,
        targetType: t.target_type === 'group' ? 'group' : 'user',
        targetName: t.name,
        mediaUrls: collectedMedia,
        mediaItems: ctxMediaItems,
        config: {
          enabled: true,
          resizeMode: config.vkStoryResizeMode || 'fit_blur',
          durationSec: Number(config.vkStoryDurationSec || 15)
        },
        linkUrl: postUrl
      });
      storyResults.push({
        targetName: t.name,
        ok: sr.ok,
        storyUrl: sr.storyUrl,
        error: sr.error
      });
    }
  }

  const firstUrl = result.results.find((r) => r.postUrl)?.postUrl || '';
  const targetNames = result.results.map((r) => r.name).filter(Boolean);
  const firstError = result.results.find((r) => !r.ok && r.error)?.error || '';
  const allFailed = result.total > 0 && result.succeeded === 0 && result.deferred === 0 && result.failed > 0;
  const onlyDeferred = result.succeeded === 0 && result.deferred > 0 && result.failed === 0;

  const summaryParts: string[] = [];
  if (result.succeeded > 0) {
    summaryParts.push(
      isFutureScheduled
        ? `отложено в ВК: ${result.succeeded} (${formatMskDateTime(scheduledForMs)} МСК)`
        : `опубликовано: ${result.succeeded}`
    );
  }
  if (result.deferred > 0) summaryParts.push(`перенесено по лимитам: ${result.deferred}`);
  if (result.failed > 0) summaryParts.push(`ошибок: ${result.failed}`);
  if (skippedDuplicatePost) summaryParts.push('дубль в ленте/черновиках пропущен');
  else if (publishToSocialFeed && draftId) summaryParts.push('добавлено в ленту ИИsmm');
  const storiesOk = storyResults.filter((s) => s.ok).length;
  const storiesFail = storyResults.filter((s) => !s.ok).length;
  if (storiesOk > 0) summaryParts.push(`историй ВК: ${storiesOk}`);
  if (storiesFail > 0) summaryParts.push(`ошибок историй: ${storiesFail}`);

  return {
    output: {
      platform: 'vk',
      ...result,
      storyResults,
      draftId,
      channels: targetNames,
      published: !isFutureScheduled && result.succeeded > 0,
      scheduled: isFutureScheduled && result.succeeded > 0,
      deferred: onlyDeferred || result.deferred > 0,
      deferredUntilLabel: result.results.find((r) => r.deferredUntilLabel)?.deferredUntilLabel || '',
      deferredReason: result.results.find((r) => r.deferredReason)?.deferredReason || '',
      savedDraft: Boolean(saveToDrafts && draftId),
      publishTimingMode: timingMode,
      scheduledFor: isFutureScheduled ? new Date(scheduledForMs).toISOString() : undefined,
      timingSummary,
      publishToSocialFeed,
      vkPostUrl: firstUrl,
      postUrl: firstUrl,
      publishError: allFailed ? firstError || 'Ошибка публикации во ВКонтакте' : undefined
    },
    message:
      summaryParts.length > 0
        ? `ВКонтакте (${summaryParts.join(', ')})`
        : 'ВКонтакте: публикация выполнена (или пропущена как дубликат)',
    actualCost: 0
  };
}
