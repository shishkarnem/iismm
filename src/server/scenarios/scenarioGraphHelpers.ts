import { DB, getDefaultChannelIdentifier } from '../db';
import { prepareRichMarkdown } from '../telegramRich';
import { enforceParagraphsAndRichBlocks } from '../formatting/textParagraphFormatter';
import { sendPromptToTelegram } from '../telegram';
import {
  resolveImageNodeFnMode,
  executeRichPartVisualNode
} from './runners/scenarioVisualRunner';
import { ScenarioConditionRule, ScenarioRichPart } from '../../types';
import { syncPublishedPostToPlatformBlog } from '../social/blogFeedSyncHelper';
import {
  applyScenarioTemplateVariables,
  buildScenarioMacroContext
} from './scenarioAiHelpers';
import { ProTalkBotError, throwIfAborted } from '../protalk/protalkBotTransport';
import { detectAiBotGreetingOrFiller } from '../protalk/aiGreetingGuard';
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
import { allocateNextFreeChannelSlot } from '../crosspost/channelQueueService';
import { getPgDB } from '../db/postgres';
import { resolveUserTelegramId } from '../billing/balanceTelegramNotify';
import { resolvePublishDestinationsState } from '../../utils/schedule/publishDestinations';
import { repairHyperlinksAndLinks } from '../../utils/formatting/hyperlinkIntegrity';
import {
  assembleRichPartsIntoMessage,
  resolvePublishMediaAndRichText
} from './publish/richPublishMediaHelper';

export {
  assembleRichPartsIntoMessage,
  resolveImageNodeFnMode,
  executeRichPartVisualNode,
  isVisualGeneratorNodeType,
  computeSingleNodeExecutionCost,
  collectRecentAuthorHistory,
  formatZonedDateTimeLocalInput,
  computeDynamicPublishSchedule
};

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
  const hasEmbeddedRichMedia = /<(?:tg-slideshow|tg-collage|tg-document|video|audio)\b|!\[[^\]]*\]\(https?:\/\/[^\s)]+\)|```tg-(?:video|gallery)/i.test(
    text
  );
  const hasMedia = Boolean(
    hasEmbeddedRichMedia ||
      runningContext.imageUrl ||
      (Array.isArray(runningContext.imageUrls) && runningContext.imageUrls.length > 0) ||
      (Array.isArray(runningContext.attachmentUrls) && runningContext.attachmentUrls.length > 0) ||
      (Array.isArray(runningContext.mediaItems) && runningContext.mediaItems.length > 0) ||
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
      case 'message_format_is': {
        const expectedFmt = String(val || 'rich').toLowerCase() === 'rich' ? 'rich' : 'v2';
        const actualRaw = String(
          runningContext.detectedFormat || runningContext.messageFormat || ''
        ).toLowerCase();
        const actualFmt = actualRaw === 'rich' ? 'rich' : 'v2';
        ok = actualFmt === expectedFmt;
        details.push(`Формат сообщения (${actualFmt}) == ${expectedFmt}: ${ok ? 'да' : 'нет'}`);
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
      (Array.isArray(runningContext?.mediaItems) && runningContext!.mediaItems.length > 0) ||
      (runningContext?.attachmentType && !['none', 'video_note'].includes(runningContext.attachmentType))
  );
  const sigNode = activeNodes.find((n) => n.type === 'format_signature');
  const pubNode = activeNodes.find((n) => n.type === 'publish_post' || n.type === 'publish_telegram');
  const sigText = String(sigNode?.config?.signature || pubNode?.config?.signature || runningContext?.signature || '').trim();
  const sigVisibleLen = sigText.replace(/<[^>]+>/g, '').trim().length;
  return { hasMedia: hasNodeMedia || hasCtxMedia, signatureReserve: sigVisibleLen ? Math.min(250, sigVisibleLen + 4) : 0 };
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
  scenarioMeta?: { id?: string; templateId?: string; name?: string; category?: string; topicCategory?: string; targetChannels?: string[]; messageFormat?: 'v2' | 'rich' };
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

  const userChannels = DB.getChannels(cleanUserId);
  const defaultChan = getDefaultChannelIdentifier();
  const legacyFallback =
    Array.isArray(scenarioMeta?.targetChannels) && scenarioMeta!.targetChannels!.length > 0
      ? scenarioMeta!.targetChannels!
      : defaultChan
      ? [defaultChan]
      : [];

  if (runningContext.defaultPublishToRss === true && effectiveConfig.publishToRss === undefined) {
    effectiveConfig.publishToRss = true;
  }
  const dest = resolvePublishDestinationsState(effectiveConfig, userChannels, legacyFallback);
  const targetChannels = dest.telegramChannels;
  const adminDmChatId = dest.publishToAdminDm
    ? resolveUserTelegramId(await getPgDB().catch(() => null), cleanUserId, runningContext.telegramId)
    : undefined;
  const tgDeliveryTargets = Array.from(
    new Set([
      ...targetChannels,
      ...(dest.publishToAdminDm && adminDmChatId ? [String(adminDmChatId)] : [])
    ])
  );
  const destLabels = [
    ...targetChannels,
    ...(dest.publishToSocialFeed ? ['Открытая лента'] : []),
    ...(dest.publishToRss ? ['RSS'] : []),
    ...(dest.publishToAdminDm ? ['Личка админу'] : []),
    ...(dest.isDraftOnly ? ['Черновик'] : [])
  ];
  const channelLabelForLog = destLabels.join(', ') || defaultChan || 'Черновик';

  const requestedFmtRaw =
    effectiveConfig.messageFormat && effectiveConfig.messageFormat !== 'auto'
      ? effectiveConfig.messageFormat
      : runningContext.richAssembled === true
      ? 'rich'
      : runningContext.targetFormatOverride && runningContext.targetFormatOverride !== 'auto'
      ? runningContext.targetFormatOverride
      : runningContext.messageFormat && runningContext.messageFormat !== 'auto'
      ? runningContext.messageFormat
      : scenarioMeta?.messageFormat && String(scenarioMeta.messageFormat) !== 'auto'
      ? scenarioMeta.messageFormat
      : runningContext.detectedFormat || 'v2';
  const activeFormat: 'v2' | 'rich' = requestedFmtRaw === 'rich' ? 'rich' : 'v2';

  let finalPostText = enforceParagraphsAndRichBlocks(
    repairHyperlinksAndLinks(
      String(runningContext.text || '').trim(),
      [String(runningContext.text || ''), String(runningContext.sourceUrl || '')].filter(Boolean).join('\n'),
      activeFormat
    ),
    activeFormat
  );
  const shouldIncludeAssemblyTitle =
    effectiveConfig.includeMainTitle !== undefined
      ? Boolean(effectiveConfig.includeMainTitle)
      : effectiveConfig.includeTopicHeading !== undefined
      ? Boolean(effectiveConfig.includeTopicHeading)
      : effectiveConfig.includeTitleInPost === true;
  const includeTitleInPost = false;

  const initialResolved = resolvePublishMediaAndRichText({
    activeFormat,
    effectiveConfig,
    runningContext,
    initialPostText: finalPostText,
    shouldIncludeAssemblyTitle
  });
  finalPostText = initialResolved.finalPostText;
  const { ctxMediaItems, finalUrls, finalAttachmentType } = initialResolved;
  let { effectiveCoverUrlForRichOrV2 } = initialResolved;

  const finalTitle =
    runningContext.title || runningContext.topic || scenarioMeta?.name || 'Пост из сценария';
  if (!finalPostText) {
    finalPostText = String(runningContext.topic || runningContext.title || '').trim();
  }
  const sourceLenForPublishGuard = String(runningContext.parsedText || '').trim().length;
  const publishGreetingErr = detectAiBotGreetingOrFiller(finalPostText, {
    sourceLength: sourceLenForPublishGuard
  });
  if (publishGreetingErr) {
    throw new ProTalkBotError(
      `${publishGreetingErr} — публикация отменена, Иирки не списаны.`,
      finalPostText
    );
  }

  const pubMacroVars = buildScenarioMacroContext(runningContext, {}, {
    channels: targetChannels.join(', '),
    channel: targetChannels[0] || ''
  });
  const sigStr = applyScenarioTemplateVariables(
    String(effectiveConfig.signature || runningContext.signature || '').trim(),
    pubMacroVars
  ).trim();
  const forbidInlineButtonsForV2Album =
    activeFormat === 'v2' && finalAttachmentType === 'album';
  if (forbidInlineButtonsForV2Album) {
    runningContext.inlineButtons = [];
  }
  const inlineBtnsList = forbidInlineButtonsForV2Album
    ? []
    : Array.isArray(runningContext.inlineButtons)
    ? runningContext.inlineButtons
    : [];
  const totalInlineBtnsCount = inlineBtnsList.reduce(
    (acc: number, row: any) => acc + (Array.isArray(row) ? row.length : 0),
    0
  );
  const hasCaptionMedia =
    activeFormat === 'v2' &&
    finalUrls.length > 0 &&
    ['album', 'photo', 'video', 'document', 'audio', 'voice'].includes(finalAttachmentType);
  const explicitPubMax = Number(effectiveConfig.maxChars || 0);
  const hardV2Limit =
    hasCaptionMedia && !(explicitPubMax > 1024) ? 1000 : 4096;
  const sigVisibleExtra =
    sigStr && !finalPostText.includes(sigStr)
      ? sigStr.replace(/<[^>]+>/g, '').trim().length + 2
      : 0;
  const maxBodyChars = Math.max(120, hardV2Limit - sigVisibleExtra);

  if (activeFormat === 'v2' && finalPostText) {
    finalPostText = clampV2MediaCaptionText(finalPostText, maxBodyChars);
    runningContext.text = finalPostText;
  }

  const buttonsAttachedToPost = totalInlineBtnsCount > 0;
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

  effectiveCoverUrlForRichOrV2 = effectiveCoverUrlForRichOrV2 || (finalUrls[0] || '');
  let effectiveTimezone = String(effectiveConfig.timezone || 'Europe/Moscow').trim() || 'Europe/Moscow';
  const scheduleCalc = computeDynamicPublishSchedule(effectiveConfig, runStartedAt, effectiveTimezone);

  if (scheduleCalc.mode === 'channel_queue') {
    const primaryTarget = targetChannels[0] || defaultChan;
    if (primaryTarget) {
      try {
        const allocated = await allocateNextFreeChannelSlot({
          rawChannel: primaryTarget,
          userId: cleanUserId,
          fromDate: runStartedAt
        });
        scheduleCalc.scheduledForIso = allocated.scheduledIso;
        effectiveTimezone = allocated.timezone || effectiveTimezone;
        scheduleCalc.humanSummary = `В очередь канала (${allocated.humanLabel})`;
      } catch (qErr: any) {
        console.warn('[PublishPost] channel_queue fallback:', qErr?.message || qErr);
      }
    }
  }

  const shouldPublishImmediately =
    !dest.isDraftOnly && (scheduleCalc.mode === 'immediate' || (isTestRun && Boolean(allowLivePublishInTest)));

  if (isTestRun && !allowLivePublishInTest && nodeType !== 'save_draft') {
    return {
      output: {
        readyToPublish: true, publishTimingMode: dest.isDraftOnly ? 'draft_only' : scheduleCalc.mode, scheduledFor: scheduleCalc.scheduledForIso,
        timingSummary: scheduleCalc.humanSummary, scheduleSummary: scheduleCalc.humanSummary, adjustedReason: scheduleCalc.adjustedReason,
        channels: targetChannels, channel: channelLabelForLog, title: finalTitle, text: finalPostText,
        includeTitleInPost, publishToSocialFeed: dest.publishToSocialFeed, publishToRss: dest.publishToRss, publishToAdminDm: dest.publishToAdminDm,
        messageFormat: activeFormat, attachmentType: finalAttachmentType, audioTitle: runningContext.audioTitle || '',
        audioPerformer: runningContext.audioPerformer || '', protectContent: Boolean(runningContext.protectContent),
        imageUrl: finalUrls[0] || '', imageUrls: finalUrls, mediaItems: ctxMediaItems, inlineButtons: inlineBtnsList,
        systemicAssembly
      },
      message: `Системная сборка (${finalPostText.length} симв., медиа: ${finalUrls.length}, кнопок: ${totalInlineBtnsCount}) и проверка: ${scheduleCalc.humanSummary} -> ${channelLabelForLog}`,
      actualCost: 0
    };
  }

  const isDelayedScheduled = !dest.isDraftOnly && !shouldPublishImmediately && scheduleCalc.mode !== 'draft_only' && Boolean(scheduleCalc.scheduledForIso);
  const postTriggerSchedule = isDelayedScheduled
    ? {
        enabled: true, frequency: 'once', destinationsVersion: 2,
        exactDateTime: scheduleCalc.scheduledForIso ? formatZonedDateTimeLocalInput(new Date(scheduleCalc.scheduledForIso), effectiveTimezone) : undefined,
        timezone: effectiveTimezone, notifyUser: true,
        publishToSocialFeed: dest.publishToSocialFeed, publishToRss: dest.publishToRss, publishToAdminDm: dest.publishToAdminDm
      }
    : {
        enabled: false, destinationsVersion: 2,
        publishToSocialFeed: dest.publishToSocialFeed, publishToRss: dest.publishToRss, publishToAdminDm: dest.publishToAdminDm
      };

  const initialDraftStatus = isDelayedScheduled ? 'запланирован' : 'создается';
  const mergedStyleMeta = {
    ...(runningContext.styleMeta || (scenarioMeta?.id ? { scenarioId: scenarioMeta.id, messageFormat: activeFormat } : {})),
    ...(ctxMediaItems.length > 0 ? { mediaItems: ctxMediaItems } : {}),
    publishToRss: dest.isDraftOnly ? false : dest.publishToRss
  };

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
    channel: targetChannels[0] || '',
    channels: targetChannels,
    signature: sigStr,
    linkPreviewEnabled: runningContext.linkPreviewEnabled !== false,
    linkPreviewAboveText: runningContext.linkPreviewAboveText === true,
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
    publishToSocialFeed: dest.isDraftOnly ? false : dest.publishToSocialFeed,
    publishToRss: dest.isDraftOnly ? false : dest.publishToRss,
    publishToAdminDm: dest.publishToAdminDm,
    styleMeta: mergedStyleMeta,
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

  if (dest.isDraftOnly || scheduleCalc.mode === 'draft_only') {
    return {
      output: {
        draftId: draftObj.id,
        published: false,
        scheduled: false,
        savedDraft: true,
        publishTimingMode: 'draft_only',
        timingSummary: 'Только сохранение в черновики редактора',
        scheduleSummary: 'Только сохранение в черновики редактора',
        channels: targetChannels,
        channel: channelLabelForLog,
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
    const sendRes: { ok: boolean; messageId?: string; error?: string; mode?: string; fallbackNotice?: string } =
      tgDeliveryTargets.length > 0
        ? await sendPromptToTelegram(finalTitle, finalPostText || finalTitle, draftObj as any, {
            signature: sigStr,
            messageFormat: activeFormat,
            linkPreviewEnabled: runningContext.linkPreviewEnabled !== false,
            linkPreviewAboveText: runningContext.linkPreviewAboveText === true,
            includeTitleInPost,
            attachmentType: finalAttachmentType as any,
            audioFormat: runningContext.audioFormat,
            audioTitle: runningContext.audioTitle,
            audioPerformer: runningContext.audioPerformer,
            protectContent: Boolean(runningContext.protectContent),
            attachmentUrl: effectiveCoverUrlForRichOrV2,
            attachmentUrls: finalUrls,
            mediaItems: ctxMediaItems.length > 0 ? ctxMediaItems : undefined,
            inlineButtons: runningContext.inlineButtons,
            channels: tgDeliveryTargets,
            telegramId: runningContext.telegramId,
            dedupKey: `scen_live:${draftObj.id}`
          })
        : { ok: true };

    const isDuplicateBlocked = Boolean(
      (sendRes as any).duplicatePrevented || sendRes.messageId === 'duplicate_prevented'
    );
    const deliveredOk = Boolean(sendRes.ok && !(sendRes as any).simulated && !isDuplicateBlocked);
    const sentAtIso = new Date().toISOString();
    const fallbackExact = formatZonedDateTimeLocalInput(new Date(sentAtIso), effectiveTimezone);
    const preservedSched: Record<string, any> = existingDraft?.triggerSchedule || {};
    await DB.updateDayRequestAsync(draftObj.id, {
      status: deliveredOk ? 'опубликован' : isDuplicateBlocked ? 'дубликат' : 'ошибка',
      publishedAt: deliveredOk ? sentAtIso : undefined,
      publishToRss: isDuplicateBlocked ? false : dest.publishToRss,
      publishToSocialFeed: isDuplicateBlocked ? false : dest.publishToSocialFeed,
      publishToAdminDm: isDuplicateBlocked ? false : dest.publishToAdminDm,
      triggerSchedule: {
        ...preservedSched,
        ...postTriggerSchedule,
        enabled: Boolean(preservedSched.enabled || postTriggerSchedule.enabled),
        frequency: preservedSched.frequency || (postTriggerSchedule as any).frequency || 'once',
        exactDateTime: preservedSched.exactDateTime || (postTriggerSchedule as any).exactDateTime || fallbackExact,
        timezone: preservedSched.timezone || (postTriggerSchedule as any).timezone || effectiveTimezone,
        publishToSocialFeed: isDuplicateBlocked ? false : dest.publishToSocialFeed,
        publishToRss: isDuplicateBlocked ? false : dest.publishToRss,
        publishToAdminDm: isDuplicateBlocked ? false : dest.publishToAdminDm
      }
    });

    if (!isDuplicateBlocked) {
      DB.addPublication({
        id: draftObj.id,
        userId: cleanUserId,
        promptId: draftObj.id,
        promptTitle: finalTitle,
        category: scenarioMeta?.category || 'Сценарии',
        text: finalPostText,
        channel: channelLabelForLog,
        status: deliveredOk,
        statusType: deliveredOk ? 'published' : 'failed',
        publishedAt: sentAtIso,
        messageId: sendRes.messageId,
        response: deliveredOk ? 'Опубликовано сценарием' : sendRes.error || 'Ошибка отправки',
        attachmentType: (finalAttachmentType === 'voice' ? 'audio' : finalAttachmentType) as any,
        audioFormat: runningContext.audioFormat,
        attachmentUrl: effectiveCoverUrlForRichOrV2,
        attachmentUrls: finalUrls,
        inlineButtons: runningContext.inlineButtons,
        messageFormat: activeFormat,
        signature: effectiveConfig.signature || runningContext.signature || '',
        linkPreviewEnabled: runningContext.linkPreviewEnabled !== false,
        linkPreviewAboveText: runningContext.linkPreviewAboveText === true,
        includeTitleInPost,
        triggerSchedule: {
          enabled: false,
          publishToSocialFeed: dest.publishToSocialFeed,
          publishToRss: dest.publishToRss,
          publishToAdminDm: dest.publishToAdminDm
        },
        publishToSocialFeed: dest.publishToSocialFeed,
        publishToRss: dest.publishToRss,
        skipPostsTable: true
      });
    }

    let syncedBlogPost: any = null;
    if (deliveredOk && dest.publishToSocialFeed) {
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
        channel: targetChannels[0] || (dest.publishToRss ? 'all' : 'ИИSMM'),
        prompt: runningContext.topic || finalTitle,
        includeTitleInPost,
        styleMeta: { ...mergedStyleMeta, publishToRss: dest.publishToRss }
      });
    }

    if (deliveredOk) {
      const styleMetaObj = runningContext.styleMeta || {};
      await recordTemplateExampleFromGeneration({
        templateIds: [
          styleMetaObj.styleId,
          styleMetaObj.structureId,
          styleMetaObj.imageStyleId,
          styleMetaObj.scenarioTemplateId,
          effectiveConfig.scenarioId,
          effectiveConfig.templateId,
          scenarioMeta?.templateId,
          scenarioMeta?.id
        ],
        text: finalPostText,
        mediaUrls: finalUrls,
        forceOverwrite: true,
        exampleMeta: {
          title: finalTitle,
          messageFormat: activeFormat,
          signature: sigStr || undefined,
          inlineButtons:
            Array.isArray(runningContext.inlineButtons) && runningContext.inlineButtons.length > 0
              ? runningContext.inlineButtons
              : undefined,
          attachmentType: finalAttachmentType,
          channel: targetChannels[0] || channelLabelForLog || undefined,
          publishedAt: sentAtIso,
          includeTitleInPost,
          scenarioId: scenarioMeta?.id ? String(scenarioMeta.id) : undefined,
          scenarioName: scenarioMeta?.name ? String(scenarioMeta.name) : undefined,
          isLastSentPost: true
        }
      });
    }

    return {
      output: {
        draftId: draftObj.id, published: deliveredOk, duplicatePrevented: isDuplicateBlocked, scheduled: false,
        messageId: sendRes.messageId, deliveryMode: sendRes.mode || activeFormat, fallbackNotice: sendRes.fallbackNotice,
        blogPostSlug: syncedBlogPost?.slug || syncedBlogPost?.id,
        publishError: sendRes.ok ? undefined : sendRes.error || 'Ошибка отправки в Telegram',
        publishTimingMode: 'immediate', timingSummary: scheduleCalc.humanSummary,
        channels: targetChannels, channel: channelLabelForLog, title: finalTitle, text: finalPostText,
        attachmentType: finalAttachmentType, imageUrl: finalUrls[0] || '', imageUrls: finalUrls, includeTitleInPost
      },
      message: isDuplicateBlocked
        ? `Дубликат публикации в ${channelLabelForLog} заблокирован защитой от повторной отправки.`
        : deliveredOk
        ? `Пост опубликован (${sendRes.mode === 'send_message' ? 'v2' : activeFormat}): ${channelLabelForLog}${sendRes.messageId ? ` (сообщение #${sendRes.messageId})` : ''}`
        : `Пост сохранен, ошибка отправки: ${sendRes.error}`,
      actualCost: 0
    };
  }

  const scheduledPub = DB.addPublication({
    id: draftObj.id, userId: cleanUserId, promptId: draftObj.id, promptTitle: finalTitle,
    category: scenarioMeta?.category || 'Сценарии', text: finalPostText, channel: channelLabelForLog,
    status: false, statusType: 'scheduled', scheduledFor: scheduleCalc.scheduledForIso,
    publishedAt: scheduleCalc.scheduledForIso || new Date().toISOString(),
    response: `Ожидает автопубликации (${scheduleCalc.humanSummary}). До этого времени пост можно редактировать в черновиках.`,
    attachmentType: (finalAttachmentType === 'voice' ? 'audio' : finalAttachmentType) as any,
    audioFormat: runningContext.audioFormat, attachmentUrl: effectiveCoverUrlForRichOrV2,
    attachmentUrls: finalUrls, inlineButtons: runningContext.inlineButtons, messageFormat: activeFormat,
    signature: effectiveConfig.signature || runningContext.signature || '',
    linkPreviewEnabled: runningContext.linkPreviewEnabled !== false, linkPreviewAboveText: runningContext.linkPreviewAboveText === true, includeTitleInPost,
    triggerSchedule: postTriggerSchedule, publishToSocialFeed: dest.publishToSocialFeed,
    publishToRss: dest.publishToRss, publishToAdminDm: dest.publishToAdminDm, skipPostsTable: true
  });

  return {
    output: {
      draftId: draftObj.id, publicationId: scheduledPub.id, published: false, scheduled: true,
      publishTimingMode: scheduleCalc.mode, scheduledFor: scheduleCalc.scheduledForIso,
      timingSummary: scheduleCalc.humanSummary, scheduleSummary: scheduleCalc.humanSummary,
      adjustedReason: scheduleCalc.adjustedReason, channels: targetChannels, channel: channelLabelForLog,
      title: finalTitle, text: finalPostText, attachmentType: finalAttachmentType,
      imageUrl: finalUrls[0] || '', imageUrls: finalUrls, includeTitleInPost
    },
    message: `Пост сохранен и поставлен в очередь на публикацию (${channelLabelForLog}): ${scheduleCalc.humanSummary}`,
    actualCost: 0
  };
}
