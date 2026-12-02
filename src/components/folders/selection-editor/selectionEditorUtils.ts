import { InlineButton } from '../../../types';

export interface SelectionParticipantItem {
  id: string;
  channel_id?: string;
  channel_name: string;
  channel_username: string;
  channel_avatar_url: string;
  promo_text: string;
  subscribers_count?: number;
  promo_images?: string[];
  status?: string;
}

export function normalizeToRows(raw: any): InlineButton[][] {
  if (!raw || !Array.isArray(raw)) return [];
  if (raw.length === 0) return [];
  if (Array.isArray(raw[0])) return raw as InlineButton[][];
  return [raw as InlineButton[]];
}

export function formatSelectionChannelMarkdown(
  channel: {
    channel_name?: string;
    channel_username?: string;
    channel_avatar_url?: string;
    promo_text?: string;
  },
  includeAvatar = true
): string {
  const name = (channel.channel_name || 'Канал').trim();
  const rawUser = (channel.channel_username || '').replace(/^@/, '').trim();
  const directLink = rawUser ? `https://t.me/${rawUser}` : 'https://t.me/';
  const avatar = includeAvatar ? (channel.channel_avatar_url || '').trim() : '';
  const bio = (channel.promo_text || '').trim().slice(0, 200);

  const topLines = [
    `## [${name}](${directLink})`,
    avatar ? `![](${avatar})` : '',
    bio ? `<i>${bio}</i>` : ''
  ].filter(Boolean);

  const subscribeLine = `<tg-button-row align="center">\n  <tg-button type="url" style="primary" url="${directLink}">✅ Подписаться на канал</tg-button>\n</tg-button-row>`;

  return `${topLines.join('\n')}\n\n${subscribeLine}`;
}

export function buildUnifiedSelectionRichText(params: {
  imageUrl?: string;
  headerTitle?: string;
  headerSubtitle?: string;
  channels: SelectionParticipantItem[];
}): string {
  const parts: string[] = [];
  let remainingMediaBudget = 50;

  const cleanImg = (params.imageUrl || '').trim();
  if (cleanImg) {
    parts.push(`![](${cleanImg})`);
    remainingMediaBudget = Math.max(0, remainingMediaBudget - 1);
  }

  const cleanTitle = (params.headerTitle || '').trim();
  if (cleanTitle) {
    parts.push(`# ${cleanTitle}`);
  }

  const cleanSubtitle = (params.headerSubtitle || '').trim();
  if (cleanSubtitle) {
    parts.push(cleanSubtitle);
  }

  if (params.channels && params.channels.length > 0) {
    const channelBlocks = params.channels
      .filter((c) => c.status !== 'declined' && c.status !== 'left')
      .slice(0, 50)
      .map((c) => {
        const hasAvatar = Boolean((c.channel_avatar_url || '').trim());
        const canIncludeAvatar = hasAvatar && remainingMediaBudget > 0;
        if (canIncludeAvatar) {
          remainingMediaBudget--;
        }
        return formatSelectionChannelMarkdown(c, canIncludeAvatar);
      })
      .filter(Boolean);

    if (channelBlocks.length > 0) {
      parts.push(channelBlocks.join('\n\n'));
    }
  }

  return parts.join('\n\n');
}
