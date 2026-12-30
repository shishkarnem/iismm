import { DB } from '../db';
import { getPgDB } from '../db/postgres';
import { handleUnifiedImageGeneration } from '../imageBuilderService';
import { callProTalkBotApi } from '../protalk';
import { resolvePublicMediaUrl } from '../telegram';
import { getPricingConfig } from '../pricing/pricingService';
import {
  combineSystemAndUserPrompt,
  getRequiredScenarioPrompt,
  renderPromptTemplate
} from '../scenarios/prompts/scenarioPromptsRepo';
import {
  isProTalkBotError,
  isScenarioAbortedError,
  sleepWithSignal,
  throwIfAborted
} from '../protalk/protalkBotTransport';

import { clampAspectRatio818 } from './callProTalkFunction818';
import { clampAspectRatio826 } from './callProTalkFunction826';
import { clampAspectRatio829 } from './banana829/callProTalkFunction829';
import { getPromptInfopovodVars } from '../infopovods/infopovodService';
import { getImageGenModelProfile } from './shared/imageGenProfiles';

export type CascadingCarouselMode = 'func_829' | 'func_791' | 'func_818' | 'func_826';
export type CascadingReferenceMode = 'first_slide_anchor' | 'custom_ref';

export interface CascadingSlideResult {
  index: number;
  url: string;
  originalUrl: string;
  prompt: string;
  caption: string;
  cost: number;
}

export interface CascadingProgressEvent {
  type: 'plan_ready' | 'slide_start' | 'slide_done' | 'done' | 'error';
  index?: number;
  total?: number;
  prompt?: string;
  slide?: CascadingSlideResult;
  prompts?: string[];
  slides?: CascadingSlideResult[];
  totalCost?: number;
  error?: string;
}

export function clampCarouselSlideCount(val: any): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return 4;
  return Math.max(2, Math.min(10, Math.round(n)));
}

export function normalizeCascadingModel(mode: any): CascadingCarouselMode | null {
  const raw = String(mode || '').trim().toLowerCase();
  if (raw === 'func_829' || raw === '829' || raw === 'banana' || raw === 'nano-banana-3') return 'func_829';
  if (raw === 'func_791' || raw === '791') return 'func_791';
  if (raw === 'func_818' || raw === '818' || raw === 'muse') return 'func_818';
  if (raw === 'func_826' || raw === '826' || raw === 'flux' || raw === 'func_784' || raw === '784' || raw === 'with_text') {
    return 'func_826';
  }
  return null;
}

export function isAllowedCascadingModel(mode: any): mode is CascadingCarouselMode {
  return normalizeCascadingModel(mode) !== null;
}

function buildDeterministicScenePrompts(storyPrompt: string, slideCount: number): string[] {
  const topic = String(storyPrompt || '').trim() || 'Визуальная история бренда в единой художественной стилистике';
  const stageBeats = [
    'Кадр 1 (Экспозиция и ключевой стиль): знакомство с главным образом и атмосферой истории, крупный выразительный план',
    'Кадр 2 (Развитие идеи): расширенный ракурс в том же пространстве и цветовой палитре, появление первой детали действия',
    'Кадр 3 (Фокус на действии): главный герой или объект в процессе взаимодействия, динамичная композиция в едином свете',
    'Кадр 4 (Контраст и глубина): новая точка съемки, раскрывающая смысл сюжета и сохраняющая прежние цвета и материалы',
    'Кадр 5 (Ключевой поворот): эмоциональный акцент сцены, те же персонажи и стилистика, выразительное освещение',
    'Кадр 6 (Практическая деталь): крупный план важного элемента истории в гармонии с основным визуальным кодом',
    'Кадр 7 (Динамика процесса): развитие движения сюжета вперёд, преемственность образов и единая атмосфера',
    'Кадр 8 (Кульминация): самый яркий момент истории, согласованная композиция и фирменные оттенки первых кадров',
    'Кадр 9 (Результат): спокойное и гармоничное раскрытие итога истории в том же художественном стиле',
    'Кадр 10 (Финальный аккорд): завершающий выразительный кадр, объединяющий всю серию в цельное впечатление'
  ];

  const prompts: string[] = [];
  for (let i = 0; i < slideCount; i++) {
    const beat = i === slideCount - 1 && slideCount > 2 ? stageBeats[9] : stageBeats[i % stageBeats.length];
    prompts.push(`${topic}. ${beat}.`);
  }
  return prompts;
}

function parsePlannedPrompts(rawReply: string, slideCount: number): string[] {
  const text = String(rawReply || '').trim();
  if (!text) return [];

  // 1. Try JSON array extraction (handling markdown fences)
  const fenced = text.replace(/```(?:json)?\s*([\s\S]*?)```/gi, '$1').trim();
  const arrMatch = fenced.match(/\[[\s\S]*\]/);
  if (arrMatch) {
    try {
      const parsed = JSON.parse(arrMatch[0]);
      if (Array.isArray(parsed)) {
        const items = parsed
          .map((it) => {
            if (typeof it === 'string') return it.trim();
            if (it && typeof it === 'object') {
              return String(it.prompt || it.description || it.scene || it.text || '').trim();
            }
            return '';
          })
          .filter((s) => s.length >= 12);
        if (items.length >= 2) {
          return items.slice(0, slideCount);
        }
      }
    } catch {}
  }

  // 2. Fallback: numbered list lines ("1. ...", "Слайд 1: ...", "1) ...")
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => /^(?:\d+[\.\):]|(?:Слайд|Кадр)\s+\d+[:.\-])/i.test(l))
    .map((l) => l.replace(/^(?:\d+[\.\):]\s*|(?:Слайд|Кадр)\s+\d+[:.\-\s]*)/i, '').replace(/^["«]|["»]$/g, '').trim())
    .filter((l) => l.length >= 12);

  if (lines.length >= 2) {
    return lines.slice(0, slideCount);
  }

  return [];
}

/**
 * Generates sequential, visually unified scene prompts for a 2–10 slide cascading story carousel.
 */
export async function planCascadingCarouselPrompts(params: {
  storyPrompt: string;
  slideCount: number;
  userId?: string;
  signal?: AbortSignal;
}): Promise<{ prompts: string[]; source: 'ai' | 'template' }> {
  throwIfAborted(params.signal);
  const slideCount = clampCarouselSlideCount(params.slideCount);
  const storyPrompt = String(params.storyPrompt || '').trim();
  if (!storyPrompt) {
    return { prompts: buildDeterministicScenePrompts('', slideCount), source: 'template' };
  }

  const [dbPrompt, infoVars] = await Promise.all([
    getRequiredScenarioPrompt('ai_carousel', 'plan_slides'),
    getPromptInfopovodVars(params.userId, 'image')
  ]);
  const renderedUser = renderPromptTemplate(dbPrompt.user_prompt_template, {
    slide_count: slideCount,
    story_prompt: storyPrompt,
    infopovod_block: infoVars.infopovod_block
  });
  const plannerPrompt = combineSystemAndUserPrompt(dbPrompt.system_prompt, renderedUser);

  try {
    const raw = await callProTalkBotApi(
      plannerPrompt,
      undefined,
      undefined,
      params.userId || '16926299042',
      { signal: params.signal }
    );
    const parsed = parsePlannedPrompts(raw, slideCount);
    if (parsed.length >= slideCount) {
      return { prompts: parsed.slice(0, slideCount), source: 'ai' };
    }
    if (parsed.length >= 2) {
      const fallbackTail = buildDeterministicScenePrompts(storyPrompt, slideCount);
      return {
        prompts: [...parsed, ...fallbackTail.slice(parsed.length)].slice(0, slideCount),
        source: 'ai'
      };
    }
  } catch (err: any) {
    if (isScenarioAbortedError(err) || isProTalkBotError(err)) {
      throw err;
    }
    console.warn('[CascadingCarousel] Prompt planner fallback triggered:', err?.message || err);
  }

  return { prompts: buildDeterministicScenePrompts(storyPrompt, slideCount), source: 'template' };
}

async function getUserTotalIirkyBalance(userId: string): Promise<number> {
  try {
    const db = await getPgDB();
    const stmt = db.prepare(`
      SELECT balance, balance_free, balance_pay, balance_start, balance_ref, balance_tarif, balance_admin
      FROM users WHERE id = ? LIMIT 1
    `);
    stmt.bind([userId]);
    let total = 0;
    if (stmt.step()) {
      const u = stmt.getAsObject() as any;
      const bucketSum =
        Number(u.balance_pay || 0) +
        Number(u.balance_start || 0) +
        Number(u.balance_ref || 0) +
        Number(u.balance_tarif || 0) +
        Number(u.balance_admin || 0);
      total = Math.max(0, bucketSum);
    }
    stmt.free();
    return total;
  } catch {
    return 1000;
  }
}

function uniqueHttpsUrls(candidates: Array<string | undefined | null>, maxRefs: number): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of candidates) {
    const u = String(raw || '').trim();
    if (!u || !/^https?:\/\//i.test(u)) continue;
    if (seen.has(u)) continue;
    seen.add(u);
    out.push(u);
    if (out.length >= maxRefs) break;
  }
  return out;
}

/**
 * Executes sequential cascading carousel image generation where Slide 1 and/or a user reference
 * anchors visual style, palette, and character consistency across slides 2..N.
 * STRICT: Only func_791 (up to 16 refs), func_818 Muse (up to 10 refs), and func_826 Flux (up to 10 refs) are permitted.
 */
export async function executeCascadingCarouselGeneration(params: {
  storyPrompt: string;
  slideCount: number;
  functionMode: string;
  aspectRatio?: string;
  referenceMode?: CascadingReferenceMode;
  referenceUrl?: string;
  referenceUrls?: string[];
  slidePrompts?: string[];
  userId?: string;
  hostProtocol?: { host: string; protocol: string };
  onProgress?: (ev: CascadingProgressEvent) => void;
  signal?: AbortSignal;
}): Promise<{
  ok: boolean;
  status?: number;
  error?: string;
  mode?: CascadingCarouselMode;
  slides: CascadingSlideResult[];
  totalCost: number;
  plannedPrompts: string[];
}> {
  const {
    storyPrompt,
    functionMode,
    aspectRatio = '1:1',
    referenceMode = 'first_slide_anchor',
    referenceUrl = '',
    slidePrompts,
    userId = '16926299042',
    hostProtocol,
    onProgress,
    signal
  } = params;
  throwIfAborted(signal);

  const normalizedFunctionMode = normalizeCascadingModel(functionMode);
  if (!normalizedFunctionMode) {
    return {
      ok: false,
      status: 400,
      error:
        'Для каскадной генерации карусели в едином стиле разрешены только модели с поддержкой референсов: 829 🍌🍌🍌 (до 14 референсов), 791 GPT (до 16 референсов), 818 Muse (до 10 референсов) и 826 Flux (до 10 референсов).',
      slides: [],
      totalCost: 0,
      plannedPrompts: []
    };
  }

  const targetCount = clampCarouselSlideCount(params.slideCount);

  // Resolve custom reference URL(s) if provided (supports comma/whitespace separated CSV and/or array)
  const rawCustomList = [
    ...(Array.isArray(params.referenceUrls) ? params.referenceUrls : []),
    ...String(referenceUrl || '').split(/[\s,]+/)
  ]
    .map((u) => String(u || '').trim())
    .filter(Boolean);
  const resolvedCustomRefs: string[] = [];
  for (const rawU of Array.from(new Set(rawCustomList))) {
    let pub = await resolvePublicMediaUrl(rawU);
    if (!/^https?:\/\//i.test(pub) && hostProtocol?.host && pub.startsWith('/')) {
      pub = `${hostProtocol.protocol}://${hostProtocol.host}${pub}`;
    }
    if (/^https?:\/\//i.test(pub)) {
      resolvedCustomRefs.push(pub);
    }
  }

  if (referenceMode === 'custom_ref' && resolvedCustomRefs.length === 0) {
    return {
      ok: false,
      status: 400,
      error: 'Укажите корректную ссылку на картинку-референс (или выберите файл из галереи / загрузите фото).',
      slides: [],
      totalCost: 0,
      plannedPrompts: []
    };
  }

  // Check balance upfront before generating multiple images
  const settings = DB.getSettings();
  const pricing = await getPricingConfig();
  const costPerSlide =
    normalizedFunctionMode === 'func_829'
      ? Number(pricing?.imageModels?.func_829 ?? settings?.costImage829Iirky ?? 8)
      : normalizedFunctionMode === 'func_818'
      ? Number(pricing?.imageModels?.func_818 ?? settings?.costImage818Iirky ?? 9)
      : normalizedFunctionMode === 'func_791'
      ? Number(pricing?.imageModels?.func_791 ?? settings?.costImage791Iirky ?? 15)
      : Number(pricing?.imageModels?.func_826 ?? settings?.costImage826Iirky ?? 7);
  const totalEstimatedCost = costPerSlide * targetCount;
  const userBalance = await getUserTotalIirkyBalance(userId);

  if (totalEstimatedCost > 0 && userBalance < totalEstimatedCost) {
    return {
      ok: false,
      status: 402,
      error: `Недостаточно Иирок для карусели из ${targetCount} слайдов! Требуется: ${totalEstimatedCost} Иирок (${costPerSlide} × ${targetCount}), доступно: ${userBalance} Иирок.`,
      slides: [],
      totalCost: 0,
      plannedPrompts: []
    };
  }

  // Prepare slide prompts (use edited UI prompts if provided, else plan cohesive story sequence)
  let plannedPrompts: string[] = [];
  const providedClean = Array.isArray(slidePrompts)
    ? slidePrompts.map((p) => String(p || '').trim()).filter(Boolean)
    : [];

  if (providedClean.length >= targetCount) {
    plannedPrompts = providedClean.slice(0, targetCount);
  } else if (providedClean.length > 0) {
    const generated = await planCascadingCarouselPrompts({ storyPrompt, slideCount: targetCount, userId, signal });
    plannedPrompts = [...providedClean, ...generated.prompts.slice(providedClean.length)].slice(0, targetCount);
  } else {
    if (!String(storyPrompt || '').trim()) {
      return {
        ok: false,
        status: 400,
        error: 'Опишите идею истории или заполните сценарии кадров для генерации карусели.',
        slides: [],
        totalCost: 0,
        plannedPrompts: []
      };
    }
    const generated = await planCascadingCarouselPrompts({ storyPrompt, slideCount: targetCount, userId, signal });
    plannedPrompts = generated.prompts;
  }

  onProgress?.({
    type: 'plan_ready',
    total: plannedPrompts.length,
    prompts: plannedPrompts
  });

  const modelProfile = getImageGenModelProfile(normalizedFunctionMode);
  const maxRefsForModel = modelProfile.maxRefs;
  const completedSlideUrls: string[] = [];
  const completedSlides: CascadingSlideResult[] = [];
  let totalCost = 0;

  for (let i = 0; i < plannedPrompts.length; i++) {
    throwIfAborted(signal);
    if (i > 0 && completedSlideUrls.length > 0 && modelProfile.cdnPauseMs > 0) {
      await sleepWithSignal(modelProfile.cdnPauseMs, signal);
    }
    const rawSlidePrompt = plannedPrompts[i];
    const slideNumber = i + 1;

    // Reference anchor chain: custom user refs + anchor Slide 1 + immediately previous frame + ALL intermediate slides
    const anchorFirst = completedSlideUrls[0] || '';
    const immediatePrev = completedSlideUrls.length > 0 ? completedSlideUrls[completedSlideUrls.length - 1] : '';
    const middleSlides = completedSlideUrls.length > 2 ? completedSlideUrls.slice(1, -1) : [];
    const activeRefs = uniqueHttpsUrls(
      [...resolvedCustomRefs, anchorFirst, immediatePrev, ...middleSlides],
      maxRefsForModel
    );

    const activeRefsSet = new Set(activeRefs);
    const usedCustomCount = resolvedCustomRefs.filter((u) => activeRefsSet.has(u)).length;
    const usedPriorCount = completedSlideUrls.filter((u) => activeRefsSet.has(u)).length;

    const refRoles: string[] = [];
    if (usedCustomCount > 0) {
      refRoles.push(`выбранные референсы (${usedCustomCount} шт.)`);
    }
    if (usedPriorCount > 0) {
      refRoles.push(
        usedPriorCount === 1
          ? 'первый опорный кадр №1'
          : usedPriorCount === completedSlideUrls.length
          ? `все предыдущие кадры серии (№1–${completedSlideUrls.length})`
          : `ключевые предыдущие кадры (${usedPriorCount} из ${completedSlideUrls.length}, включая №1 и №${completedSlideUrls.length})`
      );
    }

    const styleDirective =
      i === 0
        ? usedCustomCount > 0
          ? `Обязательно учти все приложенные изображения-референсы (${activeRefs.length} шт.: ${refRoles.join(', ')}). Строго перенеси персонажей, внешность, одежду, объекты, цветовую палитру и художественный стиль со всех приложенных образцов.`
          : 'Задай выразительный, цельный и узнаваемый художественный стиль, единую цветовую палитру, внешность персонажей и освещение для всей серии.'
        : `Обязательно учитывай все приложенные изображения-референсы (${activeRefs.length} шт.: ${refRoles.join(', ')}). Строго сохраняй тех же персонажей (лица, причёски, одежду, детали), объекты, освещение, окружение и цветовую палитру, развивая только следующий кадр сюжета.`;

    const outboundPrompt = `${rawSlidePrompt} Кадр ${slideNumber} из ${plannedPrompts.length}. ${styleDirective}`;

    onProgress?.({
      type: 'slide_start',
      index: slideNumber,
      total: plannedPrompts.length,
      prompt: rawSlidePrompt
    });

    const effectiveAspect =
      normalizedFunctionMode === 'func_829'
        ? clampAspectRatio829(aspectRatio)
        : normalizedFunctionMode === 'func_818'
        ? clampAspectRatio818(aspectRatio)
        : normalizedFunctionMode === 'func_826'
        ? clampAspectRatio826(aspectRatio)
        : aspectRatio;

    const genRes = await handleUnifiedImageGeneration({
      mode: normalizedFunctionMode,
      prompt: outboundPrompt,
      aspectRatio: effectiveAspect,
      referenceUrl: activeRefs[0],
      images_urls: activeRefs.join(','),
      filesUrl: activeRefs.join(','),
      background: normalizedFunctionMode === 'func_829' ? 'opaque' : undefined,
      userId,
      hostProtocol,
      signal
    });

    if (!genRes.ok || !genRes.imageUrl) {
      const errText = genRes.error || `Не удалось сгенерировать кадр ${slideNumber}`;
      onProgress?.({
        type: 'error',
        index: slideNumber,
        total: plannedPrompts.length,
        error: errText,
        slides: completedSlides,
        totalCost
      });
      return {
        ok: false,
        status: genRes.status || 502,
        error: `Остановка на кадре ${slideNumber} из ${plannedPrompts.length}: ${errText}`,
        mode: normalizedFunctionMode,
        slides: completedSlides,
        totalCost,
        plannedPrompts
      };
    }

    const generatedRefUrl = genRes.originalUrl || genRes.imageUrl;
    if (generatedRefUrl) {
      completedSlideUrls.push(generatedRefUrl);
    }

    const slideCost = Number(genRes.cost ?? costPerSlide);
    totalCost += slideCost;

    const slideEntry: CascadingSlideResult = {
      index: slideNumber,
      url: genRes.imageUrl,
      originalUrl: genRes.originalUrl || genRes.imageUrl,
      prompt: rawSlidePrompt,
      caption: rawSlidePrompt.slice(0, 90),
      cost: slideCost
    };
    completedSlides.push(slideEntry);

    onProgress?.({
      type: 'slide_done',
      index: slideNumber,
      total: plannedPrompts.length,
      slide: slideEntry,
      slides: [...completedSlides],
      totalCost
    });
  }

  onProgress?.({
    type: 'done',
    total: completedSlides.length,
    slides: completedSlides,
    totalCost
  });

  return {
    ok: true,
    mode: normalizedFunctionMode,
    slides: completedSlides,
    totalCost,
    plannedPrompts
  };
}
