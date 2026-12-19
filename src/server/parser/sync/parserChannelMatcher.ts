import { pgQuery, savePgDB } from '../../db/postgres';
import { canonicalizeTelegramTarget } from '../../crosspost/channelQueueService';
import { ensureParserSchema } from '../parserSchema';
import { writeSystemLog } from '../parserBotConfig';
import {
  ParserMonitoredChannel,
  upsertMonitoredChannel
} from '../../crosspost/monitoredChannelsService';

export interface ParsedChannelHandle {
  username: string;
  chatId: string;
  lookupTarget: string;
  normalizedKey: string;
}

export function parseChannelHandleInput(rawInput: string): ParsedChannelHandle {
  let raw = String(rawInput || '').trim();
  if (!raw) {
    throw new Error('Укажите @username канала или его числовой Telegram ID');
  }

  raw = raw
    .replace(/^https?:\/\/(?:t\.me|telegram\.me)\//i, '')
    .replace(/^(?:t\.me|telegram\.me)\//i, '')
    .split(/[?#]/)[0]
    .trim();

  if (raw.includes('/')) raw = raw.split('/')[0].trim();

  if (/^-?\d{5,25}$/.test(raw)) {
    return {
      username: '',
      chatId: raw,
      lookupTarget: raw,
      normalizedKey: canonicalizeTelegramTarget(raw)
    };
  }

  const cleanUsername = raw.replace(/^@+/, '').trim();
  if (!cleanUsername || !/^[a-zA-Z][a-zA-Z0-9_]{2,63}$/.test(cleanUsername)) {
    throw new Error('Некорректный формат канала. Укажите @username или ID -100...');
  }

  return {
    username: `@${cleanUsername}`,
    chatId: '',
    lookupTarget: `@${cleanUsername}`,
    normalizedKey: cleanUsername.toLowerCase()
  };
}

function mapMonitoredRow(row: any): ParserMonitoredChannel {
  return {
    channelKey: String(row.channel_key || ''),
    userId: String(row.user_id || ''),
    chatId: String(row.chat_id || ''),
    chatUsername: String(row.chat_username || ''),
    chatTitle: String(row.chat_title || row.chat_username || row.channel_key || ''),
    botUsername: String(row.bot_username || '@iismmAI'),
    isAdmin: Number(row.is_admin ?? 0) !== 0,
    isActive: row.is_active === undefined || row.is_active === null ? true : Number(row.is_active) !== 0,
    postsCount: Number(row.posts_count || 0),
    lastPostUrl: String(row.last_post_url || ''),
    lastSyncedAt: String(row.last_synced_at || ''),
    memberStatus: String(row.member_status || ''),
    lastVerifiedAt: String(row.last_verified_at || ''),
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || '')
  };
}

export interface ChannelMatchOutcome {
  hasConfiguredList: boolean;
  matched: boolean;
  active: boolean;
  reason?: 'channel_paused' | 'channel_filter_mismatch';
  channel?: ParserMonitoredChannel;
}

/**
 * 2-step lookup in parser_monitored_channels:
 * 1) LOWER(chat_username) / channel_key (handles manual @username change in DB)
 * 2) Immutable chat_id (handles @username / title rename in Telegram and auto-syncs DB row)
 */
export async function matchMonitoredChannelForIncomingPost(params: {
  chatId?: string;
  chatUsername?: string;
  chatTitle?: string;
}): Promise<ChannelMatchOutcome> {
  await ensureParserSchema();
  const cleanChatId = String(params.chatId || '').trim();
  const cleanUsername = params.chatUsername
    ? `@${String(params.chatUsername).replace(/^@/, '')}`
    : '';
  const cleanTitle = String(params.chatTitle || '').trim();
  const lowerUsername = cleanUsername.toLowerCase();
  const normKey = canonicalizeTelegramTarget(cleanUsername || cleanChatId);

  let foundRow: any = null;

  // Step 1: exact username / normalized key match
  if (lowerUsername || normKey) {
    try {
      const res1 = await pgQuery<any>(
        `SELECT * FROM parser_monitored_channels
         WHERE LOWER(chat_username) = $1 OR LOWER(channel_key) = $2
         LIMIT 1`,
        [lowerUsername, normKey],
        { safeMode: true, retries: 1 }
      );
      foundRow = res1.rows?.[0] || null;
    } catch {}
  }

  // Step 2: immutable numeric chat_id match -> auto-update renamed @username / title
  if (!foundRow && cleanChatId) {
    try {
      const normIdKey = canonicalizeTelegramTarget(cleanChatId);
      const res2 = await pgQuery<any>(
        `SELECT * FROM parser_monitored_channels
         WHERE chat_id = $1 OR channel_key = $2
         LIMIT 1`,
        [cleanChatId, normIdKey],
        { safeMode: true, retries: 1 }
      );
      foundRow = res2.rows?.[0] || null;

      if (foundRow) {
        const oldUser = String(foundRow.chat_username || '');
        const oldTitle = String(foundRow.chat_title || '');
        if (
          (cleanUsername && cleanUsername.toLowerCase() !== oldUser.toLowerCase()) ||
          (cleanTitle && cleanTitle !== oldTitle)
        ) {
          const nowIso = new Date().toISOString();
          await pgQuery(
            `UPDATE parser_monitored_channels
             SET chat_username = CASE WHEN $1 <> '' THEN $1 ELSE chat_username END,
                 chat_title = CASE WHEN $2 <> '' THEN $2 ELSE chat_title END,
                 updated_at = $3
             WHERE channel_key = $4`,
            [cleanUsername, cleanTitle, nowIso, String(foundRow.channel_key)],
            { safeMode: true, retries: 1 }
          ).catch(() => null);
          savePgDB();
          await writeSystemLog(
            'INFO',
            `Канал ID ${cleanChatId} переименован в Telegram (${oldUser || oldTitle} -> ${cleanUsername || cleanTitle}), запись обновлена`
          );
          if (cleanUsername) foundRow.chat_username = cleanUsername;
          if (cleanTitle) foundRow.chat_title = cleanTitle;
        }
      }
    } catch {}
  }

  if (foundRow) {
    const channel = mapMonitoredRow(foundRow);
    if (!channel.isActive) {
      await writeSystemLog('INFO', `Канал ${cleanUsername || cleanChatId} на паузе — пост пропущен`);
      return {
        hasConfiguredList: true,
        matched: true,
        active: false,
        reason: 'channel_paused',
        channel
      };
    }
    return {
      hasConfiguredList: true,
      matched: true,
      active: true,
      channel
    };
  }

  let hasConfiguredList = false;
  try {
    const countRes = await pgQuery<{ cnt: number | string }>(
      `SELECT COUNT(*) AS cnt FROM parser_monitored_channels`,
      [],
      { safeMode: true, retries: 1 }
    );
    hasConfiguredList = Number(countRes.rows?.[0]?.cnt || 0) > 0;
  } catch {}

  return {
    hasConfiguredList,
    matched: false,
    active: false,
    reason: hasConfiguredList ? 'channel_filter_mismatch' : undefined
  };
}

/**
 * Updates a monitored channel when edited by the user in the UI:
 * if username changed and live getChat lookup did not return a chatId,
 * explicitly clears stale chat_id so the updated entry cannot keep matching the old channel.
 */
export async function updateMonitoredChannelWithRenameReset(params: {
  userId: string;
  previousKey?: string;
  rawInput: string;
  resolvedChatId?: string;
  resolvedUsername?: string;
  resolvedTitle?: string;
  botUsername?: string;
  isAdmin?: boolean;
  memberStatus?: string;
}): Promise<ParserMonitoredChannel | null> {
  const parsed = parseChannelHandleInput(params.rawInput);
  const newKey = parsed.normalizedKey;
  const oldKey = params.previousKey ? canonicalizeTelegramTarget(params.previousKey) : '';

  if (oldKey && oldKey !== newKey) {
    await pgQuery(
      `DELETE FROM parser_monitored_channels WHERE channel_key = $1 AND user_id = $2`,
      [oldKey, params.userId],
      { safeMode: true, retries: 1 }
    ).catch(() => null);
  }

  const chatId = String(params.resolvedChatId || parsed.chatId || '').trim();
  const chatUsername = String(params.resolvedUsername || parsed.username || '').trim();

  return upsertMonitoredChannel({
    userId: params.userId,
    channelKey: newKey,
    chatId,
    chatUsername,
    chatTitle: params.resolvedTitle || chatUsername || chatId || newKey,
    botUsername: params.botUsername,
    isAdmin: params.isAdmin,
    memberStatus: params.memberStatus,
    resetChatIdOnEmpty: !chatId
  });
}
