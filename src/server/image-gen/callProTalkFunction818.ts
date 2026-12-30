import { DB } from '../db';
import { getModerationLogUrlFromPg, insertModerationLog, normalizeUserId } from '../db/postgres';
import {
  composeAbortSignal,
  extractProTalkFunctionError,
  isAiErrorResponse,
  isProTalkBotError,
  isScenarioAbortedError,
  ProTalkBotError,
  sleepWithSignal,
  throwIfAborted
} from '../protalk/protalkBotTransport';
import { normalizeReferenceHttpsUrlsCsv } from './callProTalkFunction791';
import { buildAiDedupSignature, runWithAiHourlyDedup } from '../notifications/aiCallDedupGuard';
import { moderateImagePromptWith763 } from '../protalk/protalkModeration';
import {
  buildResilientNoRetryMessage,
  getImageGenModelProfile,
  isFastImageFetchError,
  shouldNoRetrySlowError
} from './shared/imageGenProfiles';

export const ALLOWED_ASPECT_RATIOS_818 = [
  'auto',
  '1:1',
  '16:9',
  '9:16',
  '4:3',
  '3:4',
  '2:3',
  '4:5',
  '21:9'
] as const;

export type AspectRatio818 = typeof ALLOWED_ASPECT_RATIOS_818[number];

export interface Function818Options {
  prompt: string;
  aspect_ratio?: string;
  images_urls?: string;
  debug?: boolean;
  userId?: string | number;
  logUrl?: string;
  logChatId?: string;
  signal?: AbortSignal;
}

export interface Function818Result {
  imageUrl: string;
  originalUrl: string;
  mimeType: string;
  aiModel: string;
  model: string;
  taskId?: string;
  totalTokens: number;
  tokensUsed: number;
  costRub: number;
  creditsCharged?: number;
  fromDedupCache?: boolean;
  raw?: any;
}

export function formatMuseLogChatId(rawUserId?: string | number): string {
  const cleanUid = normalizeUserId(rawUserId || '16926299042');
  return `muse${cleanUid}`;
}

export function clampAspectRatio818(raw?: string): AspectRatio818 {
  const clean = String(raw || 'auto').trim();
  return (ALLOWED_ASPECT_RATIOS_818 as readonly string[]).includes(clean)
    ? (clean as AspectRatio818)
    : 'auto';
}

/**
 * Calls ProTalk Function 818 (Muse / muse-image, ~2.5 MP WebP).
 * Ideal for text rendering, comics, photo editing/combining (1-10 reference URLs), carousels, and albums.
 */
export async function callProTalkFunction818(options: Function818Options): Promise<Function818Result> {
  const settings = DB.getSettings();
  const botToken = settings.protalkBotToken || process.env.PROTALK_BOT_TOKEN || 'GaycdyJeSzd3Jja0E2S9jVTQiekUVkrE';
  const botId = Number(settings.protalkBotId || process.env.PROTALK_BOT_ID || 66275) || 66275;
  const functionId = Number(settings.function818Id || 818) || 818;
  const costPerTokenRub = settings.costPerTokenRub ?? 0.001;

  const profile818 = getImageGenModelProfile('func_818');
  const cleanPrompt = String(options.prompt || '').trim().slice(0, profile818.maxPromptChars);
  if (!cleanPrompt) {
    throw new Error('Для генерации по функции 818 (Muse) необходимо указать описание (prompt).');
  }

  const safeAspectRatio = clampAspectRatio818(options.aspect_ratio);
  const normalizedRefs = normalizeReferenceHttpsUrlsCsv(options.images_urls, profile818.maxRefs);
  const cleanUid = normalizeUserId(options.userId || '16926299042');
  const logChatId = options.logChatId || formatMuseLogChatId(cleanUid);
  const configuredLogUrl = getModerationLogUrlFromPg();
  const effectiveLogUrl = options.logUrl !== undefined
    ? options.logUrl
    : (configuredLogUrl || 'https://docs.google.com/spreadsheets/d/1C04sirbTrOfW4aj70PLM4xzSri1UYPDlH7NKH8Z2_9A/edit?usp=sharing');

  const argsPayload: Record<string, any> = {
    prompt: cleanPrompt,
    aspect_ratio: safeAspectRatio,
    debug: Boolean(options.debug),
    log_url: effectiveLogUrl,
    log_chat_id: logChatId
  };
  if (normalizedRefs) {
    argsPayload.images_urls = normalizedRefs;
  }

  const payload = {
    function_id: functionId,
    functions_base_id: 'appkq3HrzrxYxoAV8',
    bot_id: botId,
    bot_token: botToken,
    arguments: argsPayload
  };

  throwIfAborted(options.signal);

  const mod818 = await moderateImagePromptWith763({
    prompt: cleanPrompt,
    userId: cleanUid,
    context: 'func_818'
  });
  if (!mod818.ok) {
    throw new ProTalkBotError(
      mod818.reason || 'Промпт изображения отклонен модератором (Функция 763). Иирки не списаны.',
      'MODERATION_763_VIOLATION'
    );
  }

  const dedupKey = buildAiDedupSignature({
    fn: 'fn_818',
    userId: cleanUid,
    prompt: cleanPrompt,
    extra: { aspect: safeAspectRatio, refs: normalizedRefs, functionId }
  });

  const { value: dedupResult, fromDedupCache } = await runWithAiHourlyDedup<Function818Result>({
    dedupKey,
    signal: options.signal,
    executor: async () => {
      let resData: any = null;
      let lastErr: any = null;

      for (let attempt = 1; attempt <= profile818.maxAttempts; attempt++) {
        throwIfAborted(options.signal);
        const attemptStartedAt = Date.now();
        const { signal: reqSignal, cleanup } = composeAbortSignal(profile818.timeoutMs, options.signal);
        try {
          const response = await fetch('https://api.pro-talk.ru/api/v1.0/run_function', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
            signal: reqSignal
          });
          const elapsedMs = Date.now() - attemptStartedAt;

          if (!response.ok) {
            const errText = await response.text().catch(() => '');
            const aiErr = isAiErrorResponse(errText);
            const label = aiErr ? `HTTP ${response.status} (${aiErr})` : `HTTP ${response.status}`;

            if (shouldNoRetrySlowError(response.status, errText, elapsedMs, profile818)) {
              throw new ProTalkBotError(
                buildResilientNoRetryMessage(profile818, label, elapsedMs),
                'GATEWAY_504_NO_RETRY'
              );
            }

            const isFastTransient =
              response.status === 429 ||
              response.status === 500 ||
              response.status === 502 ||
              response.status === 503;

            if (isFastTransient && attempt < profile818.maxAttempts) {
              console.warn(`[ImageBuilder 818] Fast transient failure (${elapsedMs}ms): ${label}. Retrying once...`);
              lastErr = new ProTalkBotError(`${profile818.label} вернула ошибку: ${label}`, aiErr || label);
              await sleepWithSignal(profile818.fastTransientRetryDelayMs, options.signal);
              continue;
            }
            if (aiErr) {
              throw new ProTalkBotError(`${profile818.label} вернула ошибку: ${label}`, aiErr);
            }
            throw new Error(`Ошибка функции 818 (${label}): ${errText.slice(0, 220)}`);
          }

          const rawJson = await response.json();
          resData = rawJson?.result && typeof rawJson.result === 'object' ? rawJson.result : rawJson;

          if (String(resData?.status || '').toLowerCase() === 'failed' || String(resData?.status || '').toLowerCase() === 'error') {
            const failMsg = String(resData?.error_message || resData?.error || resData?.message || 'Генерация отклонена внешней моделью');
            if (isFastImageFetchError(failMsg) && elapsedMs < profile818.slowNoRetryMs && attempt < profile818.maxAttempts) {
              console.warn(`[ImageBuilder 818] Fast Image fetch failed (${elapsedMs}ms), waiting ${profile818.fastImageFetchRetryDelayMs}ms and retrying once...`);
              lastErr = new ProTalkBotError(`${profile818.label} не выполнила генерацию: ${failMsg}. Иирки не списаны.`, failMsg);
              await sleepWithSignal(profile818.fastImageFetchRetryDelayMs, options.signal);
              continue;
            }
            throw new ProTalkBotError(`${profile818.label} не выполнила генерацию: ${failMsg}. Иирки не списаны.`, failMsg);
          }

          const fnErr = extractProTalkFunctionError(rawJson) || extractProTalkFunctionError(resData);
          if (fnErr) {
            if (shouldNoRetrySlowError(0, fnErr, elapsedMs, profile818)) {
              throw new ProTalkBotError(
                buildResilientNoRetryMessage(profile818, fnErr, elapsedMs),
                'GATEWAY_504_NO_RETRY'
              );
            }
            const isFnTransient = isFastImageFetchError(fnErr) || /502|503|rate limit/i.test(fnErr);
            if (isFnTransient && attempt < profile818.maxAttempts) {
              lastErr = new ProTalkBotError(`${profile818.label} вернула ошибку: ${fnErr}`, fnErr);
              await sleepWithSignal(profile818.fastImageFetchRetryDelayMs, options.signal);
              continue;
            }
            throw new ProTalkBotError(`${profile818.label} вернула ошибку: ${fnErr}`, fnErr);
          }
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
          const msg = String(err?.message || '');
          const isTimeoutOrSlow =
            err?.name === 'TimeoutError' ||
            err?.name === 'AbortError' ||
            shouldNoRetrySlowError(0, msg, elapsedMs, profile818);
          if (isTimeoutOrSlow) {
            throw new ProTalkBotError(
              buildResilientNoRetryMessage(profile818, msg || 'timeout', elapsedMs),
              'GATEWAY_504_NO_RETRY'
            );
          }
          const isFastNetErr =
            !isProTalkBotError(err) && /econnreset|fetch failed|network|socket/i.test(msg);
          lastErr = err;
          if (isFastNetErr && attempt < profile818.maxAttempts) {
            await sleepWithSignal(profile818.fastTransientRetryDelayMs, options.signal);
            continue;
          }
          throw err;
        } finally {
          cleanup();
        }
      }

      if (!resData) {
        throw new ProTalkBotError(lastErr?.message || 'Не удалось получить ответ от функции 818 (Muse).');
      }

      const imageUrl = String(
        resData?.image_url ||
        resData?.original_url ||
        resData?.url ||
        resData?.data?.[0]?.url ||
        resData?.images?.[0]?.url ||
        ''
      ).trim();

      const urlAiErr = isAiErrorResponse(imageUrl);
      if (urlAiErr) {
        throw new ProTalkBotError(`Функция 818 (Muse) вернула ошибку: ${urlAiErr}`, imageUrl);
      }

      if (!imageUrl) {
        const apiErr = resData?.error || resData?.message || JSON.stringify(resData).slice(0, 240);
        throw new ProTalkBotError(`Функция 818 (Muse) не вернула ссылку на изображение: ${apiErr}`, String(apiErr));
      }

      const totalTokens = Number(resData?.total_tokens || resData?.usage?.total_tokens || 0);
      const creditsCharged = Number(resData?.usage?.credits_charged || 0);
      const costRub = Number((totalTokens * costPerTokenRub).toFixed(4));
      const aiModel = String(resData?.ai_model || 'muse-image');
      const mimeType = String(resData?.mime_type || 'image/webp');

      insertModerationLog({
        level: 'info',
        message: `Генерация изображения (функция ${functionId}, ${aiModel})`,
        details: JSON.stringify({
          aspect_ratio: safeAspectRatio,
          mime_type: mimeType,
          refs_count: normalizedRefs ? normalizedRefs.split(',').length : 0,
          image_url: imageUrl,
          task_id: resData?.task_id || '',
          credits_charged: creditsCharged
        }),
        tokens_used: totalTokens,
        cost_rub: costRub,
        chat_id: logChatId,
        user_id: cleanUid,
        function_id: functionId,
        decision: 'IMAGE_818_OK'
      });

      return {
        imageUrl,
        originalUrl: resData?.original_url ? String(resData.original_url) : imageUrl,
        mimeType,
        aiModel,
        model: aiModel,
        taskId: resData?.task_id ? String(resData.task_id) : undefined,
        totalTokens,
        tokensUsed: totalTokens,
        costRub,
        creditsCharged,
        raw: resData
      };
    }
  });

  return fromDedupCache ? { ...dedupResult, fromDedupCache: true } : dedupResult;
}
