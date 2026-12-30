import { normalizeUserId, pgQuery } from '../db/postgres';
import { fetchOkGroupRecentPosts, publishToOkMediatopic } from './okApi';
import {
  ensureOkTables,
  getOkTargetByIdInScope,
  getValidOkAuthForOwner,
  listOkTargetsInTeamScope
} from './okDb';
import {
  checkOkTargetLimits,
  enqueueOkDeferredJob,
  getOkLimitsPolicy,
  recordOkRateEvent
} from './okLimits';
import { getPgDB } from '../db/postgres';
import { getAllSceneriesFromDb } from '../db/sceneriesTable';
import { enqueueScheduledJob } from '../scheduler/jobQueueRepo';
import { triggerWorkersWake } from '../scheduler/queueWorkers';
import { isScenarioPausedNow } from '../../shared/scenarios/pauseScheduleHelpers';

export interface OkPublishNodeResult {
  output: Record<string, any>;
  message: string;
  actualCost: number;
}

export async function executeOkPublishScenarioNode(params: {
  config: Record<string, any>;
  runningContext: Record<string, any>;
  cleanUserId: string;
  isTestRun?: boolean;
  allowLivePublishInTest?: boolean;
}): Promise<OkPublishNodeResult> {
  const { config, runningContext, cleanUserId, isTestRun, allowLivePublishInTest } = params;
  const userId = normalizeUserId(cleanUserId);

  const selectedIds: string[] = Array.isArray(config.okTargetIds)
    ? config.okTargetIds.map(String).filter(Boolean)
    : config.okTargetId
    ? [String(config.okTargetId)]
    : [];

  if (selectedIds.length === 0) {
    // Fallback to all selected OK.ru targets in user's own + team scope
    const scoped = await listOkTargetsInTeamScope(userId);
    const active = scoped.targets.filter((t) => t.isSelected);
    if (active.length === 0) {
      throw new Error('В блоке «Публикация в Одноклассники» не выбраны личка или группы OK.ru.');
    }
    selectedIds.push(...active.map((t) => t.id));
  }

  const rawText = String(runningContext.text || runningContext.parsedText || runningContext.postText || '').trim();
  const title = String(config.okTitle || runningContext.title || '').trim();
  const text = title && rawText && !rawText.startsWith(title) ? `${title}\n\n${rawText}` : rawText || title;
  const linkUrl = String(config.okLinkUrl || runningContext.sourceUrl || '').trim();

  const mediaUrls: string[] = [];
  const pushUrl = (u: any) => {
    const s = String(u || '').trim();
    if (/^https?:\/\//i.test(s) && !mediaUrls.includes(s)) mediaUrls.push(s);
  };
  if (Array.isArray(runningContext.mediaUrls)) runningContext.mediaUrls.forEach(pushUrl);
  if (Array.isArray(runningContext.imageUrls)) runningContext.imageUrls.forEach(pushUrl);
  pushUrl(runningContext.imageUrl);
  pushUrl(runningContext.videoUrl);

  if (!text && mediaUrls.length === 0) {
    throw new Error('Нет текста или медиа для публикации в Одноклассники.');
  }

  if (isTestRun && !allowLivePublishInTest) {
    return {
      output: {
        platform: 'okru',
        simulated: true,
        targetCount: selectedIds.length,
        textPreview: text.slice(0, 160),
        mediaCount: mediaUrls.length
      },
      message: `Тест: готово к отправке в ${selectedIds.length} цель(и) OK.ru (включите живую публикацию для реальной отправки).`,
      actualCost: 0
    };
  }

  const policy = await getOkLimitsPolicy(userId);
  const results: any[] = [];
  let succeeded = 0;
  let deferred = 0;
  let failed = 0;

  for (let idx = 0; idx < selectedIds.length; idx++) {
    const targetId = selectedIds[idx];
    const target = await getOkTargetByIdInScope(userId, targetId);
    if (!target) {
      failed += 1;
      results.push({ targetId, ok: false, error: 'Цель OK.ru не найдена или нет доступа' });
      continue;
    }

    const authRes = await getValidOkAuthForOwner(target.user_id);
    if (!authRes.ok || !authRes.auth) {
      failed += 1;
      results.push({ targetId, targetName: target.name, ok: false, error: authRes.error });
      continue;
    }

    const photosCount = mediaUrls.filter((u) => !/\.(mp4|mov|webm|m4v)(\?|#|$)/i.test(u)).length;
    const videosCount = mediaUrls.length - photosCount;
    const limitCheck = await checkOkTargetLimits({
      ownerUserId: target.user_id,
      targetId: target.id,
      targetType: target.target_type,
      photosCount,
      videosCount
    });

    if (!limitCheck.allowed) {
      const staggerMs = idx * policy.multiTargetStaggerMin * 60_000;
      const jitterMs = Math.floor(Math.random() * policy.multiTargetJitterSec * 1000);
      await enqueueOkDeferredJob({
        userId: target.user_id,
        targetId: target.id,
        targetName: target.name,
        targetType: target.target_type,
        source: 'scenario',
        payload: { text, linkUrl, mediaUrls, videoTitle: title },
        reasonText: limitCheck.reasonText,
        scheduledForMs: limitCheck.nextSlotMs + staggerMs + jitterMs
      });
      deferred += 1;
      results.push({ targetId, targetName: target.name, ok: true, deferred: true, reason: limitCheck.reasonText });
      continue;
    }

    const pub = await publishToOkMediatopic({
      auth: authRes.auth,
      groupId: target.group_id,
      okUserId: authRes.okUserId || target.ok_user_id,
      text,
      linkUrl,
      mediaUrls,
      videoTitle: String(config.okSharedVideoTitle || title || '').trim(),
      videoDescription: String(config.okSharedVideoDescription || '').trim() || undefined,
      convertToVertical: Boolean(config.okAutoConvertSquare),
      resizeMode:
        config.okStoryResizeMode === 'fill_crop' || config.okStoryResizeMode === 'fit_bars'
          ? config.okStoryResizeMode
          : 'fit_blur'
    });

    if (pub.ok) {
      succeeded += 1;
      await recordOkRateEvent({ userId: target.user_id, targetId: target.id, eventType: 'post', count: 1 });
      if (pub.uploadedPhotos > 0) await recordOkRateEvent({ userId: target.user_id, targetId: target.id, eventType: 'photo', count: pub.uploadedPhotos });
      if (pub.uploadedVideos > 0) await recordOkRateEvent({ userId: target.user_id, targetId: target.id, eventType: 'video', count: pub.uploadedVideos });
      let storyNotice = '';
      if (config.okPublishToStories === true && mediaUrls.length > 0) {
        const { publishOkStoryOrMoment } = await import('./stories/okStoriesService');
        const stOut = await publishOkStoryOrMoment({
          ownerUserId: target.user_id,
          targetId: target.id,
          groupId: target.group_id,
          okUserId: authRes.okUserId || target.ok_user_id,
          mediaUrls,
          caption: title || text.slice(0, 140),
          linkUrl: pub.postUrl || linkUrl,
          config: {
            enabled: true,
            mode:
              config.okStoryMode === 'carousel_series'
                ? 'carousel_series'
                : config.okStoryMode === 'media_only'
                ? 'media_only'
                : 'single_teaser',
            resizeMode:
              config.okStoryResizeMode === 'fill_crop' || config.okStoryResizeMode === 'fit_bars'
                ? config.okStoryResizeMode
                : 'fit_blur',
            fallbackToVerticalVideo: config.okStoryFallbackVertical !== false
          }
        }).catch(() => null);
        if (stOut?.notice) storyNotice = stOut.notice;
      }
      results.push({
        targetId,
        targetName: target.name,
        ok: true,
        postUrl: pub.postUrl,
        topicId: pub.topicId,
        ...(pub.warnings?.length ? { warnings: pub.warnings } : {}),
        ...(storyNotice ? { storyNotice } : {})
      });
    } else {
      failed += 1;
      results.push({ targetId, targetName: target.name, ok: false, error: pub.error });
    }
  }

  const firstPostUrl = results.find((r) => r.postUrl)?.postUrl || '';
  return {
    output: {
      platform: 'okru',
      published: succeeded > 0,
      deferred: deferred > 0 && succeeded === 0,
      succeeded,
      deferredCount: deferred,
      failed,
      okPostUrl: firstPostUrl,
      postUrl: firstPostUrl,
      results
    },
    message: `Одноклассники: опубликовано ${succeeded}, в очереди ${deferred}, ошибок ${failed}`,
    actualCost: 0
  };
}

/**
 * Reverse trigger node: fetches the latest post from a connected OK.ru group (no duplicate re-processing).
 */
export async function executeOkGroupTriggerNode(params: {
  config: Record<string, any>;
  runningContext?: Record<string, any>;
  cleanUserId: string;
  scenarioId?: string;
  isTestRun?: boolean;
}): Promise<OkPublishNodeResult> {
  if (params.runningContext?.okPreparedByPoller && (params.runningContext.text || params.runningContext.mediaUrls?.length)) {
    return {
      output: {
        platform: 'okru',
        groupId: String(params.runningContext.groupId || params.config.okSourceGroupId || ''),
        topicId: String(params.runningContext.topicId || ''),
        parsedText: String(params.runningContext.parsedText || params.runningContext.text || ''),
        text: String(params.runningContext.text || ''),
        mediaUrls: Array.isArray(params.runningContext.mediaUrls) ? params.runningContext.mediaUrls : [],
        imageUrls: Array.isArray(params.runningContext.imageUrls) ? params.runningContext.imageUrls : [],
        sourceUrl: String(params.runningContext.sourceUrl || params.runningContext.postUrl || ''),
        postUrl: String(params.runningContext.postUrl || '')
      },
      message: `Пост из мониторинга группы OK.ru (${params.runningContext.topicId || 'новый'}) передан в сценарий`,
      actualCost: 0
    };
  }
  await ensureOkTables();
  const userId = normalizeUserId(params.cleanUserId);
  const rawGroupId = String(params.config.okSourceGroupId || '').replace(/\D+/g, '');
  const targetId = String(params.config.okSourceTargetId || '').trim();

  let groupId = rawGroupId;
  let ownerUserId = userId;

  if (targetId) {
    const tgt = await getOkTargetByIdInScope(userId, targetId);
    if (!tgt) {
      throw new Error('Выбранная группа OK.ru не найдена или нет доступа.');
    }
    groupId = tgt.group_id || rawGroupId;
    ownerUserId = tgt.user_id;
  }

  if (!groupId) {
    throw new Error('Укажите группу Одноклассников для обратного триггера.');
  }

  const authRes = await getValidOkAuthForOwner(ownerUserId);
  if (!authRes.ok || !authRes.auth) {
    throw new Error(authRes.error || 'Подключите профиль Одноклассников для чтения ленты группы.');
  }

  const feed = await fetchOkGroupRecentPosts({
    auth: authRes.auth,
    groupId,
    count: 10
  });
  if (!feed.ok || !feed.data) {
    throw new Error(feed.error || 'Не удалось получить посты из группы OK.ru.');
  }

  const posts = feed.data;
  if (posts.length === 0) {
    return {
      output: { platform: 'okru', skippedNoNewPost: true, groupId },
      message: 'В группе OK.ru пока нет новых записей.',
      actualCost: 0
    };
  }

  const cursorKey = `${params.scenarioId || userId}:${groupId}`;
  const cursorRes = await pgQuery<{ last_topic_id: string }>(
    `SELECT last_topic_id FROM ok_group_poll_cursors WHERE key_id = $1 LIMIT 1`,
    [cursorKey],
    { safeMode: true, retries: 1 }
  ).catch(() => ({ rows: [] as Array<{ last_topic_id: string }> }));

  const lastTopicId = String(cursorRes.rows?.[0]?.last_topic_id || '').trim();
  const chosen = params.isTestRun
    ? posts[0]
    : posts.find((p) => p.topicId !== lastTopicId) || null;

  if (!chosen) {
    return {
      output: { platform: 'okru', skippedNoNewPost: true, groupId, lastTopicId },
      message: 'Новых публикаций в группе OK.ru не появилось.',
      actualCost: 0
    };
  }

  if (!params.isTestRun) {
    await pgQuery(
      `INSERT INTO ok_group_poll_cursors (key_id, user_id, group_id, last_topic_id, last_polled_ms, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (key_id) DO UPDATE SET
         last_topic_id = EXCLUDED.last_topic_id,
         last_polled_ms = EXCLUDED.last_polled_ms,
         updated_at = EXCLUDED.updated_at`,
      [cursorKey, userId, groupId, chosen.topicId, Date.now(), new Date().toISOString()],
      { safeMode: false, retries: 1 }
    ).catch(() => null);
  }

  return {
    output: {
      platform: 'okru',
      groupId,
      topicId: chosen.topicId,
      parsedText: chosen.text,
      text: chosen.text,
      mediaUrls: chosen.mediaUrls,
      imageUrls: chosen.mediaUrls.filter((u) => !/\.(mp4|mov|webm|m4v)(\?|#|$)/i.test(u)),
      sourceUrl: chosen.postUrl,
      postUrl: chosen.postUrl
    },
    message: `Загружен пост из группы OK.ru (${chosen.topicId})`,
    actualCost: 0
  };
}

let lastOkPollMs = 0;
let okPollInProgress = false;

export async function runSingleOkGroupScenarioPoll(params: {
  scenario: any;
  force?: boolean;
}): Promise<{
  checked: boolean;
  initializedBaseline?: boolean;
  enqueuedCount: number;
  lastTopicId?: string;
  skippedReason?: string;
  error?: string;
}> {
  const scen = params.scenario;
  if (!scen || !Array.isArray(scen.nodes)) {
    return { checked: false, enqueuedCount: 0, skippedReason: 'Сценарий не найден' };
  }
  if (!params.force && isScenarioPausedNow(scen)) {
    return { checked: false, enqueuedCount: 0, skippedReason: 'Сценарий на паузе' };
  }
  const okNode = scen.nodes.find((n: any) => n && n.enabled !== false && n.type === 'trigger_ok_group');
  if (!okNode) {
    return { checked: false, enqueuedCount: 0, skippedReason: 'Блок мониторинга OK.ru выключен' };
  }

  await ensureOkTables();
  const userId = normalizeUserId(String(scen.userId || ''));
  if (!userId) return { checked: false, enqueuedCount: 0, skippedReason: 'Не указан владелец сценария' };

  const cfg = okNode.config || {};
  let groupId = String(cfg.okSourceGroupId || '').replace(/\D+/g, '');
  let ownerUserId = userId;
  const targetId = String(cfg.okSourceTargetId || '').trim();
  if (targetId) {
    const tgt = await getOkTargetByIdInScope(userId, targetId);
    if (!tgt) return { checked: false, enqueuedCount: 0, error: 'Группа OK.ru недоступна' };
    groupId = tgt.group_id || groupId;
    ownerUserId = tgt.user_id;
  }
  if (!groupId) return { checked: false, enqueuedCount: 0, skippedReason: 'Не указан ID группы OK.ru' };

  const intervalMin = Math.max(5, Math.min(1440, Number(cfg.okPollIntervalMinutes || 10)));
  const cursorKey = `${scen.id}:${groupId}`;
  const cursorRes = await pgQuery<{ last_topic_id: string; last_polled_ms: number }>(
    `SELECT last_topic_id, last_polled_ms FROM ok_group_poll_cursors WHERE key_id = $1 LIMIT 1`,
    [cursorKey],
    { safeMode: true, retries: 1 }
  ).catch(() => ({ rows: [] as Array<{ last_topic_id: string; last_polled_ms: number }> }));

  const prevCursor = cursorRes.rows?.[0];
  const nowMs = Date.now();
  if (!params.force && prevCursor?.last_polled_ms && nowMs - Number(prevCursor.last_polled_ms) < intervalMin * 60_000 - 15_000) {
    return { checked: false, enqueuedCount: 0, skippedReason: 'Интервал проверки ещё не наступил' };
  }

  const authRes = await getValidOkAuthForOwner(ownerUserId);
  if (!authRes.ok || !authRes.auth) {
    return { checked: false, enqueuedCount: 0, error: authRes.error || 'Профиль OK.ru не привязан' };
  }

  const feed = await fetchOkGroupRecentPosts({ auth: authRes.auth, groupId, count: 10 });
  if (!feed.ok || !feed.data) {
    return { checked: true, enqueuedCount: 0, error: feed.error || 'Ошибка чтения группы OK.ru' };
  }
  const posts = feed.data;
  const nowIso = new Date(nowMs).toISOString();

  if (posts.length === 0) {
    await pgQuery(
      `INSERT INTO ok_group_poll_cursors (key_id, user_id, group_id, last_topic_id, last_polled_ms, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (key_id) DO UPDATE SET last_polled_ms = EXCLUDED.last_polled_ms, updated_at = EXCLUDED.updated_at`,
      [cursorKey, userId, groupId, String(prevCursor?.last_topic_id || ''), nowMs, nowIso],
      { safeMode: false, retries: 1 }
    ).catch(() => null);
    return { checked: true, enqueuedCount: 0 };
  }

  const newestId = posts[0].topicId;
  const prevTopicId = String(prevCursor?.last_topic_id || '').trim();

  // First-ever poll establishes a baseline cursor so old posts are never spammed
  if (!prevTopicId) {
    await pgQuery(
      `INSERT INTO ok_group_poll_cursors (key_id, user_id, group_id, last_topic_id, last_polled_ms, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (key_id) DO UPDATE SET
         last_topic_id = EXCLUDED.last_topic_id,
         last_polled_ms = EXCLUDED.last_polled_ms,
         updated_at = EXCLUDED.updated_at`,
      [cursorKey, userId, groupId, newestId, nowMs, nowIso],
      { safeMode: false, retries: 1 }
    ).catch(() => null);
    return { checked: true, initializedBaseline: true, enqueuedCount: 0, lastTopicId: newestId };
  }

  const prevIdx = posts.findIndex((p) => p.topicId === prevTopicId);
  const newPosts = prevIdx === -1 ? posts.slice(0, 3) : posts.slice(0, prevIdx);
  // Reverse so oldest unseen post triggers first
  const orderedNew = [...newPosts].reverse();

  let enqueuedCount = 0;
  for (let i = 0; i < orderedNew.length; i++) {
    const p = orderedNew[i];
    const enq = await enqueueScheduledJob({
      jobType: 'scenario',
      entityId: String(scen.id),
      userId,
      slotKey: `ok_grp:${groupId}:${p.topicId}`,
      runId: `ok_${scen.id}_${p.topicId}`,
      scheduledForIso: new Date(nowMs + i * 10_000).toISOString(),
      priority: 30,
      maxAttempts: 1,
      payload: {
        source: 'trigger_ok_group',
        initialContext: {
          okPreparedByPoller: true,
          platform: 'okru',
          groupId,
          topicId: p.topicId,
          parsedText: p.text,
          text: p.text,
          mediaUrls: p.mediaUrls,
          imageUrls: p.mediaUrls.filter((u) => !/\.(mp4|mov|webm|m4v)(\?|#|$)/i.test(u)),
          sourceUrl: p.postUrl,
          postUrl: p.postUrl
        }
      }
    }).catch(() => ({ inserted: false }));
    if (enq.inserted) enqueuedCount += 1;
  }

  if (enqueuedCount > 0) {
    triggerWorkersWake({ enqueuedScenarios: enqueuedCount });
  }

  await pgQuery(
    `INSERT INTO ok_group_poll_cursors (key_id, user_id, group_id, last_topic_id, last_polled_ms, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (key_id) DO UPDATE SET
       last_topic_id = EXCLUDED.last_topic_id,
       last_polled_ms = EXCLUDED.last_polled_ms,
       updated_at = EXCLUDED.updated_at`,
    [cursorKey, userId, groupId, newestId, nowMs, nowIso],
    { safeMode: false, retries: 1 }
  ).catch(() => null);

  return { checked: true, enqueuedCount, lastTopicId: newestId };
}

/**
 * Background poller for active scenarios using trigger_ok_group (checks every ~60s; per-scenario interval enforced via cursor).
 */
export async function processDueOkGroupPollers(): Promise<number> {
  const nowMs = Date.now();
  if (okPollInProgress || nowMs - lastOkPollMs < 60_000) return 0;
  okPollInProgress = true;
  lastOkPollMs = nowMs;
  let enqueuedTotal = 0;
  try {
    await ensureOkTables();
    const db = await getPgDB();
    const allScenarios = getAllSceneriesFromDb(db);
    const okScenarios = allScenarios.filter((s: any) => {
      if (!s || s.enabled === false || isScenarioPausedNow(s) || !Array.isArray(s.nodes)) return false;
      return s.nodes.some((n: any) => n && n.enabled !== false && n.type === 'trigger_ok_group');
    });
    for (const scen of okScenarios) {
      const r = await runSingleOkGroupScenarioPoll({ scenario: scen, force: false }).catch(() => ({ enqueuedCount: 0 }));
      enqueuedTotal += r.enqueuedCount || 0;
    }
  } catch (err: any) {
    console.warn('[OkGroupPoller] Poll error:', err?.message || err);
  } finally {
    okPollInProgress = false;
  }
  return enqueuedTotal;
}
