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

export const ALLOWED_ASPECT_RATIOS_826 = [
  'auto',
  '21:9',
  '2:1',
  '16:9',
  '3:2',
  '7:5',
  '4:3',
  '5:4',
  '1:1',
  '4:5',
  '3:4',
  '5:7',
  '2:3',
  '9:16',
  '1:2',
  '9:21'
] as const;

export type AspectRatio826 = typeof ALLOWED_ASPECT_RATIOS_826[number];

export interface Function826Options {
  prompt: string;
  aspect_ratio?: string;
  filesUrl?: string;
  debug?: boolean;
  userId?: string | number;
  logUrl?: string;
  logChatId?: string;
  signal?: AbortSignal;
}

export interface Function826Result {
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
  costUsd?: number;
  fromDedupCache?: boolean;
  raw?: any;
}

export function formatFluxLogChatId(rawUserId?: string | number): string {
  const cleanUid = normalizeUserId(rawUserId || '16926299042');
  return `flux${cleanUid}`;
}

export function clampAspectRatio826(raw?: string): AspectRatio826 {
  const clean = String(raw || 'auto').trim();
  return (ALLOWED_ASPECT_RATIOS_826 as readonly string[]).includes(clean)
    ? (clean as AspectRatio826)
    : 'auto';
}

/**
 * Calls ProTalk Function 826 (826 Flux, fixed 1K / low / png).
 * Working primary model for any images with light text, exact Russian prompt adherence,
 * up to 10 reference images (filesUrl), and any of 16 aspect ratios.
 */
export async function callProTalkFunction826(options: Function826Options): Promise<Function826Result> {
  const settings = DB.getSettings();
  const botToken = settings.protalkBotToken || process.env.PROTALK_BOT_TOKEN || 'GaycdyJeSzd3Jja0E2S9jVTQiekUVkrE';
  const botId = Number(settings.protalkBotId || process.env.PROTALK_BOT_ID || 66275) || 66275;
  const functionId = Number(settings.function826Id || 826) || 826;
  const costPerTokenRub = settings.costPerTokenRub ?? 0.001;

  const profile826 = getImageGenModelProfile('func_826');
  const cleanPrompt = String(options.prompt || '').trim().slice(0, profile826.maxPromptChars);
  if (!cleanPrompt) {
    throw new Error('Для генерации по функции 826 Flux необходимо указать описание (prompt).');
  }

  const safeAspectRatio = clampAspectRatio826(options.aspect_ratio);
  const normalizedRefs = normalizeReferenceHttpsUrlsCsv(options.filesUrl, profile826.maxRefs);
  const cleanUid = normalizeUserId(options.userId || '16926299042');
  const logChatId = options.logChatId || formatFluxLogChatId(cleanUid);
  const configuredLogUrl = getModerationLogUrlFromPg();
  const effectiveLogUrl =
    options.logUrl !== undefined
      ? options.logUrl
      : (configuredLogUrl || 'https://docs.google.com/spreadsheets/d/1C04sirbTrOfW4aj70PLM4xzSri1UYPDlH7NKH8Z2_9A/edit?usp=sharing');

  // Mandatory fixed defaults per 826 Flux specification: resolution=1K, quality=low, output_format=png
  const argsPayload: Record<string, any> = {
    prompt: cleanPrompt,
    aspect_ratio: safeAspectRatio,
    resolution: '1K',
    quality: 'low',
    output_format: 'png',
    debug: Boolean(options.debug),
    log_url: effectiveLogUrl,
    log_chat_id: logChatId
  };
  if (normalizedRefs) {
    argsPayload.filesUrl = normalizedRefs;
  }

  const payload = {
    function_id: functionId,
    functions_base_id: 'appkq3HrzrxYxoAV8',
    bot_id: botId,
    bot_token: botToken,
    arguments: argsPayload
  };

  throwIfAborted(options.signal);

  const mod826 = await moderateImagePromptWith763({
    prompt: cleanPrompt,
    userId: cleanUid,
    context: 'func_826'
  });
  if (!mod826.ok) {
    throw new ProTalkBotError(
      mod826.reason || 'Промпт изображения отклонен модератором (Функция 763). Иирки не списаны.',
      'MODERATION_763_VIOLATION'
    );
  }

  const dedupKey = buildAiDedupSignature({
    fn: 'fn_826',
    userId: cleanUid,
    prompt: cleanPrompt,
    extra: { aspect: safeAspectRatio, refs: normalizedRefs, functionId }
  });

  const { value: dedupResult, fromDedupCache } = await runWithAiHourlyDedup<Function826Result>({
    dedupKey,
    signal: options.signal,
    executor: async () => {
      let resData: any = null;
      let lastErr: any = null;

      for (let attempt = 1; attempt <= profile826.maxAttempts; attempt++) {
        throwIfAborted(options.signal);
        const attemptStartedAt = Date.now();
        const { signal: reqSignal, cleanup } = composeAbortSignal(profile826.timeoutMs, options.signal);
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

            if (shouldNoRetrySlowError(response.status, errText, elapsedMs, profile826)) {
              throw new ProTalkBotError(
                buildResilientNoRetryMessage(profile826, label, elapsedMs),
                'GATEWAY_504_NO_RETRY'
              );
            }

            const isFastTransient =
              response.status === 429 ||
              response.status === 500 ||
              response.status === 502 ||
              response.status === 503;

            if (isFastTransient && attempt < profile826.maxAttempts) {
              console.warn(`[ImageBuilder 826 Flux] Fast transient failure (${elapsedMs}ms): ${label}. Retrying once...`);
              lastErr = new ProTalkBotError(`${profile826.label} вернула ошибку: ${label}`, aiErr || label);
              await sleepWithSignal(profile826.fastTransientRetryDelayMs, options.signal);
              continue;
            }
            if (aiErr) {
              throw new ProTalkBotError(`${profile826.label} вернула ошибку: ${label}`, aiErr);
            }
            throw new Error(`Ошибка функции 826 Flux (${label}): ${errText.slice(0, 220)}`);
          }

          const rawJson = await response.json();
          resData = rawJson?.result && typeof rawJson.result === 'object' ? rawJson.result : rawJson;

          if (String(resData?.status || '').toLowerCase() === 'failed' || String(resData?.status || '').toLowerCase() === 'error') {
            const failMsg = String(resData?.error_message || resData?.error || resData?.message || 'Генерация отклонена внешней моделью');
            if (isFastImageFetchError(failMsg) && elapsedMs < profile826.slowNoRetryMs && attempt < profile826.maxAttempts) {
              console.warn(`[ImageBuilder 826 Flux] Fast Image fetch failed (${elapsedMs}ms), waiting ${profile826.fastImageFetchRetryDelayMs}ms and retrying once...`);
              lastErr = new ProTalkBotError(`${profile826.label} не выполнила генерацию: ${failMsg}. Иирки не списаны.`, failMsg);
              await sleepWithSignal(profile826.fastImageFetchRetryDelayMs, options.signal);
              continue;
            }
            throw new ProTalkBotError(`${profile826.label} не выполнила генерацию: ${failMsg}. Иирки не списаны.`, failMsg);
          }

          const fnErr = extractProTalkFunctionError(rawJson) || extractProTalkFunctionError(resData);
          if (fnErr) {
            if (shouldNoRetrySlowError(0, fnErr, elapsedMs, profile826)) {
              throw new ProTalkBotError(
                buildResilientNoRetryMessage(profile826, fnErr, elapsedMs),
                'GATEWAY_504_NO_RETRY'
              );
            }
            const isFnTransient = isFastImageFetchError(fnErr) || /502|503|rate limit/i.test(fnErr);
            if (isFnTransient && attempt < profile826.maxAttempts) {
              lastErr = new ProTalkBotError(`${profile826.label} вернула ошибку: ${fnErr}`, fnErr);
              await sleepWithSignal(profile826.fastImageFetchRetryDelayMs, options.signal);
              continue;
            }
            throw new ProTalkBotError(`${profile826.label} вернула ошибку: ${fnErr}`, fnErr);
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
            shouldNoRetrySlowError(0, msg, elapsedMs, profile826);
          if (isTimeoutOrSlow) {
            throw new ProTalkBotError(
              buildResilientNoRetryMessage(profile826, msg || 'timeout', elapsedMs),
              'GATEWAY_504_NO_RETRY'
            );
          }
          const isFastNetErr =
            !isProTalkBotError(err) && /econnreset|fetch failed|network|socket/i.test(msg);
          lastErr = err;
          if (isFastNetErr && attempt < profile826.maxAttempts) {
            await sleepWithSignal(profile826.fastTransientRetryDelayMs, options.signal);
            continue;
          }
          throw err;
        } finally {
          cleanup();
        }
      }

      if (!resData) {
        throw new ProTalkBotError(lastErr?.message || 'Не удалось получить ответ от функции 826 Flux.');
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
        throw new ProTalkBotError(`Функция 826 Flux вернула ошибку: ${urlAiErr}`, imageUrl);
      }

      if (!imageUrl) {
        const apiErr = resData?.error || resData?.message || JSON.stringify(resData).slice(0, 240);
        throw new ProTalkBotError(`Функция 826 Flux не вернула ссылку на изображение: ${apiErr}`, String(apiErr));
      }

      const totalTokens = Number(resData?.total_tokens || resData?.usage?.total_tokens || 50000);
      const creditsCharged = Number(resData?.usage?.credits_charged || 0);
      const costUsd = Number(resData?.usage?.cost_usd || 0.0075);
      const costRub = Number((totalTokens * costPerTokenRub).toFixed(4));

      insertModerationLog({
        level: 'info',
        message: `[826 Flux] Генерация изображения (1K, low, png, ${safeAspectRatio})`,
        details: JSON.stringify({
          aspect_ratio: safeAspectRatio,
          resolution: '1K',
          quality: 'low',
          output_format: 'png',
          refs_count: normalizedRefs ? normalizedRefs.split(',').length : 0,
          image_url: imageUrl,
          media_type: resData?.media_type || 'image/png',
          cost_usd: costUsd,
          credits_charged: creditsCharged
        }),
        tokens_used: totalTokens,
        cost_rub: costRub,
        chat_id: logChatId,
        user_id: cleanUid,
        function_id: functionId,
        decision: 'IMAGE_826_OK'
      });

      return {
        imageUrl,
        originalUrl: resData?.original_url ? String(resData.original_url) : imageUrl,
        mimeType: resData?.media_type ? String(resData.media_type) : resData?.mime_type ? String(resData.mime_type) : 'image/png',
        aiModel: resData?.ai_model || '826 Flux',
        model: resData?.ai_model || '826 Flux',
        taskId: resData?.task_id ? String(resData.task_id) : undefined,
        totalTokens,
        tokensUsed: totalTokens,
        costRub,
        creditsCharged,
        costUsd,
        raw: resData
      };
    }
  });

  return fromDedupCache ? { ...dedupResult, fromDedupCache: true } : dedupResult;
}
