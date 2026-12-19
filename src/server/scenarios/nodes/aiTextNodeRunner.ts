import { generateProkhorPrompt, removeMarkdownEscaping } from '../../protalk';
import { enforceParagraphsAndRichBlocks } from '../../formatting/textParagraphFormatter';
import { getPricingConfigFromDb } from '../../pricing/pricingService';
import { ProTalkBotError, throwIfAborted } from '../../protalk/protalkBotTransport';
import { detectAiBotGreetingOrFiller } from '../../protalk/aiGreetingGuard';
import { hasConfiguredV2BeautyStep } from '../../../shared/beautyPostPresets';
import { sanitizeSlopCliches } from '../../../shared/humanPrompts/antiSlopRules';
import { truncateToLastSentenceFit } from '../../../shared/humanPrompts/sentenceClamp';
import { recordTemplateExampleFromGeneration } from '../../templates/templateExampleTracker';
import {
  applyScenarioTemplateVariables,
  buildScenarioMacroContext,
  normalizeRichGeneratedMarkdown,
  ScenarioMacroVars
} from '../scenarioAiHelpers';
import { collectRecentAuthorHistory, hasV2MediaInScenarioChain } from '../scenarioGraphHelpers';
import { buildV2TextStylingContext, runV2BeautyAiPolishPass } from '../styling/beautyPostRunner';
import { resolvePostStyleForScenario } from '../styling/postStylesDb';

export async function executeAiGenerateTextNode(params: {
  nodeId: string;
  config: Record<string, any>;
  runningContext: Record<string, any>;
  handoff: {
    effectiveTopic: string;
    effectiveText: string;
    effectiveSummary: string;
    effectiveImagePrompt: string;
    formattedPayloadText: string;
  };
  baseMacroVars: ScenarioMacroVars;
  allNodes?: any[];
  cleanUserId: string;
  scenarioMeta?: {
    id?: string;
    templateId?: string;
    category?: string;
    messageFormat?: 'v2' | 'rich' | 'auto';
  };
  downstreamTargets: {
    targetFunctionMode: 'func_829' | 'func_621' | 'func_826' | 'func_787' | 'func_791' | 'func_818';
    hasDownstreamImageConsumer: boolean;
  };
  onSubProgress?: (fraction: number, detail: string) => void;
  signal?: AbortSignal;
}): Promise<{ output: Record<string, any>; message: string; actualCost: number }> {
  const {
    config,
    runningContext,
    handoff,
    baseMacroVars,
    allNodes,
    cleanUserId,
    scenarioMeta,
    downstreamTargets,
    onSubProgress,
    signal
  } = params;

  const requestedFormat =
    config.messageFormat && config.messageFormat !== 'auto'
      ? config.messageFormat
      : runningContext.targetFormatOverride && runningContext.targetFormatOverride !== 'auto'
      ? runningContext.targetFormatOverride
      : runningContext.messageFormat && runningContext.messageFormat !== 'auto'
      ? runningContext.messageFormat
      : runningContext.detectedFormat ||
        (runningContext.parsedFromRssFeed
          ? 'v2'
          : scenarioMeta?.messageFormat && scenarioMeta.messageFormat !== 'auto'
          ? scenarioMeta.messageFormat
          : 'v2');
  const format: 'v2' | 'rich' = requestedFormat === 'rich' ? 'rich' : 'v2';
  const v2MediaInfo =
    format === 'v2'
      ? hasV2MediaInScenarioChain(allNodes, runningContext)
      : { hasMedia: false, signatureReserve: 0 };
  const rawConfiguredMax = Number(
    config.maxChars || (format === 'rich' ? 6000 : v2MediaInfo.hasMedia ? 900 : 2500)
  );
  const fullV2Limit = Math.max(400, 4096 - v2MediaInfo.signatureReserve - (v2MediaInfo.signatureReserve > 0 ? 16 : 0));
  const maxLimit =
    format === 'rich'
      ? 32000
      : v2MediaInfo.hasMedia && !(Number(config.maxChars || 0) > 1024)
      ? Math.max(300, 990 - v2MediaInfo.signatureReserve - 16)
      : fullV2Limit;
  const maxChars = Math.min(
    maxLimit,
    Math.max(
      200,
      v2MediaInfo.hasMedia && !config.maxChars && rawConfiguredMax > maxLimit
        ? Math.min(900, maxLimit)
        : rawConfiguredMax
    )
  );
  const expandedTopicCat = applyScenarioTemplateVariables(
    String(config.topicCategory || ''),
    baseMacroVars
  ).trim();
  const topic =
    handoff.effectiveTopic ||
    expandedTopicCat ||
    scenarioMeta?.category ||
    'Экспертный пост';
  const textMacroVars = buildScenarioMacroContext(runningContext, handoff, {
    topic,
    title: topic
  });

  const needImagePrompt = downstreamTargets.hasDownstreamImageConsumer;
  const imagePromptMaxChars =
    downstreamTargets.targetFunctionMode === 'func_829' ||
    downstreamTargets.targetFunctionMode === 'func_791' ||
    downstreamTargets.targetFunctionMode === 'func_818' ||
    downstreamTargets.targetFunctionMode === 'func_826'
      ? 5000
      : 450;

  const rawInstruction = String(config.userPrompt || '').trim();
  const filledPrompt = rawInstruction
    ? applyScenarioTemplateVariables(rawInstruction, textMacroVars).trim()
    : '';
  const rawStyleId = String(config.postStyleId || '').trim();
  const rawStyleTitle = String(config.postStyle || '').trim();
  const isNoneStyle =
    rawStyleId === 'none' ||
    rawStyleTitle.toLowerCase() === 'не выбрано' ||
    (!rawStyleId && !rawStyleTitle);
  const expandedPostStyle = isNoneStyle
    ? 'Не выбрано'
    : applyScenarioTemplateVariables(
        rawStyleTitle || 'Не выбрано',
        textMacroVars
      ).trim();
  const expandedStyleDesc = isNoneStyle
    ? applyScenarioTemplateVariables(
        String(config.stylePromptOverride || config.styleDesc || ''),
        textMacroVars
      ).trim()
    : applyScenarioTemplateVariables(
        String(config.styleDesc || ''),
        textMacroVars
      ).trim();

  const hasV2Beauty = format === 'v2' && hasConfiguredV2BeautyStep(config);
  const v2Styling =
    format === 'v2' && hasV2Beauty
      ? await buildV2TextStylingContext({
          config,
          macroVars: textMacroVars,
          topic,
          cleanUserId
        })
      : null;
  const directResolvedStyle =
    !v2Styling && !isNoneStyle
      ? await resolvePostStyleForScenario({
          styleId: rawStyleId,
          styleTitle: expandedPostStyle,
          stylePromptOverride: applyScenarioTemplateVariables(
            String(config.stylePromptOverride || ''),
            textMacroVars
          ).trim(),
          userId: cleanUserId,
          messageFormat: format
        })
      : null;

  const memLimit =
    config.uniquenessMemoryCount !== undefined
      ? Math.min(30, Math.max(0, Number(config.uniquenessMemoryCount)))
      : 15;
  const uniqueHistory =
    memLimit > 0 ? collectRecentAuthorHistory(cleanUserId).slice(0, memLimit) : [];
  onSubProgress?.(
    format === 'v2' && hasV2Beauty ? 0.22 : 0.45,
    format === 'v2'
      ? hasV2Beauty
        ? 'Шаг 1/2: Генерация основного текста поста v2...'
        : 'Генерация текста поста v2 (без доп. ИИ-оформления)...'
      : 'Написание текста поста (Rich)...'
  );
  const resText = await generateProkhorPrompt(
    'Сегодня',
    topic,
    filledPrompt,
    undefined,
    uniqueHistory,
    {
      title: topic,
      currentText: handoff.effectiveText || '',
      handoffPayload: handoff.formattedPayloadText,
      minChars: config.minChars ? Number(config.minChars) : undefined,
      maxChars,
      hardCeiling: maxLimit,
      hasMediaCaption: v2MediaInfo.hasMedia,
      messageFormat: format,
      postStyle:
        v2Styling?.resolvedStyleTitle ||
        directResolvedStyle?.title ||
        expandedPostStyle ||
        'Не выбрано',
      styleDesc: v2Styling
        ? v2Styling.resolvedStylePrompt
        : directResolvedStyle?.prompt || expandedStyleDesc,
      needImagePrompt,
      imagePromptMaxChars,
      deferBudgetGuard: hasV2Beauty,
      beautyVars: v2Styling
        ? {
            presetTitle: v2Styling.presetTitle,
            presetRules: v2Styling.presetRules,
            headingRule: v2Styling.headingRule,
            formatFlagsRules: v2Styling.formatFlagsRules,
            exampleSection: v2Styling.exampleSection,
            extraWishes: v2Styling.extraWishes
          }
        : undefined,
      structureFlags: {
        includeHeading:
          format === 'v2'
            ? config.includeTopicHeading !== undefined
              ? Boolean(config.includeTopicHeading)
              : config.richIncludeHeadings !== false
            : config.richIncludeHeadings !== false,
        includeLists: config.richIncludeLists !== false,
        includeChecklist: Boolean(config.richIncludeChecklist),
        includeQuotes: Boolean(config.richIncludeQuotes),
        includeSpoilers: Boolean(config.richIncludeSpoilers),
        includeTable: Boolean(config.richIncludeTables),
        includeCallout: Boolean(config.richIncludeCallout),
        includeRichButtons: Boolean(config.richIncludeButtons)
      },
      userId: cleanUserId,
      signal
    }
  );
  throwIfAborted(signal);

  const rawUnescapedPass1 = sanitizeSlopCliches(
    enforceParagraphsAndRichBlocks(
      format === 'rich'
        ? normalizeRichGeneratedMarkdown(resText.content)
        : removeMarkdownEscaping(resText.content),
      format
    )
  );
  const greetingErr1 =
    detectAiBotGreetingOrFiller(resText.content) || detectAiBotGreetingOrFiller(rawUnescapedPass1);
  if (greetingErr1) {
    throw new ProTalkBotError(
      `${greetingErr1} — сценарий отменён, Иирки не списаны.`,
      String(resText.content || '')
    );
  }

  // Code clamp strictly ONLY at Telegram's platform ceiling (maxLimit), never at soft AI target (maxChars)
  let cleanedText =
    format === 'v2'
      ? truncateToLastSentenceFit(rawUnescapedPass1, maxLimit, 'v2')
      : truncateToLastSentenceFit(rawUnescapedPass1, maxLimit, 'rich');
  let beautyPassExecuted = false;

  if (format === 'v2' && hasV2Beauty) {
    const targetMin = config.minChars
      ? Math.min(maxChars, Math.max(150, Number(config.minChars)))
      : Math.max(150, Math.round(maxChars * 0.78));
    const beautyResult = await runV2BeautyAiPolishPass({
      sourceText: rawUnescapedPass1,
      topic: resText.title || topic,
      config,
      macroVars: textMacroVars,
      cleanUserId,
      targetMinChars: targetMin,
      targetMaxChars: maxChars,
      hardCeiling: maxLimit,
      hasMediaCaption: v2MediaInfo.hasMedia,
      v2Styling: v2Styling || undefined,
      onSubProgress,
      signal
    });
    cleanedText = truncateToLastSentenceFit(
      sanitizeSlopCliches(beautyResult.text),
      maxLimit,
      'v2'
    );
    beautyPassExecuted = true;
  }

  const finalGreetingErr = detectAiBotGreetingOrFiller(cleanedText);
  if (finalGreetingErr) {
    throw new ProTalkBotError(
      `${finalGreetingErr} — сценарий отменён, Иирки не списаны.`,
      cleanedText
    );
  }

  const finalTitle = resText.title || topic;
  runningContext.title = finalTitle;
  runningContext.topic = runningContext.topic || finalTitle;
  runningContext.text = cleanedText;
  runningContext.maxChars = maxChars;
  runningContext.messageFormat = format;
  runningContext.includeTitleInPost = false;
  const effectiveStyleId =
    config.postStyleId && String(config.postStyleId) !== 'none'
      ? String(config.postStyleId)
      : runningContext.styleMeta?.styleId;
  const effectiveStyleTitle =
    (v2Styling?.resolvedStyleTitle && v2Styling.resolvedStyleTitle !== 'Не выбрано'
      ? v2Styling.resolvedStyleTitle
      : expandedPostStyle && expandedPostStyle !== 'Не выбрано'
      ? expandedPostStyle
      : undefined) || runningContext.styleMeta?.styleTitle;

  const resolvedScenarioTplId =
    (config.scenarioId && String(config.scenarioId) !== 'none'
      ? String(config.scenarioId)
      : undefined) ||
    runningContext.styleMeta?.scenarioTemplateId ||
    scenarioMeta?.templateId;

  runningContext.styleMeta = {
    ...(runningContext.styleMeta || {}),
    styleId: effectiveStyleId,
    styleTitle: effectiveStyleTitle,
    styleCategory: 'post_style',
    structureId:
      config.v2LayoutPreset && config.v2LayoutPreset !== 'none'
        ? String(config.v2LayoutPreset)
        : config.richLayoutPreset && config.richLayoutPreset !== 'none'
        ? String(config.richLayoutPreset)
        : runningContext.styleMeta?.structureId,
    scenarioTemplateId: resolvedScenarioTplId,
    scenarioId: scenarioMeta?.id || runningContext.styleMeta?.scenarioId,
    messageFormat: format
  };
  void recordTemplateExampleFromGeneration({
    templateIds: [
      effectiveStyleId,
      config.v2LayoutPreset,
      config.richLayoutPreset,
      resolvedScenarioTplId,
      scenarioMeta?.id
    ],
    text: cleanedText
  });
  if (config.linkPreviewEnabled !== undefined) {
    runningContext.linkPreviewEnabled = config.linkPreviewEnabled;
  }
  if (config.linkPreviewAboveText !== undefined) {
    runningContext.linkPreviewAboveText = Boolean(config.linkPreviewAboveText);
  }
  if (resText.imagePrompt) runningContext.imagePrompt = resText.imagePrompt;

  const pricing = getPricingConfigFromDb();
  const actualCost =
    format === 'rich'
      ? pricing.scenarioAi.textGeneration
      : beautyPassExecuted
      ? pricing.scenarioAi.textGenerationV2
      : pricing.scenarioAi.textGeneration;

  return {
    output: {
      title: finalTitle,
      topic: runningContext.topic,
      text: cleanedText,
      messageFormat: format,
      v2BeautyApplied: beautyPassExecuted,
      linkPreviewEnabled: runningContext.linkPreviewEnabled !== false,
      linkPreviewAboveText: runningContext.linkPreviewAboveText === true,
      includeTitleInPost: false,
      imagePrompt: resText.imagePrompt
    },
    message:
      format === 'rich'
        ? `Текст поста (Rich) сгенерирован: ${cleanedText.length} симв.`
        : beautyPassExecuted
        ? `Текст v2 сгенерирован и оформлен в 2 шага ИИ: ${cleanedText.length} симв.`
        : `Текст v2 сгенерирован (1 шаг без доп. оформления): ${cleanedText.length} симв.`,
    actualCost
  };
}
