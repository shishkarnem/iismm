import { DB } from '../db';
import { getModerationLogUrlFromPg, insertModerationLog, normalizeUserId } from '../db/postgres';
import { formatImageLogChatId } from './persistGeneratedImageToGallery';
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
import { buildAiDedupSignature, runWithAiHourlyDedup } from '../notifications/aiCallDedupGuard';
import { moderateImagePromptWith763 } from '../protalk/protalkModeration';
import {
  buildResilientNoRetryMessage,
  getImageGenModelProfile,
  isFastImageFetchError,
  shouldNoRetrySlowError
} from './shared/imageGenProfiles';

export const ALLOWED_ASPECT_RATIOS_791 = [
  'auto',
  '1:1',
  '3:2',
  '2:3',
  '4:3',
  '3:4',
  '5:4',
  '4:5',
  '16:9',
  '9:16',
  '2:1',
  '1:2',
  '3:1',
  '1:3',
  '21:9',
  '9:21'
] as const;

export type AspectRatio791 = typeof ALLOWED_ASPECT_RATIOS_791[number];

export interface Function791Options {
  prompt: string;
  aspect_ratio?: string;
  images_urls?: string;
  debug?: boolean;
  userId?: string | number;
  logUrl?: string;
  logChatId?: string;
  signal?: AbortSignal;
}

export interface Function791Result {
  imageUrl: string;
  originalUrl: string;
  mimeType?: string;
  aiModel?: string;
  model?: string;
  taskId?: string;
  totalTokens: number;
  tokensUsed: number;
  costRub: number;
  creditsCharged?: number;
  fromDedupCache?: boolean;
  raw?: any;
}

/**
 * Normalizes comma-separated reference image URLs (1..maxCount public HTTPS links).
 */
export function normalizeReferenceHttpsUrlsCsv(input?: string | string[], maxCount: number = 16): string {
  if (!input) return '';
  const rawList = Array.isArray(input) ? input : String(input).split(/[\s,]+/);
  const cleaned = rawList
    .map((u) => String(u || '').trim())
    .filter((u) => /^https:\/\//i.test(u) || /^http:\/\//i.test(u))
    .slice(0, maxCount);
  return cleaned.join(',');
}

/**
 * Calls ProTalk Function 791 (gpt-image-2.5-sunburst, 1K resolution).
 * Supports infographics, posters, and Cyrillic text of any length up to 5000 chars with zero prompt restrictions.
 */
export async function callProTalkFunction791(options: Function791Options): Promise<Function791Result> {
  const settings = DB.getSettings();
  const botToken = settings.protalkBotToken || process.env.PROTALK_BOT_TOKEN || 'GaycdyJeSzd3Jja0E2S9jVTQiekUVkrE';
  const botId = Number(settings.protalkBotId || process.env.PROTALK_BOT_ID || 66275) || 66275;
  const functionId = Number(settings.function791Id || 791) || 791;
  const costPerTokenRub = settings.costPerTokenRub ?? 0.001;

  const profile791 = getImageGenModelProfile('func_791');
  const cleanPrompt = String(options.prompt || '').trim().slice(0, profile791.maxPromptChars);
  if (!cleanPrompt) {
    throw new Error('Для генерации по функции 791 необходимо указать описание (prompt).');
  }

  const rawRatio = String(options.aspect_ratio || 'auto').trim();
  const safeAspectRatio = (ALLOWED_ASPECT_RATIOS_791 as readonly string[]).includes(rawRatio)
    ? rawRatio
    : 'auto';

  const normalizedRefs = normalizeReferenceHttpsUrlsCsv(options.images_urls, profile791.maxRefs);
  const cleanUid = normalizeUserId(options.userId || '16926299042');
  const logChatId = options.logChatId || formatImageLogChatId(functionId, cleanUid);
  const configuredLogUrl = getModerationLogUrlFromPg();
  const effectiveLogUrl = options.logUrl !== undefined
    ? options.logUrl
    : (configuredLogUrl || 'https://docs.google.com/spreadsheets/d/1C04sirbTrOfW4aj70PLM4xzSri1UYPDlH7NKH8Z2_9A/edit?usp=sharing');

  const payload = {
    function_id: functionId,
    functions_base_id: 'appkq3HrzrxYxoAV8',
    bot_id: botId,
    bot_token: botToken,
    arguments: {
      prompt: cleanPrompt,
      ai_model: 'gpt-image-2.5-sunburst',
      aspect_ratio: safeAspectRatio,
      resolution: '1K',
      size: '',
      images_urls: normalizedRefs,
      debug: Boolean(options.debug),
      log_url: effectiveLogUrl,
      log_chat_id: logChatId
    }
  };

  throwIfAborted(options.signal);

  const mod791 = await moderateImagePromptWith763({
    prompt: cleanPrompt,
    userId: cleanUid,
    context: 'func_791'
  });
  if (!mod791.ok) {
    throw new ProTalkBotError(
      mod791.reason || 'Промпт изображения отклонен модератором (Функция 763). Иирки не списаны.',
      'MODERATION_763_VIOLATION'
    );
  }

  const dedupKey = buildAiDedupSignature({
    fn: 'fn_791',
    userId: cleanUid,
    prompt: cleanPrompt,
    extra: { aspect: safeAspectRatio, refs: normalizedRefs, functionId }
  });

  const { value: dedupResult, fromDedupCache } = await runWithAiHourlyDedup<Function791Result>({
    dedupKey,
    signal: options.signal,
    executor: async () => {
      let resData: any = null;
      let lastErr: any = null;

      for (let attempt = 1; attempt <= profile791.maxAttempts; attempt++) {
        throwIfAborted(options.signal);
        const attemptStartedAt = Date.now();
        const { signal: reqSignal, cleanup } = composeAbortSignal(profile791.timeoutMs, options.signal);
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

            if (shouldNoRetrySlowError(response.status, errText, elapsedMs, profile791)) {
              throw new ProTalkBotError(
                buildResilientNoRetryMessage(profile791, label, elapsedMs),
                'GATEWAY_504_NO_RETRY'
              );
            }

            const isFastTransient =
              response.status === 429 ||
              response.status === 500 ||
              response.status === 502 ||
              response.status === 503;

            if (isFastTransient && attempt < profile791.maxAttempts) {
              console.warn(`[ImageBuilder 791] Fast transient failure (${elapsedMs}ms): ${label}. Retrying once...`);
              lastErr = new ProTalkBotError(`${profile791.label} вернула ошибку: ${label}`, aiErr || label);
              await sleepWithSignal(profile791.fastTransientRetryDelayMs, options.signal);
              continue;
            }
            if (aiErr) {
              throw new ProTalkBotError(`${profile791.label} вернула ошибку: ${label}`, aiErr);
            }
            throw new Error(`Ошибка функции 791 (${label}): ${errText.slice(0, 220)}`);
          }

          const rawJson = await response.json();
          resData = rawJson?.result && typeof rawJson.result === 'object' ? rawJson.result : rawJson;

          if (String(resData?.status || '').toLowerCase() === 'failed' || String(resData?.status || '').toLowerCase() === 'error') {
            const failMsg = String(resData?.error_message || resData?.error || resData?.message || 'Генерация отклонена внешней моделью');
            if (isFastImageFetchError(failMsg) && elapsedMs < profile791.slowNoRetryMs && attempt < profile791.maxAttempts) {
              console.warn(`[ImageBuilder 791] Fast Image fetch failed (${elapsedMs}ms), waiting ${profile791.fastImageFetchRetryDelayMs}ms and retrying once...`);
              lastErr = new ProTalkBotError(`${profile791.label} не выполнила генерацию: ${failMsg}. Иирки не списаны.`, failMsg);
              await sleepWithSignal(profile791.fastImageFetchRetryDelayMs, options.signal);
              continue;
            }
            throw new ProTalkBotError(`${profile791.label} не выполнила генерацию: ${failMsg}. Иирки не списаны.`, failMsg);
          }

          const fnErr = extractProTalkFunctionError(rawJson) || extractProTalkFunctionError(resData);
          if (fnErr) {
            if (shouldNoRetrySlowError(0, fnErr, elapsedMs, profile791)) {
              throw new ProTalkBotError(
                buildResilientNoRetryMessage(profile791, fnErr, elapsedMs),
                'GATEWAY_504_NO_RETRY'
              );
            }
            const isFnTransient = isFastImageFetchError(fnErr) || /502|503|rate limit/i.test(fnErr);
            if (isFnTransient && attempt < profile791.maxAttempts) {
              lastErr = new ProTalkBotError(`${profile791.label} вернула ошибку: ${fnErr}`, fnErr);
              await sleepWithSignal(profile791.fastImageFetchRetryDelayMs, options.signal);
              continue;
            }
            throw new ProTalkBotError(`${profile791.label} вернула ошибку: ${fnErr}`, fnErr);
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
            shouldNoRetrySlowError(0, msg, elapsedMs, profile791);
          if (isTimeoutOrSlow) {
            throw new ProTalkBotError(
              buildResilientNoRetryMessage(profile791, msg || 'timeout', elapsedMs),
              'GATEWAY_504_NO_RETRY'
            );
          }
          const isFastNetErr =
            !isProTalkBotError(err) && /econnreset|fetch failed|network|socket/i.test(msg);
          lastErr = err;
          if (isFastNetErr && attempt < profile791.maxAttempts) {
            await sleepWithSignal(profile791.fastTransientRetryDelayMs, options.signal);
            continue;
          }
          throw err;
        } finally {
          cleanup();
        }
      }

      if (!resData) {
        throw new ProTalkBotError(lastErr?.message || 'Не удалось получить ответ от функции 791.');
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
        throw new ProTalkBotError(`Функция 791 вернула ошибку: ${urlAiErr}`, imageUrl);
      }

      if (!imageUrl) {
        const apiErr = resData?.error || resData?.message || JSON.stringify(resData).slice(0, 240);
        throw new ProTalkBotError(`Функция 791 не вернула ссылку на изображение: ${apiErr}`, String(apiErr));
      }

      const totalTokens = Number(resData?.total_tokens || resData?.usage?.total_tokens || 0);
      const creditsCharged = Number(resData?.usage?.credits_charged || 0);
      const costRub = Number((totalTokens * costPerTokenRub).toFixed(4));

      insertModerationLog({
        level: 'info',
        message: `Генерация изображения (функция ${functionId}, gpt-image-2.5-sunburst)`,
        details: JSON.stringify({
          aspect_ratio: safeAspectRatio,
          resolution: '1K',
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
        decision: 'IMAGE_791_OK'
      });

      return {
        imageUrl,
        originalUrl: resData?.original_url ? String(resData.original_url) : imageUrl,
        mimeType: resData?.mime_type ? String(resData.mime_type) : 'image/png',
        aiModel: resData?.ai_model || 'gpt-image-2.5-sunburst',
        model: resData?.ai_model || 'gpt-image-2.5-sunburst',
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
