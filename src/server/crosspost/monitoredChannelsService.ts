import { getPgDB, pgQuery, savePgDB } from '../db/postgres';
import { ensureParserSchema } from '../parser/parserSchema';
import { canonicalizeTelegramTarget } from './channelQueueService';

export interface ParserMonitoredChannel {
  channelKey: string;
  userId: string;
  chatId: string;
  chatUsername: string;
  chatTitle: string;
  botUsername: string;
  isAdmin: boolean;
  isActive: boolean;
  postsCount: number;
  lastPostUrl: string;
  lastSyncedAt: string;
  memberStatus: string;
  lastVerifiedAt: string;
  createdAt: string;
  updatedAt: string;
}

function rowToMonitoredChannel(row: any): ParserMonitoredChannel {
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

function normalizeChannelHandleKey(raw?: string): string {
  return String(raw || '')
    .replace(/^chan:/i, '')
    .replace(/^https?:\/\/(?:t\.me|telegram\.me)\//i, '')
    .replace(/^@+/, '')
    .split(/[/?#]/)[0]
    .trim()
    .toLowerCase();
}

function getMonitoredChannelIdentityKeys(ch: {
  channelKey?: string;
  chatId?: string;
  chatUsername?: string;
}): string[] {
  const keys = new Set<string>();
  const cid = normalizeChannelHandleKey(ch.chatId);
  if (cid && /^-?\d+$/.test(cid)) keys.add(`id:${cid}`);
  const cuser = normalizeChannelHandleKey(ch.chatUsername);
  if (cuser && !/^-?\d+$/.test(cuser)) keys.add(`u:${cuser}`);
  const ckey = normalizeChannelHandleKey(ch.channelKey);
  if (ckey) {
    keys.add(/^-?\d+$/.test(ckey) ? `id:${ckey}` : `u:${ckey}`);
  }
  return Array.from(keys);
}

function scoreMonitoredChannel(ch: ParserMonitoredChannel): number {
  let score = 0;
  if (ch.isAdmin) score += 100;
  if (ch.chatId && /^-?\d+$/.test(ch.chatId)) score += 30;
  if (ch.chatUsername && !/^-?\d+$/.test(ch.chatUsername.replace(/^@/, ''))) score += 20;
  if (ch.chatTitle && ch.chatTitle !== ch.channelKey && ch.chatTitle !== ch.chatUsername) score += 10;
  if (ch.channelKey.startsWith('chan:')) score += 5;
  return score;
}

export function deduplicateMonitoredChannels(items: ParserMonitoredChannel[]): {
  unique: ParserMonitoredChannel[];
  duplicateKeysToDelete: Array<{ channelKey: string; userId: string }>;
} {
  if (!items || items.length <= 1) {
    return { unique: items || [], duplicateKeysToDelete: [] };
  }

  // Group items that share the same userId and ANY canonical identity key (chatId or @username)
  const sorted = [...items].sort((a, b) => {
    const scoreDiff = scoreMonitoredChannel(b) - scoreMonitoredChannel(a);
    if (scoreDiff !== 0) return scoreDiff;
    return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
  });

  const groups: Array<{
    userId: string;
    keys: Set<string>;
    winner: ParserMonitoredChannel;
    losers: ParserMonitoredChannel[];
  }> = [];

  for (const item of sorted) {
    const itemKeys = getMonitoredChannelIdentityKeys(item);
    const matchingGroups = groups.filter(
      (g) => g.userId === item.userId && itemKeys.some((k) => g.keys.has(k))
    );

    if (matchingGroups.length === 0) {
      groups.push({
        userId: item.userId,
        keys: new Set(itemKeys),
        winner: { ...item },
        losers: []
      });
    } else {
      const target = matchingGroups[0];
      for (const k of itemKeys) target.keys.add(k);
      // Merge useful fields from duplicate row into winner
      if (!target.winner.chatId && item.chatId) target.winner.chatId = item.chatId;
      if (!target.winner.chatUsername && item.chatUsername) target.winner.chatUsername = item.chatUsername;
      if (
        (!target.winner.chatTitle ||
          target.winner.chatTitle === target.winner.channelKey ||
          target.winner.chatTitle === target.winner.chatUsername) &&
        item.chatTitle
      ) {
        target.winner.chatTitle = item.chatTitle;
      }
      target.winner.postsCount = Math.max(target.winner.postsCount || 0, item.postsCount || 0);
      if (!target.winner.lastPostUrl && item.lastPostUrl) target.winner.lastPostUrl = item.lastPostUrl;
      if (item.lastSyncedAt && item.lastSyncedAt > (target.winner.lastSyncedAt || '')) {
        target.winner.lastSyncedAt = item.lastSyncedAt;
      }
      if (item.isAdmin && !target.winner.isAdmin) {
        target.winner.isAdmin = true;
        target.winner.memberStatus = item.memberStatus || target.winner.memberStatus;
      }
      target.losers.push(item);

      // Collapse any bridged groups into target
      for (let i = 1; i < matchingGroups.length; i++) {
        const extra = matchingGroups[i];
        for (const k of extra.keys) target.keys.add(k);
        target.losers.push(extra.winner, ...extra.losers);
        const idx = groups.indexOf(extra);
        if (idx >= 0) groups.splice(idx, 1);
      }
    }
  }

  const duplicateKeysToDelete: Array<{ channelKey: string; userId: string }> = [];
  const unique: ParserMonitoredChannel[] = [];
  for (const g of groups) {
    unique.push(g.winner);
    for (const loser of g.losers) {
      if (loser.channelKey && loser.channelKey !== g.winner.channelKey) {
        duplicateKeysToDelete.push({ channelKey: loser.channelKey, userId: loser.userId });
      }
    }
  }
  unique.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  return { unique, duplicateKeysToDelete };
}

export async function listMonitoredChannels(userId?: string): Promise<ParserMonitoredChannel[]> {
  await ensureParserSchema();
  const uid = String(userId || '').trim();
  const res = uid
    ? await pgQuery<any>(
        `SELECT * FROM parser_monitored_channels WHERE user_id = $1 ORDER BY updated_at DESC`,
        [uid],
        { safeMode: true, retries: 1 }
      )
    : await pgQuery<any>(
        `SELECT * FROM parser_monitored_channels ORDER BY updated_at DESC`,
        [],
        { safeMode: true, retries: 1 }
      );
  const raw = (res.rows || []).map(rowToMonitoredChannel);
  const { unique, duplicateKeysToDelete } = deduplicateMonitoredChannels(raw);

  // Opportunistically clean up duplicate rows stored under alias channel_keys in DB
  if (duplicateKeysToDelete.length > 0) {
    void (async () => {
      try {
        for (const w of unique) {
          await pgQuery(
            `UPDATE parser_monitored_channels
             SET chat_id = CASE WHEN $1 <> '' THEN $1 ELSE chat_id END,
                 chat_username = CASE WHEN $2 <> '' THEN $2 ELSE chat_username END,
                 chat_title = CASE WHEN $3 <> '' THEN $3 ELSE chat_title END,
                 posts_count = GREATEST(COALESCE(posts_count, 0), $4)
             WHERE channel_key = $5 AND user_id = $6`,
            [w.chatId, w.chatUsername, w.chatTitle, w.postsCount, w.channelKey, w.userId],
            { safeMode: true, retries: 1 }
          ).catch(() => null);
        }
        for (const dup of duplicateKeysToDelete) {
          await pgQuery(
            `DELETE FROM parser_monitored_channels WHERE channel_key = $1 AND user_id = $2`,
            [dup.channelKey, dup.userId],
            { safeMode: true, retries: 1 }
          ).catch(() => null);
        }
        savePgDB();
      } catch {}
    })();
  }

  return unique;
}

export async function upsertMonitoredChannel(params: {
  userId: string;
  channelKey?: string;
  chatId?: string;
  chatUsername?: string;
  chatTitle?: string;
  botUsername?: string;
  isAdmin?: boolean;
  isActive?: boolean;
  resetChatIdOnEmpty?: boolean;
  memberStatus?: string;
}): Promise<ParserMonitoredChannel | null> {
  await ensureParserSchema();
  const rawKey =
    params.channelKey || params.chatUsername || params.chatId || '';
  const channelKey = canonicalizeTelegramTarget(String(rawKey));
  const cleanUid = String(params.userId || '').trim();
  if (!channelKey || !cleanUid) return null;

  const nowIso = new Date().toISOString();
  const chatUsername = String(params.chatUsername || '').trim();
  const chatId = String(params.chatId || '').trim();
  const chatTitle = String(params.chatTitle || chatUsername || channelKey).trim();
  const botUsername = String(params.botUsername || '@iismmAI').trim();
  const isAdminInt = params.isAdmin ? 1 : 0;
  const isActiveInt = params.isActive === false ? 0 : 1;
  const memberStatus = String(params.memberStatus || '').trim();

  // Check for existing alias rows for the same user (same chat_id or normalized @username)
  let targetKey = channelKey;
  let mergedChatId = chatId;
  let mergedUsername = chatUsername;
  let mergedTitle = chatTitle;
  const aliasKeysToRemove: string[] = [];
  try {
    const existingRes = await pgQuery<any>(
      `SELECT * FROM parser_monitored_channels WHERE user_id = $1`,
      [cleanUid],
      { safeMode: true, retries: 1 }
    );
    const probeKeys = new Set(getMonitoredChannelIdentityKeys({ channelKey, chatId, chatUsername }));
    const existingMatches = (existingRes.rows || [])
      .map(rowToMonitoredChannel)
      .filter((row) => getMonitoredChannelIdentityKeys(row).some((k) => probeKeys.has(k)));
    if (existingMatches.length > 0) {
      existingMatches.sort((a, b) => scoreMonitoredChannel(b) - scoreMonitoredChannel(a));
      const primary = existingMatches[0];
      targetKey = primary.channelKey || channelKey;
      if (!mergedChatId && primary.chatId && !params.resetChatIdOnEmpty) mergedChatId = primary.chatId;
      if (!mergedUsername && primary.chatUsername) mergedUsername = primary.chatUsername;
      if ((!mergedTitle || mergedTitle === channelKey || mergedTitle === chatUsername) && primary.chatTitle) {
        mergedTitle = primary.chatTitle;
      }
      for (const m of existingMatches) {
        if (m.channelKey && m.channelKey !== targetKey) aliasKeysToRemove.push(m.channelKey);
      }
      if (channelKey !== targetKey) aliasKeysToRemove.push(channelKey);
    }
  } catch {}

  await pgQuery(
    `INSERT INTO parser_monitored_channels (
       channel_key, user_id, chat_id, chat_username, chat_title,
       bot_username, is_admin, is_active, member_status, last_verified_at, created_at, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
     ON CONFLICT (channel_key) DO UPDATE SET
       user_id = EXCLUDED.user_id,
       chat_id = CASE WHEN $13 THEN EXCLUDED.chat_id WHEN EXCLUDED.chat_id <> '' THEN EXCLUDED.chat_id ELSE parser_monitored_channels.chat_id END,
       chat_username = CASE WHEN EXCLUDED.chat_username <> '' THEN EXCLUDED.chat_username ELSE parser_monitored_channels.chat_username END,
       chat_title = CASE WHEN EXCLUDED.chat_title <> '' THEN EXCLUDED.chat_title ELSE parser_monitored_channels.chat_title END,
       bot_username = EXCLUDED.bot_username,
       is_admin = EXCLUDED.is_admin,
       member_status = EXCLUDED.member_status,
       last_verified_at = EXCLUDED.last_verified_at,
       updated_at = EXCLUDED.updated_at`,
    [
      targetKey,
      cleanUid,
      mergedChatId,
      mergedUsername,
      mergedTitle,
      botUsername,
      isAdminInt,
      isActiveInt,
      memberStatus,
      nowIso,
      nowIso,
      nowIso,
      Boolean(params.resetChatIdOnEmpty)
    ],
    { safeMode: false, retries: 2 }
  );

  for (const oldKey of Array.from(new Set(aliasKeysToRemove))) {
    await pgQuery(
      `DELETE FROM parser_monitored_channels WHERE channel_key = $1 AND user_id = $2`,
      [oldKey, cleanUid],
      { safeMode: true, retries: 1 }
    ).catch(() => null);
  }

  savePgDB();
  return {
    channelKey: targetKey,
    userId: cleanUid,
    chatId: mergedChatId,
    chatUsername: mergedUsername,
    chatTitle: mergedTitle,
    botUsername,
    isAdmin: Boolean(params.isAdmin),
    isActive: params.isActive !== false,
    postsCount: 0,
    lastPostUrl: '',
    lastSyncedAt: '',
    memberStatus,
    lastVerifiedAt: nowIso,
    createdAt: nowIso,
    updatedAt: nowIso
  };
}

export async function toggleMonitoredChannelActive(
  channelKey: string,
  userId: string,
  isActive: boolean
): Promise<boolean> {
  await ensureParserSchema();
  const cleanKey = canonicalizeTelegramTarget(String(channelKey || ''));
  const cleanUid = String(userId || '').trim();
  if (!cleanKey || !cleanUid) return false;
  const nowIso = new Date().toISOString();
  await pgQuery(
    `UPDATE parser_monitored_channels SET is_active = $1, updated_at = $2 WHERE channel_key = $3 AND user_id = $4`,
    [isActive ? 1 : 0, nowIso, cleanKey, cleanUid],
    { safeMode: false, retries: 1 }
  );
  savePgDB();
  return true;
}

export async function recordMonitoredChannelPostStat(
  channelKey: string,
  postUrl: string
): Promise<void> {
  await ensureParserSchema();
  const cleanKey = canonicalizeTelegramTarget(String(channelKey || ''));
  if (!cleanKey) return;
  const nowIso = new Date().toISOString();
  await pgQuery(
    `UPDATE parser_monitored_channels
     SET posts_count = COALESCE(posts_count, 0) + 1,
         last_post_url = CASE WHEN $1 <> '' THEN $1 ELSE last_post_url END,
         last_synced_at = $2,
         updated_at = $2
     WHERE channel_key = $3`,
    [String(postUrl || ''), nowIso, cleanKey],
    { safeMode: true, retries: 1 }
  ).catch(() => null);
}

export async function removeMonitoredChannel(channelKey: string, userId?: string): Promise<boolean> {
  await ensureParserSchema();
  const rawInput = String(channelKey || '').trim();
  const cleanKey = canonicalizeTelegramTarget(rawInput);
  if (!cleanKey && !rawInput) return false;
  const uid = String(userId || '').trim();
  const normHandle = normalizeChannelHandleKey(rawInput);

  if (uid) {
    // Also delete any duplicate alias rows for the same chat_id / @username
    const existingRes = await pgQuery<any>(
      `SELECT * FROM parser_monitored_channels WHERE user_id = $1`,
      [uid],
      { safeMode: true, retries: 1 }
    ).catch(() => ({ rows: [] as any[] }));
    const targetKeys = new Set<string>([cleanKey, rawInput].filter(Boolean));
    const probeKeys = new Set<string>();
    if (normHandle) {
      probeKeys.add(/^-?\d+$/.test(normHandle) ? `id:${normHandle}` : `u:${normHandle}`);
    }
    const rows = (existingRes.rows || []).map(rowToMonitoredChannel);
    const seed = rows.find((r) => targetKeys.has(r.channelKey));
    if (seed) {
      for (const k of getMonitoredChannelIdentityKeys(seed)) probeKeys.add(k);
    }
    for (const r of rows) {
      if (getMonitoredChannelIdentityKeys(r).some((k) => probeKeys.has(k))) {
        targetKeys.add(r.channelKey);
      }
    }
    for (const key of targetKeys) {
      await pgQuery(
        `DELETE FROM parser_monitored_channels WHERE channel_key = $1 AND user_id = $2`,
        [key, uid],
        { safeMode: false, retries: 1 }
      );
    }
  } else {
    await pgQuery(
      `DELETE FROM parser_monitored_channels WHERE channel_key = $1`,
      [cleanKey || rawInput],
      { safeMode: false, retries: 1 }
    );
  }
  savePgDB();
  return true;
}

export async function syncMonitoredChannelFromDbChannel(channel: {
  id?: string;
  userId?: string;
  name?: string;
  username?: string;
  telegramId?: string;
}): Promise<void> {
  await ensureParserSchema();
  const uid = String(channel?.userId || '').trim();
  const candidates = [channel?.username, channel?.telegramId, channel?.id]
    .map((v) => canonicalizeTelegramTarget(String(v || '')))
    .filter(Boolean);
  if (!uid || candidates.length === 0) return;

  const nowIso = new Date().toISOString();
  const cleanTitle = String(channel?.name || channel?.username || candidates[0]).trim();
  const cleanUsername = String(channel?.username || '').trim();

  for (const key of candidates) {
    await pgQuery(
      `UPDATE parser_monitored_channels
       SET chat_title = $1,
           chat_username = CASE WHEN $2 <> '' THEN $2 ELSE chat_username END,
           updated_at = $3
       WHERE channel_key = $4 AND user_id = $5`,
      [cleanTitle, cleanUsername, nowIso, key, uid],
      { safeMode: true, retries: 1 }
    ).catch(() => null);
    await pgQuery(
      `UPDATE channel_queue_settings
       SET channel_label = $1, updated_at = $2
       WHERE channel_key = $3 AND user_id = $4`,
      [cleanTitle, nowIso, key, uid],
      { safeMode: true, retries: 1 }
    ).catch(() => null);
  }

  try {
    await getPgDB();
    savePgDB();
  } catch {}
}
