import { DB, getDefaultChannelIdentifier } from '../db';
import { prepareRichMarkdown } from '../telegramRich';
import { normalizeProTalkMediaUrl } from '../../constants/proTalkStorage';
import { enforceParagraphsAndRichBlocks } from '../formatting/textParagraphFormatter';
import { sendPromptToTelegram } from '../telegram';
import {
  resolveImageNodeFnMode,
  executeRichPartVisualNode
} from './runners/scenarioVisualRunner';
import { ScenarioConditionRule, ScenarioRichPart } from '../../types';
import { syncPublishedPostToPlatformBlog } from '../social/blogFeedSyncHelper';
import { applyScenarioTemplateVariables, buildScenarioMacroContext } from './scenarioAiHelpers';
import { throwIfAborted } from '../protalk/protalkBotTransport';
import { hasTitleOrHeadingInBody } from '../../utils/formatting/postTitleAndTagHelpers';
import { truncateToLastSentenceFit } from '../../shared/humanPrompts/sentenceClamp';
import { sanitizeSlopCliches } from '../../shared/humanPrompts/antiSlopRules';
import { recordTemplateExampleFromGeneration } from '../templates/templateExampleTracker';
import {
  isVisualGeneratorNodeType,
  computeSingleNodeExecutionCost,
  collectRecentAuthorHistory,
  formatZonedDateTimeLocalInput,
  computeDynamicPublishSchedule
} from './schedule/scenarioPublishSchedule';

export {
  resolveImageNodeFnMode,
  executeRichPartVisualNode,
  isVisualGeneratorNodeType,
  computeSingleNodeExecutionCost,
  collectRecentAuthorHistory,
  formatZonedDateTimeLocalInput,
  computeDynamicPublishSchedule
};

/**
 * Собирает части Rich-сообщения (1..10) со встроенными картинками, слайдерами и коллажами в единый Rich Markdown
 */
export function assembleRichPartsIntoMessage(params: {
  title?: string;
  parts: ScenarioRichPart[];
  fallbackText?: string;
  includeTitle?: boolean;
  includePartHeadings?: boolean;
  headingLevel?: 'h1' | 'h2' | 'h3';
  separator?: 'blank_line' | 'blank' | 'divider' | 'line' | 'space' | 'none';
  signature?: string;
  attachSignature?: boolean;
  coverUrl?: string;
}): string {
  const { parts } = params;
  const isCompactSep = params.separator === 'none' || params.separator === 'space';

  if (!Array.isArray(parts) || parts.length === 0) {
    let base = params.fallbackText || '';
    if (params.includeTitle && params.title && !hasTitleOrHeadingInBody(base, params.title)) {
      base = `# ${params.title.trim()}\n\n${base}`.trim();
    }
    if (params.attachSignature && params.signature?.trim()) {
      base = `${base}\n\n${params.signature.trim()}`.trim();
    }
    return prepareRichMarkdown(base, {
      attachmentUrl: params.coverUrl,
      preserveCompactSpacing: isCompactSep
    }).slice(0, 32000);
  }

  const hPrefix =
    params.headingLevel === 'h1' ? '#' : params.headingLevel === 'h3' ? '###' : '##';
  const blocks: string[] = [];

  const firstPartProbe = [parts[0]?.heading ? `# ${parts[0].heading}` : '', parts[0]?.text || '']
    .filter(Boolean)
    .join('\n');
  if (params.includeTitle !== false && params.title?.trim() && !hasTitleOrHeadingInBody(firstPartProbe, params.title)) {
    blocks.push(`# ${params.title.trim().replace(/^#+\s*/, '')}`);
  }

  const buildVisualTag = (part: ScenarioRichPart): string => {
    const urls = (part.imageUrls || [])
      .map((u) => normalizeProTalkMediaUrl(String(u || '').trim()))
      .filter(Boolean);
    if (urls.length === 0 || part.visualType === 'none') return '';
    if (part.visualType === 'slideshow' && urls.length >= 2) {
      return `<tg-slideshow>\n${urls.map((u) => `![](${u})`).join('\n')}\n</tg-slideshow>`;
    }
    if (part.visualType === 'collage' && urls.length >= 2) {
      return `<tg-collage>\n${urls.map((u) => `![](${u})`).join('\n')}\n</tg-collage>`;
    }
    return `![](${urls[0]})`;
  };

  const allowHeadings = params.includePartHeadings !== false;

  parts.forEach((part) => {
    const cleanHeadingText = part.heading?.trim()
      ? part.heading.trim().replace(/^#+\s*/, '')
      : '';
    const headingLine = allowHeadings && cleanHeadingText ? `${hPrefix} ${cleanHeadingText}` : '';
    const visualBlock = buildVisualTag(part);
    let bodyText = String(part.text || '').trim();

    if (!allowHeadings) {
      bodyText = bodyText.replace(/^#{1,4}\s+[^\n]+\n*/gm, '').trim();
    } else if (cleanHeadingText) {
      const escaped = cleanHeadingText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      bodyText = bodyText
        .replace(new RegExp(`^(?:#{1,4}\\s+|\\*\\*)?${escaped}(?:\\*\\*)?\\s*\\n*`, 'i'), '')
        .trim();
    }

    const pos = part.visualPosition || 'after_heading';
    const sub: string[] = [];
    if (pos === 'before_heading' || pos === 'before_text') {
      if (visualBlock) sub.push(visualBlock);
      if (headingLine) sub.push(headingLine);
      if (bodyText) sub.push(bodyText);
    } else if (pos === 'after_text') {
      if (headingLine) sub.push(headingLine);
      if (bodyText) sub.push(bodyText);
      if (visualBlock) sub.push(visualBlock);
    } else {
      if (headingLine) sub.push(headingLine);
      if (visualBlock) sub.push(visualBlock);
      if (bodyText) sub.push(bodyText);
    }

    const joined = sub.filter(Boolean).join('\n\n');
    if (joined) blocks.push(joined);
  });

  const sep =
    params.separator === 'divider' || params.separator === 'line'
      ? '\n\n---\n\n'
      : isCompactSep
      ? '\n'
      : '\n\n';
  let combined = blocks.join(sep);

  if (params.attachSignature && params.signature?.trim()) {
    combined = `${combined}\n\n${params.signature.trim()}`.trim();
  }

  return prepareRichMarkdown(combined, {
    attachmentUrl: params.coverUrl && !combined.includes(params.coverUrl) ? params.coverUrl : undefined,
    preserveCompactSpacing: isCompactSep
  }).slice(0, 32000);
}

/**
 * Проверка условий блока logic_filter (если / иначе)
 */
export function evaluateLogicFilterNode(
  config: Record<string, any>,
  runningContext: Record<string, any>
): { passed: boolean; branch: 'yes' | 'no'; details: string[] } {
  const rules: ScenarioConditionRule[] =
    Array.isArray(config?.conditionRules) && config.conditionRules.length > 0
      ? config.conditionRules
      : [
          {
            id: 'default_rule',
            field: (config?.filterCondition as any) || 'has_media',
            value: config?.filterValue || 'true'
          }
        ];

  const isOrMode = config?.conditionLogic === 'or' || config?.conditionLogic === 'any';
  const text = String(runningContext.text || '');
  const lowerText = text.toLowerCase();
  const hasEmbeddedRichMedia = /<(?:tg-slideshow|tg-collage)>[\s\S]*?<\/(?:tg-slideshow|tg-collage)>|!\[[^\]]*\]\(https?:\/\/[^\s)]+\)/i.test(
    text
  );
  const hasMedia = Boolean(
    hasEmbeddedRichMedia ||
      runningContext.imageUrl ||
      (Array.isArray(runningContext.imageUrls) && runningContext.imageUrls.length > 0) ||
      (Array.isArray(runningContext.parts) &&
        runningContext.parts.some((p: ScenarioRichPart) => (p.imageUrls || []).length > 0))
  );
  const partsCount = Array.isArray(runningContext.parts) ? runningContext.parts.length : 0;
  const jsDay = new Date().getDay();
  const isoDay = jsDay === 0 ? 7 : jsDay;

  const outcomes: boolean[] = [];
  const details: string[] = [];

  const macroVars = buildScenarioMacroContext(runningContext);
  for (const rule of rules) {
    const val = applyScenarioTemplateVariables(String(rule.value || '').trim(), macroVars).trim();
    let ok = true;
    switch (rule.field) {
      case 'has_media':
      case 'has_image': {
        const expected = val !== 'false';
        ok = expected ? hasMedia : !hasMedia;
        details.push(`Наличие медиа: ${ok ? 'да' : 'нет'}`);
        break;
      }
      case 'no_media': {
        ok = !hasMedia;
        details.push(`Медиа отсутствует: ${ok ? 'да' : 'нет'}`);
        break;
      }
      case 'has_text':
        ok = text.trim().length > 0;
        details.push(`Наличие текста: ${ok ? 'да' : 'нет'}`);
        break;
      case 'text_length_gte':
      case 'text_length_gt': {
        const minLen = Number(val || 300);
        ok = text.length >= minLen;
        details.push(`Длина текста (${text.length}) >= ${minLen}: ${ok ? 'да' : 'нет'}`);
        break;
      }
      case 'text_length_lte':
      case 'text_length_lt': {
        const maxLen = Number(val || 4096);
        ok = text.length <= maxLen;
        details.push(`Длина текста (${text.length}) <= ${maxLen}: ${ok ? 'да' : 'нет'}`);
        break;
      }
      case 'contains_keyword': {
        const keywords = val
          .split(',')
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean);
        ok = keywords.length > 0 ? keywords.some((kw) => lowerText.includes(kw)) : true;
        details.push(`Содержит [${keywords.join(', ') || val}]: ${ok ? 'да' : 'нет'}`);
        break;
      }
      case 'not_contains_keyword': {
        const stopWords = val
          .split(',')
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean);
        ok = stopWords.length > 0 ? stopWords.every((sw) => !lowerText.includes(sw)) : true;
        details.push(`Не содержит [${stopWords.join(', ') || val}]: ${ok ? 'да' : 'нет'}`);
        break;
      }
      case 'day_of_week_in':
      case 'day_of_week': {
        const allowed = val
          .split(',')
          .map((s) => Number(s.trim()))
          .filter((n) => n >= 1 && n <= 7);
        ok = allowed.length > 0 ? allowed.includes(isoDay) : true;
        details.push(`День недели (${isoDay}) в списке [${allowed.join(', ')}]: ${ok ? 'да' : 'нет'}`);
        break;
      }
      case 'rich_parts_gte':
      case 'parts_count_gte': {
        const minParts = Number(val || 2);
        ok = partsCount >= minParts;
        details.push(`Частей Rich (${partsCount}) >= ${minParts}: ${ok ? 'да' : 'нет'}`);
        break;
      }
      default:
        ok = true;
    }
    outcomes.push(ok);
  }

  const passed = isOrMode ? outcomes.some(Boolean) : outcomes.every(Boolean);

  return {
    passed,
    branch: passed ? 'yes' : 'no',
    details
  };
}

// executeRichPartVisualNode is re-exported from ./runners/scenarioVisualRunner

export function hasV2MediaInScenarioChain(
  nodes?: any[],
  runningContext?: Record<string, any>
): { hasMedia: boolean; signatureReserve: number } {
  const activeNodes = Array.isArray(nodes) ? nodes.filter((n) => n && n.enabled !== false) : [];
  const hasNodeMedia = activeNodes.some((n) => {
    if (isVisualGeneratorNodeType(n.type)) return true;
    if (n.type === 'v2_media_attachment' || n.type === 'format_media') {
      const kind = String(n.config?.v2AttachmentKind || n.config?.mediaType || 'photo');
      return kind !== 'none' && kind !== 'video_note';
    }
    return false;
  });
  const hasCtxMedia = Boolean(
    runningContext?.imageUrl ||
      (Array.isArray(runningContext?.imageUrls) && runningContext!.imageUrls.length > 0) ||
      (Array.isArray(runningContext?.attachmentUrls) && runningContext!.attachmentUrls.length > 0) ||
      (runningContext?.attachmentType && !['none', 'video_note'].includes(runningContext.attachmentType))
  );
  const sigNode = activeNodes.find((n) => n.type === 'format_signature');
  const pubNode = activeNodes.find((n) => n.type === 'publish_post' || n.type === 'publish_telegram');
  const sigText = String(sigNode?.config?.signature || pubNode?.config?.signature || runningContext?.signature || '').trim();
  return { hasMedia: hasNodeMedia || hasCtxMedia, signatureReserve: sigText ? Math.min(250, sigText.length + 4) : 0 };
}

export function clampV2MediaCaptionText(rawText: string, maxCharsLimit = 1024): string {
  const clean = sanitizeSlopCliches(String(rawText || '').trim());
  if (!clean) return '';
  return truncateToLastSentenceFit(clean, maxCharsLimit, 'v2');
}

export async function executePublishPostNode(params: {
  nodeType: string;
  config: Record<string, any>;
  runningContext: Record<string, any>;
  cleanUserId: string;
  isTestRun: boolean;
  allowLivePublishInTest?: boolean;
  runStartedAt: Date;
  scenarioMeta?: { id?: string; name?: string; category?: string; topicCategory?: string; targetChannels?: string[]; messageFormat?: 'v2' | 'rich' };
  signal?: AbortSignal;
}): Promise<{ output: Record<string, any>; message: string; actualCost: number }> {
  const { nodeType, config, runningContext, cleanUserId, isTestRun, allowLivePublishInTest, runStartedAt, scenarioMeta, signal } = params;
  throwIfAborted(signal);
  const effectiveConfig = { ...config };
  if (nodeType === 'save_draft' && !effectiveConfig.publishTimingMode) effectiveConfig.publishTimingMode = 'draft_only';
  else if (nodeType === 'publish_telegram' && !effectiveConfig.publishTimingMode) effectiveConfig.publishTimingMode = 'immediate';

  const upstreamDelayMins = Number(runningContext.extraDelayMinutes) || 0;
  if (upstreamDelayMins > 0) {
    if (effectiveConfig.publishTimingMode === 'delay_after_start') {
      effectiveConfig.delayMinutesAfterStart =
        (Number(effectiveConfig.delayMinutesAfterStart ?? effectiveConfig.publishDelayMinutes ?? 0) || 0) + upstreamDelayMins;
    } else if (effectiveConfig.publishTimingMode === 'immediate' && effectiveConfig.applyUpstreamDelay === true) {
      effectiveConfig.publishTimingMode = 'delay_after_start';
      effectiveConfig.delayHours = 0;
      effectiveConfig.delayMinutesAfterStart = upstreamDelayMins;
    }
  }

  const defaultChan = getDefaultChannelIdentifier();
  const explicitEmptyDraft =
    effectiveConfig.publishTimingMode === 'draft_only' &&
    Array.isArray(effectiveConfig.channels) &&
    effectiveConfig.channels.length === 0 &&
    !effectiveConfig.channelId;

  const targetChannels: string[] = explicitEmptyDraft
    ? []
    : Array.isArray(effectiveConfig.channels) && effectiveConfig.channels.length > 0
    ? effectiveConfig.channels
    : effectiveConfig.channelId
    ? [effectiveConfig.channelId]
    : Array.isArray(scenarioMeta?.targetChannels) && scenarioMeta!.targetChannels!.length > 0
    ? scenarioMeta!.targetChannels!
    : [defaultChan];

  const activeFormat: 'v2' | 'rich' =
    (effectiveConfig.messageFormat ||
      runningContext.messageFormat ||
      scenarioMeta?.messageFormat ||
      'v2') === 'rich'
      ? 'rich'
      : 'v2';

  let finalPostText = enforceParagraphsAndRichBlocks(
    String(runningContext.text || '').trim(),
    activeFormat
  );
  const shouldIncludeAssemblyTitle =
    effectiveConfig.includeMainTitle !== undefined
      ? Boolean(effectiveConfig.includeMainTitle)
      : effectiveConfig.includeTopicHeading !== undefined
      ? Boolean(effectiveConfig.includeTopicHeading)
      : effectiveConfig.includeTitleInPost === true;
  const includeTitleInPost = false;

  if (
    activeFormat === 'rich' &&
    Array.isArray(runningContext.parts) &&
    runningContext.parts.length > 0 &&
    !runningContext.richAssembled
  ) {
    const hasPartImages = runningContext.parts.some(
      (p: any) => Array.isArray(p?.imageUrls) && p.imageUrls.length > 0
    );
    finalPostText = assembleRichPartsIntoMessage({
      title: runningContext.title || runningContext.topic,
      parts: runningContext.parts,
      fallbackText: finalPostText,
      includeTitle: shouldIncludeAssemblyTitle,
      includePartHeadings: runningContext.keepPartHeadings !== false,
      signature: effectiveConfig.signature || runningContext.signature || '',
      attachSignature: false,
      coverUrl: !hasPartImages && runningContext.imageUrl ? String(runningContext.imageUrl).trim() : undefined
    });
    runningContext.text = finalPostText;
  } else if (
    activeFormat === 'rich' &&
    !runningContext.richAssembled &&
    Array.isArray(runningContext.imageUrls) &&
    runningContext.imageUrls.length > 1
  ) {
    const richTag = runningContext.mediaType === 'collage' ? 'tg-collage' : 'tg-slideshow';
    const hasAnyMultiRichTag = /<(?:tg-slideshow|tg-collage)>[\s\S]*?<\/(?:tg-slideshow|tg-collage)>/i.test(
      finalPostText
    );
    if (!hasAnyMultiRichTag) {
      const normalizedImgs = runningContext.imageUrls
        .map((u: string) => normalizeProTalkMediaUrl(String(u || '').trim()))
        .filter((u: string) => Boolean(u) && !finalPostText.includes(u));
      if (normalizedImgs.length >= 2) {
        const tagBlock = `<${richTag}>\n${normalizedImgs
          .map((u: string) => `![](${u})`)
          .join('\n')}\n</${richTag}>`;
        finalPostText = `${tagBlock}\n\n${finalPostText}`.trim();
        runningContext.text = finalPostText;
      }
    }
  }

  const finalTitle =
    runningContext.title || runningContext.topic || scenarioMeta?.name || 'Пост из сценария';
  if (!finalPostText) {
    finalPostText = String(runningContext.topic || runningContext.title || '').trim();
  }
  const v2FilesUrls: string[] = Array.isArray(runningContext.v2Files)
    ? runningContext.v2Files.map((f: any) => String(f?.url || '').trim()).filter(Boolean)
    : [];
  const rawUrls: string[] =
    Array.isArray(runningContext.imageUrls) && runningContext.imageUrls.filter(Boolean).length > 0
      ? runningContext.imageUrls.filter(Boolean)
      : Array.isArray(runningContext.attachmentUrls) &&
        runningContext.attachmentUrls.filter(Boolean).length > 0
      ? runningContext.attachmentUrls.filter(Boolean)
      : v2FilesUrls.length > 0
      ? v2FilesUrls
      : runningContext.imageUrl
      ? [runningContext.imageUrl]
      : [];
  const finalUrls = Array.from(
    new Set(
      rawUrls
        .map((u) =>
          activeFormat === 'rich' ? normalizeProTalkMediaUrl(String(u || '').trim()) : String(u || '').trim()
        )
        .filter(Boolean)
    )
  );

  const hasEmbeddedRichMediaInBody =
    activeFormat === 'rich' &&
    /<(?:tg-slideshow|tg-collage)>[\s\S]*?<\/(?:tg-slideshow|tg-collage)>|!\[[^\]]*\]\(https?:\/\/[^\s)]+\)/i.test(
      finalPostText
    );
  const firstNormalizedRichUrl = finalUrls[0] || '';

  const finalAttachmentType =
    activeFormat === 'rich'
      ? finalUrls.length === 1 &&
        !hasEmbeddedRichMediaInBody &&
        !finalPostText.includes(firstNormalizedRichUrl)
        ? 'photo'
        : 'none'
      : runningContext.attachmentType ||
        (finalUrls.length > 1 ? 'album' : finalUrls[0] ? 'photo' : 'none');

  const pubMacroVars = buildScenarioMacroContext(runningContext, {}, {
    channels: targetChannels.join(', '),
    channel: targetChannels[0] || ''
  });
  const sigStr = applyScenarioTemplateVariables(
    String(effectiveConfig.signature || runningContext.signature || '').trim(),
    pubMacroVars
  ).trim();
  const inlineBtnsList = Array.isArray(runningContext.inlineButtons)
    ? runningContext.inlineButtons
    : [];
  const totalInlineBtnsCount = inlineBtnsList.reduce(
    (acc: number, row: any) => acc + (Array.isArray(row) ? row.length : 0),
    0
  );
  const isMediaCaption =
    activeFormat === 'v2' &&
    finalAttachmentType !== 'none' &&
    finalAttachmentType !== 'video_note' &&
    finalUrls.length > 0;
  const hardV2Limit = isMediaCaption ? 1024 : 4096;
  const sigExtra = sigStr && !finalPostText.includes(sigStr) ? sigStr.length + 2 : 0;
  const maxBodyChars = Math.max(120, hardV2Limit - sigExtra);

  if (activeFormat === 'v2' && finalPostText) {
    finalPostText = clampV2MediaCaptionText(finalPostText, maxBodyChars);
    runningContext.text = finalPostText;
  }

  const buttonsAttachedToPost = !(
    activeFormat === 'v2' &&
    (finalAttachmentType === 'album' || finalAttachmentType === 'video_note')
  );
  const systemicAssembly = {
    format: activeFormat,
    hasMedia: finalUrls.length > 0 && finalAttachmentType !== 'none',
    attachmentType: finalAttachmentType,
    mediaCount: finalUrls.length,
    charLimitApplied: activeFormat === 'v2' ? hardV2Limit : 32000,
    textLength: finalPostText.length,
    signatureLength: sigStr.length,
    buttonsCount: totalInlineBtnsCount,
    buttonsAttached: buttonsAttachedToPost && totalInlineBtnsCount > 0
  };

  const effectiveCoverUrlForRichOrV2 =
    activeFormat === 'rich' ? (finalAttachmentType === 'photo' ? firstNormalizedRichUrl : '') : finalUrls[0] || '';
  const effectiveTimezone = String(effectiveConfig.timezone || 'Europe/Moscow').trim() || 'Europe/Moscow';
  const scheduleCalc = computeDynamicPublishSchedule(effectiveConfig, runStartedAt, effectiveTimezone);
  const shouldPublishImmediately = scheduleCalc.mode === 'immediate' || (isTestRun && Boolean(allowLivePublishInTest));

  if (isTestRun && !allowLivePublishInTest && nodeType !== 'save_draft') {
    return {
      output: {
        readyToPublish: true, publishTimingMode: scheduleCalc.mode, scheduledFor: scheduleCalc.scheduledForIso,
        timingSummary: scheduleCalc.humanSummary, scheduleSummary: scheduleCalc.humanSummary, adjustedReason: scheduleCalc.adjustedReason,
        channels: targetChannels, channel: targetChannels.join(', '), title: finalTitle, text: finalPostText,
        includeTitleInPost,
        messageFormat: activeFormat, attachmentType: finalAttachmentType, audioTitle: runningContext.audioTitle || '',
        audioPerformer: runningContext.audioPerformer || '', protectContent: Boolean(runningContext.protectContent),
        imageUrl: finalUrls[0] || '', imageUrls: finalUrls, inlineButtons: inlineBtnsList,
        systemicAssembly
      },
      message: `Системная сборка (${finalPostText.length} симв., медиа: ${finalUrls.length}, кнопок: ${totalInlineBtnsCount}) и проверка: ${scheduleCalc.humanSummary} -> ${targetChannels.join(', ')}`,
      actualCost: 0
    };
  }

  const isDelayedScheduled = !shouldPublishImmediately && scheduleCalc.mode !== 'draft_only' && Boolean(scheduleCalc.scheduledForIso);
  const postTriggerSchedule = isDelayedScheduled
    ? {
        enabled: true, frequency: 'once',
        exactDateTime: scheduleCalc.scheduledForIso ? formatZonedDateTimeLocalInput(new Date(scheduleCalc.scheduledForIso), effectiveTimezone) : undefined,
        timezone: effectiveTimezone, notifyUser: true, publishToSocialFeed: effectiveConfig.publishToSocialFeed !== false
      }
    : { enabled: false, publishToSocialFeed: effectiveConfig.publishToSocialFeed !== false };

  const initialDraftStatus = isDelayedScheduled ? 'запланирован' : 'создается';

  const draftPayload = {
    title: finalTitle,
    category:
      String(runningContext.category || '').trim() ||
      String(scenarioMeta?.topicCategory || '').trim() ||
      String(scenarioMeta?.category || '').trim() ||
      'Сценарии',
    requestTemplate: `Сгенерировано сценарием: ${finalTitle}`,
    postText: finalPostText || finalTitle,
    imagePrompt: runningContext.imagePrompt || '',
    channel: explicitEmptyDraft ? '' : targetChannels[0] || defaultChan,
    channels: targetChannels,
    signature: sigStr,
    linkPreviewEnabled: runningContext.linkPreviewEnabled !== false,
    includeTitleInPost,
    messageFormat: activeFormat,
    attachmentType: (finalAttachmentType === 'voice' ? 'audio' : finalAttachmentType) as any,
    audioFormat:
      runningContext.audioFormat || (finalAttachmentType === 'voice' ? 'voice' : undefined),
    audioTitle: runningContext.audioTitle || '',
    audioPerformer: runningContext.audioPerformer || '',
    protectContent: Boolean(runningContext.protectContent),
    attachmentUrl: effectiveCoverUrlForRichOrV2,
    attachmentUrls: finalUrls,
    albumUrls: finalUrls,
    inlineButtons: runningContext.inlineButtons || [],
    triggerSchedule: postTriggerSchedule,
    scheduledTime: scheduleCalc.scheduledForIso,
    publishToSocialFeed: effectiveConfig.publishToSocialFeed !== false,
    styleMeta: runningContext.styleMeta || (scenarioMeta?.id ? { scenarioId: scenarioMeta.id, messageFormat: activeFormat } : undefined),
    status: initialDraftStatus,
    userId: cleanUserId
  };

  throwIfAborted(signal);
  const existingDraft = runningContext.draftId
    ? DB.getDayRequestById(String(runningContext.draftId))
    : undefined;
  const draftObj = existingDraft
    ? await DB.updateDayRequestAsync(existingDraft.id, draftPayload)
    : await DB.addDayRequestAsync(draftPayload);

  runningContext.draftId = draftObj.id;
  runningContext.targetChannels = targetChannels;

  if (scheduleCalc.mode === 'draft_only') {
    return {
      output: {
        draftId: draftObj.id,
        published: false,
        scheduled: false,
        savedDraft: true,
        publishTimingMode: 'draft_only',
        timingSummary: scheduleCalc.humanSummary,
        scheduleSummary: scheduleCalc.humanSummary,
        channels: targetChannels,
        channel: targetChannels.join(', '),
        title: finalTitle,
        text: finalPostText,
        includeTitleInPost
      },
      message: `Пост сохранен в черновики (${draftObj.id}) для ручной проверки и публикации`,
      actualCost: 0
    };
  }

  if (shouldPublishImmediately) {
    throwIfAborted(signal);
    const sendRes = await sendPromptToTelegram(finalTitle, finalPostText || finalTitle, draftObj as any, {
      signature: sigStr,
      messageFormat: activeFormat,
      linkPreviewEnabled: runningContext.linkPreviewEnabled !== false,
      includeTitleInPost,
      attachmentType: finalAttachmentType as any,
      audioFormat: runningContext.audioFormat,
      audioTitle: runningContext.audioTitle,
      audioPerformer: runningContext.audioPerformer,
      protectContent: Boolean(runningContext.protectContent),
      attachmentUrl: effectiveCoverUrlForRichOrV2,
      attachmentUrls: finalUrls,
      inlineButtons: runningContext.inlineButtons,
      channels: targetChannels,
      telegramId: runningContext.telegramId,
      dedupKey: `scen_live:${draftObj.id}`
    });

    const sentAtIso = new Date().toISOString();
    const fallbackExact = formatZonedDateTimeLocalInput(new Date(sentAtIso), effectiveTimezone);
    const preservedSched: Record<string, any> = existingDraft?.triggerSchedule || {};
    await DB.updateDayRequestAsync(draftObj.id, {
      status: sendRes.ok ? 'опубликован' : 'ошибка',
      publishedAt: sendRes.ok ? sentAtIso : undefined,
      triggerSchedule: {
        ...preservedSched,
        ...postTriggerSchedule,
        enabled: Boolean(preservedSched.enabled || postTriggerSchedule.enabled),
        frequency: preservedSched.frequency || (postTriggerSchedule as any).frequency || 'once',
        exactDateTime: preservedSched.exactDateTime || (postTriggerSchedule as any).exactDateTime || fallbackExact,
        timezone: preservedSched.timezone || (postTriggerSchedule as any).timezone || effectiveTimezone,
        publishToSocialFeed: effectiveConfig.publishToSocialFeed !== false
      }
    });

    DB.addPublication({
      id: draftObj.id,
      userId: cleanUserId,
      promptId: draftObj.id,
      promptTitle: finalTitle,
      category: scenarioMeta?.category || 'Сценарии',
      text: finalPostText,
      channel: targetChannels.join(', '),
      status: sendRes.ok,
      statusType: sendRes.ok ? 'published' : 'failed',
      publishedAt: sentAtIso,
      messageId: sendRes.messageId,
      response: sendRes.ok ? 'Опубликовано сценарием' : sendRes.error || 'Ошибка отправки',
      attachmentType: (finalAttachmentType === 'voice' ? 'audio' : finalAttachmentType) as any,
      audioFormat: runningContext.audioFormat,
      attachmentUrl: effectiveCoverUrlForRichOrV2,
      attachmentUrls: finalUrls,
      inlineButtons: runningContext.inlineButtons,
      messageFormat: activeFormat,
      signature: effectiveConfig.signature || runningContext.signature || '',
      linkPreviewEnabled: runningContext.linkPreviewEnabled !== false,
      includeTitleInPost,
      triggerSchedule: {
        enabled: false,
        publishToSocialFeed: effectiveConfig.publishToSocialFeed !== false
      },
      publishToSocialFeed: effectiveConfig.publishToSocialFeed !== false,
      skipPostsTable: true
    });

    let syncedBlogPost: any = null;
    if (sendRes.ok && effectiveConfig.publishToSocialFeed !== false) {
      syncedBlogPost = syncPublishedPostToPlatformBlog({
        sourcePostId: draftObj.id,
        userId: cleanUserId,
        title: finalTitle,
        content: finalPostText || finalTitle,
        attachmentType: finalAttachmentType === 'voice' ? 'audio' : finalAttachmentType,
        attachmentUrl: effectiveCoverUrlForRichOrV2,
        attachmentUrls: finalUrls,
        inlineButtons: runningContext.inlineButtons,
        messageFormat: activeFormat,
        category: scenarioMeta?.category || runningContext.category || 'Сценарии',
        channel: targetChannels[0] || defaultChan,
        prompt: runningContext.topic || finalTitle,
        includeTitleInPost,
        styleMeta: runningContext.styleMeta || (scenarioMeta?.id ? { scenarioId: scenarioMeta.id, messageFormat: activeFormat } : undefined)
      });
    }

    if (sendRes.ok) {
      const styleMetaObj = runningContext.styleMeta || {};
      void recordTemplateExampleFromGeneration({
        templateIds: [
          styleMetaObj.styleId,
          styleMetaObj.structureId,
          styleMetaObj.imageStyleId,
          scenarioMeta?.id
        ],
        text: finalPostText,
        mediaUrls: finalUrls.length > 0 ? finalUrls : undefined
      });
    }

    return {
      output: {
        draftId: draftObj.id,
        published: sendRes.ok,
        scheduled: false,
        messageId: sendRes.messageId,
        blogPostSlug: syncedBlogPost?.slug || syncedBlogPost?.id,
        publishError: sendRes.ok ? undefined : sendRes.error || 'Ошибка отправки в Telegram',
        publishTimingMode: 'immediate',
        timingSummary: scheduleCalc.humanSummary,
        channels: targetChannels,
        channel: targetChannels.join(', '),
        title: finalTitle,
        text: finalPostText,
        attachmentType: finalAttachmentType,
        imageUrl: finalUrls[0] || '',
        imageUrls: finalUrls,
        includeTitleInPost
      },
      message: sendRes.ok
        ? `Пост сохранен в черновики и сразу опубликован в ${targetChannels.join(', ')} (сообщение #${sendRes.messageId || '1'})`
        : `Пост сохранен в черновики, ошибка отправки: ${sendRes.error}`,
      actualCost: 0
    };
  }

  const scheduledPub = DB.addPublication({
    id: draftObj.id,
    userId: cleanUserId,
    promptId: draftObj.id,
    promptTitle: finalTitle,
    category: scenarioMeta?.category || 'Сценарии',
    text: finalPostText,
    channel: targetChannels.join(', '),
    status: false,
    statusType: 'scheduled',
    scheduledFor: scheduleCalc.scheduledForIso,
    publishedAt: scheduleCalc.scheduledForIso || new Date().toISOString(),
    response: `Ожидает автопубликации (${scheduleCalc.humanSummary}). До этого времени пост можно редактировать в черновиках.`,
    attachmentType: (finalAttachmentType === 'voice' ? 'audio' : finalAttachmentType) as any,
    audioFormat: runningContext.audioFormat,
    attachmentUrl: effectiveCoverUrlForRichOrV2,
    attachmentUrls: finalUrls,
    inlineButtons: runningContext.inlineButtons,
    messageFormat: activeFormat,
    signature: effectiveConfig.signature || runningContext.signature || '',
    linkPreviewEnabled: runningContext.linkPreviewEnabled !== false,
    includeTitleInPost,
    triggerSchedule: postTriggerSchedule,
    publishToSocialFeed: effectiveConfig.publishToSocialFeed !== false,
    skipPostsTable: true
  });

  return {
    output: {
      draftId: draftObj.id,
      publicationId: scheduledPub.id,
      published: false,
      scheduled: true,
      publishTimingMode: scheduleCalc.mode,
      scheduledFor: scheduleCalc.scheduledForIso,
      timingSummary: scheduleCalc.humanSummary,
      scheduleSummary: scheduleCalc.humanSummary,
      adjustedReason: scheduleCalc.adjustedReason,
      channels: targetChannels,
      channel: targetChannels.join(', '),
      title: finalTitle,
      text: finalPostText,
      attachmentType: finalAttachmentType,
      imageUrl: finalUrls[0] || '',
      imageUrls: finalUrls,
      includeTitleInPost
    },
    message: `Пост сохранен в черновики и поставлен в очередь на публикацию: ${scheduleCalc.humanSummary}`,
    actualCost: 0
  };
}
