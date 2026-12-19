import { canonicalizeTelegramTarget } from './channelQueueService';
import { extractSourceChannelsFromConfig } from '../../utils/telegram/sourceChannelsHelper';
import {
  callParserBotTelegramApi,
  getParserBotConfig,
  refreshParserBotInfoFromTelegram
} from '../parser/parserBotConfig';

export interface ParserChannelCheckResult {
  ok: boolean;
  isAdmin: boolean;
  memberStatus: string;
  channelInput: string;
  channelKey: string;
  chatId?: string;
  chatTitle?: string;
  chatUsername?: string;
  botUsername: string;
  reason?: string;
}

interface CachedVerificationEntry {
  expiresAt: number;
  result: ParserChannelCheckResult;
}

const verificationCache = new Map<string, CachedVerificationEntry>();
const ADMIN_OK_TTL_MS = 90_000;
const ADMIN_FAIL_TTL_MS = 15_000;

export function normalizeParserChannelTarget(rawChannel: string): {
  valid: boolean;
  chatTarget: string;
  channelKey: string;
  reason?: string;
} {
  const raw = String(rawChannel || '').trim();
  const lower = raw.toLowerCase();
  if (!raw || raw === '*' || lower === 'any' || lower === 'all' || lower === 'любой канал') {
    return {
      valid: false,
      chatTarget: '',
      channelKey: '',
      reason:
        'Укажите конкретный канал-источник (@username или ID -100...). Подстановка "*" или пустое значение отключены.'
    };
  }

  if (/^https?:\/\/t\.me\/\+/i.test(raw) || /^https?:\/\/t\.me\/joinchat\//i.test(raw)) {
    return {
      valid: false,
      chatTarget: '',
      channelKey: '',
      reason:
        'Приватная ссылка-приглашение не подходит для Bot API. Укажите @username или числовой ID канала (например, -100...).'
    };
  }

  let chatTarget = raw;
  if (/^https?:\/\/(t\.me|telegram\.me)\//i.test(raw)) {
    const slug = raw
      .replace(/^https?:\/\/(t\.me|telegram\.me)\//i, '')
      .split(/[/?#]/)[0]
      .replace(/^@+/, '')
      .trim();
    if (slug) {
      chatTarget = `@${slug}`;
    }
  } else if (!chatTarget.startsWith('@') && !/^-?\d+$/.test(chatTarget)) {
    chatTarget = `@${chatTarget.replace(/^@+/, '')}`;
  }

  const channelKey = canonicalizeTelegramTarget(chatTarget);
  if (!channelKey || channelKey === '*') {
    return {
      valid: false,
      chatTarget: '',
      channelKey: '',
      reason: 'Укажите корректный @username или ID канала-источника.'
    };
  }

  if (channelKey === 'iismmai') {
    return {
      valid: false,
      chatTarget: '',
      channelKey: '',
      reason: 'Нельзя указывать самого бота @iismmAI в качестве канала-источника.'
    };
  }

  return {
    valid: true,
    chatTarget,
    channelKey
  };
}

export function getConfiguredSourceChannels(config?: Record<string, any> | null): string[] {
  return extractSourceChannelsFromConfig(config);
}

export function doesChannelMatchParserConfig(
  cfgChannel: string,
  eventChatId?: string,
  eventChatUsername?: string
): boolean {
  const normCfg = normalizeParserChannelTarget(cfgChannel);
  if (!normCfg.valid) return false;

  const usernameKey = eventChatUsername ? canonicalizeTelegramTarget(eventChatUsername) : '';
  const idKey = eventChatId ? canonicalizeTelegramTarget(eventChatId) : '';
  const rawId = String(eventChatId || '').trim();

  if (usernameKey && normCfg.channelKey === usernameKey) return true;
  if (idKey && normCfg.channelKey === idKey) return true;
  if (rawId && normCfg.chatTarget === rawId) return true;
  return false;
}

export function doesConfigMatchParserChat(
  config: Record<string, any> | null | undefined,
  eventChatId?: string,
  eventChatUsername?: string
): boolean {
  const list = getConfiguredSourceChannels(config);
  return list.some((ch) => doesChannelMatchParserConfig(ch, eventChatId, eventChatUsername));
}

export function clearParserChannelCache(rawChannel?: string): void {
  if (!rawChannel) {
    verificationCache.clear();
    return;
  }
  const norm = normalizeParserChannelTarget(rawChannel);
  if (norm.channelKey) {
    verificationCache.delete(norm.channelKey);
  }
}

/**
 * Verifies via Telegram Bot API getChatMember that @iismmAI is genuinely added
 * as an administrator (or creator) of the specified source channel.
 */
export async function verifyParserBotInChannel(
  rawChannel: string,
  opts?: { forceRefresh?: boolean }
): Promise<ParserChannelCheckResult> {
  const norm = normalizeParserChannelTarget(rawChannel);
  let cfg = await getParserBotConfig(false);
  const botUsername = cfg.botUsername || '@iismmAI';

  if (!norm.valid) {
    return {
      ok: false,
      isAdmin: false,
      memberStatus: 'invalid_target',
      channelInput: String(rawChannel || '').trim(),
      channelKey: '',
      botUsername,
      reason: norm.reason
    };
  }

  const now = Date.now();
  const cached = verificationCache.get(norm.channelKey);
  if (!opts?.forceRefresh && cached && cached.expiresAt > now) {
    return cached.result;
  }

  if (!cfg.botToken) {
    return {
      ok: false,
      isAdmin: false,
      memberStatus: 'bot_not_configured',
      channelInput: norm.chatTarget,
      channelKey: norm.channelKey,
      botUsername,
      reason: 'Токен бота-парсера не настроен в базе данных.'
    };
  }

  if (!cfg.botId) {
    cfg = await refreshParserBotInfoFromTelegram().catch(() => cfg);
  }

  const numericBotId = Number(cfg.botId || (cfg.botToken.includes(':') ? cfg.botToken.split(':')[0] : 0));
  if (!numericBotId) {
    return {
      ok: false,
      isAdmin: false,
      memberStatus: 'bot_not_configured',
      channelInput: norm.chatTarget,
      channelKey: norm.channelKey,
      botUsername,
      reason: 'Не удалось определить ID бота-парсера @iismmAI.'
    };
  }

  const [chatRes, memberRes] = await Promise.all([
    callParserBotTelegramApi({
      endpoint: 'getChat',
      body: { chat_id: norm.chatTarget },
      timeoutMs: 8000
    }).catch((e) => ({ ok: false, description: e?.message })),
    callParserBotTelegramApi({
      endpoint: 'getChatMember',
      body: { chat_id: norm.chatTarget, user_id: numericBotId },
      timeoutMs: 8000
    }).catch((e) => ({ ok: false, description: e?.message }))
  ]);

  const memberStatus = String(memberRes?.result?.status || (memberRes?.ok ? 'member' : 'not_member'));
  const isAdmin =
    Boolean(memberRes?.ok) &&
    (memberStatus === 'administrator' || memberStatus === 'creator');

  const resolvedTitle = String(chatRes?.result?.title || norm.chatTarget);
  const resolvedUsername = chatRes?.result?.username
    ? `@${String(chatRes.result.username).replace(/^@/, '')}`
    : norm.chatTarget.startsWith('@')
    ? norm.chatTarget
    : undefined;
  const resolvedChatId = chatRes?.result?.id ? String(chatRes.result.id) : undefined;

  const reason = isAdmin
    ? undefined
    : `Бот-парсер ${botUsername} не добавлен администратором в канал «${resolvedTitle}»${
        memberRes?.description ? ` (${memberRes.description})` : ` (статус: ${memberStatus})`
      }. Добавьте ${botUsername} администратором в канал-источник и повторите проверку.`;

  const result: ParserChannelCheckResult = {
    ok: isAdmin,
    isAdmin,
    memberStatus,
    channelInput: norm.chatTarget,
    channelKey: norm.channelKey,
    chatId: resolvedChatId,
    chatTitle: resolvedTitle,
    chatUsername: resolvedUsername,
    botUsername,
    reason
  };

  verificationCache.set(norm.channelKey, {
    expiresAt: now + (isAdmin ? ADMIN_OK_TTL_MS : ADMIN_FAIL_TTL_MS),
    result
  });

  return result;
}

/**
 * Validates all active `trigger_telegram_webhook` nodes in a scenario:
 * requires an explicit sourceParserChannel (no wildcard '*') and optionally
 * verifies @iismmAI admin membership via Telegram API.
 */
export async function validateScenarioParserTriggers(
  nodes: any[],
  opts?: { checkLiveTelegram?: boolean; forceRefresh?: boolean }
): Promise<{
  ok: boolean;
  error?: string;
  unverifiedChannels: string[];
}> {
  const webhookNodes = (Array.isArray(nodes) ? nodes : []).filter(
    (n) => n && n.enabled !== false && n.type === 'trigger_telegram_webhook'
  );
  if (webhookNodes.length === 0) {
    return { ok: true, unverifiedChannels: [] };
  }

  const unverifiedChannels: string[] = [];
  for (const wn of webhookNodes) {
    const channelsList = getConfiguredSourceChannels(wn?.config);
    if (channelsList.length === 0) {
      return {
        ok: false,
        error:
          'Укажите хотя бы один конкретный канал-источник (@username или ID -100...) для триггера парсера. Маска «*» запрещена.',
        unverifiedChannels: ['не указан']
      };
    }

    for (const rawChan of channelsList) {
      const norm = normalizeParserChannelTarget(rawChan);
      if (!norm.valid) {
        return {
          ok: false,
          error: norm.reason || 'Укажите конкретный канал-источник для триггера парсера.',
          unverifiedChannels: [rawChan]
        };
      }

      if (opts?.checkLiveTelegram !== false) {
        const check = await verifyParserBotInChannel(norm.chatTarget, {
          forceRefresh: opts?.forceRefresh
        });
        if (!check.isAdmin) {
          unverifiedChannels.push(norm.chatTarget);
          return {
            ok: false,
            error: check.reason,
            unverifiedChannels
          };
        }
      }
    }
  }

  return { ok: true, unverifiedChannels: [] };
}
