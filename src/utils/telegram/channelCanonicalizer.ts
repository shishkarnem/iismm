export const DEST_SOCIAL_FEED = '__social_feed__';
export const DEST_DRAFT_EDITOR = '__draft_editor__';
export const DEST_RSS_WIDGET = '__rss_widget__';
export const DEST_ADMIN_DM = '__admin_dm__';

export const SPECIAL_DESTINATION_IDS = new Set<string>([
  DEST_SOCIAL_FEED,
  DEST_DRAFT_EDITOR,
  DEST_RSS_WIDGET,
  DEST_ADMIN_DM,
  'bot_dm',
  '@bot_dm',
  'direct_message'
]);

export function isSpecialDestinationId(val?: string | null): boolean {
  const clean = String(val || '').trim();
  return SPECIAL_DESTINATION_IDS.has(clean);
}

export function isInternalChannelDbId(val?: string | null): boolean {
  return /^ch_[a-z0-9_-]+$/i.test(String(val || '').trim());
}

export function normalizeHandle(raw?: string | null): string {
  return String(raw || '').trim().replace(/^@/, '').toLowerCase();
}

export function isValidTelegramUsername(raw?: string | null): boolean {
  const clean = String(raw || '').trim().replace(/^@/, '');
  return !isInternalChannelDbId(clean) && /^[a-zA-Z0-9_]{4,32}$/.test(clean);
}

export function isValidNumericTelegramId(raw?: string | number | null): boolean {
  return /^-?\d{5,}$/.test(String(raw ?? '').trim());
}

export function getChannelCanonicalValue(ch: any): string {
  if (!ch) return '';
  if (isValidTelegramUsername(ch.username)) {
    return `@${String(ch.username).trim().replace(/^@/, '')}`;
  }
  if (isValidTelegramUsername(ch.channel_id)) {
    return `@${String(ch.channel_id).trim().replace(/^@/, '')}`;
  }
  if (isValidNumericTelegramId(ch.telegramId)) {
    return String(ch.telegramId).trim();
  }
  if (isValidNumericTelegramId(ch.channel_id)) {
    return String(ch.channel_id).trim();
  }
  return String(ch.id || ch.channel_id || ch.name || ch.title || '').trim();
}

export function getChannelLookupKeys(ch: any): string[] {
  if (!ch) return [];
  const raw = [
    ch.id,
    ch.channel_id,
    ch.channelId,
    ch.telegramId,
    ch.username,
    ch.name,
    ch.title
  ];
  const keys = new Set<string>();
  raw.forEach((v) => {
    const str = String(v ?? '').trim();
    if (!str) return;
    keys.add(str.toLowerCase());
    const stripped = normalizeHandle(str);
    if (stripped) keys.add(stripped);
  });
  return Array.from(keys);
}

export function doesSelectionMatchChannel(selectionValue: string, ch: any): boolean {
  const cleanSel = String(selectionValue || '').trim();
  if (!cleanSel || isSpecialDestinationId(cleanSel)) return false;
  const selLower = cleanSel.toLowerCase();
  const selNorm = normalizeHandle(cleanSel);
  const keys = getChannelLookupKeys(ch);
  return keys.includes(selLower) || (Boolean(selNorm) && keys.includes(selNorm));
}

export function formatChannelOptionLabel(ch: any): string {
  if (!ch) return 'Канал Telegram';
  const rawTitle = String(ch.title || ch.name || '').trim();
  const rawUser = isValidTelegramUsername(ch.username)
    ? `@${String(ch.username).trim().replace(/^@/, '')}`
    : isValidTelegramUsername(ch.channel_id)
    ? `@${String(ch.channel_id).trim().replace(/^@/, '')}`
    : '';

  if (rawTitle && rawUser) {
    if (rawTitle.toLowerCase().includes(rawUser.toLowerCase())) {
      return rawTitle;
    }
    return `${rawTitle} (${rawUser})`;
  }
  if (rawUser) return rawUser;
  if (rawTitle && !isInternalChannelDbId(rawTitle)) return rawTitle;
  if (isValidNumericTelegramId(ch.telegramId)) return `Telegram ID ${ch.telegramId}`;
  return String(ch.id || 'Канал Telegram');
}

export function formatChannelOptionSublabel(ch: any): string {
  if (!ch) return 'Подключённый канал Telegram';
  const tgId = isValidNumericTelegramId(ch.telegramId) ? String(ch.telegramId).trim() : '';
  const rawUser = isValidTelegramUsername(ch.username)
    ? `@${String(ch.username).trim().replace(/^@/, '')}`
    : '';
  const parts: string[] = [];
  if (rawUser) parts.push(rawUser);
  if (tgId) parts.push(`ID ${tgId}`);
  return parts.length > 0 ? parts.join(' · ') : 'Подключённый канал Telegram';
}

export function deduplicateChannels<T = any>(channels: T[]): T[] {
  const result: T[] = [];
  const seenKeys = new Set<string>();
  for (const ch of channels || []) {
    if (!ch) continue;
    const canon = getChannelCanonicalValue(ch);
    const tgId = isValidNumericTelegramId((ch as any).telegramId)
      ? String((ch as any).telegramId).trim().toLowerCase()
      : '';
    const uname = isValidTelegramUsername((ch as any).username)
      ? normalizeHandle((ch as any).username)
      : '';
    const primaryKey = tgId || uname || normalizeHandle(canon) || String((ch as any).id || '');
    if (!primaryKey || seenKeys.has(primaryKey)) continue;
    seenKeys.add(primaryKey);
    if (uname) seenKeys.add(uname);
    if (tgId) seenKeys.add(tgId);
    result.push(ch);
  }
  return result;
}

export function normalizeSelectedTelegramChannels(
  rawChannels: string[],
  knownChannels: any[]
): string[] {
  const dedupedKnown = deduplicateChannels(knownChannels || []);
  const out: string[] = [];
  const seen = new Set<string>();

  for (const raw of rawChannels || []) {
    const trimmed = String(raw || '').trim();
    if (!trimmed || isSpecialDestinationId(trimmed)) continue;

    const matched = dedupedKnown.find((ch) => doesSelectionMatchChannel(trimmed, ch));
    const canonical = matched ? getChannelCanonicalValue(matched) : trimmed;
    const key = normalizeHandle(canonical);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(canonical);
  }

  return out;
}
