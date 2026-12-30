import { generateTopicFromHistory } from '../protalk';
import { ScenarioRichPart } from '../../types';
import {
  generateFastTopic1Iirka,
  generateImagePrompt1Iirka,
  splitRichTextIntoParts,
  generateInlineButtonsFromPost1Iirka,
  resolveStepHandoffContext,
  applyScenarioTemplateVariables,
  buildScenarioMacroContext
} from './scenarioAiHelpers';
import {
  resolveImageNodeFnMode,
  isVisualGeneratorNodeType,
  computeSingleNodeExecutionCost,
  collectRecentAuthorHistory,
  computeDynamicPublishSchedule,
  assembleRichPartsIntoMessage,
  evaluateLogicFilterNode,
  executeRichPartVisualNode,
  executePublishPostNode
} from './scenarioGraphHelpers';
import { executeRichAssemblePostNode } from './publish/richPublishMediaHelper';
import { runFullScenarioGraphExecution } from './runners/scenarioFullRunner';
import { executeBeautyPostNode } from './styling/beautyPostRunner';
import { getPricingConfigFromDb } from '../pricing/pricingService';
import { formatIirkyCount } from '../../shared/pricingConfig';
import { throwIfAborted } from '../protalk/protalkBotTransport';
import { executeAiRewriteNode } from './nodes/aiRewriteRunner';
import { executeAiGenerateTextNode } from './nodes/aiTextNodeRunner';
import { executeAiImageNode } from './nodes/aiImageNodeRunner';
import { executeTriggerTelegramWebhookNode } from './nodes/triggerWebhookNodeRunner';
import { executeTriggerRssFeedNode } from '../rss/rssTriggerService';
import { isV2AlbumScenario } from '../../utils/telegram/v2AlbumButtonsGuard';

export {
  resolveImageNodeFnMode,
  isVisualGeneratorNodeType,
  computeSingleNodeExecutionCost,
  collectRecentAuthorHistory,
  computeDynamicPublishSchedule,
  assembleRichPartsIntoMessage,
  evaluateLogicFilterNode,
  runFullScenarioGraphExecution
};

function resolveDownstreamVisualTargets(
  startNodeId: string,
  allNodes?: any[],
  edges?: any[]
): {
  targetFunctionMode: 'func_829' | 'func_621' | 'func_826' | 'func_787' | 'func_791' | 'func_818';
  aspectRatio: string;
  mediaType: string;
  hasDownstreamImageConsumer: boolean;
  firstVisualNode?: any;
} {
  const nodesList = Array.isArray(allNodes) ? allNodes : [];
  const edgesList = Array.isArray(edges) ? edges : [];
  const nodeMap = new Map<string, any>();
  nodesList.forEach((n) => {
    if (n?.id) nodeMap.set(n.id, n);
  });

  const downstreamOrdered: any[] = [];
  const hasOutgoing = edgesList.some((e) => e.sourceNodeId === startNodeId);

  if (hasOutgoing) {
    const visited = new Set<string>([startNodeId]);
    const queue: string[] = [startNodeId];
    while (queue.length > 0) {
      const curId = queue.shift()!;
      const outEdges = edgesList.filter((e) => e.sourceNodeId === curId);
      for (const edge of outEdges) {
        const nextId = edge?.targetNodeId;
        if (!nextId || visited.has(nextId)) continue;
        visited.add(nextId);
        const nextNode = nodeMap.get(nextId);
        if (nextNode && nextNode.enabled !== false) {
          downstreamOrdered.push(nextNode);
        }
        queue.push(nextId);
      }
    }
  } else {
    const startIdx = nodesList.findIndex((n) => n?.id === startNodeId);
    if (startIdx >= 0) {
      for (let i = startIdx + 1; i < nodesList.length; i++) {
        const n = nodesList[i];
        if (n && n.enabled !== false) downstreamOrdered.push(n);
      }
    }
  }

  const firstVisualNode = downstreamOrdered.find((n) => isVisualGeneratorNodeType(n.type));
  const firstPromptNode = downstreamOrdered.find((n) => n.type === 'ai_generate_image_prompt');
  const targetFunctionMode = firstVisualNode
    ? resolveImageNodeFnMode(firstVisualNode.type, firstVisualNode.config)
    : 'func_829';
  const defaultAspect =
    targetFunctionMode === 'func_829' ||
    targetFunctionMode === 'func_791' ||
    targetFunctionMode === 'func_818' ||
    targetFunctionMode === 'func_826'
      ? 'auto'
      : '16:9';
  const aspectRatio = String(firstVisualNode?.config?.aspectRatio || defaultAspect);
  const mediaType = firstVisualNode
    ? firstVisualNode.type === 'rich_part_slideshow'
      ? 'slideshow'
      : firstVisualNode.type === 'rich_part_collage'
      ? 'collage'
      : String(firstVisualNode.config?.mediaType || 'photo')
    : 'photo';

  return {
    targetFunctionMode,
    aspectRatio,
    mediaType,
    hasDownstreamImageConsumer: Boolean(firstVisualNode || firstPromptNode),
    firstVisualNode
  };
}

/**
 * Выполнение одного узла сценария (используется и в тестировании, и в боевом/крон запуске)
 */
export async function executeSingleScenarioNode(params: {
  node: {
    id: string;
    type: string;
    title: string;
    config?: Record<string, any>;
    isUnderDevelopment?: boolean;
  };
  runningContext: Record<string, any>;
  nodeOutputsMap: Record<string, Record<string, any>>;
  edges: any[];
  allNodes?: any[];
  cleanUserId: string;
  settings: any;
  isTestRun: boolean;
  allowLivePublishInTest?: boolean;
  runStartedAt: Date;
    scenarioMeta?: {
    id?: string;
    name?: string;
    category?: string;
    targetChannels?: string[];
    messageFormat?: 'v2' | 'rich' | 'auto';
  };
  onSubProgress?: (fraction: number, detail: string) => void;
  onCardGenerated?: (generatedUrls: string[], cardIndex: number, totalCards: number, accumulatedCost: number) => void;
  resumeGeneratedUrls?: string[];
  signal?: AbortSignal;
}): Promise<{
  output: Record<string, any>;
  message: string;
  actualCost: number;
  branchTaken?: 'yes' | 'no';
}> {
  const {
    node,
    runningContext,
    nodeOutputsMap,
    edges,
    allNodes,
    cleanUserId,
    settings,
    isTestRun,
    allowLivePublishInTest,
    runStartedAt,
    scenarioMeta,
    onSubProgress,
    onCardGenerated,
    resumeGeneratedUrls,
    signal
  } = params;
  throwIfAborted(signal);
  const nodeType = node.type;
  const config = node.config || {};
  onSubProgress?.(0.15, `Подготовка входного контекста блока «${node.title}»...`);

  const incomingIds = (edges || [])
    .filter((e) => e.targetNodeId === node.id)
    .map((e) => e.sourceNodeId);
  const directUpstreamOutputs = incomingIds.map((id) => nodeOutputsMap[id]).filter(Boolean);
  const selectedIds: string[] = Array.isArray(config.sourceNodeIds) ? config.sourceNodeIds : [];
  const selectedNodeOutputs = selectedIds.map((id) => nodeOutputsMap[id]).filter(Boolean);

  if (!runningContext.runStartedAt) {
    runningContext.runStartedAt = runStartedAt;
  }
  if (
    (!Array.isArray(runningContext.targetChannels) || runningContext.targetChannels.length === 0) &&
    Array.isArray(scenarioMeta?.targetChannels) &&
    scenarioMeta!.targetChannels!.length > 0
  ) {
    runningContext.targetChannels = scenarioMeta!.targetChannels;
  }

  const handoff = resolveStepHandoffContext({
    nodeConfig: config,
    directUpstreamOutputs,
    selectedNodeOutputs,
    accumulatedContext: runningContext
  });
  const baseMacroVars = buildScenarioMacroContext(runningContext, handoff);

  if (node.isUnderDevelopment || nodeType === 'publish_crosspost') {
    const infoMsg = `Блок «${node.title}» находится в разработке — шаг пропущен`;
    return {
      output: { skippedUnderDevelopment: true, info: infoMsg },
      message: infoMsg,
      actualCost: 0
    };
  }

  if (nodeType === 'trigger_schedule') {
    const interval = config.cronInterval || 'daily';
    const time = config.cronTime || '10:00';
    return {
      output: {
        triggerReady: true,
        runStartedAt: runStartedAt.toISOString(),
        scheduleInfo: `Периодичность: ${interval}, старт: ${time}`
      },
      message: `Триггер расписания активен (${interval}, ${time})`,
      actualCost: 0
    };
  }

  if (nodeType === 'trigger_manual') {
    return {
      output: {
        triggerReady: true,
        runStartedAt: runStartedAt.toISOString(),
        scheduleInfo: 'Ручной старт цепочки активен'
      },
      message: 'Блок ручного запуска готов к работе',
      actualCost: 0
    };
  }

  if (nodeType === 'trigger_telegram_webhook') {
    return executeTriggerTelegramWebhookNode({
      config,
      runningContext,
      allNodes,
      cleanUserId,
      isTestRun,
      signal
    });
  }

  if (nodeType === 'trigger_rss_feed') {
    return executeTriggerRssFeedNode({
      config,
      runningContext,
      allNodes,
      cleanUserId,
      scenarioId: scenarioMeta?.id,
      scenarioMeta,
      isTestRun,
      signal
    });
  }

  if (nodeType === 'ai_rewrite') {
    return executeAiRewriteNode({
      config,
      runningContext,
      handoff,
      allNodes,
      cleanUserId,
      scenarioMeta,
      onSubProgress,
      signal
    });
  }

  if (nodeType === 'ai_generate_topic') {
    const pricing = getPricingConfigFromDb();
    const topicArchiveCost = pricing.scenarioAi.topicArchive;
    const historyDaysLimit = Math.min(365, Math.max(1, Number(config.historyDaysLimit || 30)));
    const excludeHistory = config.excludeHistory !== false;
    const uniqueHistory = excludeHistory
      ? collectRecentAuthorHistory(cleanUserId, historyDaysLimit)
      : [];
    const rawCategory = String(
      config.topicCategory || runningContext.category || 'Технологии и нейросети'
    );
    const category =
      applyScenarioTemplateVariables(rawCategory, baseMacroVars).trim() ||
      'Технологии и нейросети';
    onSubProgress?.(0.45, `Анализ истории постов (${historyDaysLimit} дн.) и подбор уникальной темы...`);
    const newTopic = await generateTopicFromHistory(category, uniqueHistory, {
      excludeHistory,
      historyDaysLimit,
      upstreamContext: handoff.formattedPayloadText,
      userId: cleanUserId,
      signal
    });
    runningContext.topic = newTopic;
    runningContext.title = newTopic;
    runningContext.category = category;
    return {
      output: {
        topic: newTopic,
        title: newTopic,
        category,
        historyDaysLimit,
        excludeHistory,
        historyCheckedCount: uniqueHistory.length
      },
      message: `Тема с анализом истории сгенерирована: «${newTopic}»`,
      actualCost: topicArchiveCost
    };
  }

  if (nodeType === 'ai_generate_topic_fast') {
    const pricing = getPricingConfigFromDb();
    const fastCost = pricing.scenarioAi.topicFast;
    const rawCategory = String(
      config.topicCategory || runningContext.category || 'Технологии и нейросети'
    );
    const category =
      applyScenarioTemplateVariables(rawCategory, baseMacroVars).trim() ||
      'Технологии и нейросети';
    const expandedAngle = applyScenarioTemplateVariables(
      String(config.topicAngle || 'guide'),
      baseMacroVars
    ).trim();
    const expandedAudience = applyScenarioTemplateVariables(
      String(config.targetAudience || ''),
      baseMacroVars
    ).trim();
    const expandedKeywords = applyScenarioTemplateVariables(
      String(config.topicSeed || config.topicKeywords || ''),
      baseMacroVars
    ).trim();
    onSubProgress?.(0.45, `Генерация быстрой темы по рубрике «${category}»...`);
    const fastTopic = await generateFastTopic1Iirka({
      topicCategory: category,
      topicAngle: expandedAngle || 'guide',
      targetAudience: expandedAudience,
      topicKeywords: expandedKeywords,
      upstreamContext: handoff.formattedPayloadText,
      userId: cleanUserId,
      signal
    });
    runningContext.topic = fastTopic;
    runningContext.title = fastTopic;
    runningContext.category = category;
    return {
      output: { topic: fastTopic, title: fastTopic, category },
      message: `Быстрая тема сгенерирована (${formatIirkyCount(fastCost)}): «${fastTopic}»`,
      actualCost: fastCost
    };
  }

  if (nodeType === 'ai_generate_text') {
    const downstreamTargets = resolveDownstreamVisualTargets(node.id, allNodes, edges);
    const resolvedAutoFmt: 'v2' | 'rich' =
      runningContext.targetFormatOverride === 'rich'
        ? 'rich'
        : runningContext.targetFormatOverride === 'v2'
        ? 'v2'
        : runningContext.messageFormat === 'rich'
        ? 'rich'
        : runningContext.messageFormat === 'v2'
        ? 'v2'
        : runningContext.detectedFormat === 'rich'
        ? 'rich'
        : 'v2';
    const resolvedMeta = scenarioMeta
      ? {
          ...scenarioMeta,
          messageFormat: (scenarioMeta.messageFormat === 'auto'
            ? resolvedAutoFmt
            : scenarioMeta.messageFormat) as 'v2' | 'rich' | undefined
        }
      : undefined;
    return executeAiGenerateTextNode({
      nodeId: node.id,
      config,
      runningContext,
      handoff,
      baseMacroVars,
      allNodes,
      cleanUserId,
      scenarioMeta: resolvedMeta,
      downstreamTargets,
      onSubProgress,
      signal
    });
  }

  if (nodeType === 'rich_split_parts') {
    const pricing = getPricingConfigFromDb();
    const sourceText = handoff.effectiveText || runningContext.text || '';
    const partsCount = Math.min(10, Math.max(1, Number(config.partsCount || 3)));
    const splitMode: 'ai_semantic' | 'headings_paragraphs' =
      config.splitMode === 'headings_paragraphs' ? 'headings_paragraphs' : 'ai_semantic';
    const keepHeadings =
      config.keepPartHeadings !== false && config.preservePartHeadings !== false;
    onSubProgress?.(0.45, `Разделение Rich-текста на ${partsCount} смысловых частей...`);
    const parts = await splitRichTextIntoParts({
      text: sourceText,
      title: handoff.effectiveTopic || runningContext.title,
      partsCount,
      splitMode,
      preserveHeadings: keepHeadings,
      userId: cleanUserId,
      signal
    });
    runningContext.parts = parts;
    runningContext.keepPartHeadings = keepHeadings;
    runningContext.messageFormat = 'rich';
    runningContext.richAssembled = false;
    const cost = splitMode === 'headings_paragraphs' ? 0 : pricing.scenarioAi.richSplitAi;
    return {
      output: {
        partsCount: parts.length,
        splitMode,
        keepPartHeadings: keepHeadings,
        parts
      },
      message: `Rich-текст разделен по смыслу на ${parts.length} ч.`,
      actualCost: cost
    };
  }

  if (nodeType === 'ai_generate_image_prompt') {
    const partsInCtx: ScenarioRichPart[] =
      Array.isArray(handoff.effectiveParts) && handoff.effectiveParts.length > 0
        ? handoff.effectiveParts
        : Array.isArray(runningContext.parts)
        ? runningContext.parts
        : [];

    const shouldProcessParts =
      partsInCtx.length > 0 &&
      config.promptSourceMode !== 'whole_post' &&
      (config.promptSourceMode === 'per_part' ||
        config.promptSourceMode === 'each_rich_part' ||
        config.handoffMode === 'parts_stream' ||
        partsInCtx.length > 1);

    const rawVisualStyle = String(
      config.promptVisualStyle || config.visualStylePreset || config.styleHint || ''
    );
    const rawNegativeHint = String(config.negativeHint || '');
    const rawExtra = String(config.promptExtraNotes || config.userPrompt || '');
    const downstreamTargets = resolveDownstreamVisualTargets(node.id, allNodes, edges);

    if (shouldProcessParts) {
      const updatedParts: ScenarioRichPart[] = [];
      for (let pIdx = 0; pIdx < partsInCtx.length; pIdx++) {
        throwIfAborted(signal);
        const part = partsInCtx[pIdx];
        onSubProgress?.(
          Math.min(0.92, 0.2 + (pIdx / partsInCtx.length) * 0.72),
          `Генерация промпта картинки (${downstreamTargets.targetFunctionMode}) для части ${pIdx + 1} из ${partsInCtx.length}...`
        );
        const partMacroVars = buildScenarioMacroContext(runningContext, handoff, {
          text: part.text,
          partHeading: part.heading,
          partText: part.text,
          partIndex: part.index
        });
        const customInstr = applyScenarioTemplateVariables(rawExtra, partMacroVars).trim();
        const expandedVisualStyle = applyScenarioTemplateVariables(rawVisualStyle, partMacroVars).trim();
        const expandedNegative = applyScenarioTemplateVariables(rawNegativeHint, partMacroVars).trim();
        const partPrompt = await generateImagePrompt1Iirka({
          sourceTitle: part.heading || `${handoff.effectiveTopic} (часть ${part.index})`,
          sourceText: part.text,
          visualStylePreset: expandedVisualStyle,
          negativeHint: expandedNegative,
          customInstruction: customInstr,
          targetFunctionMode: downstreamTargets.targetFunctionMode,
          aspectRatio: downstreamTargets.aspectRatio,
          mediaType: downstreamTargets.mediaType,
          partIndex: part.index,
          isPerPart: true,
          userId: cleanUserId,
          signal
        });
        updatedParts.push({ ...part, imagePrompt: partPrompt });
      }
      const pricing = getPricingConfigFromDb();
      const totalPromptCost = updatedParts.length * pricing.scenarioAi.imagePromptPerItem;
      runningContext.parts = updatedParts;
      runningContext.imagePrompt = updatedParts[0]?.imagePrompt || '';
      return {
        output: {
          prompt: updatedParts[0]?.imagePrompt || '',
          imagePrompt: updatedParts[0]?.imagePrompt || '',
          targetFunctionMode: downstreamTargets.targetFunctionMode,
          partPrompts: updatedParts.map((p) => ({
            index: p.index,
            heading: p.heading,
            prompt: p.imagePrompt
          })),
          parts: updatedParts
        },
        message: `Сгенерированы промпты картинок (${downstreamTargets.targetFunctionMode}) для ${updatedParts.length} частей Rich (${formatIirkyCount(totalPromptCost)})`,
        actualCost: totalPromptCost
      };
    }

    const wholePostMacroVars = buildScenarioMacroContext(runningContext, handoff, {
      text: handoff.formattedPayloadText || handoff.effectiveText
    });
    const customInstr = applyScenarioTemplateVariables(rawExtra, wholePostMacroVars).trim();
    const expandedVisualStyle = applyScenarioTemplateVariables(rawVisualStyle, wholePostMacroVars).trim();
    const expandedNegative = applyScenarioTemplateVariables(rawNegativeHint, wholePostMacroVars).trim();
    onSubProgress?.(
      0.45,
      `Создание промпта для генерации изображения (${downstreamTargets.targetFunctionMode})...`
    );
    const generatedPrompt = await generateImagePrompt1Iirka({
      sourceTitle: handoff.effectiveTopic || runningContext.title,
      sourceText: handoff.formattedPayloadText || runningContext.text,
      visualStylePreset: expandedVisualStyle,
      negativeHint: expandedNegative,
      customInstruction: customInstr,
      targetFunctionMode: downstreamTargets.targetFunctionMode,
      aspectRatio: downstreamTargets.aspectRatio,
      mediaType: downstreamTargets.mediaType,
      isPerPart: false,
      userId: cleanUserId,
      signal
    });
    const pricing = getPricingConfigFromDb();
    const promptCost = pricing.scenarioAi.imagePromptPerItem;
    runningContext.imagePrompt = generatedPrompt;
    return {
      output: {
        prompt: generatedPrompt,
        imagePrompt: generatedPrompt,
        targetFunctionMode: downstreamTargets.targetFunctionMode
      },
      message: `Промпт для генерации картинки (${downstreamTargets.targetFunctionMode}) создан (${formatIirkyCount(promptCost)})`,
      actualCost: promptCost
    };
  }

  // Rich per-part visual blocks: rich_part_image, rich_part_slideshow, rich_part_collage
  if (
    nodeType === 'rich_part_image' ||
    nodeType === 'rich_part_slideshow' ||
    nodeType === 'rich_part_collage'
  ) {
    return executeRichPartVisualNode({
      nodeType,
      config,
      runningContext,
      handoff,
      cleanUserId,
      settings,
      onSubProgress,
      signal
    });
  }

  if (nodeType === 'rich_assemble_post') {
    const rawAssembleSig = String(config.signature || runningContext.signature || '');
    const effectiveSignature = applyScenarioTemplateVariables(rawAssembleSig, baseMacroVars).trim();
    return executeRichAssemblePostNode({
      config,
      runningContext,
      effectiveSignature
    });
  }

  // Standard Image Generation Node
  if (
    nodeType === 'ai_generate_image' ||
    nodeType === 'ai_generate_image_with_text' ||
    nodeType === 'ai_generate_image_free' ||
    nodeType === 'ai_generate_image_no_text'
  ) {
    return executeAiImageNode({
      nodeType,
      config,
      runningContext,
      handoff,
      cleanUserId,
      settings,
      scenarioMeta,
      onSubProgress,
      onCardGenerated,
      resumeGeneratedUrls,
      signal
    });
  }

  // Dedicated v2 Media Attachments (7 types) + legacy format_media
  if (nodeType === 'v2_media_attachment' || nodeType === 'format_media') {
    const kind =
      nodeType === 'v2_media_attachment'
        ? config.v2AttachmentKind || 'photo'
        : config.mediaType || runningContext.mediaType || 'photo';

    const attachFromCfg: string[] = Array.isArray(config.attachmentUrls)
      ? config.attachmentUrls.map((u: any) => String(u || '').trim()).filter(Boolean)
      : [];
    const filesFromCfg: string[] = Array.isArray(config.v2Files)
      ? config.v2Files.map((f: any) => String(f?.url || '').trim()).filter(Boolean)
      : [];
    const urlsFromCfg: string[] = Array.isArray(config.imageUrls)
      ? config.imageUrls.map((u: any) => String(u || '').trim()).filter(Boolean)
      : [];
    const singleCfg = config.imageUrl ? [String(config.imageUrl).trim()] : [];

    const resolvedUrls =
      attachFromCfg.length > 0
        ? attachFromCfg
        : filesFromCfg.length > 0
        ? filesFromCfg
        : urlsFromCfg.length > 0
        ? urlsFromCfg
        : singleCfg.length > 0
        ? singleCfg
        : Array.isArray(runningContext.imageUrls) && runningContext.imageUrls.length > 0
        ? runningContext.imageUrls
        : runningContext.imageUrl
        ? [runningContext.imageUrl]
        : [];

    if (kind === 'voice') {
      runningContext.attachmentType = 'voice';
      runningContext.audioFormat = 'voice';
    } else if (
      kind === 'video' ||
      kind === 'video_note' ||
      kind === 'audio' ||
      kind === 'document' ||
      kind === 'album' ||
      kind === 'photo'
    ) {
      runningContext.attachmentType = kind;
      if (kind === 'audio') runningContext.audioFormat = 'audio';
    } else {
      runningContext.attachmentType = resolvedUrls.length > 1 ? 'album' : 'photo';
    }

    runningContext.mediaType = kind;
    runningContext.imageUrls = resolvedUrls;
    if (resolvedUrls[0]) runningContext.imageUrl = resolvedUrls[0];
    if (config.audioTitle !== undefined) {
      runningContext.audioTitle = applyScenarioTemplateVariables(
        String(config.audioTitle || ''),
        baseMacroVars
      ).trim();
    }
    if (config.audioPerformer !== undefined) {
      runningContext.audioPerformer = applyScenarioTemplateVariables(
        String(config.audioPerformer || ''),
        baseMacroVars
      ).trim();
    }
    if (config.protectContent !== undefined) {
      runningContext.protectContent = Boolean(config.protectContent);
    }
    const expandedCaption = String(config.captionText || '').trim()
      ? applyScenarioTemplateVariables(String(config.captionText).trim(), baseMacroVars).trim()
      : '';
    if (!String(runningContext.text || '').trim() && expandedCaption) {
      runningContext.text = expandedCaption;
    }

    const kindNames: Record<string, string> = {
      photo: 'Фото',
      album: 'Медиа-альбом',
      video: 'Видео',
      video_note: 'Видео-кружок',
      audio: 'Аудио',
      voice: 'Голосовое сообщение',
      document: 'Файлы / документы',
      slideshow: 'Слайдер Rich',
      collage: 'Коллаж Rich'
    };

    return {
      output: {
        mediaType: kind,
        attachmentKind: kind,
        attachmentUrls: resolvedUrls,
        attachmentType: runningContext.attachmentType,
        audioFormat: runningContext.audioFormat,
        audioTitle: runningContext.audioTitle || '',
        audioPerformer: runningContext.audioPerformer || '',
        protectContent: Boolean(runningContext.protectContent),
        captionText: expandedCaption,
        imageUrl: resolvedUrls[0] || '',
        imageUrls: resolvedUrls
      },
      message: `Вложение «${kindNames[kind] || kind}» подготовлено (${resolvedUrls.length} файл.)`,
      actualCost: 0
    };
  }

  if (nodeType === 'format_inline_buttons') {
    const activeFmtForButtons: 'v2' | 'rich' =
      scenarioMeta?.messageFormat === 'rich' || runningContext.messageFormat === 'rich'
        ? 'rich'
        : 'v2';
    if (
      activeFmtForButtons === 'v2' &&
      (runningContext.attachmentType === 'album' || isV2AlbumScenario(allNodes, 'v2'))
    ) {
      runningContext.inlineButtons = [];
      return {
        output: { inlineButtons: [], skippedDueToV2Album: true },
        message: 'Инлайн-кнопки пропущены: Telegram не поддерживает кнопки для медиа-альбома в формате v2',
        actualCost: 0
      };
    }

    const expandButtonsRows = (rows: any): any[] =>
      Array.isArray(rows)
        ? rows.map((row) =>
            Array.isArray(row)
              ? row.map((btn: any) => ({
                  ...btn,
                  text: applyScenarioTemplateVariables(String(btn?.text || ''), baseMacroVars).trim(),
                  url: applyScenarioTemplateVariables(String(btn?.url || ''), baseMacroVars).trim()
                }))
              : row
          )
        : [];

    if (config.buttonsMode === 'ai_from_post') {
      const perRowNum = Number(config.aiButtonsPerRow || 1);
      const rawCustomInstr = String(
        config.aiButtonsCustomInstruction || config.aiButtonsTone || ''
      ).trim();
      const rawTone = String(config.aiButtonsTone || '').trim();
      const rawDefaultUrl = String(
        config.defaultButtonUrl || config.aiButtonsDefaultUrl || 'https://t.me/IIrkiBot'
      ).trim();
      const expandedTargetUrls = Array.isArray(config.aiButtonUrls)
        ? config.aiButtonUrls.map((u: any) =>
            applyScenarioTemplateVariables(String(u || ''), baseMacroVars).trim()
          )
        : undefined;
      const generatedRows = await generateInlineButtonsFromPost1Iirka({
        postTitle: handoff.effectiveTopic || runningContext.title,
        postText: handoff.effectiveText || runningContext.text,
        buttonsCount: config.aiButtonsCount || 2,
        buttonsPerRow: perRowNum === 3 ? 3 : perRowNum === 2 ? 2 : 1,
        layoutRule: config.aiButtonsLayoutRule || undefined,
        customInstruction: rawCustomInstr
          ? applyScenarioTemplateVariables(rawCustomInstr, baseMacroVars).trim()
          : undefined,
        defaultUrl: applyScenarioTemplateVariables(rawDefaultUrl, baseMacroVars).trim() || 'https://t.me/IIrkiBot',
        targetUrls: expandedTargetUrls,
        existingRows: expandButtonsRows(config.inlineButtons),
        tone: rawTone ? applyScenarioTemplateVariables(rawTone, baseMacroVars).trim() : undefined,
        userId: cleanUserId,
        signal
      });
      const pricing = getPricingConfigFromDb();
      const btnCost = pricing.textAi.inlineButtons;
      runningContext.inlineButtons = generatedRows;
      return {
        output: { inlineButtons: generatedRows, generatedByAi: true },
        message: `Инлайн-кнопки сгенерированы по тексту поста (${generatedRows.flat().length} шт., ${formatIirkyCount(btnCost)})`,
        actualCost: btnCost
      };
    }

    const buttons = expandButtonsRows(config.inlineButtons || []);
    runningContext.inlineButtons = buttons;
    return {
      output: { inlineButtons: buttons },
      message: `Инлайн-кнопки прикреплены (${buttons.length} рядов)`,
      actualCost: 0
    };
  }

  if (nodeType === 'format_beauty_post') {
    const activeFmt: 'v2' | 'rich' =
      (config.messageFormat || scenarioMeta?.messageFormat || runningContext.messageFormat) === 'rich'
        ? 'rich'
        : 'v2';
    return executeBeautyPostNode({
      config,
      runningContext,
      handoff,
      allNodes,
      cleanUserId,
      scenarioFormat: activeFmt,
      onSubProgress,
      signal
    });
  }

  if (nodeType === 'format_signature') {
    const rawSig = String(config.signature || '');
    const sig = applyScenarioTemplateVariables(rawSig, baseMacroVars).trim();
    runningContext.signature = sig;
    return {
      output: { signature: sig },
      message: 'Подпись и ссылки применены',
      actualCost: 0
    };
  }

  if (nodeType === 'logic_filter') {
    const evalRes = evaluateLogicFilterNode(config, runningContext);
    return {
      output: {
        passed: evalRes.passed,
        branch: evalRes.branch,
        summary: evalRes.details.join('; '),
        conditionDetails: evalRes.details
      },
      message: evalRes.passed
        ? `Условие выполнено -> переход по ветке «Да» (${evalRes.details.join('; ')})`
        : `Условие не выполнено -> переход по ветке «Нет» (${evalRes.details.join('; ')})`,
      actualCost: 0,
      branchTaken: evalRes.branch
    };
  }

  if (nodeType === 'logic_delay') {
    const mins = Math.max(1, Number(config.delayMinutes || 15));
    runningContext.extraDelayMinutes = (Number(runningContext.extraDelayMinutes) || 0) + mins;
    return {
      output: { delayMinutes: mins },
      message: `Добавлена пауза ${mins} мин.`,
      actualCost: 0
    };
  }

  // Unified Publish Node + Legacy save_draft & publish_telegram
  if (
    nodeType === 'publish_post' ||
    nodeType === 'publish_telegram' ||
    nodeType === 'save_draft'
  ) {
    const resolvedAutoPubFmt: 'v2' | 'rich' =
      runningContext.targetFormatOverride === 'rich'
        ? 'rich'
        : runningContext.targetFormatOverride === 'v2'
        ? 'v2'
        : runningContext.messageFormat === 'rich'
        ? 'rich'
        : runningContext.messageFormat === 'v2'
        ? 'v2'
        : runningContext.detectedFormat === 'rich'
        ? 'rich'
        : 'v2';
    const resolvedMeta = scenarioMeta
      ? {
          ...scenarioMeta,
          messageFormat: (scenarioMeta.messageFormat === 'auto'
            ? resolvedAutoPubFmt
            : scenarioMeta.messageFormat) as 'v2' | 'rich' | undefined
        }
      : undefined;
    return executePublishPostNode({
      nodeType,
      config,
      runningContext,
      cleanUserId,
      isTestRun,
      allowLivePublishInTest,
      runStartedAt: runStartedAt || (runningContext.runStartedAt ? new Date(runningContext.runStartedAt) : new Date()),
      scenarioMeta: resolvedMeta,
      signal
    });
  }

  if (nodeType === 'action_publish_vk') {
    const { executeVkPublishScenarioNode } = await import('../vk/scenario/vkScenarioPublishHelper');
    return executeVkPublishScenarioNode({
      config,
      runningContext,
      cleanUserId,
      isTestRun,
      allowLivePublishInTest,
      runStartedAt: runStartedAt || (runningContext.runStartedAt ? new Date(runningContext.runStartedAt) : new Date())
    });
  }

  if (nodeType === 'action_publish_ok') {
    const { executeOkPublishScenarioNode } = await import('../ok/okScenarioHelper');
    return executeOkPublishScenarioNode({
      config,
      runningContext,
      cleanUserId,
      isTestRun,
      allowLivePublishInTest
    });
  }

  if (nodeType === 'action_publish_dzen') {
    const { executeDzenPublishScenarioNode } = await import('../dzen/dzenScenarioHelper');
    return executeDzenPublishScenarioNode({
      config,
      runningContext,
      cleanUserId,
      isTestRun,
      allowLivePublishInTest
    });
  }

  if (nodeType === 'action_publish_telegraph') {
    const { executeTelegraphPublishScenarioNode } = await import('../telegraph/telegraphScenarioHelper');
    return executeTelegraphPublishScenarioNode({
      config,
      runningContext,
      cleanUserId,
      isTestRun,
      allowLivePublishInTest
    });
  }

  if (nodeType === 'action_publish_livejournal') {
    const { executeLiveJournalPublishScenarioNode } = await import('../livejournal/ljScenarioHelper');
    return executeLiveJournalPublishScenarioNode({
      config,
      runningContext,
      cleanUserId,
      isTestRun,
      allowLivePublishInTest
    });
  }

  if (nodeType === 'action_publish_bastyon') {
    const { executeBastyonPublishScenarioNode } = await import('../bastyon/bastyonScenarioHelper');
    return executeBastyonPublishScenarioNode({
      config,
      runningContext,
      cleanUserId,
      isTestRun,
      allowLivePublishInTest
    });
  }

  if (nodeType === 'action_publish_boosty') {
    const { executeBoostyPublishScenarioNode } = await import('../boosty/boostyScenarioHelper');
    return executeBoostyPublishScenarioNode({
      config,
      runningContext,
      cleanUserId,
      isTestRun,
      allowLivePublishInTest
    });
  }

  if (nodeType === 'trigger_ok_group') {
    const { executeOkGroupTriggerNode } = await import('../ok/okScenarioHelper');
    return executeOkGroupTriggerNode({
      config,
      runningContext,
      cleanUserId,
      scenarioId: scenarioMeta?.id,
      isTestRun
    });
  }

  if (nodeType === 'notify_author') {
    return {
      output: { notified: true },
      message: 'Уведомление автору подготовлено',
      actualCost: 0
    };
  }

  return {
    output: { ok: true },
    message: `Шаг «${node.title}» выполнен`,
    actualCost: 0
  };
}
