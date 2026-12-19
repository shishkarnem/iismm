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

  const cleanPrompt = String(options.prompt || '').trim().slice(0, 5000);
  if (!cleanPrompt) {
    throw new Error('Для генерации по функции 818 (Muse) необходимо указать описание (prompt).');
  }

  const safeAspectRatio = clampAspectRatio818(options.aspect_ratio);
  const normalizedRefs = normalizeReferenceHttpsUrlsCsv(options.images_urls, 10);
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
            const aiErr = isAiErrorResponse(errText);
            const isTransientGateway =
              response.status === 429 ||
              response.status >= 500 ||
              /502|503|504|gateway|time-out|timeout/i.test(errText);
            const label = aiErr ? `HTTP ${response.status} (${aiErr})` : `HTTP ${response.status}`;

            if (isTransientGateway && attempt < 3) {
              console.warn(`[ImageBuilder 818] Attempt ${attempt}/3 transient failure: ${label}. Retrying...`);
              lastErr = new ProTalkBotError(`Функция 818 (Muse) вернула ошибку: ${label}`, aiErr || label);
              await sleepWithSignal(2000 * attempt, options.signal);
              continue;
            }
            if (aiErr) {
              throw new ProTalkBotError(`Функция 818 (Muse) вернула ошибку: ${label}`, aiErr);
            }
            throw new Error(`Ошибка функции 818 (${label}): ${errText.slice(0, 220)}`);
          }

          const rawJson = await response.json();
          resData = rawJson?.result && typeof rawJson.result === 'object' ? rawJson.result : rawJson;
          const fnErr = extractProTalkFunctionError(rawJson) || extractProTalkFunctionError(resData);
          if (fnErr) {
            const isFnTransient = /502|503|504|gateway|time-out|timeout|rate limit/i.test(fnErr);
            if (isFnTransient && attempt < 3) {
              lastErr = new ProTalkBotError(`Функция 818 (Muse) вернула ошибку: ${fnErr}`, fnErr);
              await sleepWithSignal(2000 * attempt, options.signal);
              continue;
            }
            throw new ProTalkBotError(`Функция 818 (Muse) вернула ошибку: ${fnErr}`, fnErr);
          }
          break;
        } catch (err: any) {
          if (isScenarioAbortedError(err) || options.signal?.aborted) {
            throwIfAborted(options.signal);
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
