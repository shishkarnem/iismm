import { DB } from './db';
import { getPgDB, normalizeUserId, savePgDB } from './db/postgres';
import { addTransactionWithBalanceUpdate } from './db/transactionsTable';
import { callProTalkFunction621 } from './protalk';
import { callProTalkFunction791 } from './image-gen/callProTalkFunction791';
import { callProTalkFunction818, clampAspectRatio818, formatMuseLogChatId } from './image-gen/callProTalkFunction818';
import { callProTalkFunction826, clampAspectRatio826, formatFluxLogChatId } from './image-gen/callProTalkFunction826';
import {
  callProTalkFunction829,
  clampAspectRatio829,
  clampBackground829,
  formatBananaLogChatId
} from './image-gen/banana829/callProTalkFunction829';
import {
  formatImageLogChatId,
  persistGeneratedImageToGallery
} from './image-gen/persistGeneratedImageToGallery';
import { getPricingConfig } from './pricing/pricingService';
import {
  composeAbortSignal,
  extractProTalkFunctionError,
  isAiErrorResponse,
  isProTalkBotError,
  isScenarioAbortedError,
  ProTalkBotError,
  sleepWithSignal,
  throwIfAborted
} from './protalk/protalkBotTransport';
import { buildAiDedupSignature, runWithAiHourlyDedup } from './notifications/aiCallDedupGuard';
import { moderateImagePromptWith763 } from './protalk/protalkModeration';
import { getActiveInfopovodPromptSuffix } from './infopovods/infopovodService';
import {
  buildResilientNoRetryMessage,
  getImageGenModelProfile,
  isFastImageFetchError,
  shouldNoRetrySlowError
} from './image-gen/shared/imageGenProfiles';

export interface UnifiedImageGenerationParams {
  mode: 'func_829' | 'func_621' | 'func_826' | 'func_784' | 'func_787' | 'func_791' | 'func_818' | 'banana' | 'no_text' | 'with_text' | 'free' | 'muse' | 'flux' | string;
  prompt: string;
  aspectRatio?: '16:9' | '9:16' | '1:1' | 'auto' | string;
  referenceUrl?: string;
  filesUrl?: string;
  userId?: string;
  resolution?: string;
  logChatId?: string;
  // Function 787, 791, 818 & 826 specific parameters
  ai_model?: string;
  size?: string;
  quality?: string;
  output_format?: string;
  response_format?: string;
  images?: string;
  images_url?: string;
  images_urls?: string;
  background?: string;
  generation_mode?: 'sync' | 'async' | 'stream';
  debug?: boolean;
  skipBilling?: boolean;
  skipHiddenRule?: boolean;
  skipInfopovod?: boolean;
  hostProtocol?: { host: string; protocol: string };
  signal?: AbortSignal;
}

export interface UnifiedImageGenerationResult {
  ok: boolean;
  imageUrl?: string;
  originalUrl?: string;
  isPermanent?: boolean;
  cost?: number;
  mode?: string;
  aspectRatio?: string;
  size?: string;
  tokensUsed?: number;
  costRub?: number;
  model?: string;
  error?: string;
  status?: number;
  noCharge?: boolean;
}

function sanitizeProTalkError(rawText: string, status: number, fnLabel: string): string {
  if (!rawText) {
    return `${fnLabel} временно недоступна (статус ${status}). Попробуйте повторить генерацию.`;
  }

  let extracted = rawText;
  const titleMatch = rawText.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (titleMatch && titleMatch[1]) {
    extracted = titleMatch[1];
  } else {
    try {
      const parsed = JSON.parse(rawText);
      const jsonErr = parsed?.error || parsed?.message || parsed?.result?.error || parsed?.detail;
      if (jsonErr) {
        extracted = typeof jsonErr === 'string' ? jsonErr : JSON.stringify(jsonErr);
      }
    } catch {
      extracted = rawText.replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<[^>]+>/g, ' ');
    }
  }

  const decoded = extracted
    .replace(/&#39;/g, "'")
    .replace(/&#34;|&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\/\/\s*Werkzeug Debugger/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (/protalk_images/i.test(decoded) || status >= 500) {
    return `${fnLabel}: временная перегрузка внешнего сервера генерации (${status}). Пожалуйста, нажмите «Сгенерировать» еще раз.`;
  }

  return `${fnLabel} вернула ошибку (${status}): ${decoded.slice(0, 200)}`;
}

const HIDDEN_FUNCTION_PROMPT_RULES: Record<787 | 621, string> = {
  787: 'Строго без текста.',
  621: 'Избегать текста и избегать инфографики.'
};

function truncateUtf8Safe(input: string, maxChars: number, maxBytes: number): string {
  let text = input.trim();
  if (text.length > maxChars) {
    text = text.slice(0, maxChars);
    const lastSpace = text.lastIndexOf(' ');
    if (lastSpace > Math.floor(maxChars * 0.7)) {
      text = text.slice(0, lastSpace);
    }
  }
  while (Buffer.byteLength(text, 'utf8') > maxBytes && text.length > 20) {
    const cutTarget = Math.max(20, text.length - 25);
    text = text.slice(0, cutTarget);
    const lastSpace = text.lastIndexOf(' ');
    if (lastSpace > Math.floor(cutTarget * 0.7)) {
      text = text.slice(0, lastSpace);
    }
  }
  return text.replace(/[,;:\-\s]+$/, '').trim();
}

export function sanitizeImagePromptText(rawPrompt: string): string {
  let text = String(rawPrompt || '')
    .replace(/[\u2028\u2029]/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .trim();

  // If raw JSON accidentally leaked into the prompt, extract meaningful text fields
  if (text.includes('"title"') && text.includes('"content"')) {
    const imgPromptField = text.match(/"(?:imagePrompt|image_prompt)"\s*:\s*"([^"]+)"/i);
    const titleField = text.match(/"title"\s*:\s*"([^"]+)"/i);
    if (imgPromptField?.[1]) {
      text = imgPromptField[1];
    } else if (titleField?.[1]) {
      text = `Современная иллюстрация к теме «${titleField[1]}», мягкий свет, высокая детализация`;
    }
  }

  text = text
    .replace(/<[^>]+>/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]+\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return text;
}

/**
 * Скрытно добавляет обязательное правило к промпту перед отправкой в функцию генерации картинки,
 * соблюдая жесткие лимиты провайдера AnyModel по символам и UTF-8 байтам (защита от HTTP 422).
 */
export function appendHiddenImageFunctionRule(
  rawPrompt: string,
  fnId: 787 | 621,
  maxBaseCharsOverride?: number
): string {
  const cleaned = sanitizeImagePromptText(rawPrompt);
  const rule = HIDDEN_FUNCTION_PROMPT_RULES[fnId];
  const suffix = `. Обязательное правило: ${rule}`;

  // Function 787 (am/flux.2-klein-4b) rejects prompts above ~800 Cyrillic chars (~1500 UTF-8 bytes) with 422
  const defaultMaxChars = fnId === 787 ? 560 : 1100;
  const maxBaseChars = maxBaseCharsOverride ? Math.min(defaultMaxChars, maxBaseCharsOverride) : defaultMaxChars;
  const maxBaseBytes = fnId === 787 ? Math.min(1020, maxBaseChars * 2) : 2100;

  if (!cleaned) {
    return `Современная эстетичная иллюстрация, мягкий свет, высокая детализация${suffix}`;
  }

  const normalizedRuleCheck = rule.replace(/\.$/, '').toLowerCase();
  const withoutExistingRule = cleaned
    .replace(/\.\s*Обязательное правило:\s*[^.]+(?:\.|$)/gi, '')
    .trim();

  const sourceText = withoutExistingRule || cleaned;
  const clampedBase = truncateUtf8Safe(sourceText, maxBaseChars, maxBaseBytes).replace(/[.!?\s]+$/, '');

  if (!clampedBase) {
    return `Современная эстетичная иллюстрация, мягкий свет${suffix}`;
  }
  if (clampedBase.toLowerCase().includes(normalizedRuleCheck)) {
    return clampedBase.endsWith('.') ? clampedBase : `${clampedBase}.`;
  }
  return `${clampedBase}${suffix}`;
}


/**
 * Direct call to ProTalk Function 787 for Free Image Generation without text
 * Default and single model: am/flux.2-klein-4b (0 ИИрок)
 * POST https://api.pro-talk.ru/api/v1.0/run_function
 */
export async function callProTalkFunction787(options: {
  prompt: string;
  ai_model?: string;
  size?: string;
  quality?: string;
  output_format?: string;
  response_format?: string;
  images?: string;
  images_url?: string;
  background?: string;
  mode?: 'sync' | 'async' | 'stream';
  debug?: boolean;
  logUrl?: string;
  logChatId?: string;
  userId?: string;
  signal?: AbortSignal;
}): Promise<{
  imageUrl: string;
  originalUrl: string;
  downloadUrl: string;
  width?: number;
  height?: number;
  fileSize?: number;
  tokensUsed: number;
  costRub: number;
  model?: string;
  fromDedupCache?: boolean;
}> {
  const {
    prompt,
    size = '1024x1024',
    quality = 'auto',
    output_format = 'png',
    response_format = 'url',
    images,
    images_url,
    background = 'auto',
    mode = 'sync',
    debug = false,
    logChatId,
    userId = '16926299042'
  } = options;

  // Function 787 always uses am/flux.2-klein-4b as required
  const fixedModel = 'am/flux.2-klein-4b';

  const settings = DB.getSettings();
  const protalkBotId = settings?.protalkBotId?.trim() || process.env.PROTALK_BOT_ID || '66275';
  const protalkBotToken = settings?.protalkBotToken?.trim() || process.env.PROTALK_BOT_TOKEN || 'GaycdyJeSzd3Jja0E2S9jVTQiekUVkrE';
  const functionId = settings?.function787Id || 787;

  // Requirement: log_chat_id formatted as img<fn>_<uid>
  const effectiveLogChatId = formatImageLogChatId(787, userId);
  const effectiveLogUrl = options.logUrl || settings?.moderationLogUrl || 'https://docs.google.com/spreadsheets/d/1C04sirbTrOfW4aj70PLM4xzSri1UYPDlH7NKH8Z2_9A/edit?usp=sharing';

  const allowedSizes = new Set([
    'auto',
    '1024x1024',
    '1792x1024',
    '1024x1792',
    '1536x1024',
    '1024x1536',
    '512x512',
    '256x256'
  ]);
  const allowedQualities = new Set(['auto', 'low', 'medium', 'standard', 'high', 'hd']);
  const allowedBackgrounds = new Set(['auto', 'transparent', 'opaque']);
  const allowedModes = new Set(['sync', 'async', 'stream']);
  const allowedResponseFormats = new Set(['url', 'b64_json']);

  const normalizedFmtRaw = String(output_format || 'png').trim().toLowerCase();
  const safeOutputFormat =
    normalizedFmtRaw === 'jpg' || normalizedFmtRaw === 'jpeg'
      ? 'jpeg'
      : normalizedFmtRaw === 'webp'
      ? 'webp'
      : 'png';
  const safeSize = allowedSizes.has(String(size || '').trim()) ? String(size).trim() : '1024x1024';
  const safeQuality = 'auto';
  const safeBackground = 'auto';
  const safeResponseFormat = 'url';
  const safeMode = 'sync';
  const outbound787Prompt = appendHiddenImageFunctionRule(prompt, 787, 560);

  const baseArgs: Record<string, any> = {
    prompt: outbound787Prompt,
    ai_model: fixedModel,
    model: fixedModel,
    size: safeSize,
    quality: safeQuality,
    output_format: safeOutputFormat,
    response_format: safeResponseFormat,
    background: safeBackground,
    mode: safeMode,
    debug: false,
    log_url: effectiveLogUrl,
    log_chat_id: effectiveLogChatId
  };

  throwIfAborted(options.signal);

  const mod787 = await moderateImagePromptWith763({
    prompt: String(prompt || '').trim(),
    userId,
    context: 'func_787'
  });
  if (!mod787.ok) {
    throw new ProTalkBotError(
      mod787.reason || 'Промпт изображения отклонен модератором (Функция 763). Иирки не списаны.',
      'MODERATION_763_VIOLATION'
    );
  }

  const dedupKey787 = buildAiDedupSignature({
    fn: 'fn_787',
    userId,
    prompt: outbound787Prompt,
    extra: { size: safeSize, format: safeOutputFormat, functionId }
  });

  const { value: result787, fromDedupCache } = await runWithAiHourlyDedup({
    dedupKey: dedupKey787,
    signal: options.signal,
    executor: async () => {
      let resData: any = null;
      let lastErrorMsg = '';

      const profile787 = getImageGenModelProfile('func_787');
      // Up to profile787.maxAttempts with progressive parameter normalization for fast/422 errors
      for (let attempt = 1; attempt <= profile787.maxAttempts; attempt++) {
        throwIfAborted(options.signal);
        const attemptPrompt =
          attempt === 1
            ? outbound787Prompt
            : appendHiddenImageFunctionRule(prompt, 787, attempt === 2 ? 380 : 240);

        const attemptArgs: Record<string, any> = {
          ...baseArgs,
          prompt: attemptPrompt,
          ai_model: fixedModel,
          model: fixedModel,
          size: attempt >= 2 ? '1024x1024' : safeSize,
          quality: 'auto',
          output_format: attempt > 1 ? 'png' : safeOutputFormat,
          background: 'auto',
          response_format: 'url',
          mode: 'sync',
          debug: false
        };

        const payload = {
          function_id: Number(functionId) || 787,
          functions_base_id: 'appkq3HrzrxYxoAV8',
          bot_id: Number(protalkBotId) || 66275,
          bot_token: protalkBotToken,
          arguments: attemptArgs
        };

        const attemptStartedAt = Date.now();
        const { signal: reqSignal, cleanup } = composeAbortSignal(profile787.timeoutMs, options.signal);
        try {
          const res = await fetch('https://api.pro-talk.ru/api/v1.0/run_function', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
            signal: reqSignal
          });
          const elapsedMs = Date.now() - attemptStartedAt;

          if (!res.ok) {
            const errText = await res.text().catch(() => '');
            const aiErr = isAiErrorResponse(errText);
            lastErrorMsg = sanitizeProTalkError(errText, res.status, 'Функция 787');
            console.warn(`[ImageBuilder 787] Attempt ${attempt}/${profile787.maxAttempts} (${elapsedMs}ms) HTTP ${res.status}: ${lastErrorMsg}`);
            if (shouldNoRetrySlowError(res.status, errText, elapsedMs, profile787)) {
              throw new ProTalkBotError(
                buildResilientNoRetryMessage(profile787, `HTTP ${res.status}`, elapsedMs),
                'GATEWAY_504_NO_RETRY'
              );
            }
            const isFastTransient =
              res.status === 429 ||
              res.status === 500 ||
              res.status === 502 ||
              res.status === 503;
            if (isFastTransient && attempt < profile787.maxAttempts) {
              await sleepWithSignal(profile787.fastTransientRetryDelayMs, options.signal);
              continue;
            }
            if (aiErr) {
              throw new ProTalkBotError(`Функция 787 вернула ошибку: HTTP ${res.status} (${aiErr})`, aiErr);
            }
            if (attempt < profile787.maxAttempts) {
              await sleepWithSignal(900 * attempt, options.signal);
              continue;
            }
            throw new Error(lastErrorMsg);
          }

          const parsed = (await res.json()) as any;
          const fnErr = extractProTalkFunctionError(parsed);
          if (fnErr && isAiErrorResponse(fnErr)) {
            if (shouldNoRetrySlowError(0, fnErr, elapsedMs, profile787)) {
              throw new ProTalkBotError(
                buildResilientNoRetryMessage(profile787, fnErr, elapsedMs),
                'GATEWAY_504_NO_RETRY'
              );
            }
            if ((isFastImageFetchError(fnErr) || /502|503|rate limit/i.test(fnErr)) && attempt < profile787.maxAttempts) {
              lastErrorMsg = fnErr;
              await sleepWithSignal(
                isFastImageFetchError(fnErr) ? profile787.fastImageFetchRetryDelayMs : profile787.fastTransientRetryDelayMs,
                options.signal
              );
              continue;
            }
            throw new ProTalkBotError(`Функция 787 вернула ошибку: ${fnErr}`, fnErr);
          }
          const candidateImg = parsed?.images?.[0] || parsed?.result?.images?.[0] || parsed?.data?.[0];
          if (!candidateImg?.url && !candidateImg?.b64_json) {
            const upstreamErr = String(
              parsed?.error || parsed?.message || parsed?.result?.error || ''
            ).trim();
            const isModelUnavailable =
              parsed?.code === 'model_not_found' ||
              Number(parsed?.http_status) === 404 ||
              /model_not_found|temporarily unavailable|no endpoints found/i.test(upstreamErr);

            if (isModelUnavailable) {
              throw new Error(
                'Функция 787 Free временно не работает на стороне провайдера (модель недоступна). Повторите попытку позже или выберите 829 🍌🍌🍌, 621 Grok, 826 Flux, 818 Muse или 791 GPT.'
              );
            }

            if (upstreamErr) {
              lastErrorMsg = upstreamErr;
            }
            if (shouldNoRetrySlowError(0, upstreamErr, elapsedMs, profile787)) {
              throw new ProTalkBotError(
                buildResilientNoRetryMessage(profile787, upstreamErr || 'timeout', elapsedMs),
                'GATEWAY_504_NO_RETRY'
              );
            }
            if (attempt < profile787.maxAttempts) {
              console.warn(
                `[ImageBuilder 787] Attempt ${attempt}/${profile787.maxAttempts} returned no image (${upstreamErr || 'empty payload'}), retrying with normalized parameters...`
              );
              await sleepWithSignal(
                isFastImageFetchError(upstreamErr) ? profile787.fastImageFetchRetryDelayMs : 900 * attempt,
                options.signal
              );
              continue;
            }
          }

          resData = parsed;
          break;
        } catch (err: any) {
          const elapsedMs = Date.now() - attemptStartedAt;
          if (isScenarioAbortedError(err) || options.signal?.aborted) {
            throwIfAborted(options.signal);
            throw err;
          }
          if (err?.rawError === 'GATEWAY_504_NO_RETRY') {
            throw err;
          }
          lastErrorMsg = err?.message || 'Ошибка соединения при вызове функции 787';
          if (
            err?.name === 'TimeoutError' ||
            err?.name === 'AbortError' ||
            shouldNoRetrySlowError(0, lastErrorMsg, elapsedMs, profile787)
          ) {
            throw new ProTalkBotError(
              buildResilientNoRetryMessage(profile787, lastErrorMsg, elapsedMs),
              'GATEWAY_504_NO_RETRY'
            );
          }
          const isFatalModelError = /временно не работает|модель недоступна/i.test(lastErrorMsg);
          const isFastNetErr = !isProTalkBotError(err) && /econnreset|fetch failed|network|socket/i.test(lastErrorMsg);
          if (attempt < profile787.maxAttempts && !isFatalModelError && isFastNetErr) {
            await sleepWithSignal(profile787.fastTransientRetryDelayMs, options.signal);
            continue;
          }
          throw err;
        } finally {
          cleanup();
        }
      }

      const imgObj = resData?.images?.[0] || resData?.result?.images?.[0] || resData?.data?.[0];
      let originalUrl = imgObj?.url || resData?.url;

      if (!originalUrl && imgObj?.b64_json) {
        const ext = imgObj.extension || output_format || 'png';
        originalUrl = `data:image/${ext === 'jpg' ? 'jpeg' : ext};base64,${imgObj.b64_json}`;
      }

      if (!originalUrl) {
        const rawMsg = resData?.error || resData?.message || resData?.result?.error || lastErrorMsg || 'Функция 787 временно не вернула изображение. Повторите попытку.';
        throw new Error(typeof rawMsg === 'string' ? rawMsg : 'Функция 787 временно не вернула изображение. Повторите попытку.');
      }

      const tokensUsed = Number(resData?.usage?.total_tokens || 0);
      const costRub = 0;
      const modelName = resData?.model || fixedModel;

      try {
        const { insertModerationLog } = await import('./db/postgres');
        insertModerationLog({
          level: 'info',
          message: `[Генерация картинок без текста 787 (0 ИИрок)] Изображение создано (${modelName})`,
          details: JSON.stringify({
            function_id: functionId,
            prompt: prompt.slice(0, 200),
            ai_model: fixedModel,
            size,
            quality,
            output_format,
            log_chat_id: effectiveLogChatId,
            url: originalUrl.startsWith('data:') ? 'base64 data url' : originalUrl,
            model: modelName
          }),
          tokens_used: tokensUsed,
          cost_rub: costRub,
          chat_id: effectiveLogChatId,
          user_id: String(userId),
          function_id: Number(functionId) || 787,
          decision: 'OK'
        });
      } catch (logErr) {}

      return {
        imageUrl: originalUrl,
        originalUrl,
        downloadUrl: originalUrl,
        fileSize: Number(imgObj?.bytes_size || imgObj?.size_bytes || 0),
        tokensUsed,
        costRub,
        model: modelName
      };
    }
  });

  return fromDedupCache ? { ...result787, fromDedupCache: true } : result787;
}

/**
 * Unified executor for 6 Functions:
 * 829 🍌🍌🍌 (Nano Banana 3) — 8 Иирок (основная модель: строго 1K, кириллица на русском, до 14 референсов, фон opaque/auto/transparent)
 * 787 Free — 0 Иирок (Бесплатная)
 * 621 Grok — 5 Иирок
 * 826 Flux — 7 Иирок (1K, low, png, точный промпт на русском, до 10 референсов)
 * 818 Muse — 9 Иирок (текст, правки до 10 фото, карусели и альбомы)
 * 791 GPT — 15 Иирок (инфографика, кириллица, до 16 референсов)
 */
export async function handleUnifiedImageGeneration(
  params: UnifiedImageGenerationParams
): Promise<UnifiedImageGenerationResult> {
  const {
    mode = 'func_829',
    prompt,
    aspectRatio = 'auto',
    referenceUrl,
    filesUrl,
    userId: rawUserId = '16926299042',
    size,
    quality = 'auto',
    output_format = 'png',
    response_format = 'url',
    images,
    images_url,
    images_urls,
    background = 'opaque',
    generation_mode = 'sync',
    debug = false,
    skipBilling = false,
    hostProtocol,
    signal
  } = params;
  const userId = normalizeUserId(rawUserId);

  if (signal?.aborted) {
    return {
      ok: false,
      status: 499,
      noCharge: true,
      error: 'Генерация остановлена пользователем. Иирки не списаны.'
    };
  }

  if (!prompt || !prompt.trim()) {
    return { ok: false, status: 400, noCharge: true, error: 'Укажите текстовый промпт для генерации картинки' };
  }

  // Strictly normalize mode (default -> func_829, legacy func_784 / 784 / with_text -> func_826)
  let normalizedMode: 'func_829' | 'func_621' | 'func_826' | 'func_787' | 'func_791' | 'func_818' = 'func_829';
  const rawModeStr = String(mode || '').trim().toLowerCase();
  if (rawModeStr === 'func_829' || rawModeStr === '829' || rawModeStr === 'banana' || rawModeStr === 'nano-banana-3') {
    normalizedMode = 'func_829';
  } else if (rawModeStr === 'func_818' || rawModeStr === '818' || rawModeStr === 'muse') {
    normalizedMode = 'func_818';
  } else if (rawModeStr === 'func_791' || rawModeStr === '791' || rawModeStr === 'gpt') {
    normalizedMode = 'func_791';
  } else if (rawModeStr === 'func_621' || rawModeStr === '621' || rawModeStr === 'no_text' || rawModeStr === 'grok') {
    normalizedMode = 'func_621';
  } else if (
    rawModeStr === 'func_826' ||
    rawModeStr === '826' ||
    rawModeStr === 'flux' ||
    rawModeStr === 'func_784' ||
    rawModeStr === '784' ||
    rawModeStr === 'with_text'
  ) {
    normalizedMode = 'func_826';
  } else if (rawModeStr === 'func_787' || rawModeStr === '787' || rawModeStr === 'free') {
    normalizedMode = 'func_787';
  }

  let effectivePrompt = prompt.trim();
  if (!params.skipInfopovod && !effectivePrompt.includes('АКТУАЛЬНЫЙ ИНФОПОВОД')) {
    const infoSuffix = (await getActiveInfopovodPromptSuffix(userId, 'image').catch(() => ''))
      .replace(/\s+/g, ' ')
      .trim();
    if (infoSuffix) {
      const limit = normalizedMode === 'func_829' ? 20000 : normalizedMode === 'func_787' ? 540 : normalizedMode === 'func_621' ? 1050 : 5000;
      const room = Math.max(80, limit - infoSuffix.length - 1);
      effectivePrompt = `${effectivePrompt.slice(0, room).trim()} ${infoSuffix}`.trim().slice(0, limit);
    }
  }

  const promptModCheck = await moderateImagePromptWith763({
    prompt: effectivePrompt,
    userId,
    context: normalizedMode
  });
  if (!promptModCheck.ok) {
    return {
      ok: false,
      status: 403,
      noCharge: true,
      error:
        promptModCheck.reason ||
        'Промпт изображения отклонен модератором безопасности (Функция 763). Иирки не списаны.'
    };
  }

  // 1. Read costs from database pricing config & settings (truth from DB)
  const db = await getPgDB();
  const pricing = await getPricingConfig(db);
  const settings = DB.getSettings();
  const cost829 = Number(pricing?.imageModels?.func_829 ?? settings?.costImage829Iirky ?? 8);
  const cost621 = Number(pricing?.imageModels?.func_621 ?? settings?.costImage621Iirky ?? settings?.costImageNoTextIirky ?? 5);
  const cost826 = Number(pricing?.imageModels?.func_826 ?? settings?.costImage826Iirky ?? 7);
  const cost787 = Number(pricing?.imageModels?.func_787 ?? settings?.costImage787Iirky ?? 0);
  const cost791 = Number(pricing?.imageModels?.func_791 ?? settings?.costImage791Iirky ?? 15);
  const cost818 = Number(pricing?.imageModels?.func_818 ?? settings?.costImage818Iirky ?? 9);

  let requiredIirky = 0;
  if (normalizedMode === 'func_829') requiredIirky = cost829;
  else if (normalizedMode === 'func_818') requiredIirky = cost818;
  else if (normalizedMode === 'func_791') requiredIirky = cost791;
  else if (normalizedMode === 'func_826') requiredIirky = cost826;
  else if (normalizedMode === 'func_621') requiredIirky = cost621;
  else requiredIirky = cost787;

  // 2. Check balance if requiredIirky > 0
  let userBalance = 0;
  try {
    const stmt = db.prepare(`
      SELECT balance, balance_free, balance_pay, balance_start, balance_ref, balance_tarif, balance_admin 
      FROM users WHERE id = ? LIMIT 1
    `);
    stmt.bind([userId]);
    if (stmt.step()) {
      const u = stmt.getAsObject() as any;
      const bPay = Number(u.balance_pay || 0);
      const bFree = Number(u.balance_free || 0);
      const bStart = Number(u.balance_start || 0);
      const bRef = Number(u.balance_ref || 0);
      const bTarif = Number(u.balance_tarif || 0);
      const bAdmin = Number(u.balance_admin || 0);
      const bucketSum = bPay + bStart + bRef + bTarif + bAdmin;
      userBalance = Math.max(0, bucketSum);
    }
    stmt.free();
  } catch (err) {
    console.warn('[ImageBuilder] Could not query user balance:', err);
    userBalance = 1000;
  }

  if (!skipBilling && requiredIirky > 0 && userBalance < requiredIirky) {
    return {
      ok: false,
      status: 402,
      error: `Недостаточно Иирок на балансе! Требуется: ${requiredIirky} Иирок, доступно: ${userBalance} Иирок.`
    };
  }

  // 3. Execute generation strictly through the chosen function
  let genResult: {
    imageUrl: string;
    originalUrl: string;
    fileSize?: number;
    tokensUsed: number;
    costRub: number;
    model?: string;
    mimeType?: string;
    fromDedupCache?: boolean;
  };

  const fnNumber: 829 | 787 | 621 | 826 | 791 | 818 =
    normalizedMode === 'func_829'
      ? 829
      : normalizedMode === 'func_818'
      ? 818
      : normalizedMode === 'func_791'
      ? 791
      : normalizedMode === 'func_826'
      ? 826
      : normalizedMode === 'func_621'
      ? 621
      : 787;

  try {
    const { imageGenSemaphore } = await import('./scheduler/concurrencyPools');
    const modeProfile = getImageGenModelProfile(normalizedMode);
    const mergedRefsForMode = (maxCount: number) =>
      Array.from(
        new Set(
          [filesUrl, images_urls, images, images_url, referenceUrl]
            .flatMap((v) => String(v || '').split(/[\s,]+/))
            .map((s) => s.trim())
            .filter(Boolean)
        )
      )
        .slice(0, maxCount)
        .join(',');

    genResult = await imageGenSemaphore.run(async () => {
      if (normalizedMode === 'func_829') {
        return await callProTalkFunction829({
          prompt: effectivePrompt.slice(0, modeProfile.maxPromptChars),
          aspect_ratio: clampAspectRatio829(aspectRatio || 'auto'),
          images_urls: mergedRefsForMode(modeProfile.maxRefs),
          background: clampBackground829(background || 'opaque'),
          debug: Boolean(debug),
          userId,
          logChatId: formatBananaLogChatId(userId),
          signal
        });
      }
      if (normalizedMode === 'func_818') {
        return await callProTalkFunction818({
          prompt: effectivePrompt.slice(0, modeProfile.maxPromptChars),
          aspect_ratio: clampAspectRatio818(aspectRatio || 'auto'),
          images_urls: mergedRefsForMode(modeProfile.maxRefs),
          debug: Boolean(debug),
          userId,
          logChatId: formatMuseLogChatId(userId),
          signal
        });
      }
      if (normalizedMode === 'func_791') {
        return await callProTalkFunction791({
          prompt: effectivePrompt.slice(0, modeProfile.maxPromptChars),
          aspect_ratio: aspectRatio || 'auto',
          images_urls: mergedRefsForMode(modeProfile.maxRefs),
          debug: Boolean(debug),
          userId,
          logChatId: formatImageLogChatId(791, userId),
          signal
        });
      }
      if (normalizedMode === 'func_826') {
        return await callProTalkFunction826({
          prompt: effectivePrompt.slice(0, modeProfile.maxPromptChars),
          aspect_ratio: clampAspectRatio826(aspectRatio || 'auto'),
          filesUrl: mergedRefsForMode(modeProfile.maxRefs) || undefined,
          debug: Boolean(debug),
          userId,
          logChatId: formatFluxLogChatId(userId),
          signal
        });
      }
      if (normalizedMode === 'func_621') {
        return await callProTalkFunction621({
          prompt: effectivePrompt,
          aspectRatio,
          userId,
          logChatId: formatImageLogChatId(621, userId),
          skipGallerySave: true,
          skipHiddenRule: Boolean(params.skipHiddenRule),
          hostProtocol,
          signal
        });
      }
      let effectiveSize = size || '1024x1024';
      if (!size && aspectRatio) {
        if (aspectRatio === '16:9') effectiveSize = '1792x1024';
        else if (aspectRatio === '9:16') effectiveSize = '1024x1792';
        else effectiveSize = '1024x1024';
      }

      return await callProTalkFunction787({
        prompt: effectivePrompt,
        ai_model: 'am/flux.2-klein-4b',
        size: effectiveSize,
        quality,
        output_format,
        response_format,
        images: images || images_urls || referenceUrl?.trim() || undefined,
        images_url,
        background,
        mode: generation_mode,
        debug,
        userId,
        logChatId: formatImageLogChatId(787, userId),
        signal
      });
    }, signal);
  } catch (genErr: any) {
    const cleanMsg = String(genErr?.message || 'Ошибка генерации изображения нейросетью. Попробуйте еще раз.');
    console.warn(`[ImageBuilder] Generation warning for mode ${normalizedMode}: ${cleanMsg}`);
    return {
      ok: false,
      status: isScenarioAbortedError(genErr) ? 499 : 502,
      noCharge: true,
      error: cleanMsg
    };
  }

  // 4. Billing: Deduct Iirky upon success (if > 0, not already billed, and not a 1h dedup cache hit)
  const effectiveChargedCost = genResult.fromDedupCache ? 0 : requiredIirky;
  if (!skipBilling && !genResult.fromDedupCache) {
    if (requiredIirky > 0) {
      const txDesc =
        normalizedMode === 'func_829'
          ? `Генерация картинки: 829 🍌🍌🍌 (${clampAspectRatio829(aspectRatio)}, 1к)`
          : normalizedMode === 'func_818'
          ? `Генерация картинки: 818 Muse (${clampAspectRatio818(aspectRatio)})`
          : normalizedMode === 'func_791'
          ? `Генерация картинки: 791 GPT (${aspectRatio || 'auto'})`
          : normalizedMode === 'func_826'
          ? `Генерация картинки: 826 Flux (${clampAspectRatio826(aspectRatio)})`
          : `Генерация картинки: 621 Grok (${aspectRatio})`;
      try {
        addTransactionWithBalanceUpdate(db, {
          userId,
          type: 'cost',
          amount: requiredIirky,
          description: txDesc,
          comment: `Промпт: "${prompt.slice(0, 80)}..."`
        });
      } catch (txErr) {
        console.warn('[ImageBuilder] Warning deducting balance transaction:', txErr);
      }
    } else {
      try {
        addTransactionWithBalanceUpdate(db, {
          userId,
          type: 'cost',
          amount: 0,
          description: `Генерация картинки: 787 Free (0 Иирок)`,
          comment: `Промпт: "${prompt.slice(0, 80)}..."`
        });
      } catch (txErr) {}
    }
  }

  // 5. Persist every generated image to the user's gallery (folder «Картинки») & obtain public URL
  const safeBg829 = clampBackground829(background || 'opaque');
  const rawExt =
    normalizedMode === 'func_829'
      ? (safeBg829 === 'transparent' ? 'png' : 'jpg')
      : normalizedMode === 'func_818'
      ? 'webp'
      : normalizedMode === 'func_787'
      ? (output_format || 'png').toLowerCase()
      : 'png';
  const ext = rawExt === 'jpeg' ? 'jpg' : rawExt;
  const mimeType =
    genResult.mimeType ||
    (ext === 'jpg' ? 'image/jpeg' : ext === 'webp' ? 'image/webp' : 'image/png');

  const persisted = await persistGeneratedImageToGallery({
    imageUrl: genResult.imageUrl,
    originalUrl: genResult.originalUrl,
    userId,
    fnNumber,
    mimeTypeHint: mimeType,
    hostProtocol
  });

  if (!persisted.isPermanent) {
    console.warn(
      `[imageBuilderService] Image for fn=${fnNumber} was NOT persisted to permanent TGF storage:`,
      String(persisted.publicUrl || genResult.imageUrl || '').slice(0, 140)
    );
  }
  const finalImageUrl = persisted.publicUrl || genResult.imageUrl;

  savePgDB();

  return {
    ok: true,
    imageUrl: finalImageUrl,
    originalUrl: finalImageUrl,
    isPermanent: Boolean(persisted.isPermanent),
    cost: effectiveChargedCost,
    mode: normalizedMode,
    aspectRatio:
      normalizedMode === 'func_829'
        ? clampAspectRatio829(aspectRatio)
        : normalizedMode === 'func_818'
        ? clampAspectRatio818(aspectRatio)
        : normalizedMode === 'func_826'
        ? clampAspectRatio826(aspectRatio)
        : normalizedMode === 'func_791'
        ? aspectRatio || 'auto'
        : aspectRatio,
    tokensUsed: genResult.tokensUsed,
    costRub: genResult.costRub,
    model: genResult.model
  };
}
