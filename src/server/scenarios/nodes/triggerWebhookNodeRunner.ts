import { DB } from '../../db';
import { isVideoMediaUrl } from '../../../utils/urlUtils';
import { normalizeProTalkMediaUrl } from '../../../constants/proTalkStorage';
import {
  doesChannelMatchParserConfig,
  getConfiguredSourceChannels,
  normalizeParserChannelTarget,
  verifyParserBotInChannel
} from '../../crosspost/parserChannelGuard';
import {
  convertPostFormatWithAi1Iirka,
  detectPostContentFormat,
  resolveOutputFormatMode
} from '../../formatting/formatConverterAi';
import { hasActiveDownstreamAiTextOrRewrite } from '../../rss/rssTriggerService';
import { hasV2MediaInScenarioChain } from '../scenarioGraphHelpers';
import { formatIirkyCount } from '../../../shared/pricingConfig';

export async function executeTriggerTelegramWebhookNode(params: {
  config: Record<string, any>;
  runningContext: Record<string, any>;
  allNodes?: any[];
  cleanUserId?: string;
  isTestRun: boolean;
  signal?: AbortSignal;
}): Promise<{
  output: Record<string, any>;
  message: string;
  actualCost: number;
  branchTaken: 'yes' | 'no';
}> {
  const { config, runningContext, allNodes, cleanUserId, isTestRun, signal } = params;
  const configuredList = getConfiguredSourceChannels(config);
  const validTargets = configuredList
    .map((ch) => normalizeParserChannelTarget(ch))
    .filter((n) => n.valid);

  if (validTargets.length === 0) {
    throw new Error(
      'В блоке «Парсер Telegram-канала» укажите хотя бы один конкретный канал-источник (@username или ID).'
    );
  }

  const incomingChanStr = String(runningContext.sourceChannel || '').trim();
  const incomingIdStr = String(runningContext.sourceChatId || '').trim();
  const matchedTarget =
    runningContext.webhookVerified === true && (incomingIdStr || incomingChanStr)
      ? validTargets.find((t) => doesChannelMatchParserConfig(t.chatTarget, incomingIdStr, incomingChanStr))
      : validTargets[0];

  if (runningContext.webhookVerified === true && (incomingIdStr || incomingChanStr) && !matchedTarget) {
    throw new Error(
      `Входящий пост из ${incomingChanStr || incomingIdStr} не соответствует выбранным каналам-источникам (${validTargets
        .map((v) => v.chatTarget)
        .join(', ')}).`
    );
  }

  const activeTarget = matchedTarget || validTargets[0];
  const verif = await verifyParserBotInChannel(activeTarget.chatTarget, {
    forceRefresh: !runningContext.webhookVerified
  });
  if (!verif.isAdmin) {
    throw new Error(
      verif.reason ||
        `Бот-парсер @iismmAI не добавлен администратором в канал «${activeTarget.chatTarget}». Добавьте @iismmAI в канал и повторите проверку.`
    );
  }

  // On manual editor test without an active webhook payload, look up the latest real parsed post from DB for configured source channels
  let incomingText = String(runningContext.parsedText || runningContext.text || '').trim();
  let parsedUrls: string[] = Array.isArray(runningContext.imageUrls)
    ? runningContext.imageUrls.filter(Boolean)
    : Array.isArray(runningContext.attachmentUrls)
    ? runningContext.attachmentUrls.filter(Boolean)
    : [];
  let preloadedMediaItems: any[] = Array.isArray(runningContext.mediaItems)
    ? runningContext.mediaItems.filter(Boolean)
    : [];

  if (isTestRun && !incomingText && parsedUrls.length === 0 && preloadedMediaItems.length === 0) {
    try {
      const targetKeys = validTargets.map((t) => t.chatTarget);
      const pubs = DB.getPublications().filter((p) => {
        const meta = (p as any)?.styleMeta || {};
        const isParsed =
          Boolean(meta.parsedFromWebhook) ||
          p.category === 'История парсинга' ||
          String(p.id || '').startsWith('pub_parsed_');
        if (!isParsed) return false;
        const sc = String(meta.sourceChannel || p.channel || '')
          .replace(/^источник:\s*/i, '')
          .trim();
        return targetKeys.some((tk) => doesChannelMatchParserConfig(tk, sc, sc));
      });
      const reqs = DB.getDayRequests().filter((r) => {
        const meta = (r as any)?.styleMeta || {};
        if (!meta.parsedFromWebhook) return false;
        const sc = String(meta.sourceChannel || '')
          .replace(/^источник:\s*/i, '')
          .trim();
        return targetKeys.some((tk) => doesChannelMatchParserConfig(tk, sc, sc));
      });
      const combined = [
        ...pubs.map((p) => ({
          ts: Date.parse(p.publishedAt || '') || 0,
          text: p.text,
          title: p.promptTitle,
          attachmentUrls: p.attachmentUrls,
          attachmentUrl: p.attachmentUrl,
          attachmentType: p.attachmentType,
          styleMeta: (p as any).styleMeta || {}
        })),
        ...reqs.map((r) => ({
          ts: Date.parse(r.publishedAt || r.createdAt || '') || 0,
          text: r.postText,
          title: r.title,
          attachmentUrls: r.attachmentUrls,
          attachmentUrl: r.attachmentUrl,
          attachmentType: r.attachmentType,
          styleMeta: (r as any).styleMeta || {}
        }))
      ].sort((a, b) => b.ts - a.ts);

      const latestReal = combined[0];
      if (latestReal) {
        incomingText = String(latestReal.text || '').trim();
        parsedUrls = Array.isArray(latestReal.attachmentUrls) && latestReal.attachmentUrls.length > 0
          ? latestReal.attachmentUrls.filter(Boolean)
          : latestReal.attachmentUrl
          ? [latestReal.attachmentUrl]
          : [];
        if (Array.isArray(latestReal.styleMeta?.mediaItems) && latestReal.styleMeta.mediaItems.length > 0) {
          preloadedMediaItems = latestReal.styleMeta.mediaItems;
        }
        if (latestReal.attachmentType && !runningContext.attachmentType) {
          runningContext.attachmentType = latestReal.attachmentType;
        }
        if (latestReal.styleMeta?.detectedFormat && !runningContext.detectedFormat) {
          runningContext.detectedFormat = latestReal.styleMeta.detectedFormat;
        }
        if (latestReal.styleMeta?.sourceUrl && !runningContext.postUrl) {
          runningContext.postUrl = latestReal.styleMeta.sourceUrl;
        }
        if (latestReal.title && !runningContext.title) {
          runningContext.title = latestReal.title;
        }
      }
    } catch {}
  }

  if (!isTestRun && !runningContext.webhookVerified && !incomingText && parsedUrls.length === 0) {
    throw new Error(
      `Сценарий с триггером вебхука @iismmAI запускается автоматически при выходе нового поста в проверенном канале ${
        verif.chatUsername || activeTarget.chatTarget
      }. Для ручной проверки используйте кнопку «Тестировать» в редакторе.`
    );
  }

  const srcChan = String(incomingChanStr || verif.chatUsername || activeTarget.chatTarget).trim();
  const parsedText =
    incomingText ||
    (isTestRun
      ? `Тестовый пост из проверенного канала ${srcChan} (бот @iismmAI активен): сегодня разобрали три рабочих приёма, которые ускоряют выпуск контента без потери авторского голоса.`
      : '');
  const strippedParsedPlain = parsedText
    .replace(/<[^>]+>/g, '')
    .replace(/[\s\u200B-\u200D\uFEFF\u00A0]+/g, '');
  const isMediaOnlyEmpty = !isTestRun && strippedParsedPlain.length === 0;

  const parsedTitle = isMediaOnlyEmpty
    ? ''
    : String(
        runningContext.title ||
          parsedText.replace(/<[^>]+>/g, '').split('\n').map((s) => s.trim()).find(Boolean)?.slice(0, 90) ||
          ''
      );

  const parsedMediaItems: any[] =
    preloadedMediaItems.length > 0
      ? preloadedMediaItems
      : parsedUrls.map((u) => {
          const attT = String(runningContext.attachmentType || '').toLowerCase();
          const t =
            isVideoMediaUrl(u) || attT === 'video' || attT === 'animation'
              ? attT === 'animation'
                ? 'animation'
                : 'video'
              : attT === 'document'
              ? 'document'
              : attT === 'audio' || attT === 'voice'
              ? attT
              : 'photo';
          return { type: t, url: u };
        });

  const rawMediaMode = String(config.sourceMediaMode ?? runningContext.sourceMediaMode ?? '')
    .trim()
    .toLowerCase();
  const sourceMediaMode: 'keep_original' | 'replace_with_generated' | 'remove_original' =
    rawMediaMode === 'remove_original'
      ? 'remove_original'
      : rawMediaMode === 'replace_with_generated'
      ? 'replace_with_generated'
      : 'keep_original';

  runningContext.parsedFromTelegramParser = true;
  runningContext.sourceMediaMode = sourceMediaMode;
  runningContext.parsedText = parsedText;
  runningContext.text = parsedText;
  runningContext.title = parsedTitle;
  runningContext.topic = isMediaOnlyEmpty ? '' : runningContext.topic || parsedTitle;
  runningContext.sourceChannel = srcChan;

  const computedOriginalSourcePhotoUrls = Array.from(
    new Set(
      [
        ...(Array.isArray(runningContext.originalSourcePhotoUrls)
          ? runningContext.originalSourcePhotoUrls
          : []),
        ...parsedMediaItems
          .filter((it: any) => {
            const t = String(it?.type || '').toLowerCase();
            return (!t || t === 'photo') && !isVideoMediaUrl(String(it?.url || ''));
          })
          .map((it: any) => String(it?.url || '').trim()),
        ...parsedUrls.filter((u) => {
          const attT = String(runningContext.attachmentType || '').toLowerCase();
          if (attT === 'video' || attT === 'document' || attT === 'audio' || attT === 'voice') {
            return false;
          }
          return !isVideoMediaUrl(u);
        })
      ]
        .map((u) => {
          const clean = String(u || '').trim();
          return clean ? normalizeProTalkMediaUrl(clean) || clean : '';
        })
        .filter(Boolean)
    )
  );

  const originalSourcePhotoUrls =
    sourceMediaMode === 'remove_original' ? [] : computedOriginalSourcePhotoUrls;
  const keepOriginalAttachments = sourceMediaMode === 'keep_original';
  const effectiveUrls = keepOriginalAttachments ? parsedUrls : [];
  const effectiveMediaItems = keepOriginalAttachments ? parsedMediaItems : [];
  const effectiveAttachmentType =
    keepOriginalAttachments && effectiveUrls.length > 0
      ? runningContext.attachmentType || (effectiveUrls.length > 1 ? 'album' : 'photo')
      : 'none';

  runningContext.originalSourcePhotoUrls = originalSourcePhotoUrls;
  if (keepOriginalAttachments && effectiveUrls.length > 0) {
    runningContext.mediaItems = effectiveMediaItems;
    runningContext.imageUrls = effectiveUrls;
    runningContext.attachmentUrls = effectiveUrls;
    runningContext.imageUrl = effectiveUrls[0];
    runningContext.attachmentType = effectiveAttachmentType;
    if (!runningContext.coverImageUrl) {
      runningContext.coverImageUrl = originalSourcePhotoUrls[0] || (!isVideoMediaUrl(effectiveUrls[0]) ? effectiveUrls[0] : '');
    }
  } else {
    runningContext.mediaItems = [];
    runningContext.imageUrls = [];
    runningContext.attachmentUrls = [];
    runningContext.imageUrl = '';
    runningContext.attachmentType = 'none';
    runningContext.coverImageUrl = '';
  }

  const plainLen = parsedText.replace(/<[^>]+>/g, '').trim().length;
  const minLen = Math.max(0, Number(config.filterMinLength || 0));
  const kwRaw = String(config.filterKeywords || '').trim();
  const stopRaw = String(config.filterStopWords || '').trim();
  const lowerText = parsedText.toLowerCase();

  let passedFilter = true;
  let filterReason = '';
  if (isMediaOnlyEmpty) {
    passedFilter = false;
    filterReason = 'Пост без текста или только с медиа (media_only_no_text)';
  }
  if (passedFilter && minLen > 0 && plainLen < minLen) {
    passedFilter = false;
    filterReason = `Текст короче ${minLen} симв.`;
  }
  if (
    passedFilter &&
    config.filterMediaOnly &&
    parsedUrls.length === 0 &&
    parsedMediaItems.length === 0 &&
    computedOriginalSourcePhotoUrls.length === 0
  ) {
    passedFilter = false;
    filterReason = 'Нет медиавложения';
  }
  if (passedFilter && kwRaw) {
    const kws = kwRaw.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
    if (kws.length > 0 && !kws.some((k) => lowerText.includes(k))) {
      passedFilter = false;
      filterReason = 'Не найдены ключевые слова';
    }
  }
  if (passedFilter && stopRaw) {
    const stops = stopRaw.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
    const hit = stops.find((s) => lowerText.includes(s));
    if (hit) {
      passedFilter = false;
      filterReason = `Найдено стоп-слово: ${hit}`;
    }
  }
  runningContext.webhookFilterPassed = passedFilter;

  let finalParsedText = parsedText;
  const outputFormatMode = resolveOutputFormatMode(
    config.outputFormatMode ?? config.messageFormat,
    'auto'
  );
  const incomingFormat = detectPostContentFormat(finalParsedText, runningContext.detectedFormat);
  const resolvedFormat: 'v2' | 'rich' =
    outputFormatMode === 'auto' ? incomingFormat : outputFormatMode;
  runningContext.incomingDetectedFormat = incomingFormat;
  runningContext.targetFormatOverride = outputFormatMode;

  let actualCost = 0;
  let convertedFormat = false;
  const hasDownstreamAi = hasActiveDownstreamAiTextOrRewrite(allNodes);

  if (
    outputFormatMode !== 'auto' &&
    !hasDownstreamAi &&
    passedFilter &&
    !isMediaOnlyEmpty &&
    incomingFormat !== resolvedFormat
  ) {
    const v2MediaInfo =
      resolvedFormat === 'v2'
        ? hasV2MediaInScenarioChain(allNodes, {
            ...runningContext,
            imageUrls: effectiveUrls,
            mediaItems: effectiveMediaItems
          })
        : { hasMedia: false, signatureReserve: 0 };
    const conv = await convertPostFormatWithAi1Iirka({
      sourceText: finalParsedText,
      topic: parsedTitle,
      sourceUrl: runningContext.postUrl || runningContext.sourceUrl,
      fromFormat: incomingFormat,
      toFormat: resolvedFormat,
      userId: cleanUserId || runningContext.userId,
      hasMedia: effectiveUrls.length > 0 || effectiveMediaItems.length > 0,
      mediaItems: effectiveMediaItems,
      signatureReserve: v2MediaInfo.signatureReserve,
      signal
    });
    finalParsedText = conv.text;
    actualCost = conv.actualCost;
    convertedFormat = conv.converted;
  }

  runningContext.parsedText = finalParsedText;
  runningContext.text = finalParsedText;
  runningContext.detectedFormat = resolvedFormat;
  runningContext.messageFormat = resolvedFormat;

  const convSuffix = convertedFormat
    ? ` • переделан в ${resolvedFormat === 'rich' ? 'Rich' : 'v2'} (${formatIirkyCount(actualCost)})`
    : '';

  return {
    output: {
      triggerReady: true,
      botVerified: true,
      botMemberStatus: verif.memberStatus,
      sourceChannel: srcChan,
      postUrl: runningContext.postUrl || runningContext.sourceUrl || '',
      title: parsedTitle,
      text: finalParsedText,
      imageUrl: effectiveUrls[0] || '',
      imageUrls: effectiveUrls,
      mediaItems: effectiveMediaItems,
      originalSourcePhotoUrls,
      sourceMediaMode,
      attachmentType: effectiveAttachmentType,
      detectedFormat: resolvedFormat,
      messageFormat: resolvedFormat,
      incomingFormat,
      outputFormatMode,
      convertedFormat,
      passedFilter,
      filterReason,
      draftId: runningContext.draftId || ''
    },
    branchTaken: passedFilter ? 'yes' : 'no',
    message: passedFilter
      ? `Получен пост из ${srcChan} (${finalParsedText.length} симв., медиа: ${effectiveUrls.length}, реф: ${originalSourcePhotoUrls.length}, @iismmAI: ${verif.memberStatus})${convSuffix}`
      : `Пост из ${srcChan} не прошёл фильтр: ${filterReason}`,
    actualCost
  };
}
