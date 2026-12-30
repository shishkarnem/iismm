import { handleUnifiedImageGeneration } from '../../imageBuilderService';
import { getPricingConfigFromDb } from '../../pricing/pricingService';
import { sleepWithSignal, throwIfAborted } from '../../protalk/protalkBotTransport';
import { recordTemplateExampleFromGeneration } from '../../templates/templateExampleTracker';
import {
  combineSystemAndUserPrompt,
  getRequiredScenarioPrompt,
  renderPromptTemplate
} from '../prompts/scenarioPromptsRepo';
import {
  applyScenarioTemplateVariables,
  buildScenarioMacroContext,
  embedGeneratedImagesIntoRichMarkdown,
  ScenarioMacroVars
} from '../scenarioAiHelpers';
import {
  buildCascadeFrameRefsAndPromptSuffix,
  resolveImageNodeFnMode,
  resolveSourcePhotoReferencesForGeneration
} from '../runners/scenarioVisualRunner';
import { normalizeProTalkMediaUrl } from '../../../constants/proTalkStorage';
import { isVideoMediaUrl } from '../../../utils/urlUtils';
import {
  clampAspectRatio829,
  clampBackground829,
  isCensorshipRejectionError
} from '../../image-gen/banana829/callProTalkFunction829';
import { getActiveInfopovodPromptSuffix } from '../../infopovods/infopovodService';
import {
  extractCurrentCardPromptSection,
  getImageGenModelProfile
} from '../../image-gen/shared/imageGenProfiles';

export async function executeAiImageNode(params: {
  nodeType: string;
  config: Record<string, any>;
  runningContext: Record<string, any>;
  handoff: {
    effectiveTopic: string;
    effectiveText?: string;
    effectiveSummary: string;
    effectiveImagePrompt?: string;
  };
  cleanUserId: string;
  settings: any;
  scenarioMeta?: {
    id?: string;
    messageFormat?: 'v2' | 'rich' | 'auto';
  };
  onSubProgress?: (fraction: number, detail: string) => void;
  onCardGenerated?: (generatedUrls: string[], cardIndex: number, totalCards: number, accumulatedCost: number) => void | Promise<void>;
  resumeGeneratedUrls?: string[];
  signal?: AbortSignal;
}): Promise<{ output: Record<string, any>; message: string; actualCost: number }> {
  const {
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
  } = params;

  const genMode = resolveImageNodeFnMode(nodeType, config);
  const isUnlimitedPrompt =
    genMode === 'func_829' ||
    genMode === 'func_791' ||
    genMode === 'func_818' ||
    genMode === 'func_826';
  const batchCount = Math.min(10, Math.max(1, Number(config.imageCount || 1)));
  const topicStr = String(
    handoff.effectiveTopic || runningContext.category || 'Экспертный контент'
  ).trim();
  const textSnippet = handoff.effectiveSummary.slice(0, isUnlimitedPrompt ? 1200 : 240);
  const effectiveAspectRatio =
    genMode === 'func_829'
      ? clampAspectRatio829(config.aspectRatio || 'auto')
      : config.aspectRatio || (isUnlimitedPrompt ? 'auto' : '16:9');
  const resolvedRefs = resolveSourcePhotoReferencesForGeneration({
    genMode,
    config,
    runningContext,
    userId: cleanUserId
  });
  const usedRefsSet = new Set<string>(resolvedRefs.referenceList);

  let basePrompt = '';
  const imgMacroVars: ScenarioMacroVars = buildScenarioMacroContext(runningContext, handoff, {
    topic: topicStr,
    summary: textSnippet
  });
  const expandedStyleHint = applyScenarioTemplateVariables(
    String(config.styleHint || ''),
    imgMacroVars
  ).trim();

  const infopovodImgSuffix = (await getActiveInfopovodPromptSuffix(cleanUserId, 'image'))
    .replace(/\s+/g, ' ')
    .trim();
  let usedTemplateInfopovod = false;

  if (config.promptMode === 'auto_context' || !String(config.imagePrompt || '').trim()) {
    if (handoff.effectiveImagePrompt) {
      basePrompt = handoff.effectiveImagePrompt;
    } else {
      let dbImgPromptRec;
      try {
        dbImgPromptRec = await getRequiredScenarioPrompt('ai_generate_image', genMode);
      } catch (err) {
        if (genMode === 'func_818' || genMode === 'func_829') {
          dbImgPromptRec = await getRequiredScenarioPrompt('ai_generate_image', 'func_791');
        } else {
          throw err;
        }
      }
      usedTemplateInfopovod = Boolean(dbImgPromptRec.user_prompt_template.includes('infopovod_block'));
      const renderedImgUser = renderPromptTemplate(dbImgPromptRec.user_prompt_template, {
        topic: topicStr,
        text_snippet: textSnippet,
        style_hint: expandedStyleHint,
        aspect_ratio: effectiveAspectRatio,
        media_type: config.mediaType || 'photo',
        has_references: resolvedRefs.referenceList.length > 0,
        infopovod_block: infopovodImgSuffix
      });
      basePrompt = combineSystemAndUserPrompt(dbImgPromptRec.system_prompt, renderedImgUser);
    }
  } else {
    basePrompt = applyScenarioTemplateVariables(String(config.imagePrompt), imgMacroVars);
  }

  const modelProfile = getImageGenModelProfile(genMode);
  const maxPromptLen = modelProfile.maxPromptChars;
  const cleanBaseRaw = basePrompt
    .replace(/[\u2028\u2029]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (infopovodImgSuffix && !usedTemplateInfopovod && !cleanBaseRaw.includes('АКТУАЛЬНЫЙ ИНФОПОВОД')) {
    const room = Math.max(80, maxPromptLen - infopovodImgSuffix.length - 1);
    basePrompt = `${cleanBaseRaw.slice(0, room).trim()} ${infopovodImgSuffix}`.trim().slice(0, maxPromptLen);
  } else {
    basePrompt = cleanBaseRaw.slice(0, maxPromptLen);
  }

  const batchSeriesRecord =
    batchCount > 1 ? await getRequiredScenarioPrompt('ai_generate_image', 'batch_series') : null;

  const pricing = getPricingConfigFromDb();
  const cost829 = Number(pricing?.imageModels?.func_829 ?? settings?.costImage829Iirky ?? 8);
  const cost621 = Number(
    pricing?.imageModels?.func_621 ?? settings?.costImage621Iirky ?? settings?.costImageNoTextIirky ?? 5
  );
  const cost826 = Number(pricing?.imageModels?.func_826 ?? settings?.costImage826Iirky ?? 7);
  const cost787 = Number(pricing?.imageModels?.func_787 ?? settings?.costImage787Iirky ?? 0);
  const cost791 = Number(pricing?.imageModels?.func_791 ?? settings?.costImage791Iirky ?? 15);
  const cost818 = Number(pricing?.imageModels?.func_818 ?? settings?.costImage818Iirky ?? 9);
  const primaryUnitCost =
    genMode === 'func_829'
      ? cost829
      : genMode === 'func_818'
      ? cost818
      : genMode === 'func_791'
      ? cost791
      : genMode === 'func_826'
      ? cost826
      : genMode === 'func_621'
      ? cost621
      : cost787;

  const fallbackMode: 'stop_free' | 'retry_safe_787' | 'continue_without_image' =
    config.censorshipFallbackMode === 'retry_safe_787' ||
    config.censorshipFallbackMode === 'continue_without_image'
      ? config.censorshipFallbackMode
      : 'stop_free';

  const cleanResumeUrls = Array.isArray(resumeGeneratedUrls)
    ? resumeGeneratedUrls.map((u) => String(u || '').trim()).filter((u) => /^https?:\/\//i.test(u))
    : [];
  const generatedList: string[] =
    batchCount > 1 && cleanResumeUrls.length > 0 && cleanResumeUrls.length < batchCount
      ? [...cleanResumeUrls]
      : [];
  const resumedCount = generatedList.length;
  let actualTotalCost = 0;
  let fallbackUsedCount = 0;
  let skippedCensorshipCount = 0;

  if (resumedCount > 0) {
    onSubProgress?.(
      Math.min(0.92, 0.2 + (resumedCount / batchCount) * 0.72),
      `Продолжаем с кадра ${resumedCount + 1} из ${batchCount} (готовые кадры ${resumedCount} шт. сохранены)`
    );
  }

  for (let i = resumedCount; i < batchCount; i++) {
    throwIfAborted(signal);
    if (i > 0 && generatedList.length > 0 && modelProfile.cdnPauseMs > 0) {
      await sleepWithSignal(modelProfile.cdnPauseMs, signal);
    }
    onSubProgress?.(
      Math.min(0.92, 0.2 + (i / batchCount) * 0.72),
      batchCount > 1
        ? `Генерация изображения ${i + 1} из ${batchCount} (${genMode})...`
        : `Генерация изображения (${genMode})...`
    );
    const focusedCardBasePrompt =
      batchCount > 1 ? extractCurrentCardPromptSection(basePrompt, i + 1, batchCount) : basePrompt;
    const batchLeadPrefix =
      batchCount > 1
        ? `Создай строго карточку №${i + 1} из ${batchCount} единой серии (раскрывай следующий этап сюжета: ${
            i === 0
              ? 'завязка и начало истории'
              : i === batchCount - 1
              ? 'яркая кульминация и финал'
              : `развитие действия, кадр ${i + 1}`
          }, не повторяй сцены других карточек): `
        : '';
    const rawFramePrompt = batchSeriesRecord
      ? combineSystemAndUserPrompt(
          batchSeriesRecord.system_prompt,
          renderPromptTemplate(batchSeriesRecord.user_prompt_template, {
            base_prompt: focusedCardBasePrompt,
            frame_index: i + 1,
            frames_total: batchCount,
            media_type: config.mediaType || 'album',
            aspect_ratio: effectiveAspectRatio,
            infopovod_block: focusedCardBasePrompt.includes('АКТУАЛЬНЫЙ ИНФОПОВОД') ? '' : infopovodImgSuffix
          })
        )
      : focusedCardBasePrompt;
    const baseFramePrompt = `${batchLeadPrefix}${rawFramePrompt}`
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, maxPromptLen);
    const frameCascade = buildCascadeFrameRefsAndPromptSuffix({
      genMode,
      manualRefs: resolvedRefs.manualRefs,
      sourceAutoRefs: resolvedRefs.sourceAutoRefs,
      priorGeneratedUrls: generatedList,
      basePrompt: baseFramePrompt,
      maxPromptLen
    });
    frameCascade.frameRefs.forEach((u) => usedRefsSet.add(u));
    const framePrompt = frameCascade.promptWithRefs;
    const frameRefsJoined = frameCascade.joinedRefs;

    let frameUrl = '';
    let frameCost = primaryUnitCost;
    try {
      const fnRes = await handleUnifiedImageGeneration({
        mode: genMode,
        prompt: framePrompt,
        userId: cleanUserId,
        aspectRatio: effectiveAspectRatio,
        referenceUrl: frameCascade.frameRefs[0],
        filesUrl: frameRefsJoined,
        resolution: '1K',
        ai_model:
          genMode === 'func_829'
            ? 'nano-banana-3'
            : genMode === 'func_818'
            ? 'muse-image'
            : genMode === 'func_791'
            ? 'gpt-image-2.5-sunburst'
            : genMode === 'func_826'
            ? 'flux-826'
            : config.ai_model || 'am/flux.2-klein-4b',
        size: isUnlimitedPrompt ? '' : config.size,
        quality: genMode === 'func_826' ? 'low' : config.quality,
        output_format: genMode === 'func_826' ? 'png' : config.output_format,
        response_format: config.response_format,
        images: genMode === 'func_787' && frameRefsJoined ? frameRefsJoined : config.images,
        images_url: config.images_url,
        images_urls: frameRefsJoined,
        background:
          genMode === 'func_829'
            ? clampBackground829(config.background || 'opaque')
            : config.background,
        generation_mode: config.mode || config.generation_mode,
        debug: Boolean(config.debug),
        skipBilling: true,
        skipHiddenRule: true,
        signal
      });
      if (!fnRes.ok || !fnRes.imageUrl) {
        throw new Error(fnRes.error || 'Ошибка генерации изображения');
      }
      frameUrl = fnRes.imageUrl;
    } catch (err: any) {
      if (!isCensorshipRejectionError(err) || fallbackMode === 'stop_free') {
        throw err;
      }
      if (fallbackMode === 'continue_without_image') {
        skippedCensorshipCount += 1;
        frameCost = 0;
        continue;
      }
      const mappedSize787 =
        config.size ||
        (effectiveAspectRatio === '9:16'
          ? '1024x1792'
          : effectiveAspectRatio === '1:1'
          ? '1024x1024'
          : '1792x1024');
      const safePrompt = `${framePrompt.slice(0, 420)}. Чистая нейтральная иллюстрация без текста и спорных деталей.`;
      const fbRes = await handleUnifiedImageGeneration({
        mode: 'func_787',
        prompt: safePrompt.slice(0, 500),
        userId: cleanUserId,
        aspectRatio: effectiveAspectRatio === 'auto' ? '16:9' : effectiveAspectRatio,
        size: mappedSize787,
        ai_model: 'am/flux.2-klein-4b',
        skipBilling: true,
        skipHiddenRule: true,
        signal
      });
      if (!fbRes.ok || !fbRes.imageUrl) {
        throw new Error(fbRes.error || err?.message || 'Ошибка запасной генерации 787 Free');
      }
      frameUrl = fbRes.imageUrl;
      frameCost = cost787;
      fallbackUsedCount += 1;
    }

    if (frameUrl) {
      generatedList.push(frameUrl);
      actualTotalCost += frameCost;
      try {
        await onCardGenerated?.([...generatedList], i + 1, batchCount, actualTotalCost);
      } catch {}
      onSubProgress?.(
        Math.min(0.97, 0.2 + ((i + 1) / batchCount) * 0.75),
        `Готово кадров: ${i + 1} из ${batchCount}`
      );
    }
  }

  const isRichCtx =
    runningContext.messageFormat === 'rich' ||
    scenarioMeta?.messageFormat === 'rich';
  const triggerMediaMode = String(runningContext.sourceMediaMode || '');
  const hasOriginalSourceMedia =
    Boolean(runningContext.parsedFromRssFeed || runningContext.parsedFromTelegramParser) &&
    ((Array.isArray(runningContext.originalRssMediaUrls) && runningContext.originalRssMediaUrls.length > 0) ||
      (Array.isArray(runningContext.originalSourcePhotoUrls) && runningContext.originalSourcePhotoUrls.length > 0));
  const keepSourceMedia =
    triggerMediaMode === 'remove_original' ||
    triggerMediaMode === 'replace_with_generated' ||
    config.replaceExistingMedia === true
      ? false
      : config.keepSourceMedia === true ||
        config.replaceExistingMedia === false ||
        (hasOriginalSourceMedia && config.keepSourceMedia !== false);

  const normalizeUrl = (u: string) => {
    const clean = String(u || '').trim();
    return clean ? normalizeProTalkMediaUrl(clean) || clean : '';
  };

  if (generatedList.length === 0 && skippedCensorshipCount > 0) {
    return {
      output: {
        imageUrl: '',
        imageUrls: keepSourceMedia && Array.isArray(runningContext.imageUrls) ? runningContext.imageUrls : [],
        generatedImageUrls: [],
        referenceUrlsUsed: Array.from(usedRefsSet),
        sourceReferenceUrlsCount: resolvedRefs.sourceAutoRefs.length,
        skippedCensorshipCount,
        functionMode: genMode,
        prompt: basePrompt
      },
      message: 'Генерация новой картинки пропущена из-за ограничений цензуры (0 Иирок), сценарий продолжен.',
      actualCost: 0
    };
  }

  const prevGenerated = Array.isArray(runningContext.generatedImageUrls)
    ? runningContext.generatedImageUrls.map(normalizeUrl).filter(Boolean)
    : [];
  const mergedItemsMap = new Map<string, Record<string, any>>();

  if (keepSourceMedia) {
    const rssOrigItems: any[] = Array.isArray(runningContext.originalRssMediaItems)
      ? runningContext.originalRssMediaItems
      : [];
    rssOrigItems.forEach((item) => {
      const norm = normalizeUrl(item?.url);
      if (norm && !mergedItemsMap.has(norm)) {
        mergedItemsMap.set(norm, { ...item, url: norm });
      }
    });
    const origAllUrls: string[] = [
      ...(Array.isArray(runningContext.originalRssMediaUrls) ? runningContext.originalRssMediaUrls : []),
      ...(Array.isArray(runningContext.originalSourcePhotoUrls) ? runningContext.originalSourcePhotoUrls : [])
    ];
    origAllUrls.forEach((rawU) => {
      const norm = normalizeUrl(rawU);
      if (norm && !mergedItemsMap.has(norm)) {
        mergedItemsMap.set(norm, { type: isVideoMediaUrl(norm) ? 'video' : 'photo', url: norm });
      }
    });

    const existingMediaItems: any[] = Array.isArray(runningContext.mediaItems)
      ? runningContext.mediaItems
      : Array.isArray(runningContext.styleMeta?.mediaItems)
      ? runningContext.styleMeta.mediaItems
      : [];
    existingMediaItems.forEach((item) => {
      const norm = normalizeUrl(item?.url);
      if (norm && !mergedItemsMap.has(norm)) {
        mergedItemsMap.set(norm, { ...item, url: norm });
      }
    });
    const fallbackUrls: string[] = [
      ...(Array.isArray(runningContext.imageUrls) ? runningContext.imageUrls : []),
      ...(Array.isArray(runningContext.attachmentUrls) ? runningContext.attachmentUrls : []),
      ...(runningContext.imageUrl ? [runningContext.imageUrl] : [])
    ];
    fallbackUrls.forEach((rawU) => {
      const norm = normalizeUrl(rawU);
      if (norm && !mergedItemsMap.has(norm)) {
        const inferredType =
          runningContext.attachmentType === 'video' || isVideoMediaUrl(norm) ? 'video' : 'photo';
        mergedItemsMap.set(norm, { type: inferredType, url: norm });
      }
    });
  } else if (config.replaceExistingMedia !== true) {
    prevGenerated.forEach((norm) => {
      if (norm && !mergedItemsMap.has(norm)) {
        mergedItemsMap.set(norm, { type: 'photo', url: norm });
      }
    });
  }

  const normalizedGenerated = generatedList.map(normalizeUrl).filter(Boolean);
  normalizedGenerated.forEach((u) => {
    if (!mergedItemsMap.has(u)) {
      mergedItemsMap.set(u, { type: 'photo', url: u });
    }
  });

  const mergedItems = Array.from(mergedItemsMap.values());
  const mergedUrls = mergedItems.map((m) => String(m.url)).filter(Boolean);
  const allGeneratedUrls = Array.from(
    new Set(
      config.replaceExistingMedia === true
        ? normalizedGenerated
        : [...prevGenerated, ...normalizedGenerated]
    )
  );

  if (isRichCtx && config.embedInRichText !== false && String(runningContext.text || '').trim()) {
    runningContext.text = embedGeneratedImagesIntoRichMarkdown(
      String(runningContext.text),
      normalizedGenerated
    );
  }

  const targetMediaType =
    mergedUrls.length > 1
      ? config.mediaType || 'album'
      : batchCount <= 1
      ? mergedItems[0]?.type || 'photo'
      : config.mediaType || 'album';
  runningContext.coverImageUrl = keepSourceMedia ? (mergedUrls[0] || normalizedGenerated[0]) : normalizedGenerated[0];
  runningContext.imageUrl = mergedUrls[0] || normalizedGenerated[0];
  runningContext.imageUrls = mergedUrls;
  runningContext.attachmentUrls = mergedUrls;
  runningContext.mediaItems = mergedItems;
  runningContext.generatedImageUrls = allGeneratedUrls;
  runningContext.mediaType = targetMediaType;
  runningContext.attachmentType = isRichCtx
    ? mergedItems.length === 1
      ? mergedItems[0].type || 'photo'
      : mergedUrls.length > 1
      ? 'album'
      : 'photo'
    : mergedUrls.length > 1
    ? 'album'
    : mergedItems[0]?.type === 'video'
    ? 'video'
    : 'photo';
  runningContext.imagePrompt = basePrompt;
  runningContext.styleMeta = {
    ...(runningContext.styleMeta || {}),
    mediaItems: mergedItems,
    imageStyleId:
      (config.imageStyleId && String(config.imageStyleId) !== 'none'
        ? String(config.imageStyleId)
        : undefined) || runningContext.styleMeta?.imageStyleId
  };
  void recordTemplateExampleFromGeneration({
    templateIds: [config.imageStyleId, config.albumTemplateId, scenarioMeta?.id],
    mediaUrls: generatedList
  });

  const extraTags: string[] = [];
  if (resolvedRefs.sourceAutoRefs.length > 0) {
    extraTags.push(`автореференсы: ${resolvedRefs.sourceAutoRefs.length}`);
  }
  if (fallbackUsedCount > 0) {
    extraTags.push(`запасной 787 Free: ${fallbackUsedCount}`);
  }
  if (skippedCensorshipCount > 0) {
    extraTags.push(`пропущено по цензуре: ${skippedCensorshipCount}`);
  }

  return {
    output: {
      imageUrl: normalizedGenerated[0],
      imageUrls: mergedUrls,
      generatedImageUrls: allGeneratedUrls,
      referenceUrlsUsed: Array.from(usedRefsSet),
      sourceReferenceUrlsCount: resolvedRefs.sourceAutoRefs.length,
      fallbackUsedCount,
      skippedCensorshipCount,
      mediaType: targetMediaType,
      functionMode: genMode,
      prompt: basePrompt
    },
    message:
      generatedList.length > 1
        ? `Сгенерировано картинок: ${generatedList.length} шт. (${targetMediaType})${
            extraTags.length > 0 ? ` · ${extraTags.join(' · ')}` : ''
          }`
        : `Изображение успешно сгенерировано${
            extraTags.length > 0 ? ` (${extraTags.join(' · ')})` : ''
          }`,
    actualCost: actualTotalCost
  };
}
