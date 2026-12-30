import { handleUnifiedImageGeneration } from '../../imageBuilderService';
import { applyScenarioTemplateVariables, buildScenarioMacroContext } from '../scenarioAiHelpers';
import { ScenarioRichPart } from '../../../types';
import { getPricingConfigFromDb } from '../../pricing/pricingService';
import { getRequiredScenarioPrompt, renderPromptTemplate } from '../prompts/scenarioPromptsRepo';
import { sleepWithSignal, throwIfAborted } from '../../protalk/protalkBotTransport';
import { normalizeProTalkMediaUrl, isDefaultBrandAvatarUrl } from '../../../constants/proTalkStorage';
import { getSyncPgDB } from '../../pg/cache/pgMemAdapter';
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

const AUDIO_DOC_EXT_RE = /\.(mp3|ogg|wav|m4a|flac|aac|pdf|zip|rar|7z|doc|docx|xls|xlsx|txt|csv)(\?|$)/i;

export type ScenarioImageFnMode =
  | 'func_829'
  | 'func_787'
  | 'func_621'
  | 'func_826'
  | 'func_791'
  | 'func_818';

function isLikelyPhotoReferenceUrl(url: string, explicitType?: string): boolean {
  const clean = String(url || '').trim();
  if (!clean) return false;
  const t = String(explicitType || '').toLowerCase();
  if (t && t !== 'photo' && t !== 'image') return false;
  if (isVideoMediaUrl(clean) || AUDIO_DOC_EXT_RE.test(clean)) return false;
  return true;
}

function toPublicReferenceUrl(raw: string): string {
  const clean = String(raw || '').trim();
  if (!clean) return '';
  const norm = normalizeProTalkMediaUrl(clean) || clean;
  if (/^https?:\/\//i.test(norm)) return norm;
  const baseUrl = String(process.env.APP_URL || process.env.PUBLIC_URL || 'https://iismm.ru')
    .trim()
    .replace(/\/+$/, '');
  if (norm.startsWith('/')) return `${baseUrl}${norm}`;
  return '';
}

function resolveAuthorAvatarReferenceUrl(
  userId: string | undefined,
  runningContext: Record<string, any>
): string {
  const fromContext = toPublicReferenceUrl(
    String(runningContext.authorAvatarUrl || runningContext.userAvatarUrl || '')
  );
  if (fromContext && !isDefaultBrandAvatarUrl(fromContext) && isLikelyPhotoReferenceUrl(fromContext)) {
    return fromContext;
  }

  const cleanUid = String(userId || runningContext.userId || '').trim();
  if (!cleanUid) return '';

  try {
    const dbInstance = getSyncPgDB();
    if (!dbInstance) return '';
    const res = dbInstance.exec(
      'SELECT user_avatar, photo_url FROM users WHERE id = ? OR telegram_id = ? LIMIT 1',
      [cleanUid, cleanUid]
    );
    const row = res?.[0]?.values?.[0];
    if (!row) return '';
    const rawCandidate = String(row[0] || row[1] || '').trim();
    const pub = toPublicReferenceUrl(rawCandidate);
    if (pub && !isDefaultBrandAvatarUrl(pub) && isLikelyPhotoReferenceUrl(pub)) {
      return pub;
    }
  } catch (err) {
    console.warn('[scenarioVisualRunner] Author avatar lookup failed:', err);
  }
  return '';
}

export function resolveSourcePhotoReferencesForGeneration(params: {
  genMode: ScenarioImageFnMode;
  config: Record<string, any>;
  runningContext: Record<string, any>;
  userId?: string;
}): {
  referenceList: string[];
  joinedRefs: string;
  sourceAutoRefs: string[];
  manualRefs: string[];
} {
  const { genMode, config, runningContext, userId } = params;
  if (genMode === 'func_621') {
    return { referenceList: [], joinedRefs: '', sourceAutoRefs: [], manualRefs: [] };
  }

  const maxLimit = getImageGenModelProfile(genMode).maxRefs;

  const authorAvatarRef = config.useAuthorAvatarAsReference
    ? resolveAuthorAvatarReferenceUrl(userId, runningContext)
    : '';

  const manualCandidates = [
    authorAvatarRef,
    config.filesUrl,
    config.images_urls,
    config.imagesUrls818,
    config.imagesUrls791,
    config.images,
    config.referenceUrl
  ]
    .flatMap((v) => String(v || '').split(/[\s,]+/))
    .map(toPublicReferenceUrl)
    .filter((u) => isLikelyPhotoReferenceUrl(u));
  const manualRefs = Array.from(new Set(manualCandidates));

  const autoEnabled =
    config.useSourceImageReferences !== false &&
    runningContext.sourceMediaMode !== 'remove_original';
  const generatedSet = new Set(
    (Array.isArray(runningContext.generatedImageUrls) ? runningContext.generatedImageUrls : [])
      .map(toPublicReferenceUrl)
      .filter(Boolean)
  );

  const sourceAutoCandidates: string[] = [];
  if (autoEnabled) {
    const pushIfPhoto = (rawUrl: any, explicitType?: string) => {
      const pub = toPublicReferenceUrl(String(rawUrl || ''));
      if (!pub || generatedSet.has(pub)) return;
      if (!isLikelyPhotoReferenceUrl(pub, explicitType)) return;
      sourceAutoCandidates.push(pub);
    };

    if (Array.isArray(runningContext.originalRssMediaItems)) {
      for (const item of runningContext.originalRssMediaItems) {
        pushIfPhoto(item?.url, item?.type);
      }
    }
    if (Array.isArray(runningContext.originalRssMediaUrls)) {
      for (const u of runningContext.originalRssMediaUrls) {
        pushIfPhoto(u);
      }
    }
    if (Array.isArray(runningContext.originalSourcePhotoUrls)) {
      for (const u of runningContext.originalSourcePhotoUrls) {
        pushIfPhoto(u);
      }
    }

    const isParsedSource = Boolean(
      runningContext.parsedFromRssFeed ||
        runningContext.parsedFromTelegramParser ||
        runningContext.webhookVerified ||
        runningContext.rssPreparedByPoller
    );
    if (isParsedSource) {
      if (Array.isArray(runningContext.mediaItems)) {
        for (const item of runningContext.mediaItems) {
          pushIfPhoto(item?.url, item?.type);
        }
      }
      if (Array.isArray(runningContext.attachmentUrls)) {
        for (const u of runningContext.attachmentUrls) pushIfPhoto(u);
      }
      if (Array.isArray(runningContext.imageUrls)) {
        for (const u of runningContext.imageUrls) pushIfPhoto(u);
      }
      if (runningContext.imageUrl) pushIfPhoto(runningContext.imageUrl);
      if (runningContext.coverImageUrl) pushIfPhoto(runningContext.coverImageUrl);
    }
  }

  const manualSet = new Set(manualRefs);
  const sourceAutoRefs = Array.from(new Set(sourceAutoCandidates)).filter((u) => !manualSet.has(u));
  const referenceList = Array.from(new Set([...manualRefs, ...sourceAutoRefs])).slice(0, maxLimit);
  return {
    referenceList,
    joinedRefs: referenceList.join(','),
    sourceAutoRefs,
    manualRefs
  };
}

export function getImageModelMaxRefsLimit(genMode: ScenarioImageFnMode): number {
  return getImageGenModelProfile(genMode).maxRefs;
}

export function buildCascadeFrameRefsAndPromptSuffix(params: {
  genMode: ScenarioImageFnMode;
  manualRefs: string[];
  sourceAutoRefs: string[];
  priorGeneratedUrls: string[];
  basePrompt: string;
  maxPromptLen: number;
}): {
  frameRefs: string[];
  joinedRefs: string | undefined;
  promptWithRefs: string;
} {
  const { genMode, manualRefs, sourceAutoRefs, priorGeneratedUrls, basePrompt, maxPromptLen } = params;
  const maxLimit = getImageModelMaxRefsLimit(genMode);
  if (maxLimit <= 0) {
    return { frameRefs: [], joinedRefs: undefined, promptWithRefs: basePrompt.slice(0, maxPromptLen) };
  }

  const priorClean = Array.from(new Set((priorGeneratedUrls || []).map(toPublicReferenceUrl).filter(Boolean)));
  const anchorFirst = priorClean[0] || '';
  const immediatePrev = priorClean.length > 0 ? priorClean[priorClean.length - 1] : '';
  const middlePrior = priorClean.length > 2 ? priorClean.slice(1, -1) : [];

  // Preserve ALL previously generated frames up to the generator's real maxRefs limit
  // (e.g., 16 for 791, 14 for 829, 10 for 818/826, 4 for 787) so style and characters stay consistent.
  // Priority when slots fill up: manual character/style refs -> anchor #1 + immediate prev -> all intermediate frames -> auto source photos.
  const ordered =
    priorClean.length > 0
      ? [...manualRefs, anchorFirst, immediatePrev, ...middlePrior, ...sourceAutoRefs]
      : [...manualRefs, ...sourceAutoRefs];
  const frameRefs = Array.from(new Set(ordered.filter(Boolean))).slice(0, maxLimit);
  const joinedRefs = frameRefs.join(',') || undefined;

  if (frameRefs.length === 0) {
    return { frameRefs, joinedRefs, promptWithRefs: basePrompt.slice(0, maxPromptLen) };
  }

  const frameRefsSet = new Set(frameRefs);
  const usedManualCount = manualRefs.filter((u) => frameRefsSet.has(u)).length;
  const usedPriorCount = priorClean.filter((u) => frameRefsSet.has(u)).length;
  const usedSourceCount = sourceAutoRefs.filter((u) => frameRefsSet.has(u)).length;

  const refRoles: string[] = [];
  if (usedManualCount > 0) {
    refRoles.push(`выбранные референсы образов (${usedManualCount} шт.)`);
  }
  if (usedPriorCount > 0) {
    refRoles.push(
      usedPriorCount === 1
        ? 'предыдущий опорный кадр серии'
        : usedPriorCount === priorClean.length
        ? `все предыдущие кадры серии (№1–${priorClean.length})`
        : `ключевые предыдущие кадры серии (${usedPriorCount} из ${priorClean.length}, включая первый и последний)`
    );
  }
  if (usedSourceCount > 0) {
    refRoles.push(`исходные фото материала (${usedSourceCount} шт.)`);
  }

  const refHint =
    usedPriorCount > 0
      ? `Обязательно учти все приложенные изображения-референсы (${frameRefs.length} шт.: ${refRoles.join(', ')}). Строго сохраняй внешность одних и тех же персонажей (лица, возраст, причёску, одежду, аксессуары), объекты, цветовую палитру, освещение и окружение из предыдущих кадров, развивая только новое действие и следующий момент сцены.`
      : `Обязательно учти все приложенные изображения-референсы (${frameRefs.length} шт.: ${refRoles.join(', ')}). Точно перенеси внешность персонажей, одежду, предметы, цветовую гамму и стиль каждого приложенного референса в единую сцену.`;

  const cleanBase = basePrompt.replace(/\s+/g, ' ').trim();
  const roomForBase = Math.max(120, maxPromptLen - refHint.length - 2);
  const trimmedBase = cleanBase.slice(0, roomForBase).trim();
  const promptWithRefs = `${trimmedBase}${/[.!?]$/.test(trimmedBase) ? '' : '.'} ${refHint}`
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxPromptLen);

  return { frameRefs, joinedRefs, promptWithRefs };
}

export function resolveImageNodeFnMode(type: string, cfg: any): ScenarioImageFnMode {
  const raw = String(cfg?.functionMode || '').trim().toLowerCase();
  if (raw === 'func_829' || raw === '829' || raw === 'banana' || raw === 'nano-banana-3') {
    return 'func_829';
  }
  if (raw === 'func_784') {
    return 'func_826';
  }
  if (
    raw === 'func_787' ||
    raw === 'func_621' ||
    raw === 'func_826' ||
    raw === 'func_791' ||
    raw === 'func_818'
  ) {
    return raw as ScenarioImageFnMode;
  }
  if (type === 'ai_generate_image_with_text') return 'func_826';
  if (type === 'ai_generate_image_free' || type === 'ai_generate_image_no_text') return 'func_787';
  return 'func_829';
}

export async function executeRichPartVisualNode(params: {
  nodeType: string;
  config: Record<string, any>;
  runningContext: Record<string, any>;
  handoff: {
    effectiveTopic: string;
    effectiveText?: string;
    effectiveSummary?: string;
    effectiveImagePrompt?: string;
  };
  cleanUserId: string;
  settings: any;
  onSubProgress?: (fraction: number, detail: string) => void;
  signal?: AbortSignal;
}): Promise<{ output: Record<string, any>; message: string; actualCost: number }> {
  const { nodeType, config, runningContext, handoff, cleanUserId, settings, onSubProgress, signal } = params;
  throwIfAborted(signal);
  const genMode = resolveImageNodeFnMode(nodeType, config);
  const isUnlimitedPrompt =
    genMode === 'func_829' ||
    genMode === 'func_791' ||
    genMode === 'func_818' ||
    genMode === 'func_826';
  const visualKind: 'image' | 'slideshow' | 'collage' =
    nodeType === 'rich_part_slideshow'
      ? 'slideshow'
      : nodeType === 'rich_part_collage'
      ? 'collage'
      : 'image';
  const perPartCount =
    visualKind === 'image'
      ? 1
      : Math.min(10, Math.max(2, Number(config.slidesPerPart || config.imageCount || 3)));
  const position: 'before_heading' | 'before_text' | 'after_heading' | 'after_text' =
    config.partVisualPosition || config.visualPosition || 'after_heading';

  let partsList: ScenarioRichPart[] =
    Array.isArray(runningContext.parts) && runningContext.parts.length > 0
      ? [...runningContext.parts]
      : [
          {
            index: 1,
            heading: runningContext.title || runningContext.topic,
            text: runningContext.text || ''
          }
        ];

  const isSelectedMode =
    config.applyToParts === 'selected' || config.partTargetMode === 'selected';
  const selectedNums: number[] =
    isSelectedMode && Array.isArray(config.selectedPartNumbers)
      ? config.selectedPartNumbers.map(Number)
      : partsList.map((p) => p.index);

  const totalTargetParts = partsList.filter((p) => selectedNums.includes(p.index)).length;
  const totalExpectedImages = Math.max(1, totalTargetParts * perPartCount);
  const allGeneratedUrls: string[] = [];
  let generatedImagesCount = 0;
  let actualStepCost = 0;
  let fallbackUsedCount = 0;
  let skippedCensorshipCount = 0;

  const defaultRatio = isUnlimitedPrompt ? 'auto' : '16:9';
  const effectiveAspect =
    genMode === 'func_829'
      ? clampAspectRatio829(String(config.aspectRatio || 'auto'))
      : String(config.aspectRatio || defaultRatio);
  const mappedSize787 =
    config.size ||
    (effectiveAspect === '9:16'
      ? '1024x1792'
      : effectiveAspect === '1:1'
      ? '1024x1024'
      : '1792x1024');

  const modelProfile = getImageGenModelProfile(genMode);
  const maxPromptChars = modelProfile.maxPromptChars;
  const resolvedRefs = resolveSourcePhotoReferencesForGeneration({
    genMode,
    config,
    runningContext,
    userId: cleanUserId
  });
  const usedRefsSet = new Set<string>(resolvedRefs.referenceList);

  const pricing = getPricingConfigFromDb();
  const cost829 = Number(pricing?.imageModels?.func_829 ?? settings?.costImage829Iirky ?? 8);
  const cost621 = Number(pricing?.imageModels?.func_621 ?? settings?.costImage621Iirky ?? settings?.costImageNoTextIirky ?? 5);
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

  const visualDbNodeType =
    nodeType === 'rich_part_slideshow' || nodeType === 'rich_part_collage' || nodeType === 'rich_part_image'
      ? nodeType
      : 'rich_part_image';
  const dbPartVisualPrompt = await getRequiredScenarioPrompt(visualDbNodeType, 'default');
  const infopovodImgSuffix = (await getActiveInfopovodPromptSuffix(cleanUserId, 'image'))
    .replace(/\s+/g, ' ')
    .trim();

  onSubProgress?.(
    0.1,
    `Каскадная генерация визуалов для ${totalTargetParts} ч. (${totalExpectedImages} кадр., ${effectiveAspect})...`
  );

  const updatedParts: ScenarioRichPart[] = [];
  for (let pIdx = 0; pIdx < partsList.length; pIdx++) {
    throwIfAborted(signal);
    const part = partsList[pIdx];
    if (!selectedNums.includes(part.index)) {
      updatedParts.push(part);
      continue;
    }

    const partMacroVars = buildScenarioMacroContext(runningContext, handoff, {
      text: part.text,
      partHeading: part.heading,
      partText: part.text,
      partIndex: part.index
    });
    const customConfigPrompt = applyScenarioTemplateVariables(
      String(config.imagePrompt || ''),
      partMacroVars
    ).trim();
    const expandedStyleHint = applyScenarioTemplateVariables(
      String(config.styleHint || ''),
      partMacroVars
    ).trim();
    const explicitPrompt =
      config.promptMode === 'custom_template' && customConfigPrompt
        ? customConfigPrompt
        : part.imagePrompt || customConfigPrompt;

    const urlsForPart: string[] = [];
    for (let f = 0; f < perPartCount; f++) {
      throwIfAborted(signal);
      if (allGeneratedUrls.length > 0 && modelProfile.cdnPauseMs > 0) {
        await sleepWithSignal(modelProfile.cdnPauseMs, signal);
      }
      onSubProgress?.(
        Math.min(0.92, 0.12 + (generatedImagesCount / totalExpectedImages) * 0.8),
        `Каскад: генерация кадра ${generatedImagesCount + 1} из ${totalExpectedImages} (часть ${part.index}, ${effectiveAspect})...`
      );
      const focusedExplicitPrompt =
        explicitPrompt && perPartCount > 1
          ? extractCurrentCardPromptSection(explicitPrompt, f + 1, perPartCount)
          : explicitPrompt;
      const renderedFramePrompt = focusedExplicitPrompt
        ? `${focusedExplicitPrompt}${perPartCount > 1 ? ` (кадр ${f + 1} из ${perPartCount})` : ''}`
        : renderPromptTemplate(dbPartVisualPrompt.user_prompt_template, {
            part_index: part.index,
            parts_total: partsList.length,
            part_heading: part.heading || '',
            part_text: String(part.text || '').slice(0, isUnlimitedPrompt ? 1200 : 280),
            topic: handoff.effectiveTopic || `Часть ${part.index}`,
            style_hint: expandedStyleHint,
            aspect_ratio: effectiveAspect,
            function_mode: genMode,
            frame_index: f + 1,
            frames_total: perPartCount,
            infopovod_block: infopovodImgSuffix
          });
      const cleanRendered = renderedFramePrompt
        .replace(/[\u2028\u2029]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      const rawFramePrompt =
        infopovodImgSuffix && !cleanRendered.includes('АКТУАЛЬНЫЙ ИНФОПОВОД')
          ? `${cleanRendered.slice(0, Math.max(80, maxPromptChars - infopovodImgSuffix.length - 1)).trim()} ${infopovodImgSuffix}`
              .trim()
              .slice(0, maxPromptChars)
          : cleanRendered.slice(0, maxPromptChars);
      const frameCascade = buildCascadeFrameRefsAndPromptSuffix({
        genMode,
        manualRefs: resolvedRefs.manualRefs,
        sourceAutoRefs: resolvedRefs.sourceAutoRefs,
        priorGeneratedUrls: allGeneratedUrls,
        basePrompt: rawFramePrompt,
        maxPromptLen: maxPromptChars
      });
      frameCascade.frameRefs.forEach((u) => usedRefsSet.add(u));
      const framePrompt = frameCascade.promptWithRefs;
      const frameRefUrls = frameCascade.joinedRefs;

      let resolvedImageUrl = '';
      let frameCost = primaryUnitCost;
      try {
        const fnRes = await handleUnifiedImageGeneration({
          mode: genMode,
          prompt: framePrompt,
          userId: cleanUserId,
          aspectRatio: effectiveAspect,
          referenceUrl: frameCascade.frameRefs[0],
          filesUrl: frameRefUrls,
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
          size: isUnlimitedPrompt ? '' : mappedSize787,
          quality: genMode === 'func_826' ? 'low' : config.quality,
          output_format: genMode === 'func_826' ? 'png' : config.output_format,
          response_format: config.response_format,
          images: genMode === 'func_787' && frameRefUrls ? frameRefUrls : config.images,
          images_url: config.images_url,
          images_urls: frameRefUrls,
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
          throw new Error(fnRes.error || `Ошибка каскадной генерации визуала для части ${part.index}`);
        }
        resolvedImageUrl = fnRes.imageUrl;
      } catch (err: any) {
        if (!isCensorshipRejectionError(err) || fallbackMode === 'stop_free') {
          throw err;
        }
        if (fallbackMode === 'continue_without_image') {
          skippedCensorshipCount += 1;
          frameCost = 0;
          continue;
        }
        // retry_safe_787
        const safePrompt = `${framePrompt.slice(0, 420)}. Чистая нейтральная иллюстрация без текста и спорных деталей.`;
        const fbRes = await handleUnifiedImageGeneration({
          mode: 'func_787',
          prompt: safePrompt.slice(0, 500),
          userId: cleanUserId,
          aspectRatio: effectiveAspect === 'auto' ? '16:9' : effectiveAspect,
          size: mappedSize787,
          ai_model: 'am/flux.2-klein-4b',
          skipBilling: true,
          skipHiddenRule: true,
          signal
        });
        if (!fbRes.ok || !fbRes.imageUrl) {
          throw new Error(fbRes.error || err?.message || 'Ошибка запасной генерации 787 Free');
        }
        resolvedImageUrl = fbRes.imageUrl;
        frameCost = cost787;
        fallbackUsedCount += 1;
      }

      if (resolvedImageUrl) {
        urlsForPart.push(resolvedImageUrl);
        allGeneratedUrls.push(resolvedImageUrl);
        generatedImagesCount += 1;
        actualStepCost += frameCost;
        onSubProgress?.(
          Math.min(0.96, 0.12 + (generatedImagesCount / totalExpectedImages) * 0.84),
          `Готово каскадно: ${generatedImagesCount} из ${totalExpectedImages} (часть ${part.index})`
        );
      }
    }

    updatedParts.push({
      ...part,
      visualType: visualKind,
      imageUrls: urlsForPart,
      visualPosition: position
    });
  }
  partsList = updatedParts;

  const effectivePartUrls = Array.from(
    new Set(
      [
        ...partsList.flatMap((p) => (Array.isArray(p.imageUrls) ? p.imageUrls : [])),
        ...allGeneratedUrls
      ]
        .map((u) => String(u || '').trim())
        .filter(Boolean)
    )
  );

  const shouldKeepOriginalRss =
    runningContext.sourceMediaMode !== 'replace_with_generated' &&
    runningContext.sourceMediaMode !== 'remove_original';
  const originalRssUrls: string[] =
    shouldKeepOriginalRss && Array.isArray(runningContext.originalRssMediaUrls)
      ? runningContext.originalRssMediaUrls.map((u: any) => String(u || '').trim()).filter(Boolean)
      : [];
  const originalRssItems: any[] =
    shouldKeepOriginalRss && Array.isArray(runningContext.originalRssMediaItems)
      ? runningContext.originalRssMediaItems
      : [];
  const mergedPartAndRssUrls = Array.from(new Set([...originalRssUrls, ...effectivePartUrls]));
  const mergedMediaItems: any[] = [];
  const seenMediaUrl = new Set<string>();
  for (const item of [...originalRssItems, ...effectivePartUrls.map((u) => ({ type: 'photo', url: u }))]) {
    const u = String(item?.url || '').trim();
    if (!u || seenMediaUrl.has(u)) continue;
    seenMediaUrl.add(u);
    mergedMediaItems.push({ ...item, type: item?.type || 'photo', url: u });
  }

  runningContext.parts = partsList;
  runningContext.messageFormat = 'rich';
  runningContext.richAssembled = false;
  if (mergedPartAndRssUrls.length > 0) {
    runningContext.imageUrl = mergedPartAndRssUrls[0];
    runningContext.imageUrls = mergedPartAndRssUrls;
    runningContext.attachmentUrls = mergedPartAndRssUrls;
    runningContext.generatedImageUrls = effectivePartUrls;
    runningContext.mediaItems = mergedMediaItems;
    runningContext.attachmentType = mergedPartAndRssUrls.length > 1 ? 'album' : mergedMediaItems[0]?.type || 'photo';
  }

  const kindLabel =
    visualKind === 'slideshow' ? 'слайдер' : visualKind === 'collage' ? 'коллаж' : 'картинка';
  const extraNotes: string[] = [];
  if (resolvedRefs.sourceAutoRefs.length > 0) {
    extraNotes.push(`автореференсы: ${resolvedRefs.sourceAutoRefs.length}`);
  }
  if (fallbackUsedCount > 0) {
    extraNotes.push(`запасной 787 Free: ${fallbackUsedCount}`);
  }
  if (skippedCensorshipCount > 0) {
    extraNotes.push(`пропущено по цензуре: ${skippedCensorshipCount}`);
  }

  return {
    output: {
      visualKind,
      functionMode: genMode,
      aspectRatio: effectiveAspect,
      cascadeExecution: true,
      imageUrl: allGeneratedUrls[0] || '',
      imageUrls: allGeneratedUrls,
      referenceUrlsUsed: Array.from(usedRefsSet),
      sourceReferenceUrlsCount: resolvedRefs.sourceAutoRefs.length,
      fallbackUsedCount,
      skippedCensorshipCount,
      parts: partsList
    },
    message: `Rich-визуал (${kindLabel}, ${effectiveAspect}, каскадно) создан: ${allGeneratedUrls.length} изобр.${
      extraNotes.length > 0 ? ` (${extraNotes.join(' · ')})` : ''
    }`,
    actualCost: actualStepCost
  };
}
