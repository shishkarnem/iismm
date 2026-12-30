import crypto from 'crypto';
import { DB } from '../../db';
import { flushPendingPgWrites, getPgDB, normalizeUserId, savePgDB } from '../../db/postgres';
import { addTransactionWithBalanceUpdate } from '../../db/transactionsTable';
import { getUserByIdFromDb } from '../../db/usersTable';
import {
  getScenarioByIdFromDb,
  saveScenarioTestResultsInDb,
  ScenarioNodeTestRecord
} from '../../db/sceneriesTable';
import {
  chargeDirectAtomicIirky,
  formatScenarioBalanceLine,
  getLiveUserBalancePg,
  withUserBillingLock
} from '../../billing/atomicIirkyLedger';
import type { SyncedUserBalanceSnapshot } from '../../billing/billingSyncHelper';
import { resolveUserTelegramId } from '../../billing/balanceTelegramNotify';
import { sendPrivateTelegramNotification } from '../../telegram';
import { buildActionDedupHash, buildTelegramCabinetButtons } from '../../notifications/hourlyDedupGuard';
import {
  resolveImageNodeFnMode,
  computeSingleNodeExecutionCost,
  executeSingleScenarioNode
} from '../scenarioGraphRunner';
import { startSmoothStepTicker } from '../live/liveScenarioRoutes';
import {
  isScenarioAbortedError,
  ScenarioAbortedError,
  throwIfAborted
} from '../../protalk/protalkBotTransport';

export { resolveImageNodeFnMode, computeSingleNodeExecutionCost };

/**
 * Вычисляет упорядоченную цепочку узлов до целевого блока (targetNodeId) для тестирования цепочки.
 */
export function resolveOrderedChainToTarget(
  nodes: any[],
  edges: any[],
  targetNodeId: string
): any[] {
  if (!Array.isArray(nodes) || nodes.length === 0) return [];
  const targetIdx = nodes.findIndex((n) => n.id === targetNodeId);
  if (targetIdx === -1) return [];
  const targetNode = nodes[targetIdx];

  const validEdges = Array.isArray(edges) ? edges : [];
  const hasIncomingToTarget = validEdges.some((e) => e.targetNodeId === targetNodeId);

  if (!hasIncomingToTarget) {
    return nodes
      .slice(0, targetIdx + 1)
      .filter((n) => n.id === targetNodeId || (n.enabled !== false && !n.isUnderDevelopment));
  }

  const visitedIds = new Set<string>([targetNodeId]);
  const queue: string[] = [targetNodeId];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    validEdges
      .filter((e) => e.targetNodeId === cur)
      .forEach((e) => {
        if (e.sourceNodeId && !visitedIds.has(e.sourceNodeId)) {
          const srcNode = nodes.find((n) => n.id === e.sourceNodeId);
          if (srcNode && srcNode.enabled !== false && !srcNode.isUnderDevelopment) {
            visitedIds.add(e.sourceNodeId);
            queue.push(e.sourceNodeId);
          }
        }
      });
  }

  const subNodes = nodes.filter((n) => visitedIds.has(n.id));
  const subEdges = validEdges.filter(
    (e) => visitedIds.has(e.sourceNodeId) && visitedIds.has(e.targetNodeId)
  );
  const inDegree = new Map<string, number>();
  subNodes.forEach((n) => inDegree.set(n.id, 0));
  subEdges.forEach((e) => {
    inDegree.set(e.targetNodeId, (inDegree.get(e.targetNodeId) || 0) + 1);
  });

  const ordered: any[] = [];
  const ready = subNodes
    .filter((n) => (inDegree.get(n.id) || 0) === 0)
    .sort((a, b) => (a.y ?? 0) - (b.y ?? 0));

  while (ready.length > 0) {
    const current = ready.shift()!;
    if (current.id !== targetNodeId) {
      ordered.push(current);
    }
    subEdges
      .filter((e) => e.sourceNodeId === current.id)
      .forEach((e) => {
        const nextDeg = (inDegree.get(e.targetNodeId) || 1) - 1;
        inDegree.set(e.targetNodeId, nextDeg);
        if (nextDeg === 0) {
          const nextNode = subNodes.find((n) => n.id === e.targetNodeId);
          if (nextNode) {
            ready.push(nextNode);
            ready.sort((a, b) => (a.y ?? 0) - (b.y ?? 0));
          }
        }
      });
  }

  subNodes.forEach((n) => {
    if (n.id !== targetNodeId && !ordered.some((o) => o.id === n.id)) {
      ordered.push(n);
    }
  });
  ordered.push(targetNode);
  return ordered;
}

export async function executeScenarioTestAndPersist(params: {
  scenarioId?: string;
  scenarioSnapshot?: any;
  targetNodeId?: string;
  testMode?: 'single' | 'chain';
  allowLivePublish?: boolean;
  nodeType?: string;
  config?: Record<string, any>;
  context?: Record<string, any>;
  userId?: string;
  telegramId?: number;
  skipBillingCharge?: boolean;
  onEvent?: (evt: Record<string, any>) => void;
  signal?: AbortSignal;
}) {
  const onEvent = params.onEvent;
  const signal = params.signal;
  throwIfAborted(signal);
  const cleanUserId = normalizeUserId(params.userId ? String(params.userId) : '16926299042');
  const testMode: 'single' | 'chain' = params.testMode === 'chain' ? 'chain' : 'single';
  const sqlDb = await getPgDB();
  const settings = DB.getSettings();
  const runStartedAt = new Date();

  const scenarioId = params.scenarioId || params.scenarioSnapshot?.id || '';
  const dbScenario = scenarioId ? getScenarioByIdFromDb(sqlDb, scenarioId) : null;
  const activeScenario = params.scenarioSnapshot
    ? { ...(dbScenario || {}), ...params.scenarioSnapshot }
    : dbScenario;

  const nodes: any[] = Array.isArray(activeScenario?.nodes) ? activeScenario.nodes : [];
  const edges: any[] = Array.isArray(activeScenario?.edges) ? activeScenario.edges : [];

  let nodesToExecute: any[] = [];
  if (params.targetNodeId && nodes.length > 0) {
    if (testMode === 'chain') {
      nodesToExecute = resolveOrderedChainToTarget(nodes, edges, params.targetNodeId);
    } else {
      const target = nodes.find((n) => n.id === params.targetNodeId);
      if (target) nodesToExecute = [target];
    }
  }

  if (nodesToExecute.length === 0 && params.nodeType) {
    nodesToExecute = [
      {
        id: params.targetNodeId || 'temp_node',
        type: params.nodeType,
        title: 'Шаг сценария',
        config: params.config || {}
      }
    ];
  }

  if (nodesToExecute.length === 0) {
    throw new Error('Блок для тестирования не найден в сценарии');
  }

  const existingDbResults: Record<string, ScenarioNodeTestRecord> =
    dbScenario?.testResults && typeof dbScenario.testResults === 'object'
      ? dbScenario.testResults
      : {};

  // Estimate cost upfront (with known parts count from split node or saved DB results)
  const splitNode = nodes.find((n) => n.type === 'rich_split_parts');
  const savedSplitCount = splitNode
    ? Number(
        existingDbResults[splitNode.id]?.output?.partsCount || splitNode.config?.partsCount || 1
      )
    : 1;

  const scenarioFmt: 'v2' | 'rich' =
    (activeScenario?.messageFormat || params.context?.messageFormat || 'v2') === 'rich'
      ? 'rich'
      : 'v2';
  const estimatedTotalCost = nodesToExecute.reduce(
    (sum, n) =>
      sum + computeSingleNodeExecutionCost(n.type, n.config, settings, savedSplitCount, scenarioFmt, nodes),
    0
  );

  const user =
    DB.getUserById(cleanUserId) ||
    DB.getUsers().find(
      (u) => u.id === cleanUserId || (params.telegramId && u.telegramId === Number(params.telegramId))
    ) ||
    (!params.userId ? DB.getUsers().find((u) => u.role === 'admin') : undefined);
  const targetUid = normalizeUserId(String(user?.id || cleanUserId));
  const dbUser = getUserByIdFromDb(sqlDb, targetUid);
  const localUserBalance = dbUser
    ? Math.max(
        0,
        Number(dbUser.balance_pay || 0) +
          Number(dbUser.balance_start || 0) +
          Number(dbUser.balance_ref || 0) +
          Number(dbUser.balance_tarif || 0) +
          Number(dbUser.balance_admin || 0)
      )
    : (user?.balance || 0);
  const livePgRes = await getLiveUserBalancePg(targetUid).catch(() => null);
  const liveUserBalance = livePgRes?.found ? livePgRes.balance : localUserBalance;

  if (
    !params.skipBillingCharge &&
    estimatedTotalCost > 0 &&
    (livePgRes?.found || dbUser || user) &&
    liveUserBalance < estimatedTotalCost
  ) {
    const err = new Error(
      `Недостаточно Иирок для тестирования! Стоимость: ${estimatedTotalCost} Иирок, ваш баланс: ${liveUserBalance} Иирок.`
    ) as any;
    err.statusCode = 402;
    throw err;
  }

  const pubNodeForCtx = nodes.find(
    (n) =>
      n.enabled !== false &&
      (n.type === 'publish_post' || n.type === 'publish_telegram' || n.type === 'save_draft')
  );
  const trigNodeForCtx = nodes.find((n) => n.enabled !== false && n.type === 'trigger_schedule');
  const initialChannels: string[] =
    Array.isArray(pubNodeForCtx?.config?.channels) && pubNodeForCtx.config.channels.length > 0
      ? pubNodeForCtx.config.channels
      : pubNodeForCtx?.config?.channelId
      ? [String(pubNodeForCtx.config.channelId)]
      : Array.isArray(activeScenario?.targetChannels) && activeScenario.targetChannels.length > 0
      ? activeScenario.targetChannels
      : [];
  const initialTimezone = String(
    pubNodeForCtx?.config?.timezone ||
      trigNodeForCtx?.config?.timezone ||
      params.context?.timezone ||
      'Europe/Moscow'
  ).trim() || 'Europe/Moscow';

  const topicNodeForCtx = nodes.find(
    (n) =>
      n.enabled !== false &&
      (n.type === 'ai_generate_topic' || n.type === 'ai_generate_topic_fast') &&
      String(n.config?.topicCategory || '').trim()
  );

  const runningContext: Record<string, any> = {
    category:
      String(topicNodeForCtx?.config?.topicCategory || '').trim() ||
      activeScenario?.topicCategory ||
      activeScenario?.category ||
      params.context?.category ||
      'Технологии и нейросети',
    messageFormat: activeScenario?.messageFormat || 'auto',
    telegramId: params.telegramId,
    targetChannels: initialChannels,
    timezone: initialTimezone,
    runStartedAt,
    ...(params.context || {})
  };
  const nodeOutputsMap: Record<string, Record<string, any>> = {};

  // Pre-seed nodeOutputsMap and runningContext from saved DB outputs of predecessor blocks
  Object.entries(existingDbResults).forEach(([nid, rec]) => {
    if (rec?.output) {
      nodeOutputsMap[nid] = rec.output;
    }
  });

  if (testMode === 'single' && params.targetNodeId && nodes.length > 0) {
    const upstreamChain = resolveOrderedChainToTarget(nodes, edges, params.targetNodeId).filter(
      (n) => n.id !== params.targetNodeId
    );
    upstreamChain.forEach((upNode) => {
      const configuredUpCat =
        upNode.type === 'ai_generate_topic' || upNode.type === 'ai_generate_topic_fast'
          ? String(upNode.config?.topicCategory || '').trim()
          : '';
      const saved = existingDbResults[upNode.id]?.output;
      if (configuredUpCat) runningContext.category = configuredUpCat;
      if (!saved) return;
      if (saved.topic) runningContext.topic = saved.topic;
      if (saved.title) runningContext.title = saved.title;
      if (saved.category && !configuredUpCat) runningContext.category = saved.category;
      if (saved.text) runningContext.text = saved.text;
      if (saved.parsedText) {
        runningContext.parsedText = saved.parsedText;
        if (!runningContext.text) runningContext.text = saved.parsedText;
      }
      if (saved.sourceUrl) runningContext.sourceUrl = saved.sourceUrl;
      if (saved.postUrl) runningContext.postUrl = saved.postUrl;
      if (upNode.type === 'trigger_rss_feed') runningContext.parsedFromRssFeed = true;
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
      else if (saved.attachmentKind) runningContext.attachmentType = saved.attachmentKind;
      if (saved.audioFormat) runningContext.audioFormat = saved.audioFormat;
      if (saved.audioTitle) runningContext.audioTitle = saved.audioTitle;
      if (saved.audioPerformer) runningContext.audioPerformer = saved.audioPerformer;
      if (saved.protectContent !== undefined) runningContext.protectContent = saved.protectContent;
      if (saved.keepPartHeadings !== undefined) {
        runningContext.keepPartHeadings = saved.keepPartHeadings;
      }
      if (saved.linkPreviewEnabled !== undefined) {
        runningContext.linkPreviewEnabled = saved.linkPreviewEnabled;
      }
      if (saved.linkPreviewAboveText !== undefined) {
        runningContext.linkPreviewAboveText = Boolean(saved.linkPreviewAboveText);
      }
      if (saved.includeTitleInPost !== undefined) {
        runningContext.includeTitleInPost = false;
      }
      if (saved.signature) runningContext.signature = saved.signature;
      if (saved.inlineButtons) runningContext.inlineButtons = saved.inlineButtons;
      if (saved.outputFormatMode) runningContext.targetFormatOverride = saved.outputFormatMode;
      if (saved.targetFormatOverride) runningContext.targetFormatOverride = saved.targetFormatOverride;
      if (saved.messageFormat) runningContext.messageFormat = saved.messageFormat;
      if (saved.richAssembled) runningContext.richAssembled = true;
    });
  }

  // Reuse previous test draftId only if it was a test draft and not already published/scheduled
  if (!runningContext.draftId) {
    const publishStep = nodesToExecute.find(
      (n) => n.type === 'publish_post' || n.type === 'publish_telegram' || n.type === 'save_draft'
    );
    const prevRec = publishStep ? existingDbResults[publishStep.id] : undefined;
    const prevDraftId = prevRec && prevRec.mode !== 'full' ? prevRec.output?.draftId : undefined;
    if (prevDraftId) {
      const existingDraft = DB.getDayRequests().find((r) => String(r.id) === String(prevDraftId));
      if (existingDraft && existingDraft.status !== 'опубликован' && existingDraft.status !== 'запланирован') {
        runningContext.draftId = prevDraftId;
      }
    }
  }

  const patchResults: Record<string, ScenarioNodeTestRecord> = {};
  const stepMessages: string[] = [];
  const testedAt = runStartedAt.toISOString();
  let actualChargedTotal = 0;
  let deliveryError: string | undefined;

  const totalSteps = Math.max(1, nodesToExecute.length);
  let highestPct = 2;
  const monotonicPct = (candidate: number) => {
    highestPct = Math.max(highestPct, Math.min(99, Math.round(candidate)));
    return highestPct;
  };

  onEvent?.({
    type: 'init',
    mode: testMode,
    totalSteps,
    percent: highestPct,
    steps: nodesToExecute.map((n) => ({
      nodeId: n.id,
      nodeTitle: n.title || 'Шаг сценария',
      nodeType: n.type,
      status: 'pending',
      stepPercent: 0
    }))
  });

  try {
    for (let i = 0; i < nodesToExecute.length; i++) {
      throwIfAborted(signal);
      const stepNode = nodesToExecute[i];
      const stepTitle = stepNode.title || 'Шаг сценария';
      let highestStepPct = 8;

      onEvent?.({
        type: 'step_start',
        stepIndex: i,
        totalSteps,
        nodeId: stepNode.id,
        nodeTitle: stepTitle,
        nodeType: stepNode.type,
        stepPercent: highestStepPct,
        percent: monotonicPct(((i + 0.08) / totalSteps) * 100),
        detail: `Выполняется шаг ${i + 1} из ${totalSteps}: «${stepTitle}»...`
      });

      const emitSubProgress = (frac: number, detail: string) => {
        if (signal?.aborted) return;
        const clampedFrac = Math.min(0.96, Math.max(0.1, frac));
        highestStepPct = Math.max(highestStepPct, Math.round(clampedFrac * 100));
        onEvent?.({
          type: 'step_progress',
          stepIndex: i,
          totalSteps,
          nodeId: stepNode.id,
          nodeTitle: stepTitle,
          stepPercent: highestStepPct,
          percent: monotonicPct(((i + clampedFrac) / totalSteps) * 100),
          detail
        });
      };

      const existingStepRec = existingDbResults[stepNode.id];
      const existingStepTs = existingStepRec?.testedAt ? Date.parse(existingStepRec.testedAt) : 0;
      const resumeImageUrls =
        existingStepRec?.output?.partial === true &&
        Number.isFinite(existingStepTs) &&
        Date.now() - existingStepTs < 24 * 60 * 60 * 1000 &&
        Array.isArray(existingStepRec.output.generatedImageUrls) &&
        existingStepRec.output.generatedImageUrls.length > 0
          ? existingStepRec.output.generatedImageUrls
          : undefined;

      const handleCardGenerated = async (generatedUrls: string[], cardIndex: number, totalCards: number) => {
        if (!scenarioId) return;
        const partialRec: ScenarioNodeTestRecord = {
          nodeId: stepNode.id,
          nodeTitle: stepTitle,
          nodeType: stepNode.type,
          output: {
            partial: true,
            cardIndex,
            totalCards,
            imageUrl: generatedUrls[0] || '',
            imageUrls: generatedUrls,
            generatedImageUrls: generatedUrls
          },
          cost: 0,
          mode: testMode,
          testedAt: new Date().toISOString()
        };
        patchResults[stepNode.id] = partialRec;
        try {
          const partialSaved = saveScenarioTestResultsInDb(
            sqlDb,
            scenarioId,
            { [stepNode.id]: partialRec },
            activeScenario
          );
          savePgDB();
          await flushPendingPgWrites();
          DB.updateScenario(scenarioId, { testResults: partialSaved });
        } catch {}
      };

      const stopTicker = startSmoothStepTicker(emitSubProgress, stepTitle, stepNode.type);
      let stepRes;
      try {
        stepRes = await executeSingleScenarioNode({
          node: stepNode,
          runningContext,
          nodeOutputsMap,
          edges,
          allNodes: nodes,
          cleanUserId,
          settings,
          isTestRun: true,
          allowLivePublishInTest: Boolean(params.allowLivePublish),
          runStartedAt,
          scenarioMeta: activeScenario,
          onSubProgress: emitSubProgress,
          onCardGenerated: handleCardGenerated,
          resumeGeneratedUrls: resumeImageUrls,
          signal
        });
      } finally {
        stopTicker();
      }
      throwIfAborted(signal);

    nodeOutputsMap[stepNode.id] = stepRes.output;
    actualChargedTotal += stepRes.actualCost;
    stepMessages.push(stepRes.message);
    if (
      stepRes.output?.publishError ||
      (stepRes.output?.published === false &&
        !stepRes.output?.scheduled &&
        !stepRes.output?.savedDraft &&
        stepRes.output?.publishTimingMode !== 'draft_only')
    ) {
      deliveryError = String(
        stepRes.output?.publishError || 'Не удалось доставить публикацию в Telegram'
      );
    }
    patchResults[stepNode.id] = {
      nodeId: stepNode.id,
      nodeTitle: stepTitle,
      nodeType: stepNode.type,
      output: stepRes.output,
      cost: stepRes.actualCost,
      mode: testMode,
      testedAt
    };

    // Persist each completed step immediately to PostgreSQL so live result view works while chain is running
    if (scenarioId) {
      try {
        const partialSaved = saveScenarioTestResultsInDb(
          sqlDb,
          scenarioId,
          { [stepNode.id]: patchResults[stepNode.id] },
          activeScenario
        );
        savePgDB();
        DB.updateScenario(scenarioId, { testResults: partialSaved });
      } catch {}
    }

    onEvent?.({
      type: 'step_done',
      stepIndex: i,
      totalSteps,
      nodeId: stepNode.id,
      nodeTitle: stepTitle,
      stepPercent: 100,
      percent: monotonicPct(((i + 1) / totalSteps) * 100),
      cost: stepRes.actualCost,
      message: stepRes.message,
      record: patchResults[stepNode.id]
    });

      // If testing a chain through a logic_filter, webhook filter, or RSS trigger and nothing passes, skip downstream steps
      if (
        testMode === 'chain' &&
        (stepNode.type === 'trigger_telegram_webhook' || stepNode.type === 'trigger_rss_feed') &&
        stepRes.branchTaken === 'no' &&
        i < nodesToExecute.length - 1
      ) {
        const skipMsg =
          stepNode.type === 'trigger_rss_feed'
            ? `Триггер Rss не нашёл подходящих записей (${stepRes.output?.filterReason || 'лента пуста'}) — следующие шаги пропущены.`
            : `Входящий пост не прошёл фильтр триггера парсера (${stepRes.output?.filterReason || 'условия не выполнены'}) — следующие шаги пропущены.`;
        stepMessages.push(skipMsg);
        const skippedIds = nodesToExecute.slice(i + 1).map((sn) => sn.id);
        onEvent?.({
          type: 'step_skipped',
          skippedIds,
          detail: skipMsg
        });
        break;
      }

      // If testing a chain through a logic_filter node and the edge to the next node is on the opposite branch, note it clearly
      if (testMode === 'chain' && stepNode.type === 'logic_filter' && i < nodesToExecute.length - 1) {
        const nextInChain = nodesToExecute[i + 1];
        const connectingEdge = edges.find(
          (e) => e.sourceNodeId === stepNode.id && e.targetNodeId === nextInChain.id
        );
        if (connectingEdge) {
          const edgeBranch =
            connectingEdge.branch === 'no' || connectingEdge.sourceHandle === 'no' ? 'no' : 'yes';
          if (stepRes.branchTaken && edgeBranch !== stepRes.branchTaken) {
            const skipMsg = `Блок условия направил выполнение по ветке «${
              stepRes.branchTaken === 'yes' ? 'Да' : 'Нет'
            }» — целевой блок находится на противоположной ветке.`;
            stepMessages.push(skipMsg);
            const skippedIds = nodesToExecute.slice(i + 1).map((sn) => sn.id);
            onEvent?.({
              type: 'step_skipped',
              skippedIds,
              detail: skipMsg
            });
            break;
          }
        }
      }
    }
  } catch (err: any) {
    const aborted = isScenarioAbortedError(err) || Boolean(signal?.aborted);
    const errResolvedUid = normalizeUserId(String(dbUser?.id || user?.id || targetUid));
    const errTgId = resolveUserTelegramId(sqlDb, errResolvedUid, params.telegramId || user?.telegramId);
    const savedStepsCount = Object.keys(patchResults).length;
    if (aborted) {
      const stopErr = isScenarioAbortedError(err)
        ? err
        : new ScenarioAbortedError();
      if (!params.skipBillingCharge && errTgId) {
        await sendPrivateTelegramNotification(
          errTgId,
          `Тест сценария «${activeScenario?.name || 'Сценарий'}» остановлен\n\n` +
            `Причина: ${stopErr.message}\n` +
            (savedStepsCount > 0 ? `Сохранено шагов для продолжения: ${savedStepsCount}.\n` : '') +
            `Списано: 0 Иирок.\n` +
            `${formatScenarioBalanceLine(livePgRes?.snapshot ?? liveUserBalance)}.`,
          buildTelegramCabinetButtons({ includeScenarios: true }),
          {
            userId: errResolvedUid,
            category: 'publish',
            type: 'publish',
            title: `Тест сценария «${activeScenario?.name || 'Сценарий'}» остановлен`,
            link: '/scenarios',
            dedupKey: `scen_test_stop_tg:${scenarioId || 'node'}:${buildActionDedupHash([stopErr.message, savedStepsCount])}`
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
    if (!params.skipBillingCharge && errTgId) {
      const errMsg = String(err?.message || 'Ошибка выполнения блока сценария');
      await sendPrivateTelegramNotification(
        errTgId,
        `Ошибка в тесте сценария «${activeScenario?.name || 'Сценарий'}»\n\n` +
          `Причина: ${errMsg}\n` +
          (savedStepsCount > 0 ? `Сохранено шагов для продолжения: ${savedStepsCount}.\n` : '') +
          `Списано: 0 Иирок.\n` +
          `${formatScenarioBalanceLine(livePgRes?.snapshot ?? liveUserBalance)}.`,
        buildTelegramCabinetButtons({ includeScenarios: true }),
        {
          userId: errResolvedUid,
          category: 'publish',
          type: 'publish',
          title: `Ошибка в тесте сценария «${activeScenario?.name || 'Сценарий'}»`,
          link: '/scenarios',
          dedupKey: `scen_test_err_tg:${scenarioId || 'node'}:${buildActionDedupHash([errMsg, savedStepsCount])}`
        }
      ).catch(() => null);
    }
    throw err;
  }

  let updatedBalance = liveUserBalance;
  let balanceReportInfo: SyncedUserBalanceSnapshot | number | undefined = livePgRes?.snapshot ?? liveUserBalance;
  const resolvedUid = normalizeUserId(String(dbUser?.id || user?.id || targetUid));
  const publishStepRecord = Object.values(patchResults).find(
    (r) => r.nodeType === 'publish_post' || r.nodeType === 'publish_telegram' || r.nodeType === 'save_draft'
  );
  const notifyTgId = resolveUserTelegramId(sqlDb, resolvedUid, params.telegramId || user?.telegramId);

  await withUserBillingLock(resolvedUid, async () => {
    if (!params.skipBillingCharge && actualChargedTotal > 0 && (livePgRes?.found || dbUser || user)) {
      const testIdempotencyKey = `test_${scenarioId || 'node'}_${params.targetNodeId || 't'}_${runStartedAt.getTime()}_${crypto.randomBytes(3).toString('hex')}`;
      const chargeDescription = `Тестирование сценария «${activeScenario?.name || 'Сценарий'}»`;
      let settledAtomically = false;

      try {
        const atomicRes = await chargeDirectAtomicIirky({
          idempotencyKey: testIdempotencyKey,
          userId: resolvedUid,
          cost: actualChargedTotal,
          description: chargeDescription,
          comment:
            testMode === 'chain'
              ? `Цепочка (${Object.keys(patchResults).length} шагов)`
              : `Один блок (${nodesToExecute[0]?.title || 'Шаг'})`,
          notify: true,
          telegramNotify: false
        });
        if (atomicRes.ok && atomicRes.chargedAmount > 0 && atomicRes.balances) {
          updatedBalance = atomicRes.balances.balance;
          balanceReportInfo = atomicRes.balances;
          settledAtomically = true;
        }
      } catch {}

      if (!settledAtomically) {
        const txRes = addTransactionWithBalanceUpdate(sqlDb, {
          userId: resolvedUid,
          type: 'cost',
          balanceType: 'iirky',
          amount: actualChargedTotal,
          description: chargeDescription,
          status: 'completed',
          createdAt: testedAt,
          txId: `tx_test_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
          skipTelegramNotify: true
        });
        updatedBalance = txRes.newBalances.balance;
        balanceReportInfo = updatedBalance;
        savePgDB();
        await flushPendingPgWrites().catch(() => null);
        try {
          DB.updateUser(resolvedUid, { balance: updatedBalance }, { skipPgSync: true });
        } catch {}
      }
    }

    if (!params.skipBillingCharge && notifyTgId && (actualChargedTotal > 0 || Boolean(params.allowLivePublish && publishStepRecord))) {
      const pubOut = publishStepRecord?.output || {};
      const statusLine = deliveryError
        ? `Статус публикации: ошибка доставки в канал (${deliveryError})`
        : pubOut.published
        ? `Статус публикации: отправлено в ${pubOut.channel || 'Telegram'}${pubOut.messageId ? ` (пост #${pubOut.messageId})` : ''}`
        : pubOut.scheduled
        ? `Статус публикации: отложено в черновики (${pubOut.timingSummary || 'по графику'}), в канал сейчас не отправлено`
        : pubOut.savedDraft
        ? 'Статус публикации: сохранено в черновики'
        : publishStepRecord
        ? 'Статус публикации: проверка без отправки в канал'
        : '';
      const testButtons = buildTelegramCabinetButtons({
        postId: pubOut.draftId ? String(pubOut.draftId) : undefined,
        includeHistoryFallback: Boolean(pubOut.published || pubOut.scheduled || pubOut.savedDraft),
        includeScenarios: true
      });
      const testDedupKey = `scen_test_tg:${scenarioId || 'node'}:${buildActionDedupHash([statusLine, actualChargedTotal])}`;
      await sendPrivateTelegramNotification(
        notifyTgId,
        `Тестирование сценария «${activeScenario?.name || 'Сценарий'}»\n\n` +
          `Режим: ${
            testMode === 'chain'
              ? `Цепочка (${Object.keys(patchResults).length} шагов)`
              : `Один блок (${nodesToExecute[0]?.title})`
          }\n` +
          (statusLine ? `${statusLine}\n` : '') +
          `Списано: ${actualChargedTotal} Иирок\n` +
          `${formatScenarioBalanceLine(balanceReportInfo)}.`,
        testButtons,
        {
          userId: resolvedUid,
          category: deliveryError ? 'publish' : 'balance',
          type: deliveryError ? 'publish' : 'balance',
          title: `Тестирование сценария «${activeScenario?.name || 'Сценарий'}»`,
          link: pubOut.draftId && String(pubOut.draftId).startsWith('req_') ? `/posts/${pubOut.draftId}` : '/scenarios',
          dedupKey: testDedupKey
        }
      ).catch(() => null);
    }
  });

  let allSavedResults = patchResults;
  if (scenarioId) {
    allSavedResults = saveScenarioTestResultsInDb(sqlDb, scenarioId, patchResults, activeScenario);
    savePgDB();
    try {
      DB.updateScenario(scenarioId, { testResults: allSavedResults });
    } catch {
      if (activeScenario) {
        DB.addScenario({ ...activeScenario, id: scenarioId, testResults: allSavedResults });
      }
    }
  }

  const executedIds = Object.keys(patchResults);
  const finalNodeId = executedIds[executedIds.length - 1] || nodesToExecute[nodesToExecute.length - 1].id;
  const targetRecord = allSavedResults[finalNodeId] || patchResults[finalNodeId];

  const finalPayload = {
    success: !deliveryError,
    deliveryError,
    published: deliveryError ? false : targetRecord?.output?.published,
    testMode,
    executedCount: executedIds.length,
    cost: actualChargedTotal,
    output: targetRecord?.output || {},
    targetRecord,
    testResults: allSavedResults,
    message: deliveryError
      ? `Ошибка доставки в канал: ${deliveryError}`
      : testMode === 'chain'
      ? `Цепочка (${executedIds.length} ш.) протестирована и сохранена в базе данных`
      : stepMessages[stepMessages.length - 1] || 'Тест блока выполнен и сохранен в базе данных',
    balance: updatedBalance
  };

  onEvent?.({
    type: 'complete',
    percent: 100,
    result: finalPayload
  });

  return finalPayload;
}

export async function getScenarioTestResultsFromPg(scenarioId: string, nodeId?: string) {
  const sqlDb = await getPgDB();
  const row = getScenarioByIdFromDb(sqlDb, scenarioId);
  if (!row) {
    const fallback = DB.getScenarios().find((s) => s.id === scenarioId);
    const map = fallback?.testResults || {};
    return {
      scenarioId,
      scenarioName: fallback?.name || 'Сценарий',
      testResults: map,
      nodeResult: nodeId ? map[nodeId] || null : null
    };
  }
  const map: Record<string, ScenarioNodeTestRecord> = row.testResults || {};
  return {
    scenarioId: row.id,
    scenarioName: row.name,
    testResults: map,
    nodeResult: nodeId ? map[nodeId] || null : null
  };
}

