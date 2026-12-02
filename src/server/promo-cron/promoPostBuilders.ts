import { DB, getDefaultChannelIdentifier } from '../db';
import { normalizeProTalkMediaUrl } from '../../constants/proTalkStorage';
import {
  isValidTelegramFolderLink,
  substituteFolderLinkInButtons,
  substituteFolderLinkInText
} from '../../shared/promoLifecycle';

export function parseJsonStringArray(raw: any): string[] {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw.map((u) => String(u || '').trim()).filter(Boolean);
  try {
    const parsed = JSON.parse(String(raw));
    return Array.isArray(parsed) ? parsed.map((u) => String(u || '').trim()).filter(Boolean) : [];
  } catch {
    return [];
  }
}

export function parseInlineButtons(raw: any): any[] | undefined {
  if (!raw) return undefined;
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return Array.isArray(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

export function resolvePromoChannelTarget(row: {
  channel_id?: string;
  channel_name?: string;
  channel_username?: string;
}): string {
  let targetChan = '';
  const allChannels = DB.getChannels() || [];
  const found = allChannels.find(
    (c: any) =>
      c.id === row.channel_id ||
      c.channelId === row.channel_id ||
      (row.channel_name && (c.name === row.channel_name || c.title === row.channel_name)) ||
      (row.channel_username &&
        c.username &&
        c.username.replace(/^@/, '').toLowerCase() === row.channel_username.replace(/^@/, '').toLowerCase())
  );

  if (found) {
    if (found.telegramId && /^-?\d+$/.test(String(found.telegramId))) {
      targetChan = String(found.telegramId);
    } else if (found.username && /^[a-zA-Z0-9_]{4,32}$/.test(found.username.replace(/^@/, '').trim())) {
      targetChan = `@${found.username.replace(/^@/, '').trim()}`;
    }
  }

  if (!targetChan && row.channel_id && /^-?\d+$/.test(String(row.channel_id))) {
    targetChan = String(row.channel_id);
  }
  if (!targetChan && row.channel_username) {
    const cleanU = row.channel_username.replace(/^@/, '').trim();
    if (/^[a-zA-Z0-9_]{4,32}$/.test(cleanU)) targetChan = `@${cleanU}`;
  }
  if (!targetChan) {
    const defaultChan = DB.getSettings()?.channelId;
    targetChan =
      defaultChan && (/^-?\d+$/.test(defaultChan) || /^[a-zA-Z0-9_]{4,32}$/.test(defaultChan.replace(/^@/, '')))
        ? defaultChan
        : getDefaultChannelIdentifier();
  }
  return targetChan;
}

export function buildUnifiedSelectionText(sel: any, channels: any[]): string {
  const parts: string[] = [];
  let remainingMediaBudget = 50;

  const imageUrl = normalizeProTalkMediaUrl((sel.image_url || '').trim());
  if (imageUrl) {
    parts.push(`![](${imageUrl})`);
    remainingMediaBudget = Math.max(0, remainingMediaBudget - 1);
  }

  const mainHeader = (sel.header_title || sel.title || 'Подборка экспертных каналов').trim();
  if (mainHeader) parts.push(`# ${mainHeader}`);

  const subtitle = (sel.header_subtitle || '').trim();
  if (subtitle) parts.push(`_${subtitle}_`);

  const activeChannels = channels
    .filter((c: any) => c.status === 'active' || c.moderation_status === 'approved' || !c.status)
    .slice(0, 50);

  if (activeChannels.length > 0) {
    const channelBlocks = activeChannels.map((ch: any) => {
      const chName = (ch.channel_name || 'Канал').trim();
      const rawUser = (ch.channel_username || '').replace(/^@/, '').trim();
      const directLink = rawUser ? `https://t.me/${rawUser}` : 'https://t.me/IIrkiBot';
      const rawAvatar = ch.channel_avatar_url ? normalizeProTalkMediaUrl(String(ch.channel_avatar_url).trim()) : '';
      let avatar = '';
      if (rawAvatar && remainingMediaBudget > 0) {
        avatar = rawAvatar;
        remainingMediaBudget--;
      }
      const bio = (ch.promo_text || '').trim().slice(0, 200);
      const topLines = [`## [${chName}](${directLink})`, avatar ? `![](${avatar})` : '', bio ? `<i>${bio}</i>` : ''].filter(
        Boolean
      );
      const subscribeLine = `<tg-button-row align="center">\n  <tg-button type="url" style="primary" url="${directLink}">✅ Подписаться на канал</tg-button>\n</tg-button-row>`;
      return `${topLines.join('\n')}\n\n\n${subscribeLine}`;
    });
    parts.push(channelBlocks.join('\n\n'));
  }

  const rules = (sel.rules || '').trim();
  if (rules) {
    parts.push(rules.length > 140 ? `<blockquote expandable>${rules}</blockquote>` : `<blockquote>${rules}</blockquote>`);
  }

  return parts.join('\n\n');
}

export function buildUnifiedFolderText(folder: any): string {
  const isV2 = folder.message_format === 'v2';
  const parts: string[] = [];
  const img = folder.image_url ? normalizeProTalkMediaUrl(String(folder.image_url).trim()) : '';
  if (!isV2 && img) parts.push(`![](${img})`);
  if (folder.title && String(folder.title).trim()) {
    parts.push(isV2 ? `*${String(folder.title).trim()}*` : `# ${String(folder.title).trim()}`);
  }
  const folderLink = isValidTelegramFolderLink(folder.telegram_folder_link) ? String(folder.telegram_folder_link).trim() : '';
  const rawBody = String(folder.post_text || folder.description || '').trim();
  const body = folderLink ? substituteFolderLinkInText(rawBody, folderLink) : rawBody;
  if (body) parts.push(body);
  if (folderLink && !body.includes(folderLink)) {
    parts.push(
      isV2
        ? `[📁 Добавить папку в Telegram](${folderLink})`
        : `\n\n<tg-button-row align="center">\n  <tg-button type="url" style="primary" url="${folderLink}">📁 Добавить папку в Telegram</tg-button>\n</tg-button-row>`
    );
  }
  return parts.join('\n\n');
}

export function prepareFolderDispatchPayload(
  folder: any,
  isRepeat: boolean,
  fallbackMainText: string
): { text: string; buttons: any[] | undefined } {
  const folderLink = isValidTelegramFolderLink(folder.telegram_folder_link) ? String(folder.telegram_folder_link).trim() : '';
  const rawText = isRepeat ? String(folder.repeat_post_text || fallbackMainText || '').trim() : fallbackMainText;
  const text = folderLink ? substituteFolderLinkInText(rawText, folderLink) : rawText;

  const rawButtons = parseInlineButtons(isRepeat ? folder.repeat_inline_buttons : folder.inline_buttons);
  const buttons =
    rawButtons && folderLink ? substituteFolderLinkInButtons(rawButtons, folderLink) : rawButtons;

  return { text, buttons };
}
