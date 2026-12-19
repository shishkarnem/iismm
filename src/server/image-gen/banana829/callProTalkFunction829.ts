import { DB } from '../../db';
import { getModerationLogUrlFromPg, insertModerationLog, normalizeUserId } from '../../db/postgres';
import {
  composeAbortSignal,
  extractProTalkFunctionError,
  isAiErrorResponse,
  isProTalkBotError,
  isScenarioAbortedError,
  ProTalkBotError,
  sleepWithSignal,
  throwIfAborted
} from '../../protalk/protalkBotTransport';
import { normalizeReferenceHttpsUrlsCsv } from '../callProTalkFunction791';
import { buildAiDedupSignature, runWithAiHourlyDedup } from '../../notifications/aiCallDedupGuard';
import { moderateImagePromptWith763 } from '../../protalk/protalkModeration';

export const ALLOWED_ASPECT_RATIOS_829 = [
  'auto',
  '1:1',
  '2:3',
  '3:2',
  '1:4',
  '4:1',
  '3:4',
  '4:3',
  '4:5',
  '5:4',
  '1:8',
  '8:1',
  '9:16',
  '16:9',
  '21:9'
] as const;

export type AspectRatio829 = typeof ALLOWED_ASPECT_RATIOS_829[number];

export const ALLOWED_BACKGROUNDS_829 = ['opaque', 'auto', 'transparent'] as const;
export type Background829 = typeof ALLOWED_BACKGROUNDS_829[number];

export interface Function829Options {
  prompt: string;
  aspect_ratio?: string;
  images_urls?: string;
  background?: string;
  debug?: boolean;
  userId?: string | number;
  logUrl?: string;
  logChatId?: string;
  signal?: AbortSignal;
}

export interface Function829Result {
  imageUrl: string;
  originalUrl: string;
  mimeType: string;
  aiModel: string;
  model: string;
  taskId?: string;
  totalTokens: number;
  tokensUsed: number;
  costRub: number;
  creditsConsumed?: number;
  fromDedupCache?: boolean;
  raw?: any;
}

export function formatBananaLogChatId(rawUserId?: string | number): string {
  const cleanUid = normalizeUserId(rawUserId || '16926299042');
  return `banana${cleanUid}`;
}

export function clampAspectRatio829(raw?: string): AspectRatio829 {
  const clean = String(raw || 'auto').trim();
  return (ALLOWED_ASPECT_RATIOS_829 as readonly string[]).includes(clean)
    ? (clean as AspectRatio829)
    : 'auto';
}

export function clampBackground829(raw?: string): Background829 {
  const clean = String(raw || 'opaque').trim().toLowerCase();
  return (ALLOWED_BACKGROUNDS_829 as readonly string[]).includes(clean)
    ? (clean as Background829)
    : 'opaque';
}

const CENSORSHIP_KEYWORDS_RE =
  /nsfw|safety|censor|цензур|запрещ|blocked|policy|prohibited|rejected|inappropriate|violation|модерац|sex|nude|violence|content_policy|unsafe|harmful/i;

export function extract829CensorshipOrApiError(rawOrText: unknown): {
  isCensorship: boolean;
  message: string;
} {
  let rawMessage = '';
  if (typeof rawOrText === 'string') {
    rawMessage = rawOrText.trim();
  } else if (rawOrText && typeof rawOrText === 'object') {
    const obj = rawOrText as any;
    const candidate =
      obj?.error_message ||
      obj?.error ||
      obj?.message ||
      obj?.detail ||
      obj?.reason ||
      obj?.result?.error ||
      obj?.result?.message ||
      (obj?.status === 'failed' || obj?.status === 'error' || obj?.status === 'rejected'
        ? obj?.status_message || obj?.status
        : '');
    rawMessage = typeof candidate === 'string' ? candidate.trim() : candidate ? JSON.stringify(candidate) : '';
  }
  const cleanMsg = rawMessage.replace(/\s+/g, ' ').trim();
  if (!cleanMsg) {
    return { isCensorship: false, message: '' };
  }
  const isCensorship = CENSORSHIP_KEYWORDS_RE.test(cleanMsg);
  return {
    isCensorship,
    message: cleanMsg.slice(0, 320)
  };
}

export function isCensorshipRejectionError(err: unknown): boolean {
  if (!err || typeof err !== 'object') {
    return CENSORSHIP_KEYWORDS_RE.test(String(err || ''));
  }
  const anyErr = err as any;
  if (anyErr.rawError === 'CENSORSHIP_829_BLOCKED' || anyErr.rawError === 'MODERATION_763_VIOLATION') {
    return true;
  }
  return CENSORSHIP_KEYWORDS_RE.test(String(anyErr.message || anyErr.rawError || ''));
}

/**
 * Calls ProTalk Function 829 (829 🍌🍌🍌 · Nano Banana 3).
 * Resolution is strictly locked to "1K" on server and payload (8 Иирок per call).
 * Default background is "opaque" (jpg/no transparency for Telegram). Supports up to 14 reference URLs.
 */
export async function callProTalkFunction829(options: Function829Options): Promise<Function829Result> {
  const settings = DB.getSettings();
  const botToken = settings.protalkBotToken || process.env.PROTALK_BOT_TOKEN || 'GaycdyJeSzd3Jja0E2S9jVTQiekUVkrE';
  const botId = Number(settings.protalkBotId || process.env.PROTALK_BOT_ID || 66275) || 66275;
  const functionId = Number(settings.function829Id || 829) || 829;
  const costPerTokenRub = settings.costPerTokenRub ?? 0.001;

  const cleanPrompt = String(options.prompt || '').trim().slice(0, 20000);
  if (!cleanPrompt) {
    throw new Error('Для генерации по функции 829 🍌🍌🍌 (Nano Banana 3) необходимо указать описание (prompt).');
  }

  const safeAspectRatio = clampAspectRatio829(options.aspect_ratio);
  const safeBackground = clampBackground829(options.background);
  const normalizedRefs = normalizeReferenceHttpsUrlsCsv(options.images_urls, 14);
  const cleanUid = normalizeUserId(options.userId || '16926299042');
  const logChatId = options.logChatId || formatBananaLogChatId(cleanUid);
  const configuredLogUrl = getModerationLogUrlFromPg();
  const effectiveLogUrl =
    options.logUrl !== undefined
      ? options.logUrl
      : configuredLogUrl ||
        'https://docs.google.com/spreadsheets/d/1C04sirbTrOfW4aj70PLM4xzSri1UYPDlH7NKH8Z2_9A/edit?usp=sharing';

  const argsPayload: Record<string, any> = {
    ai_model: 'nano-banana-3',
    prompt: cleanPrompt,
    aspect_ratio: safeAspectRatio,
    resolution: '1K',
    background: safeBackground,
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

  const mod829 = await moderateImagePromptWith763({
    prompt: cleanPrompt,
    userId: cleanUid,
    context: 'func_829'
  });
  if (!mod829.ok) {
    throw new ProTalkBotError(
      mod829.reason || 'Промпт отклонен модератором безопасности (Функция 763). Иирки не списаны.',
      'MODERATION_763_VIOLATION'
    );
  }

  const dedupKey = buildAiDedupSignature({
    fn: 'fn_829',
    userId: cleanUid,
    prompt: cleanPrompt,
    extra: {
      aspect: safeAspectRatio,
      background: safeBackground,
      resolution: '1K',
      refs: normalizedRefs,
      functionId
    }
  });

  const { value: dedupResult, fromDedupCache } = await runWithAiHourlyDedup<Function829Result>({
    dedupKey,
    signal: options.signal,
    executor: async () => {
      let resData: any = null;
      let lastErr: any = null;

      for (let attempt = 1; attempt <= 3; attempt++) {
        throwIfAborted(options.signal);
        const { signal: reqSignal, cleanup } = composeAbortSignal(180000, options.signal);
        try {
          const response = await fetch('https://api.pro-talk.ru/api/v1.0/run_function', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
            signal: reqSignal
          });

          if (!response.ok) {
            const errText = await response.text().catch(() => '');
            const parsedCheck = extract829CensorshipOrApiError(errText);
            if (parsedCheck.isCensorship) {
              throw new ProTalkBotError(
                `Функция 829 🍌🍌🍌 (Nano Banana 3) отклонила запрос по цензуре/правилам безопасности: ${parsedCheck.message}. Иирки не списаны.`,
                'CENSORSHIP_829_BLOCKED'
              );
            }

            const aiErr = isAiErrorResponse(errText);
            const isTransientGateway =
              response.status === 429 ||
              response.status >= 500 ||
              /502|503|504|gateway|time-out|timeout/i.test(errText);
            const label = aiErr ? `HTTP ${response.status} (${aiErr})` : `HTTP ${response.status}`;

            if (isTransientGateway && attempt < 3) {
              console.warn(`[ImageBuilder 829] Attempt ${attempt}/3 transient failure: ${label}. Retrying...`);
              lastErr = new ProTalkBotError(
                `Функция 829 🍌🍌🍌 (Nano Banana 3) вернула ошибку: ${label}`,
                aiErr || label
              );
              await sleepWithSignal(2000 * attempt, options.signal);
              continue;
            }
            if (aiErr) {
              throw new ProTalkBotError(
                `Функция 829 🍌🍌🍌 (Nano Banana 3) вернула ошибку: ${label}`,
                aiErr
              );
            }
            throw new Error(
              `Ошибка функции 829 🍌🍌🍌 (${label}): ${(parsedCheck.message || errText).slice(0, 240)}`
            );
          }

          const rawJson = await response.json();
          resData = rawJson?.result && typeof rawJson.result === 'object' ? rawJson.result : rawJson;

          const censorCheck =
            extract829CensorshipOrApiError(resData) || extract829CensorshipOrApiError(rawJson);
          if (censorCheck.isCensorship) {
            throw new ProTalkBotError(
              `Функция 829 🍌🍌🍌 (Nano Banana 3) отклонила генерацию по цензуре/правилам безопасности: ${censorCheck.message}. Иирки не списаны.`,
              'CENSORSHIP_829_BLOCKED'
            );
          }

          if (String(resData?.status || '').toLowerCase() === 'failed' || String(resData?.status || '').toLowerCase() === 'error') {
            const failMsg = censorCheck.message || 'Генерация отклонена внешней моделью';
            throw new ProTalkBotError(
              `Функция 829 🍌🍌🍌 (Nano Banana 3) не выполнила генерацию: ${failMsg}. Иирки не списаны.`,
              failMsg
            );
          }

          const fnErr = extractProTalkFunctionError(rawJson) || extractProTalkFunctionError(resData);
          if (fnErr) {
            if (CENSORSHIP_KEYWORDS_RE.test(fnErr)) {
              throw new ProTalkBotError(
                `Функция 829 🍌🍌🍌 (Nano Banana 3) отклонила запрос по цензуре: ${fnErr}. Иирки не списаны.`,
                'CENSORSHIP_829_BLOCKED'
              );
            }
            const isFnTransient = /502|503|504|gateway|time-out|timeout|rate limit/i.test(fnErr);
            if (isFnTransient && attempt < 3) {
              lastErr = new ProTalkBotError(
                `Функция 829 🍌🍌🍌 (Nano Banana 3) вернула ошибку: ${fnErr}`,
                fnErr
              );
              await sleepWithSignal(2000 * attempt, options.signal);
              continue;
            }
            throw new ProTalkBotError(
              `Функция 829 🍌🍌🍌 (Nano Banana 3) вернула ошибку: ${fnErr}`,
              fnErr
            );
          }
          break;
        } catch (err: any) {
          if (isScenarioAbortedError(err) || options.signal?.aborted) {
            throwIfAborted(options.signal);
            throw err;
          }
          if (isCensorshipRejectionError(err)) {
            throw err;
          }
          const msg = String(err?.message || '');
          const isTransientErr =
            !isProTalkBotError(err) ||
            /429|500|502|503|504|gateway|time-out|timeout|socket|econnreset/i.test(msg);
          lastErr = err;
          if (isTransientErr && attempt < 3) {
            await sleepWithSignal(2000 * attempt, options.signal);
            continue;
          }
          throw err;
        } finally {
          cleanup();
        }
      }

      if (!resData) {
        throw new ProTalkBotError(
          lastErr?.message || 'Не удалось получить ответ от функции 829 🍌🍌🍌 (Nano Banana 3).'
        );
      }

      const firstImgEntry = resData?.images?.[0];
      const imageUrl = String(
        resData?.image_url ||
          resData?.original_url ||
          resData?.url ||
          (typeof firstImgEntry === 'string' ? firstImgEntry : firstImgEntry?.url) ||
          resData?.data?.[0]?.url ||
          ''
      ).trim();

      const urlAiErr = isAiErrorResponse(imageUrl);
      if (urlAiErr) {
        throw new ProTalkBotError(`Функция 829 🍌🍌🍌 вернула ошибку: ${urlAiErr}`, imageUrl);
      }

      if (!imageUrl) {
        const censorCheck = extract829CensorshipOrApiError(resData);
        const apiErr =
          censorCheck.message ||
          resData?.error ||
          resData?.message ||
          JSON.stringify(resData).slice(0, 260);
        throw new ProTalkBotError(
          `Функция 829 🍌🍌🍌 (Nano Banana 3) не вернула изображение: ${apiErr}. Иирки не списаны.`,
          censorCheck.isCensorship ? 'CENSORSHIP_829_BLOCKED' : String(apiErr)
        );
      }

      const totalTokens = Number(resData?.usage?.total_tokens || resData?.total_tokens || 50000);
      const creditsConsumed = Number(resData?.usage?.credits_consumed || 4);
      const costRub = Number((totalTokens * costPerTokenRub).toFixed(4));
      const aiModel = String(resData?.ai_model || 'nano-banana-3');
      const mimeType = String(
        resData?.mime_type || (safeBackground === 'transparent' ? 'image/png' : 'image/jpeg')
      );

      insertModerationLog({
        level: 'info',
        message: `Генерация изображения (функция ${functionId}, ${aiModel}, 1K)`,
        details: JSON.stringify({
          aspect_ratio: safeAspectRatio,
          resolution: '1K',
          background: safeBackground,
          mime_type: mimeType,
          refs_count: normalizedRefs ? normalizedRefs.split(',').length : 0,
          image_url: imageUrl,
          task_id: resData?.task_id || '',
          credits_consumed: creditsConsumed
        }),
        tokens_used: totalTokens,
        cost_rub: costRub,
        chat_id: logChatId,
        user_id: cleanUid,
        function_id: functionId,
        decision: 'IMAGE_829_OK'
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
        creditsConsumed,
        raw: resData
      };
    }
  });

  return fromDedupCache ? { ...dedupResult, fromDedupCache: true } : dedupResult;
}
