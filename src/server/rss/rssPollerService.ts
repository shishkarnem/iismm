import crypto from 'crypto';
import { normalizeRssTriggerConfig } from '../../shared/rssFeedPresets';
import { DB } from '../db';
import { getPricingConfigFromDb } from '../pricing/pricingService';
import { pgQuery, getPgDB } from '../db/postgres';
import { getAllSceneriesFromDb } from '../db/sceneriesTable';
import { ensureParserSchema } from '../parser/parserSchema';
import { enqueueScheduledJob } from '../scheduler/jobQueueRepo';
import { triggerWorkersWake } from '../scheduler/queueWorkers';
import { fetchAndMergeRssFeeds, ParsedRssItem } from './rssFeedParser';
import { resolveChannelTopicContextForRss, RssHunterMeta, selectBestRssArticleWithAi } from './rssAiSelector';
import {
  filterUnseenRssItems,
  getRssFeedStateForScenario,
  markRssItemsSeen,
  upsertRssFeedStateBothHosts
} from './rssStateRepo';
import {
  applyItemFilters,
  buildRssItemPayload,
  collectRecentRssChannelHistoryTitles,
  formatMskCompact,
  maybeConvertRssPayloadFormatIfStandalone
} from './rssTriggerService';
import { isScenarioPausedNow } from '../../shared/scenarios/pauseScheduleHelpers';
import { processAutoResumePausedScenarios } from '../scenarios/schedule/scenarioPauseService';
import { escapeTgHtml, resolveUserTelegramId } from '../billing/balanceTelegramNotify';
import { sendPrivateTelegramNotification } from '../telegram';
import { buildActionDedupHash, buildTelegramCabinetButtons } from '../notifications/hourlyDedupGuard';

async function notifyRssPollIssueInTelegram(params: {
  scenario: any;
  userId: string;
  kind: 'feed_error' | 'empty' | 'ai_error';
  reason: string;
}) {
  try {
    const db = await getPgDB();
    const tgId = resolveUserTelegramId(db, params.userId);
    if (!tgId) return;
    const titlePrefix =
      params.kind === 'feed_error'
        ? 'Ошибка загрузки Rss в сценарии'
        : params.kind === 'ai_error'
        ? 'Ошибка нейро-отбора Rss в сценарии'
        : 'В Rss не найдено новых записей для сценария';
    const dedupKey = `rss_poll_${params.kind}_tg:${params.scenario.id}:${buildActionDedupHash([
      params.kind,
      params.reason.slice(0, 120)
    ])}`;
    await sendPrivateTelegramNotification(
      Number(tgId),
      `<b>${titlePrefix} «${escapeTgHtml(String(params.scenario.name || 'Сценарий'))}»</b>\n\n` +
        `Подробности: ${escapeTgHtml(params.reason)}\n` +
        `Списано: 0 Иирок.`,
      buildTelegramCabinetButtons({ includeScenarios: true }),
      {
        userId: params.userId,
        category: 'publish',
        type: 'publish',
        title: `${titlePrefix} «${String(params.scenario.name || 'Сценарий')}»`,
        link: '/scenarios',
        dedupKey
      }
    ).catch(() => null);
  } catch {}
}

let lastRssPollMs = 0;
let rssPollInProgress = false;

export async function runSingleRssScenarioPoll(params: {
  scenario: any;
  dryRun?: boolean;
  force?: boolean;
}): Promise<{
  checked: boolean;
  skippedReason?: string;
  totalFetched: number;
  freshCount: number;
  unseenCount: number;
  seenCount: number;
  newerByDateCount: number;
  newestPubDateIso: string;
  newestTitle: string;
  lastDecision: string;
  enqueuedCount: number;
  feedErrors: Array<{ url: string; error: string }>;
}> {
  const { scenario: scen, dryRun = false, force = false } = params;
  if (!dryRun && isScenarioPausedNow(scen)) {
    return {
      checked: false,
      skippedReason: 'Сценарий поставлен на паузу',
      totalFetched: 0,
      freshCount: 0,
      unseenCount: 0,
      seenCount: 0,
      newerByDateCount: 0,
      newestPubDateIso: '',
      newestTitle: '',
      lastDecision: 'Сценарий на паузе',
      enqueuedCount: 0,
      feedErrors: []
    };
  }
  const nowMs = Date.now();
  const rssNode = (scen.nodes || []).find(
    (n: any) => n && n.enabled !== false && n.type === 'trigger_rss_feed'
  );
  if (!rssNode) {
    return {
      checked: false,
      skippedReason: 'Блок Rss не активен в сценарии',
      totalFetched: 0,
      freshCount: 0,
      unseenCount: 0,
      seenCount: 0,
      newerByDateCount: 0,
      newestPubDateIso: '',
      newestTitle: '',
      lastDecision: 'Блок Rss отключён',
      enqueuedCount: 0,
      feedErrors: []
    };
  }

  const cfg = normalizeRssTriggerConfig(rssNode.config);
  const userId = String(scen.userId || '16926299042').trim();
  const prevState = await getRssFeedStateForScenario(scen.id).catch(() => null);
  const lastChecked = Number(prevState?.last_checked_ms || 0);
  const minWaitMs = Math.max(60 * 1000, Math.max(1, cfg.checkIntervalMinutes || 5) * 60 * 1000 - 15000);

  if (!force && lastChecked > 0 && nowMs - lastChecked < minWaitMs) {
    return {
      checked: false,
      skippedReason: 'Интервал проверки ещё не наступил',
      totalFetched: prevState?.total_items_count || 0,
      freshCount: prevState?.fresh_items_count || 0,
      unseenCount: prevState?.unseen_items_count || 0,
      seenCount: prevState?.seen_items_count || 0,
      newerByDateCount: 0,
      newestPubDateIso: prevState?.last_item_pub_date_iso || '',
      newestTitle: prevState?.last_item_title || '',
      lastDecision: prevState?.last_poll_decision || '',
      enqueuedCount: 0,
      feedErrors: []
    };
  }

  const fetched = await fetchAndMergeRssFeeds(cfg.urls);
  let filtered = applyItemFilters(fetched.items, cfg);
  const prevPubMs = Number(prevState?.last_item_pub_date_ms || 0);
  let seenRes = await filterUnseenRssItems(filtered, cfg.dedupScope, scen.id, userId, prevPubMs);
  let usedWidenedPool = false;

  if (seenRes.unseen.length === 0 && fetched.items.length > 0 && (cfg.aiAllowOffTopic || filtered.length === 0)) {
    const widenedCfg = {
      ...cfg,
      maxAgeHours: Math.max(168, Number(cfg.maxAgeHours || 0)),
      includeKeywords: cfg.aiAllowOffTopic ? '' : cfg.includeKeywords
    };
    const widenedFiltered = applyItemFilters(fetched.items, widenedCfg);
    const widenedSeen = await filterUnseenRssItems(widenedFiltered, cfg.dedupScope, scen.id, userId, 0);
    if (widenedSeen.unseen.length > 0) {
      filtered = widenedFiltered;
      seenRes = widenedSeen;
      usedWidenedPool = true;
    } else if (cfg.aiAllowOffTopic) {
      const allTimeCfg = {
        ...cfg,
        maxAgeHours: 0,
        includeKeywords: ''
      };
      const allTimeFiltered = applyItemFilters(fetched.items, allTimeCfg);
      const allTimeSeen = await filterUnseenRssItems(allTimeFiltered, cfg.dedupScope, scen.id, userId, 0);
      if (allTimeSeen.unseen.length > 0) {
        filtered = allTimeFiltered;
        seenRes = allTimeSeen;
        usedWidenedPool = true;
      }
    }
  }

  const unseen = seenRes.unseen;
  const newerByDateCount =
    prevPubMs > 0
      ? filtered.filter((it) => it.hasPubDate && it.pubDateMs > prevPubMs).length
      : filtered.length;

  const topItem = filtered[0] || fetched.items[0];
  const newestPubIso = topItem?.pubDateIso || '';
  const newestDateLabel = newestPubIso ? formatMskCompact(newestPubIso) : 'без даты';
  const prevDateLabel = prevPubMs > 0 ? formatMskCompact(prevPubMs) : 'первая проверка';

  if (fetched.feedErrors.length > 0 && fetched.items.length === 0) {
    const errMsg = fetched.feedErrors[0]?.error || 'Ошибка загрузки Rss';
    const decision = `Ошибка загрузки ленты: ${errMsg}`;
    await upsertRssFeedStateBothHosts({
      scenarioId: scen.id,
      feedUrl: cfg.urls[0] || '',
      lastItemGuid: prevState?.last_item_guid || '',
      lastItemPubDateMs: prevPubMs,
      lastItemPubDateIso: prevState?.last_item_pub_date_iso || '',
      lastItemTitle: prevState?.last_item_title || '',
      totalItemsCount: 0,
      freshItemsCount: 0,
      unseenItemsCount: 0,
      seenItemsCount: seenRes.seenCount,
      lastPollDecision: decision,
      nowMs,
      lastError: errMsg
    });
    if (!dryRun) {
      void notifyRssPollIssueInTelegram({
        scenario: scen,
        userId,
        kind: 'feed_error',
        reason: errMsg
      });
    }
    return {
      checked: true,
      totalFetched: 0,
      freshCount: 0,
      unseenCount: 0,
      seenCount: seenRes.seenCount,
      newerByDateCount: 0,
      newestPubDateIso: prevState?.last_item_pub_date_iso || '',
      newestTitle: prevState?.last_item_title || '',
      lastDecision: decision,
      enqueuedCount: 0,
      feedErrors: fetched.feedErrors
    };
  }

  if (unseen.length === 0) {
    const decision =
      filtered.length === 0 && fetched.items.length > 0
        ? `Получено ${fetched.items.length} зап., но свежих за ${cfg.maxAgeHours} ч. по фильтрам нет (последняя от ${newestDateLabel}).`
        : `Проверено ${fetched.items.length} зап. (свежих ${filtered.length}, уже в истории ${seenRes.seenCount}). Новых статей новее ${newestDateLabel} нет.`;
    await upsertRssFeedStateBothHosts({
      scenarioId: scen.id,
      feedUrl: cfg.urls[0] || '',
      lastItemGuid: topItem?.guid || '',
      lastItemPubDateMs: topItem?.pubDateMs || 0,
      lastItemPubDateIso: newestPubIso,
      lastItemTitle: topItem?.title || '',
      totalItemsCount: fetched.items.length,
      freshItemsCount: filtered.length,
      unseenItemsCount: 0,
      seenItemsCount: seenRes.seenCount,
      lastPollDecision: decision,
      nowMs,
      lastError: fetched.feedErrors[0]?.error || ''
    });
    if (!dryRun) {
      void notifyRssPollIssueInTelegram({
        scenario: scen,
        userId,
        kind: 'empty',
        reason: `${decision} Если нужно брать записи не по теме или старее фильтра — включите «Брать любые записи» в настройках Rss или сбросьте историю.`
      });
    }
    return {
      checked: true,
      totalFetched: fetched.items.length,
      freshCount: filtered.length,
      unseenCount: 0,
      seenCount: seenRes.seenCount,
      newerByDateCount,
      newestPubDateIso: newestPubIso,
      newestTitle: topItem?.title || '',
      lastDecision: decision,
      enqueuedCount: 0,
      feedErrors: fetched.feedErrors
    };
  }

  if (dryRun) {
    const decision = `Найдено ${unseen.length} новых необработанных статей (свежих ${filtered.length}, уже обработано ${seenRes.seenCount}, ориентир даты: ${prevDateLabel}).`;
    await upsertRssFeedStateBothHosts({
      scenarioId: scen.id,
      feedUrl: cfg.urls[0] || '',
      lastItemGuid: topItem?.guid || '',
      lastItemPubDateMs: topItem?.pubDateMs || 0,
      lastItemPubDateIso: newestPubIso,
      lastItemTitle: topItem?.title || '',
      totalItemsCount: fetched.items.length,
      freshItemsCount: filtered.length,
      unseenItemsCount: unseen.length,
      seenItemsCount: seenRes.seenCount,
      lastPollDecision: decision,
      nowMs,
      lastError: fetched.feedErrors[0]?.error || ''
    });
    return {
      checked: true,
      totalFetched: fetched.items.length,
      freshCount: filtered.length,
      unseenCount: unseen.length,
      seenCount: seenRes.seenCount,
      newerByDateCount,
      newestPubDateIso: newestPubIso,
      newestTitle: topItem?.title || '',
      lastDecision: decision,
      enqueuedCount: 0,
      feedErrors: fetched.feedErrors
    };
  }

  let batch: ParsedRssItem[] = [];
  let aiSelectCost = 0;
  let selectionReason: string | undefined;
  let aiCandidatesCount: number | undefined;
  let hunterMeta: RssHunterMeta | undefined;

  if (cfg.aiSelectBest) {
    try {
      const channelTopicContext = resolveChannelTopicContextForRss({
        userId,
        targetChannels: scen.targetChannels,
        scenarioMeta: scen,
        runningCategory: scen.topicCategory || scen.category,
        cfg
      });
      const historyTitles = collectRecentRssChannelHistoryTitles({
        userId,
        targetChannels: scen.targetChannels,
        daysWindow: cfg.maxAgeDays
      });
      const picked = await selectBestRssArticleWithAi({
        candidates: unseen,
        channelTopicContext,
        limit: cfg.aiSelectCandidatesLimit || 12,
        userId,
        totalFreshCount: filtered.length,
        alreadySeenCount: seenRes.seenCount,
        historyTitles,
        daysWindow: usedWidenedPool ? 7 : cfg.maxAgeDays,
        allowOffTopic: Boolean(cfg.aiAllowOffTopic),
        selectMode: cfg.aiSelectMode
      });
      batch = [picked.chosenItem];
      hunterMeta = picked.hunterMeta;
      selectionReason = usedWidenedPool
        ? `${picked.selectionReason} (взят расширенный архив за 7 дн.)`
        : picked.selectionReason;
      aiCandidatesCount = picked.candidatesCount;
      aiSelectCost = picked.aiCalled
        ? Number(getPricingConfigFromDb().scenarioAi.rssAiSelectBest ?? 2)
        : 0;
    } catch (aiErr: any) {
      const errTxt = aiErr?.message || String(aiErr);
      console.warn(`[RssPoller] AI selection skipped for ${scen.id}:`, errTxt);
      await upsertRssFeedStateBothHosts({
        scenarioId: scen.id,
        feedUrl: cfg.urls[0] || '',
        lastItemGuid: prevState?.last_item_guid || '',
        lastItemPubDateMs: prevPubMs,
        lastItemPubDateIso: prevState?.last_item_pub_date_iso || '',
        lastItemTitle: prevState?.last_item_title || '',
        totalItemsCount: fetched.items.length,
        freshItemsCount: filtered.length,
        unseenItemsCount: unseen.length,
        seenItemsCount: seenRes.seenCount,
        lastPollDecision: `Ошибка нейро-отбора: ${errTxt}`,
        nowMs,
        lastError: errTxt
      });
      void notifyRssPollIssueInTelegram({
        scenario: scen,
        userId,
        kind: 'ai_error',
        reason: errTxt
      });
      return {
        checked: true,
        totalFetched: fetched.items.length,
        freshCount: filtered.length,
        unseenCount: unseen.length,
        seenCount: seenRes.seenCount,
        newerByDateCount,
        newestPubDateIso: newestPubIso,
        newestTitle: topItem?.title || '',
        lastDecision: `Ошибка нейро-отбора: ${errTxt}`,
        enqueuedCount: 0,
        feedErrors: [{ url: cfg.urls[0] || '', error: errTxt }]
      };
    }
  } else {
    batch = unseen.slice(0, cfg.itemsCount);
  }

  const groups: ParsedRssItem[][] =
    cfg.aiSelectBest || cfg.digestCombine || batch.length === 1 ? [batch] : batch.map((it) => [it]);

  let enqueuedCount = 0;
  for (let idx = 0; idx < groups.length; idx++) {
    const grp = groups[idx];
    const rawPayload = await buildRssItemPayload({
      items: grp,
      cfg,
      userId,
      reuploadMedia: true,
      selectionReason,
      aiCandidatesCount,
      hunterMeta
    });
    const convRes = await maybeConvertRssPayloadFormatIfStandalone({
      payload: rawPayload,
      cfg,
      allNodes: scen.nodes,
      userId
    });
    const payload = convRes.payload;
    const markedKeys = await markRssItemsSeen(grp, cfg.dedupScope, scen.id, userId, 'queued');
    const stableKey =
      cfg.dedupScope !== 'none'
        ? grp.map((g) => g.guid || g.link || g.title).join('|')
        : `${grp[0]?.guid || grp[0]?.link || idx}_${nowMs}`;
    const tag = crypto
      .createHash('md5')
      .update(stableKey)
      .digest('hex')
      .slice(0, 12);

    const enq = await enqueueScheduledJob({
      jobType: 'scenario',
      entityId: scen.id,
      userId,
      slotKey: `rss:${tag}`,
      runId: `rss_${scen.id}_${tag}`,
      scheduledForIso: new Date(nowMs + idx * 15000).toISOString(),
      priority: 30,
      maxAttempts: 1,
      payload: {
        source: 'trigger_rss_feed',
        initialContext: {
          ...payload,
          rssPreparedByPoller: true,
          parsedFromRssFeed: true,
          defaultPublishToRss: true,
          targetFormatOverride: cfg.outputFormatMode,
          sourceMediaMode: cfg.sourceMediaMode,
          messageFormat: payload.detectedFormat,
          rssTriggerActualCost: (idx === 0 ? aiSelectCost : 0) + convRes.convertCost,
          ...(markedKeys.length > 0 ? { rssSeenDedupKeysToReleaseOnFail: markedKeys } : {})
        }
      }
    }).catch(() => ({ inserted: false }));

    if (enq.inserted) enqueuedCount += 1;
  }

  if (enqueuedCount > 0) {
    triggerWorkersWake({ enqueuedScenarios: enqueuedCount });
  }

  const decision =
    enqueuedCount > 0
      ? cfg.aiSelectBest
        ? `Найдено ${unseen.length} новых статей (свежих ${filtered.length}). ${aiSelectCost > 0 ? `Ии выбрал «${(batch[0]?.title || '').slice(0, 60)}»` : `Взята статья «${(batch[0]?.title || '').slice(0, 60)}»`} и запущен сценарий.`
        : `Найдено ${unseen.length} новых статей (новее ${prevDateLabel}) — поставлено в очередь: ${enqueuedCount} зап.`
      : `Новые статьи (${unseen.length} шт.) уже находятся в очереди выполнения.`;

  await upsertRssFeedStateBothHosts({
    scenarioId: scen.id,
    feedUrl: cfg.urls[0] || '',
    lastItemGuid: topItem?.guid || batch[0]?.guid || '',
    lastItemPubDateMs: topItem?.pubDateMs || batch[0]?.pubDateMs || 0,
    lastItemPubDateIso: newestPubIso || batch[0]?.pubDateIso || '',
    lastItemTitle: topItem?.title || batch[0]?.title || '',
    totalItemsCount: fetched.items.length,
    freshItemsCount: filtered.length,
    unseenItemsCount: Math.max(0, unseen.length - batch.length),
    seenItemsCount: seenRes.seenCount + batch.length,
    lastPollDecision: decision,
    ...(enqueuedCount > 0 ? { lastTriggeredMs: nowMs, lastTriggeredAt: new Date(nowMs).toISOString() } : {}),
    nowMs,
    lastError: fetched.feedErrors[0]?.error || ''
  });

  return {
    checked: true,
    totalFetched: fetched.items.length,
    freshCount: filtered.length,
    unseenCount: unseen.length,
    seenCount: seenRes.seenCount,
    newerByDateCount,
    newestPubDateIso: newestPubIso,
    newestTitle: topItem?.title || '',
    lastDecision: decision,
    enqueuedCount,
    feedErrors: fetched.feedErrors
  };
}

export async function processDueRssPollers(): Promise<number> {
  const nowMs = Date.now();
  // Lightweight loop check every 50 seconds; per-scenario interval enforced via rss_feed_state.last_checked_ms
  if (rssPollInProgress || nowMs - lastRssPollMs < 50 * 1000) {
    return 0;
  }
  rssPollInProgress = true;
  lastRssPollMs = nowMs;

  let enqueuedTotal = 0;
  try {
    await ensureParserSchema();
    const db = await getPgDB();
    await processAutoResumePausedScenarios(db).catch(() => 0);
    const allScenarios = Array.from(
      new Map(
        [...(DB.getScenarios?.() || []), ...getAllSceneriesFromDb(db)].map((s) => [s.id, s])
      ).values()
    );

    const rssScenarios = allScenarios.filter((s) => {
      if (!s || isScenarioPausedNow(s) || !Array.isArray(s.nodes)) return false;
      return s.nodes.some((n: any) => {
        if (!n || n.enabled === false || n.type !== 'trigger_rss_feed') return false;
        const cfg = normalizeRssTriggerConfig(n.config);
        return cfg.urls.length > 0 && cfg.triggerMode === 'on_update';
      });
    });

    if (rssScenarios.length === 0) return 0;

    for (const scen of rssScenarios) {
      const res = await runSingleRssScenarioPoll({ scenario: scen, dryRun: false, force: false });
      enqueuedTotal += res.enqueuedCount;
    }
  } catch (err: any) {
    console.warn('[RssPoller] Error polling external RSS feeds:', err?.message || err);
  } finally {
    rssPollInProgress = false;
  }
  return enqueuedTotal;
}

// Keep unused import check happy if pgQuery isn't directly needed here
void pgQuery;
