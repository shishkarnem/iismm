import { fetchTelegramBotApi, normalizeTelegramGatewayUrl } from '../../../telegram/apiEndpointFallback';
import {
  analyzeBatchTelemetryAndRecommend,
  type AdaptiveTelemetryRecommendation
} from '../mailingAdaptiveLoad';
import {
  ExternalBotRecord,
  ExternalTgBotStats,
  ExternalTgSubscriptionStatus,
  getExternalTgBotStats,
  listExternalTgUsers,
  updateExternalTgUserCheckResult
} from './coldTgBotsRepo';

export async function verifyExternalBotToken(params: {
  botToken: string;
  apiBaseUrl?: string;
  proxyType?: string;
}): Promise<{
  ok: boolean;
  botId?: string;
  botUsername?: string;
  firstName?: string;
  error?: string;
}> {
  const token = String(params.botToken || '').trim();
  if (!token || !token.includes(':')) {
    return { ok: false, error: 'Некорректный формат токена Telegram-бота (ожидается формат 123456:ABC...)' };
  }

  try {
    const data = await fetchTelegramBotApi({
      primaryBase: normalizeTelegramGatewayUrl(params.apiBaseUrl),
      proxyType: params.proxyType || 'dialog_ai',
      token,
      endpoint: 'getMe',
      timeoutMs: 10000
    });

    if (data?.ok && data?.result) {
      return {
        ok: true,
        botId: String(data.result.id || ''),
        botUsername: String(data.result.username || ''),
        firstName: String(data.result.first_name || '')
      };
    }

    return {
      ok: false,
      error: data?.description || 'Telegram Bot API отклонил токен (getMe)'
    };
  } catch (err: any) {
    return {
      ok: false,
      error: err?.message || 'Ошибка соединения с Telegram Bot API'
    };
  }
}

export interface ExternalBotCheckBatchLog {
  id: string;
  telegramId: number;
  displayName: string;
  status: ExternalTgSubscriptionStatus;
  note: string;
}

export async function runExternalBotCheckBatch(params: {
  bot: ExternalBotRecord;
  batchSize: number;
  delayMs: number;
  onlyUnchecked?: boolean;
  onlyErrors?: boolean;
  excludeTelegramIds?: number[];
  shouldAbort?: () => boolean;
}): Promise<{
  processedInBatch: number;
  attemptedTelegramIds: number[];
  hasMore: boolean;
  percent: number;
  batchDurationMs: number;
  stats: ExternalTgBotStats;
  batchLogs: ExternalBotCheckBatchLog[];
  adaptiveRecommendation: AdaptiveTelemetryRecommendation;
}> {
  const allUsers = await listExternalTgUsers(params.bot.id, undefined, 0);
  const excludedSet = new Set(
    Array.isArray(params.excludeTelegramIds)
      ? params.excludeTelegramIds.map((id) => Number(id)).filter((id) => Number.isFinite(id))
      : []
  );
  const candidates = params.onlyErrors
    ? allUsers.filter((u) => u.subscriptionStatus === 'Ошибка' && !excludedSet.has(u.telegramId))
    : params.onlyUnchecked !== false
    ? allUsers.filter((u) => u.subscriptionStatus === 'unchecked')
    : allUsers.filter((u) => !excludedSet.has(u.telegramId));

  const batchSize = Math.min(100, Math.max(1, Number(params.batchSize) || 5));
  const delayMs = Math.min(90000, Math.max(150, Number(params.delayMs) || 350));
  const slice = candidates.slice(0, batchSize);

  if (slice.length === 0) {
    const stats = await getExternalTgBotStats(params.bot.id);
    return {
      processedInBatch: 0,
      attemptedTelegramIds: [],
      hasMore: false,
      percent: 100,
      batchDurationMs: 0,
      stats,
      batchLogs: [],
      adaptiveRecommendation: {
        loadLevel: 'normal',
        avgMsPerRecipient: 0,
        recommendedBatchSize: batchSize,
        recommendedDelayMs: delayMs,
        shouldAdjust: false,
        reason: params.onlyErrors
          ? 'Все ошибки проверки обработаны.'
          : 'Все загруженные Telegram ID проверены.'
      }
    };
  }

  const startedAt = Date.now();
  const batchLogs: ExternalBotCheckBatchLog[] = [];
  let transientErrors = 0;
  let rateLimitCount = 0;
  let maxRetryAfterSec = 0;

  for (let idx = 0; idx < slice.length; idx++) {
    const user = slice[idx];
    let nextStatus: ExternalTgSubscriptionStatus = 'Ошибка';
    let lastError = '';
    let firstName = user.firstName;
    let lastName = user.lastName;
    let username = user.username;

    try {
      const actData = await fetchTelegramBotApi({
        primaryBase: params.bot.apiBaseUrl,
        proxyType: params.bot.proxyType,
        token: params.bot.botToken,
        endpoint: `sendChatAction?chat_id=${user.telegramId}&action=typing`,
        timeoutMs: 7000
      });

      if (actData?.ok) {
        nextStatus = 'Активный';
      } else {
        const desc = String(actData?.description || '');
        const lower = desc.toLowerCase();
        lastError = desc;

        const retryMatch = lower.match(/retry[_\s-]*after[:\s]*(\d+)/i);
        if (retryMatch) {
          rateLimitCount++;
          transientErrors++;
          maxRetryAfterSec = Math.max(maxRetryAfterSec, parseInt(retryMatch[1], 10));
          nextStatus = 'Ошибка';
        } else if (lower.includes('429') || lower.includes('too many requests')) {
          rateLimitCount++;
          transientErrors++;
          nextStatus = 'Ошибка';
        } else if (lower.includes('bot was blocked') || lower.includes('user blocked')) {
          nextStatus = 'Блок';
        } else if (lower.includes('user is deactivated') || lower.includes('input_user_deactivated')) {
          nextStatus = 'Удален';
        } else if (
          lower.includes('chat not found') ||
          lower.includes("can't initiate") ||
          lower.includes('user not found') ||
          lower.includes('peer_id_invalid')
        ) {
          nextStatus = 'Не подписан';
        } else {
          transientErrors++;
          nextStatus = 'Ошибка';
        }
      }
    } catch (err: any) {
      transientErrors++;
      lastError = String(err?.message || 'Сетевая ошибка');
      nextStatus = 'Ошибка';
    }

    if (nextStatus === 'Активный') {
      try {
        const chatData = await fetchTelegramBotApi({
          primaryBase: params.bot.apiBaseUrl,
          proxyType: params.bot.proxyType,
          token: params.bot.botToken,
          endpoint: `getChat?chat_id=${user.telegramId}`,
          timeoutMs: 6000
        });
        if (chatData?.ok && chatData.result) {
          if (chatData.result.first_name) firstName = String(chatData.result.first_name).trim();
          if (chatData.result.last_name !== undefined) lastName = String(chatData.result.last_name || '').trim();
          if (chatData.result.username) {
            username = `@${String(chatData.result.username).replace(/^@/, '').trim()}`;
          }
        }
      } catch {}
    }

    await updateExternalTgUserCheckResult({
      botId: params.bot.id,
      telegramId: user.telegramId,
      subscriptionStatus: nextStatus,
      firstName,
      lastName,
      username,
      lastError
    });

    const display = [firstName, lastName].filter(Boolean).join(' ').trim() || username || `TG ID ${user.telegramId}`;
    batchLogs.push({
      id: user.id,
      telegramId: user.telegramId,
      displayName: display,
      status: nextStatus,
      note:
        nextStatus === 'Активный'
          ? 'Подписан и активен'
          : nextStatus === 'Не подписан'
          ? 'Не запускал бота'
          : nextStatus === 'Блок'
          ? 'Заблокировал бота'
          : nextStatus === 'Удален'
          ? 'Аккаунт удалён'
          : lastError || 'Ошибка проверки'
    });

    if (params.shouldAbort?.()) {
      break;
    }

    if (idx < slice.length - 1 && delayMs > 0) {
      let remaining = delayMs;
      while (remaining > 0) {
        if (params.shouldAbort?.()) break;
        const step = Math.min(250, remaining);
        await new Promise((r) => setTimeout(r, step));
        remaining -= step;
      }
      if (params.shouldAbort?.()) break;
    }
  }

  const batchDurationMs = Date.now() - startedAt;
  const stats = await getExternalTgBotStats(params.bot.id);
  const attemptedTelegramIds = slice.map((u) => u.telegramId);
  const remainingUnchecked = stats.unchecked;
  const remainingCandidatesCount = Math.max(0, candidates.length - slice.length);
  const hasMore = params.onlyErrors
    ? remainingCandidatesCount > 0
    : params.onlyUnchecked !== false
    ? remainingUnchecked > 0
    : remainingCandidatesCount > 0;
  const checkedSoFar = params.onlyErrors
    ? Math.max(0, excludedSet.size + slice.length)
    : Math.max(0, stats.total - stats.unchecked);
  const percentBase = params.onlyErrors
    ? Math.max(1, excludedSet.size + candidates.length)
    : Math.max(1, stats.total);
  const percent = hasMore ? Math.min(99, Math.round((checkedSoFar / percentBase) * 100)) : 100;

  const adaptiveRecommendation = analyzeBatchTelemetryAndRecommend({
    channel: 'telegram_rich',
    currentBatchSize: batchSize,
    currentDelayMs: delayMs,
    processedInBatch: slice.length,
    batchDurationMs,
    transientErrors,
    rateLimitCount,
    retryAfterSec: maxRetryAfterSec || undefined,
    weightScore: 'light'
  });

  return {
    processedInBatch: slice.length,
    attemptedTelegramIds,
    hasMore,
    percent,
    batchDurationMs,
    stats,
    batchLogs,
    adaptiveRecommendation
  };
}
