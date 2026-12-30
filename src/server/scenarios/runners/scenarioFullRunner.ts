import crypto from 'crypto';
import { DB } from '../../db';
import { flushPendingPgWrites, getPgDB, normalizeUserId, savePgDB } from '../../db/postgres';
import { addTransactionWithBalanceUpdate } from '../../db/transactionsTable';
import { getUserByIdFromDb } from '../../db/usersTable';
import {
  getScenarioByIdFromDb,
  upsertScenarioInDb,
  saveScenarioTestResultsInDb,
  ScenarioNodeTestRecord
} from '../../db/sceneriesTable';
import {
  formatScenarioBalanceLine,
  reserveIirkyHold,
  settleIirkyHold,
  releaseIirkyHold,
  withUserBillingLock,
  ReserveHoldResult
} from '../../billing/atomicIirkyLedger';
import type { SyncedUserBalanceSnapshot } from '../../billing/billingSyncHelper';
import { escapeTgHtml, resolveUserTelegramId } from '../../billing/balanceTelegramNotify';
import { sendPrivateTelegramNotification } from '../../telegram';
import { createNotificationInDb } from '../../db/notificationsTable';
import { buildActionDedupHash, buildTelegramCabinetButtons } from '../../notifications/hourlyDedupGuard';
import { computeSingleNodeExecutionCost } from '../scenarioGraphHelpers';
import { executeSingleScenarioNode } from '../scenarioGraphRunner';
import { startSmoothStepTicker } from '../live/liveScenarioRoutes';
import {
  isScenarioAbortedError,
  ScenarioAbortedError,
  throwIfAborted
} from '../../protalk/protalkBotTransport';

/**
 * Полный графовый запуск сценария (учитывает ветвление logic_filter Да/Нет, части Rich 1..10,
 * динамическую публикацию, потоковый прогресс onEvent и честный статус доставки).
 */
export async function runFullScenarioGraphExecution(
  scenarioId: string,
  userId?: string,
  telegramId?: number,
  onEvent?: (evt: Record<string, any>) => void,
  cronMeta?: {
    scheduledSlotKey?: string;
    nextRunIsoAfter?: string | null;
    runId?: string;
    jobId?: string;
    initialContext?: Record<string, any>;
  },
  signal?: AbortSignal
) {
  throwIfAborted(signal);
  const sqlDb = await getPgDB();
  const dbScen = getScenarioByIdFromDb(sqlDb, scenarioId);
  const memScen = DB.getScenarios().find((s) => s.id === scenarioId);
  const scenario = dbScen || memScen;
  if (!scenario) {
    throw new Error('Сценарий не найден в базе данных');
  }

  const runStartedAt = new Date();
  const rawUserInput = userId || scenario.userId || '16926299042';
  const cleanUserId = normalizeUserId(String(rawUserInput));
  const effectiveRunId =
    String(cronMeta?.runId || '').trim() ||
    `manual_${scenarioId}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const settings = DB.getSettings();
  const nodes: any[] = Array.isArray(scenario.nodes) ? scenario.nodes : [];
  const edges: any[] = Array.isArray(scenario.edges) ? scenario.edges : [];

  const user =
    DB.getUserById(cleanUserId) ||
    DB.getUsers().find((u) => u.id === cleanUserId || (telegramId && u.telegramId === Number(telegramId))) ||
    (!userId && !scenario.userId ? DB.getUsers().find((u) => u.role === 'admin') : undefined);
  const dbUser = getUserByIdFromDb(sqlDb, String(user?.id || cleanUserId));
  const targetUid = normalizeUserId(String(dbUser?.id || user?.id || cleanUserId));
  const localFallbackBalance = dbUser
    ? Math.max(
        0,
        Number(dbUser.balance_pay || 0) +
          Number(dbUser.balance_start || 0) +
          Number(dbUser.balance_ref || 0) +
          Number(dbUser.balance_tarif || 0) +
          Number(dbUser.balance_admin || 0)
      )
    : (user?.balance || 0);

  const estimatedParts = Math.max(
    1,
    Number(nodes.find((n) => n.type === 'rich_split_parts')?.config?.partsCount || 1)
  );
  const scenarioFmt: 'v2' | 'rich' = scenario.messageFormat === 'rich' ? 'rich' : 'v2';
  const estimatedMaxCost = nodes
    .filter((n) => n.enabled !== false && !n.isUnderDevelopment)
    .reduce(
      (sum, n) => sum + computeSingleNodeExecutionCost(n.type, n.config, settings, estimatedParts, scenarioFmt, nodes),
      0
    );

  // Atomic balance check & hold reservation in Cloud PostgreSQL (serializes concurrent runs for same user)
  let holdRes: ReserveHoldResult | null = null;
  if (dbUser || user || targetUid) {
    holdRes = await reserveIirkyHold({
      idempotencyKey: effectiveRunId,
      userId: targetUid,
      entityType: 'scenario',
      entityId: scenario.id,
      amount: estimatedMaxCost,
      description: `Резерв ИИрок для сценария «${scenario.name}»`
    });
  }

  const liveUserBalance =
    holdRes && !holdRes.userNotFound && holdRes.availableBalance !== undefined
      ? holdRes.availableBalance
      : localFallbackBalance;

  const isInsufficientFunds =
    (holdRes?.insufficientBalance === true) ||
    (holdRes?.userNotFound && (dbUser || user) && estimatedMaxCost > 0 && localFallbackBalance < estimatedMaxCost);

  if (isInsufficientFunds) {
    const shownBalance = holdRes?.insufficientBalance ? (holdRes.availableBalance ?? 0) : localFallbackBalance;
    const errorMsg = `Недостаточно Иирок для запуска сценария «${scenario.name}». Требуется до ${estimatedMaxCost} Иирок, ваш баланс: ${shownBalance} Иирок.`;
    DB.addScenarioLog({
      scenarioId: scenario.id,
      scenarioName: scenario.name,
      userId: targetUid,
      status: 'failed',
      details: errorMsg,
      cost: 0
    });
    upsertScenarioInDb(sqlDb, {
      ...scenario,
      lastStatus: 'failed',
      lastError: errorMsg,
      lastRunAt: runStartedAt.toISOString()
    });
    savePgDB();
    try {
      DB.updateScenario(scenario.id, {
        lastStatus: 'failed',
        lastError: errorMsg,
        lastRunAt: runStartedAt.toISOString()
      });
    } catch {}
    try {
      createNotificationInDb(sqlDb, {
        userId: targetUid,
        type: 'balance',
        category: 'balance',
        title: `Недостаточно Иирок для сценария «${scenario.name}»`,
        message: errorMsg,
        link: '/tarif',
        dedupKey: `scen_bal_bell:${scenario.id}:${targetUid}`
      });
    } catch {}
    const notifyTgId = resolveUserTelegramId(sqlDb, targetUid, telegramId || user?.telegramId);
    if (notifyTgId) {
      await sendPrivateTelegramNotification(
        notifyTgId,
        `Ошибка запуска сценария «${escapeTgHtml(scenario.name)}»\n\n${escapeTgHtml(errorMsg)}`,
        buildTelegramCabinetButtons({ includeScenarios: true, includeTarifs: true }),
        {
          userId: targetUid,
          category: 'balance',
          type: 'balance',
          title: `Недостаточно Иирок для сценария «${scenario.name}»`,
          link: '/scenarios',
          dedupKey: `scen_bal_tg:${scenario.id}:${targetUid}`
        }
      ).catch(() => null);
    }
    const err = new Error(errorMsg) as any;
    err.statusCode = 402;
    throw err;
  }

  // Mark scenario as running right after atomic hold succeeds
  try {
    upsertScenarioInDb(sqlDb, {
      ...scenario,
      lastStatus: 'running',
      lastError: null,
      lastRunAt: runStartedAt.toISOString()
    });
    DB.updateScenario(scenario.id, {
      lastStatus: 'running',
      lastError: undefined,
      lastRunAt: runStartedAt.toISOString()
    });
    savePgDB();
  } catch {}

  const activeNodes = [...nodes]
    .filter((n) => n.enabled !== false)
    .sort((a, b) => (a.y ?? 0) - (b.y ?? 0));
  const activeIds = new Set(activeNodes.map((n) => n.id));
  const validEdges = edges.filter(
    (e) => activeIds.has(e.sourceNodeId) && activeIds.has(e.targetNodeId)
  );

  const pubNodeForCtx = activeNodes.find(
    (n) => n.type === 'publish_post' || n.type === 'publish_telegram' || n.type === 'save_draft'
  );
  const trigNodeForCtx = activeNodes.find((n) => n.type === 'trigger_schedule');
  const initialChannels: string[] =
    Array.isArray(pubNodeForCtx?.config?.channels) && pubNodeForCtx.config.channels.length > 0
      ? pubNodeForCtx.config.channels
      : pubNodeForCtx?.config?.channelId
      ? [String(pubNodeForCtx.config.channelId)]
      : Array.isArray(scenario.targetChannels) && scenario.targetChannels.length > 0
      ? scenario.targetChannels
      : [];
  const initialTimezone = String(
    pubNodeForCtx?.config?.timezone || trigNodeForCtx?.config?.timezone || 'Europe/Moscow'
  ).trim() || 'Europe/Moscow';

  const topicNodeForCtx = activeNodes.find(
    (n) =>
      (n.type === 'ai_generate_topic' || n.type === 'ai_generate_topic_fast') &&
      String(n.config?.topicCategory || '').trim()
  );
  const runningContext: Record<string, any> = {
    category:
      String(topicNodeForCtx?.config?.topicCategory || '').trim() ||
      scenario.topicCategory ||
      scenario.category ||
      'Технологии и нейросети',
    messageFormat: scenario.messageFormat || 'v2',
    telegramId: telegramId || user?.telegramId,
    targetChannels: initialChannels,
    timezone: initialTimezone,
    runStartedAt,
    ...(cronMeta?.initialContext || {})
  };
  const nodeOutputsMap: Record<string, Record<string, any>> = {};
  const patchResults: Record<string, ScenarioNodeTestRecord> = {};
  const logDetails: string[] = [];
  let totalChargedCost = 0;
  let deliveryError: string | null = null;

  const isAutoRun = Boolean(cronMeta?.scheduledSlotKey || cronMeta?.initialContext?.rssPreparedByPoller || cronMeta?.initialContext?.okPreparedByPoller);
  const existingTestResults: Record<string, ScenarioNodeTestRecord> =
    scenario.testResults && typeof scenario.testResults === 'object' ? scenario.testResults : {};
  const resumeCutoffMs = Date.now() - 24 * 60 * 60 * 1000;
  const isFreshRec = (rec?: ScenarioNodeTestRecord) => {
    if (!rec?.testedAt) return false;
    const ts = Date.parse(rec.testedAt);
    return Number.isFinite(ts) && ts >= resumeCutoffMs;
  };
  const canResumeInterruptedRun =
    scenario.lastStatus === 'failed' &&
    Boolean(scenario.lastRunAt && Date.parse(scenario.lastRunAt) >= resumeCutoffMs) &&
    !isAutoRun;
  const lastRunMs = scenario.lastRunAt ? Date.parse(scenario.lastRunAt) : 0;
  const neverSkipTypes = new Set(['publish_post', 'publish_telegram', 'action_publish_vk', 'action_publish_ok', 'action_publish_dzen', 'action_publish_telegraph', 'action_publish_livejournal', 'action_publish_bastyon', 'action_publish_boosty', 'save_draft', 'notify_author']);
  let resumeBroken = false;

  const hydrateContextFromSavedOutput = (saved: Record<string, any>, nodeType: string) => {
    if (!saved || typeof saved !== 'object') return;
    if (saved.topic) runningContext.topic = saved.topic;
    if (saved.title) runningContext.title = saved.title;
    if (saved.category) runningContext.category = saved.category;
    if (saved.text) runningContext.text = saved.text;
    if (saved.parsedText) {
      runningContext.parsedText = saved.parsedText;
      if (!runningContext.text) runningContext.text = saved.parsedText;
    }
    if (saved.sourceUrl) runningContext.sourceUrl = saved.sourceUrl;
    if (saved.postUrl) runningContext.postUrl = saved.postUrl;
    if (nodeType === 'trigger_rss_feed') runningContext.parsedFromRssFeed = true;
    if (saved.detectedFormat) runningContext.detectedFormat = saved.detectedFormat;
    if (saved.imagePrompt || saved.prompt) {
      runningContext.imagePrompt = saved.imagePrompt || saved.prompt;
    }
    if (saved.imageUrl) runningContext.imageUrl = saved.imageUrl;
    if (Array.isArray(saved.imageUrls) && saved.imageUrls.length > 0) {
      runningContext.imageUrls = saved.imageUrls;
    } else if (Array.isArray(saved.attachmentUrls) && saved.attachmentUrls.length > 0) {
      runningContext.imageUrls = saved.attachmentUrls;
      runningContext.attachmentUrls = saved.attachmentUrls;
    }
    if (Array.isArray(saved.generatedImageUrls) && saved.generatedImageUrls.length > 0) {
      runningContext.generatedImageUrls = saved.generatedImageUrls;
    }
    if (Array.isArray(saved.mediaItems) && saved.mediaItems.length > 0) {
      runningContext.mediaItems = saved.mediaItems;
    }
    if (Array.isArray(saved.parts) && saved.parts.length > 0) {
      runningContext.parts = saved.parts;
    }
    if (saved.mediaType) runningContext.mediaType = saved.mediaType;
    if (saved.attachmentType) runningContext.attachmentType = saved.attachmentType;
    if (saved.signature) runningContext.signature = saved.signature;
    if (saved.inlineButtons) runningContext.inlineButtons = saved.inlineButtons;
    if (saved.outputFormatMode) runningContext.targetFormatOverride = saved.outputFormatMode;
    if (saved.targetFormatOverride) runningContext.targetFormatOverride = saved.targetFormatOverride;
    if (saved.messageFormat) runningContext.messageFormat = saved.messageFormat;
    if (saved.richAssembled) runningContext.richAssembled = true;
  };

  const totalSteps = Math.max(1, activeNodes.length);
  let completedOrSkippedCount = 0;
  let highestPct = 2;
  const monotonicPct = (candidate: number) => {
    highestPct = Math.max(highestPct, Math.min(99, Math.round(candidate)));
    return highestPct;
  };

  onEvent?.({
    type: 'init',
    mode: 'full',
    totalSteps,
    percent: highestPct,
    steps: activeNodes.map((n) => ({
      nodeId: n.id,
      nodeTitle: n.title || 'Шаг сценария',
      nodeType: n.type,
      status: 'pending',
      stepPercent: 0
    }))
  });

  const runAndRecordNode = async (node: any, stepIdx: number, edgesForStep: any[]) => {
    throwIfAborted(signal);
    const stepTitle = node.title || 'Шаг сценария';

    const savedRec = existingTestResults[node.id];
    const savedTs = savedRec?.testedAt ? Date.parse(savedRec.testedAt) : 0;
    const isFromSameFailedRun =
      canResumeInterruptedRun &&
      !resumeBroken &&
      savedRec &&
      (savedRec.mode === 'full' || savedRec.mode === 'chain') &&
      savedRec.output &&
      !savedRec.output.partial &&
      !savedRec.output.skippedNoNewItems &&
      isFreshRec(savedRec) &&
      (lastRunMs <= 0 || Math.abs(lastRunMs - savedTs) <= 6 * 60 * 60 * 1000) &&
      !neverSkipTypes.has(node.type);

    if (isFromSameFailedRun) {
      hydrateContextFromSavedOutput(savedRec.output, node.type);
      nodeOutputsMap[node.id] = savedRec.output;
      patchResults[node.id] = savedRec;
      const resumeMsg = `Продолжено с сохранённого шага «${stepTitle}» (повторная оплата не нужна: 0 Иирок)`;
      logDetails.push(resumeMsg);
      completedOrSkippedCount += 1;
      onEvent?.({
        type: 'step_done',
        stepIndex: stepIdx,
        totalSteps,
        nodeId: node.id,
        nodeTitle: stepTitle,
        stepPercent: 100,
        percent: monotonicPct((completedOrSkippedCount / totalSteps) * 100),
        cost: 0,
        message: resumeMsg,
        record: savedRec
      });
      return {
        output: savedRec.output,
        message: resumeMsg,
        actualCost: 0,
        branchTaken: 'yes' as const
      };
    }
    resumeBroken = true;

    const resumeImageUrls =
      savedRec?.output?.partial === true &&
      isFreshRec(savedRec) &&
      Array.isArray(savedRec.output.generatedImageUrls) &&
      savedRec.output.generatedImageUrls.length > 0 &&
      savedRec.output.generatedImageUrls.length < Number(node.config?.imageCount || 1)
        ? savedRec.output.generatedImageUrls
        : undefined;

    onEvent?.({
      type: 'step_start',
      stepIndex: stepIdx,
      totalSteps,
      nodeId: node.id,
      nodeTitle: stepTitle,
      nodeType: node.type,
      stepPercent: 8,
      percent: monotonicPct(((completedOrSkippedCount + 0.08) / totalSteps) * 100),
      detail: resumeImageUrls
        ? `Продолжаем шаг «${stepTitle}» с готовыми кадрами (${resumeImageUrls.length} шт.)...`
        : `Выполняется шаг ${stepIdx + 1} из ${totalSteps}: «${stepTitle}»...`
    });

    let currentStepPct = 8;
    const emitSubProgress = (frac: number, detail: string) => {
      if (signal?.aborted) return;
      const clampedFrac = Math.min(0.96, Math.max(0.1, frac));
      currentStepPct = Math.max(currentStepPct, Math.round(clampedFrac * 100));
      onEvent?.({
        type: 'step_progress',
        stepIndex: stepIdx,
        totalSteps,
        nodeId: node.id,
        nodeTitle: stepTitle,
        stepPercent: currentStepPct,
        percent: monotonicPct(((completedOrSkippedCount + clampedFrac) / totalSteps) * 100),
        detail
      });
    };

    const handleCardGenerated = async (generatedUrls: string[], cardIndex: number, totalCards: number) => {
      const partialRec: ScenarioNodeTestRecord = {
        nodeId: node.id,
        nodeTitle: stepTitle,
        nodeType: node.type,
        output: {
          partial: true,
          cardIndex,
          totalCards,
          imageUrl: generatedUrls[0] || '',
          imageUrls: generatedUrls,
          generatedImageUrls: generatedUrls
        },
        cost: 0,
        mode: 'full',
        testedAt: new Date().toISOString()
      };
      patchResults[node.id] = partialRec;
      try {
        const partialMerged = saveScenarioTestResultsInDb(
          sqlDb,
          scenario.id,
          { [node.id]: partialRec },
          scenario
        );
        savePgDB();
        await flushPendingPgWrites();
        DB.updateScenario(scenario.id, { testResults: partialMerged });
      } catch {}
    };

    const stopTicker = startSmoothStepTicker(emitSubProgress, stepTitle, node.type);
    let stepRes;
    try {
      stepRes = await executeSingleScenarioNode({
        node,
        runningContext,
        nodeOutputsMap,
        edges: edgesForStep,
        allNodes: activeNodes,
        cleanUserId,
        settings,
        isTestRun: false,
        runStartedAt,
        scenarioMeta: scenario,
        onSubProgress: emitSubProgress,
        onCardGenerated: handleCardGenerated,
        resumeGeneratedUrls: resumeImageUrls,
        signal
      });
    } finally {
      stopTicker();
    }
    throwIfAborted(signal);

    nodeOutputsMap[node.id] = stepRes.output;
    totalChargedCost += stepRes.actualCost;
    logDetails.push(`${stepTitle}: ${stepRes.message}`);
    if (stepRes.output?.published === false && stepRes.output?.publishError) {
      deliveryError = String(stepRes.output.publishError);
    }

    patchResults[node.id] = {
      nodeId: node.id,
      nodeTitle: stepTitle,
      nodeType: node.type,
      output: stepRes.output,
      cost: stepRes.actualCost,
      mode: 'full',
      testedAt: runStartedAt.toISOString()
    };

    // Persist this step immediately to PostgreSQL so live result view works in real time during execution
    try {
      const partialMerged = saveScenarioTestResultsInDb(
        sqlDb,
        scenario.id,
        { [node.id]: patchResults[node.id] },
        scenario
      );
      savePgDB();
      DB.updateScenario(scenario.id, { testResults: partialMerged });
    } catch {}

    completedOrSkippedCount += 1;
    onEvent?.({
      type: 'step_done',
      stepIndex: stepIdx,
      totalSteps,
      nodeId: node.id,
      nodeTitle: stepTitle,
      stepPercent: 100,
      percent: monotonicPct((completedOrSkippedCount / totalSteps) * 100),
      cost: stepRes.actualCost,
      message: stepRes.message,
      record: patchResults[node.id]
    });

    return stepRes;
  };

  let triggerSkippedReason = '';

  try {
    if (validEdges.length === 0) {
      for (let idx = 0; idx < activeNodes.length; idx++) {
        throwIfAborted(signal);
        const node = activeNodes[idx];
        const stepRes = await runAndRecordNode(node, idx, []);
        if (
          (node.type === 'logic_filter' ||
            node.type === 'trigger_telegram_webhook' ||
            node.type === 'trigger_rss_feed') &&
          stepRes.branchTaken === 'no'
        ) {
          const skipMsg =
            node.type === 'trigger_telegram_webhook'
              ? `Цепочка остановлена фильтром парсера (${stepRes.output?.filterReason || 'не прошёл условия'}).`
              : node.type === 'trigger_rss_feed'
              ? stepRes.output?.filterReason
                ? `RSS-лента пропущена: ${stepRes.output.filterReason} — запуск пропущен без списания ИИрок.`
                : `Новых записей в RSS-ленте пока нет — запуск пропущен без списания ИИрок.`
              : 'Цепочка остановлена блоком условия (ветка «Нет»).';
          if (node.type !== 'logic_filter') {
            triggerSkippedReason = skipMsg;
          }
          logDetails.push(skipMsg);
          const skippedIds = activeNodes.slice(idx + 1).map((sn) => sn.id);
          if (skippedIds.length > 0) {
            onEvent?.({ type: 'step_skipped', skippedIds, detail: skipMsg });
          }
          break;
        }
      }
    } else {
      const incomingByNode = new Map<string, any[]>();
      const outgoingByNode = new Map<string, any[]>();
      activeNodes.forEach((n) => {
        incomingByNode.set(n.id, []);
        outgoingByNode.set(n.id, []);
      });
      validEdges.forEach((e) => {
        incomingByNode.get(e.targetNodeId)?.push(e);
        outgoingByNode.get(e.sourceNodeId)?.push(e);
      });

      const edgeStatus = new Map<string, 'pending' | 'active' | 'skipped'>();
      validEdges.forEach((e) => edgeStatus.set(e.id, 'pending'));
      const processedNodes = new Set<string>();

      const propagateSkippedFrom = (skippedEdgeId: string) => {
        const newlySkipped: string[] = [];
        const queue = [skippedEdgeId];
        while (queue.length > 0) {
          const eid = queue.shift()!;
          const edgeObj = validEdges.find((x) => x.id === eid);
          if (!edgeObj) continue;
          const targetId = edgeObj.targetNodeId;
          const inc = incomingByNode.get(targetId) || [];
          if (
            !processedNodes.has(targetId) &&
            inc.length > 0 &&
            inc.every((ie) => edgeStatus.get(ie.id) === 'skipped')
          ) {
            processedNodes.add(targetId);
            newlySkipped.push(targetId);
            completedOrSkippedCount += 1;
            (outgoingByNode.get(targetId) || []).forEach((oe) => {
              if (edgeStatus.get(oe.id) === 'pending') {
                edgeStatus.set(oe.id, 'skipped');
                queue.push(oe.id);
              }
            });
          }
        }
        if (newlySkipped.length > 0) {
          onEvent?.({
            type: 'step_skipped',
            skippedIds: newlySkipped,
            detail: 'Пропущено по неактивной ветке условия'
          });
        }
      };

      let stepCounter = 0;
      let progress = true;
      while (progress) {
        throwIfAborted(signal);
        progress = false;
        const readyNodes = activeNodes.filter((n) => {
          if (processedNodes.has(n.id)) return false;
          const inc = incomingByNode.get(n.id) || [];
          if (inc.length === 0) return true;
          const allResolved = inc.every((ie) => edgeStatus.get(ie.id) !== 'pending');
          const atLeastOneActive = inc.some((ie) => edgeStatus.get(ie.id) === 'active');
          return allResolved && atLeastOneActive;
        });

        if (readyNodes.length === 0) break;
        const currentNode = readyNodes[0];
        processedNodes.add(currentNode.id);
        progress = true;

        const stepRes = await runAndRecordNode(currentNode, stepCounter, validEdges);
        stepCounter += 1;

        const outEdges = outgoingByNode.get(currentNode.id) || [];
        if (currentNode.type === 'logic_filter') {
          const chosenBranch = stepRes.branchTaken || 'yes';
          outEdges.forEach((oe) => {
            const edgeBranch = oe.branch === 'no' || oe.sourceHandle === 'no' ? 'no' : 'yes';
            if (edgeBranch === chosenBranch) {
              edgeStatus.set(oe.id, 'active');
            } else {
              edgeStatus.set(oe.id, 'skipped');
              propagateSkippedFrom(oe.id);
            }
          });
        } else if (
          (currentNode.type === 'trigger_telegram_webhook' ||
            currentNode.type === 'trigger_rss_feed') &&
          stepRes.branchTaken === 'no'
        ) {
          const skipMsg =
            currentNode.type === 'trigger_rss_feed'
              ? stepRes.output?.filterReason
                ? `RSS-лента пропущена: ${stepRes.output.filterReason} — запуск пропущен без списания ИИрок.`
                : `Новых записей в RSS-ленте пока нет — запуск пропущен без списания ИИрок.`
              : `Цепочка остановлена фильтром парсера (${stepRes.output?.filterReason || 'не прошёл условия'}).`;
          triggerSkippedReason = skipMsg;
          logDetails.push(skipMsg);
          const hasExplicitNoEdge = outEdges.some((oe) => oe.branch === 'no' || oe.sourceHandle === 'no');
          outEdges.forEach((oe) => {
            const isNoBranch = oe.branch === 'no' || oe.sourceHandle === 'no';
            if (hasExplicitNoEdge && isNoBranch) {
              edgeStatus.set(oe.id, 'active');
            } else {
              edgeStatus.set(oe.id, 'skipped');
              propagateSkippedFrom(oe.id);
            }
          });
        } else {
          outEdges.forEach((oe) => edgeStatus.set(oe.id, 'active'));
        }
      }
    }
  } catch (chainErr: any) {
    // Release any pre-reserved Iirky hold so failed or aborted runs never lose funds
    let releasedErrSnapshot: SyncedUserBalanceSnapshot | undefined;
    if (holdRes?.holdId && !String(holdRes.holdId).startsWith('hold_zero_')) {
      releasedErrSnapshot = await withUserBillingLock(targetUid, () =>
        releaseIirkyHold(holdRes!.holdId, targetUid).catch((relErr) => {
          console.warn(`[ScenarioRunner] Failed releasing hold ${holdRes?.holdId}:`, relErr);
          return undefined;
        })
      );
    }
    if (
      Array.isArray(runningContext.rssSeenDedupKeysToReleaseOnFail) &&
      runningContext.rssSeenDedupKeysToReleaseOnFail.length > 0
    ) {
      await import('../../rss/rssStateRepo')
        .then((m) => m.releaseRssSeenKeys(runningContext.rssSeenDedupKeysToReleaseOnFail))
        .catch(() => null);
    }

    const aborted = isScenarioAbortedError(chainErr) || Boolean(signal?.aborted);
    const reasonMsg = aborted
      ? chainErr?.message || 'Запуск сценария остановлен пользователем. Иирки не списаны.'
      : chainErr?.message || 'Ошибка выполнения шага сценария. Иирки не списаны.';

    DB.addScenarioLog({
      scenarioId: scenario.id,
      scenarioName: scenario.name,
      userId: targetUid,
      status: 'failed',
      details: `${logDetails.join('\n')}\nПрервано: ${reasonMsg}`.trim(),
      cost: 0
    });
    upsertScenarioInDb(sqlDb, {
      ...scenario,
      lastStatus: 'failed',
      lastError: reasonMsg,
      lastRunAt: new Date().toISOString()
    });
    savePgDB();
    try {
      DB.updateScenario(scenario.id, {
        lastStatus: 'failed',
        lastError: reasonMsg,
        lastRunAt: new Date().toISOString()
      });
    } catch {}

    if (aborted) {
      const stopErr = isScenarioAbortedError(chainErr)
        ? chainErr
        : new ScenarioAbortedError(reasonMsg);
      const stopTgId = resolveUserTelegramId(sqlDb, targetUid, telegramId || user?.telegramId);
      if (stopTgId) {
        const savedStepsCount = Object.keys(patchResults).length;
        await sendPrivateTelegramNotification(
          Number(stopTgId),
          `<b>Сценарий «${escapeTgHtml(scenario.name)}» остановлен</b>\n\n` +
            `Причина: ${escapeTgHtml(stopErr.message)}\n` +
            (savedStepsCount > 0 ? `Сохранено шагов для продолжения: ${savedStepsCount}.\n` : '') +
            `Списано: 0 Иирок (резерв возвращён на баланс).` +
            (releasedErrSnapshot ? `\n${escapeTgHtml(formatScenarioBalanceLine(releasedErrSnapshot))}` : ''),
          buildTelegramCabinetButtons({ includeScenarios: true }),
          {
            userId: targetUid,
            category: 'publish',
            type: 'publish',
            title: `Сценарий «${scenario.name}» остановлен`,
            link: '/scenarios',
            dedupKey: `scen_stop_tg:${scenario.id}:${buildActionDedupHash([stopErr.message, savedStepsCount])}`
          }
        ).catch(() => null);
      }
      onEvent?.({
        type: 'stopped',
        message: stopErr.message,
        cost: 0,
        noCharge: true
      });
      throw stopErr;
    }

    const errHash = buildActionDedupHash([scenario.id, reasonMsg]);
    try {
      createNotificationInDb(sqlDb, {
        userId: targetUid,
        type: 'publish',
        category: 'publish',
        title: `Ошибка сценария «${scenario.name}»`,
        message: `Сбой выполнения: ${reasonMsg}. Иирки не списаны.`,
        link: '/scenarios',
        dedupKey: `scen_err_bell:${scenario.id}:${errHash}`
      });
    } catch {}

    const errTgId = resolveUserTelegramId(sqlDb, targetUid, telegramId || user?.telegramId);
    if (errTgId) {
      const savedStepsCount = Object.keys(patchResults).length;
      await sendPrivateTelegramNotification(
        Number(errTgId),
        `<b>Ошибка выполнения сценария «${escapeTgHtml(scenario.name)}»</b>\n\n` +
          `Причина ошибки: ${escapeTgHtml(reasonMsg)}\n` +
          (savedStepsCount > 0 ? `Сохранено шагов для продолжения: ${savedStepsCount}.\n` : '') +
          `Списание: 0 Иирок (резерв возвращён на баланс).` +
          (releasedErrSnapshot ? `\n${escapeTgHtml(formatScenarioBalanceLine(releasedErrSnapshot))}` : ''),
        buildTelegramCabinetButtons({ includeScenarios: true }),
        {
          userId: targetUid,
          category: 'publish',
          type: 'publish',
          title: `Ошибка сценария «${scenario.name}»`,
          link: '/scenarios',
          dedupKey: `scen_err_tg:${scenario.id}:${errHash}`
        }
      ).catch(() => null);
    }

    throw chainErr;
  }

  const publishRecord = Object.values(patchResults).find(
    (r) =>
      r.nodeType === 'publish_post' ||
      r.nodeType === 'publish_telegram' ||
      r.nodeType === 'save_draft' ||
      r.nodeType === 'action_publish_vk' ||
      r.nodeType === 'action_publish_ok' ||
      r.nodeType === 'action_publish_dzen' ||
      r.nodeType === 'action_publish_telegraph' ||
      r.nodeType === 'action_publish_livejournal' ||
      r.nodeType === 'action_publish_bastyon' ||
      r.nodeType === 'action_publish_boosty'
  );
  const pubOut = publishRecord?.output || {};
  const isVkPublish = publishRecord?.nodeType === 'action_publish_vk' || pubOut.platform === 'vk';
  const isOkPublish = publishRecord?.nodeType === 'action_publish_ok' || pubOut.platform === 'okru';
  const isDzenPublish = publishRecord?.nodeType === 'action_publish_dzen' || pubOut.platform === 'dzen';
  const isTelegraphPublish = publishRecord?.nodeType === 'action_publish_telegraph' || pubOut.platform === 'telegraph';
  const isLjPublish = publishRecord?.nodeType === 'action_publish_livejournal' || pubOut.platform === 'livejournal';
  const isBastyonPublish = publishRecord?.nodeType === 'action_publish_bastyon' || pubOut.platform === 'bastyon';
  const isBoostyPublish = publishRecord?.nodeType === 'action_publish_boosty' || pubOut.platform === 'boosty';
  const vkPostUrl = String(
    isVkPublish
      ? pubOut.vkPostUrl ||
          (Array.isArray(pubOut.results) ? pubOut.results.find((r: any) => r?.postUrl)?.postUrl : '') ||
          ''
      : ''
  ).trim();
  const okPostUrl = String(
    isOkPublish
      ? pubOut.okPostUrl ||
          (Array.isArray(pubOut.results) ? pubOut.results.find((r: any) => r?.postUrl)?.postUrl : '') ||
          ''
      : ''
  ).trim();
  const dzenPostUrl = String(
    isDzenPublish
      ? pubOut.dzenPostUrl ||
          (Array.isArray(pubOut.results) ? pubOut.results.find((r: any) => r?.postUrl)?.postUrl : '') ||
          ''
      : ''
  ).trim();
  const telegraphPostUrl = String(
    isTelegraphPublish
      ? pubOut.telegraphPostUrl ||
          (Array.isArray(pubOut.results) ? pubOut.results.find((r: any) => r?.postUrl)?.postUrl : '') ||
          ''
      : ''
  ).trim();
  const ljPostUrl = String(
    isLjPublish
      ? pubOut.ljPostUrl ||
          (Array.isArray(pubOut.results) ? pubOut.results.find((r: any) => r?.postUrl)?.postUrl : '') ||
          ''
      : ''
  ).trim();
  const bastyonPostUrl = String(
    isBastyonPublish
      ? pubOut.bastyonPostUrl ||
          (Array.isArray(pubOut.results) ? pubOut.results.find((r: any) => r?.postUrl)?.postUrl : '') ||
          ''
      : ''
  ).trim();
  const boostyPostUrl = String(
    isBoostyPublish
      ? pubOut.boostyPostUrl ||
          (Array.isArray(pubOut.results) ? pubOut.results.find((r: any) => r?.postUrl)?.postUrl : '') ||
          ''
      : ''
  ).trim();
  const tgPostUrl = !isVkPublish && !isOkPublish && !isDzenPublish && !isTelegraphPublish && !isLjPublish && !isBastyonPublish && !isBoostyPublish && pubOut.postUrl ? String(pubOut.postUrl).trim() : '';
  const externalPostUrl = vkPostUrl || okPostUrl || dzenPostUrl || telegraphPostUrl || ljPostUrl || bastyonPostUrl || boostyPostUrl || tgPostUrl || '';
  const externalPostLabel = vkPostUrl
    ? '🔵 Открыть пост во ВКонтакте'
    : okPostUrl
    ? '🟠 Открыть пост в Одноклассниках'
    : dzenPostUrl
    ? '📰 Открыть статью в Дзен-ленте'
    : telegraphPostUrl
    ? '📄 Открыть статью в Telegraph'
    : ljPostUrl
    ? '✏️ Открыть запись в LiveJournal'
    : bastyonPostUrl
    ? '⚡ Открыть в Bastyon'
    : boostyPostUrl
    ? '🔥 Открыть в Boosty'
    : tgPostUrl
    ? '📨 Открыть пост в Telegram'
    : undefined;
  const isDuplicateBlocked = Boolean(
    pubOut.duplicatePrevented || pubOut.messageId === 'duplicate_prevented'
  );
  const isActuallyDeferred = Boolean((isVkPublish || isOkPublish) && pubOut.deferred && !pubOut.published);
  const isActuallyPublished = Boolean(
    !isDuplicateBlocked && (pubOut.published || ((isVkPublish || isOkPublish) && Number(pubOut.succeeded || 0) > 0 && !pubOut.scheduled))
  );
  const isActuallyScheduled = Boolean(pubOut.scheduled);
  const isSavedDraftOnly = Boolean(pubOut.savedDraft && !isActuallyPublished && !isActuallyScheduled && !isActuallyDeferred || pubOut.publishTimingMode === 'draft_only');

  if (
    !deliveryError &&
    (isVkPublish || isOkPublish) &&
    Number(pubOut.total || 0) > 0 &&
    Number(pubOut.succeeded || 0) === 0 &&
    Number(pubOut.deferred || 0) === 0 &&
    Number(pubOut.failed || 0) > 0
  ) {
    deliveryError = String(
      pubOut.publishError ||
        (Array.isArray(pubOut.results) ? pubOut.results.find((r: any) => !r?.ok && r?.error)?.error : '') ||
        (isOkPublish ? 'Ошибка публикации в Одноклассники' : 'Ошибка публикации во ВКонтакте')
    );
  }

  let newBalance = liveUserBalance;
  let balanceReportInfo: SyncedUserBalanceSnapshot | number | undefined = holdRes?.balances ?? liveUserBalance;
  const chargeAbortedDueToDeliveryOrDup = Boolean(deliveryError || isDuplicateBlocked);
  if (chargeAbortedDueToDeliveryOrDup) {
    totalChargedCost = 0;
  }

  const targetChanLabel =
    Array.isArray(pubOut.channels) && pubOut.channels.length > 0
      ? pubOut.channels.join(', ')
      : Array.isArray(runningContext.targetChannels) && runningContext.targetChannels.length > 0
      ? runningContext.targetChannels.join(', ')
      : (scenario.targetChannels || []).join(', ');

  const formatMskDateTime = (iso?: string) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    return d.toLocaleString('ru-RU', {
      timeZone: 'Europe/Moscow',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  };

  const deliveryPlatformLabel = isVkPublish ? 'ВКонтакте' : isOkPublish ? 'Одноклассники' : 'Telegram';
  const deliveryStatusText = deliveryError
    ? `ошибка доставки (${deliveryError})`
    : triggerSkippedReason
    ? `пропущено (${triggerSkippedReason})`
    : isDuplicateBlocked
    ? 'пропущено (дубликат публикации заблокирован защитой)'
    : isActuallyDeferred
    ? `перенесено по лимитам ${deliveryPlatformLabel}${pubOut.deferredUntilLabel ? ` на ${pubOut.deferredUntilLabel} (МСК)` : ''}${pubOut.deferredReason ? ` — ${pubOut.deferredReason}` : ''}`
    : isActuallyPublished
    ? `опубликовано в ${targetChanLabel || deliveryPlatformLabel}${pubOut.messageId ? ` (пост #${pubOut.messageId})` : ''}`
    : isActuallyScheduled
    ? `отложено на ${formatMskDateTime(pubOut.scheduledFor) || pubOut.timingSummary || 'по графику'} (МСК) → ${targetChanLabel || deliveryPlatformLabel}`
    : isSavedDraftOnly
    ? 'сохранено в черновики (без автоотправки)'
    : 'выполнено (блок публикации не активен)';

  const finalStatus: 'success' | 'failed' = deliveryError ? 'failed' : 'success';
  const notifyRan = Object.values(patchResults).some((r) => r.nodeType === 'notify_author');
  const notifyNode = activeNodes.find((n) => n.type === 'notify_author');
  const targetTgId = resolveUserTelegramId(
    sqlDb,
    targetUid,
    notifyNode?.config?.telegramId || telegramId || user?.telegramId
  );
  const resolvedDraftId = String(runningContext.draftId || pubOut.draftId || '').trim();
  const reportButtons = buildTelegramCabinetButtons({
    postId: resolvedDraftId,
    externalPostUrl: externalPostUrl || undefined,
    externalPostLabel,
    includeHistoryFallback: Boolean(isActuallyPublished || isActuallyScheduled || isSavedDraftOnly),
    includeScenarios: true
  });
  const reportLink = resolvedDraftId.startsWith('req_') ? `/posts/${resolvedDraftId}` : '/scenarios';

  if (deliveryError) {
    try {
      createNotificationInDb(sqlDb, {
        userId: targetUid,
        type: 'publish',
        category: 'publish',
        title: `Ошибка доставки сценария «${scenario.name}»`,
        message: `Сценарий выполнен, но отправка вернула ошибку: ${deliveryError}.`,
        link: reportLink,
        dedupKey: `scen_delivery_err_bell:${scenario.id}:${buildActionDedupHash([deliveryError])}`
      });
    } catch {}
  }

  await withUserBillingLock(targetUid, async () => {
    if (holdRes && !holdRes.userNotFound) {
      if (chargeAbortedDueToDeliveryOrDup) {
        if (holdRes.holdId && !String(holdRes.holdId).startsWith('hold_zero_')) {
          const releasedSnap = await releaseIirkyHold(holdRes.holdId, targetUid).catch((relErr) => {
            console.warn(`[ScenarioRunner] Failed releasing hold (${holdRes?.holdId}):`, relErr);
            return undefined;
          });
          if (releasedSnap) {
            balanceReportInfo = releasedSnap;
            newBalance = releasedSnap.balance;
          }
        }
      } else if (totalChargedCost > 0 || (holdRes.heldAmount || 0) > 0) {
        const settleRes = await settleIirkyHold({
          holdId: holdRes.holdId,
          idempotencyKey: effectiveRunId,
          userId: targetUid,
          actualCost: totalChargedCost,
          description: `Запуск сценария «${scenario.name}»`,
          comment: `Выполнено шагов: ${completedOrSkippedCount}`,
          notify: true,
          telegramNotify: false
        });
        if (settleRes.balances) {
          balanceReportInfo = settleRes.balances;
          newBalance = settleRes.balances.balance;
        }
      }
    } else if ((dbUser || user) && !chargeAbortedDueToDeliveryOrDup && totalChargedCost > 0) {
      const txRes = addTransactionWithBalanceUpdate(sqlDb, {
        userId: targetUid,
        type: 'cost',
        balanceType: 'iirky',
        amount: totalChargedCost,
        description: `Запуск сценария «${scenario.name}»`,
        status: 'completed',
        createdAt: new Date().toISOString(),
        txId: `tx_scen_${effectiveRunId}`,
        skipTelegramNotify: true
      });
      newBalance = txRes.newBalances.balance;
      balanceReportInfo = newBalance;
      savePgDB();
      await flushPendingPgWrites().catch(() => null);
      if (user || targetUid) {
        try {
          DB.updateUser(targetUid, { balance: newBalance }, { skipPgSync: true });
        } catch {}
      }
    }

    if (targetTgId && !isDuplicateBlocked && (notifyRan || activeNodes.length > 0)) {
      const topicTitle = String(runningContext.title || runningContext.topic || scenario.name);
      const reportDedupKey = deliveryError
        ? `scen_delivery_err_tg:${scenario.id}:${buildActionDedupHash([deliveryError])}`
        : triggerSkippedReason
        ? `scen_skip_tg:${scenario.id}:${buildActionDedupHash([triggerSkippedReason])}`
        : `scen_report_tg:${scenario.id}:${buildActionDedupHash([deliveryStatusText, topicTitle])}`;

      await sendPrivateTelegramNotification(
        Number(targetTgId),
        `<b>${
          deliveryError
            ? 'Ошибка доставки в сценарии'
            : triggerSkippedReason
            ? 'Сценарий пропущен'
            : 'Отчет о выполнении сценария'
        } «${escapeTgHtml(scenario.name)}»</b>\n\n` +
          `Статус: ${escapeTgHtml(deliveryStatusText)}\n` +
          (triggerSkippedReason ? '' : `Тема: ${escapeTgHtml(topicTitle)}\n`) +
          (triggerSkippedReason ? '' : `Формат: ${runningContext.messageFormat === 'rich' ? 'Rich' : 'Markdown v2'}\n`) +
          `Списано: ${deliveryError || triggerSkippedReason ? '0 Иирок (резерв возвращён на баланс)' : `${totalChargedCost} Иирок`}\n` +
          `${escapeTgHtml(formatScenarioBalanceLine(balanceReportInfo))}`,
        reportButtons,
        {
          userId: targetUid,
          category: deliveryError || triggerSkippedReason ? 'publish' : 'balance',
          type: deliveryError || triggerSkippedReason ? 'publish' : 'balance',
          title: `${triggerSkippedReason ? 'Сценарий пропущен' : 'Отчет о выполнении сценария'} «${scenario.name}»`,
          link: reportLink,
          dedupKey: reportDedupKey
        }
      ).catch(() => null);
    }
  });

  const finishedIso = new Date().toISOString();
  DB.addScenarioLog({
    scenarioId: scenario.id,
    scenarioName: scenario.name,
    userId: targetUid,
    status: finalStatus,
    generatedText: runningContext.text || '',
    generatedImageUrl: runningContext.imageUrl || '',
    details: `${logDetails.join('\n')}\nИтог: ${deliveryStatusText}`.trim(),
    cost: totalChargedCost
  });

  const mergedTestResults = saveScenarioTestResultsInDb(
    sqlDb,
    scenario.id,
    patchResults,
    scenario
  );

  const trigNode = nodes.find((n) => n.type === 'trigger_schedule' && n.enabled !== false);
  const isOnceTrigger = String(trigNode?.config?.cronInterval || '') === 'once';
  const markCompletedOnce = !deliveryError && isOnceTrigger;
  const persistedStatus: 'success' | 'failed' | 'completed' = markCompletedOnce
    ? 'completed'
    : finalStatus;
  const nextRunsCount = (Number(scenario.runsCount) || 0) + 1;
  const effectiveNextRunAt = markCompletedOnce
    ? null
    : cronMeta?.nextRunIsoAfter !== undefined
    ? cronMeta.nextRunIsoAfter
    : scenario.nextRunAt;

  upsertScenarioInDb(sqlDb, {
    ...scenario,
    enabled: markCompletedOnce ? false : scenario.enabled,
    lastStatus: persistedStatus,
    lastRunAt: finishedIso,
    lastSentAt: isActuallyPublished ? finishedIso : scenario.lastSentAt,
    lastRunSlot: markCompletedOnce
      ? 'once'
      : cronMeta?.scheduledSlotKey || scenario.lastRunSlot,
    isSent: isActuallyPublished ? true : Boolean(scenario.isSent),
    runsCount: nextRunsCount,
    nextRunAt: effectiveNextRunAt,
    lastError: deliveryError,
    testResults: mergedTestResults
  });

  if (markCompletedOnce) {
    try {
      sqlDb.run(
        "UPDATE cron SET status = 'completed', next_run = NULL, last_run = ? WHERE id = ?",
        [finishedIso, `cron_scen_${scenario.id}`]
      );
    } catch {}
  }

  savePgDB();

  try {
    DB.updateScenario(scenario.id, {
      enabled: markCompletedOnce ? false : scenario.enabled,
      lastStatus: persistedStatus,
      lastRunAt: finishedIso,
      lastSentAt: isActuallyPublished ? finishedIso : scenario.lastSentAt,
      lastRunSlot: markCompletedOnce
        ? 'once'
        : cronMeta?.scheduledSlotKey || scenario.lastRunSlot,
      isSent: isActuallyPublished ? true : Boolean(scenario.isSent),
      runsCount: nextRunsCount,
      nextRunAt: effectiveNextRunAt || undefined,
      lastError: deliveryError || undefined,
      generatedTopic: runningContext.title || runningContext.topic || scenario.name,
      generatedText: runningContext.text || '',
      generatedImageUrl:
        runningContext.imageUrl ||
        (Array.isArray(runningContext.imageUrls) ? runningContext.imageUrls[0] : '') ||
        '',
      testResults: mergedTestResults
    });
  } catch {}

  const finalPayload = {
    success: !deliveryError,
    deliveryError: deliveryError || undefined,
    generatedTitle: runningContext.title || runningContext.topic || scenario.name,
    generatedText: runningContext.text || '',
    generatedImageUrl:
      runningContext.imageUrl ||
      (Array.isArray(runningContext.imageUrls) ? runningContext.imageUrls[0] : '') ||
      '',
    inlineButtons: runningContext.inlineButtons || [],
    messageFormat: (runningContext.messageFormat || scenario.messageFormat || 'v2') as 'v2' | 'rich',
    includeTitleInPost: false,
    targetChannels: runningContext.targetChannels || scenario.targetChannels || [],
    published: isActuallyPublished,
    scheduled: isActuallyScheduled,
    scheduledFor: pubOut.scheduledFor || '',
    publishTimingMode: pubOut.publishTimingMode || '',
    messageId: pubOut.messageId || '',
    draftId: runningContext.draftId || pubOut.draftId || '',
    cost: totalChargedCost,
    newBalance,
    testResults: mergedTestResults,
    message: deliveryError
      ? `Сценарий выполнен, но отправка вернула ошибку: ${deliveryError}`
      : isActuallyPublished
      ? `Пост опубликован в ${targetChanLabel || deliveryPlatformLabel}`
      : isActuallyScheduled
      ? `Пост поставлен в очередь на ${formatMskDateTime(pubOut.scheduledFor) || 'расписание'} (МСК)`
      : 'Сценарий выполнен и сохранен на сервере'
  };

  onEvent?.({
    type: 'complete',
    percent: 100,
    result: finalPayload
  });

  return finalPayload;
}
