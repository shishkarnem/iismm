import { normalizeProTalkMediaUrl } from '../../constants/proTalkStorage';

export type AttachmentKind =
  | 'none'
  | 'photo'
  | 'album'
  | 'video'
  | 'video_note'
  | 'audio'
  | 'voice'
  | 'document';

export function resolveExternalAttachmentList(
  attachmentType: AttachmentKind | undefined,
  attachmentUrl?: string,
  attachmentUrls?: string[]
): { effectiveType: AttachmentKind; urls: string[] } {
  const rawList = [
    ...(Array.isArray(attachmentUrls) ? attachmentUrls : []),
    attachmentUrl || ''
  ]
    .map((u) => {
      const s = String(u || '').trim();
      return s ? normalizeProTalkMediaUrl(s) || s : '';
    })
    .filter(Boolean);
  const urls = Array.from(new Set(rawList));
  const type = attachmentType || 'none';
  if (type === 'none' || urls.length === 0) {
    return { effectiveType: type, urls: [] };
  }
  if (type === 'album' && urls.length === 1) {
    return { effectiveType: 'photo', urls };
  }
  return { effectiveType: type, urls };
}

/**
 * Mirrors server `buildRichAttachmentMarkdownBlock` logic:
 * Determines whether external attachment (`attachmentType`, `attachmentUrl`, `attachmentUrls`)
 * is rendered/sent at the top of a Rich post OR suppressed because `postText` already contains inline Rich visual/media.
 */
export function resolveRichExternalAttachmentDisplay(params: {
  postText: string;
  attachmentType?: AttachmentKind;
  attachmentUrl?: string;
  attachmentUrls?: string[];
}): {
  shouldRender: boolean;
  effectiveType: AttachmentKind;
  urls: string[];
  suppressedByInlineVisual: boolean;
} {
  const md = params.postText || '';
  const { effectiveType, urls } = resolveExternalAttachmentList(
    params.attachmentType,
    params.attachmentUrl,
    params.attachmentUrls
  );
  if (effectiveType === 'none' || urls.length === 0) {
    return {
      shouldRender: false,
      effectiveType,
      urls: [],
      suppressedByInlineVisual: false
    };
  }
  const first = urls[0];

  if (effectiveType === 'video_note') {
    return { shouldRender: true, effectiveType, urls, suppressedByInlineVisual: false };
  }
  if (effectiveType === 'video') {
    const dup = md.includes(first) || /tg:\/\/video\?id=/i.test(md);
    return { shouldRender: !dup, effectiveType, urls, suppressedByInlineVisual: dup };
  }
  if (effectiveType === 'document') {
    const dup = md.includes(first) || /tg:\/\/document\?id=/i.test(md);
    return { shouldRender: !dup, effectiveType, urls, suppressedByInlineVisual: dup };
  }
  if (effectiveType === 'voice') {
    const dup = md.includes(first) || /tg:\/\/audio\?id=att_voice/i.test(md);
    return { shouldRender: !dup, effectiveType, urls, suppressedByInlineVisual: dup };
  }
  if (effectiveType === 'audio') {
    const dup = md.includes(first) || /tg:\/\/audio\?id=att_audio/i.test(md);
    return { shouldRender: !dup, effectiveType, urls, suppressedByInlineVisual: dup };
  }
  if (effectiveType === 'album') {
    const hasGroup = /<(?:tg-slideshow|tg-collage)>[\s\S]*?<\/(?:tg-slideshow|tg-collage)>/i.test(md);
    const missing = urls.filter((u) => !md.includes(u));
    const dup = hasGroup || missing.length === 0;
    return { shouldRender: !dup, effectiveType, urls, suppressedByInlineVisual: dup };
  }

  const alreadyHasRichVisual =
    /<(?:tg-slideshow|tg-collage)>[\s\S]*?<\/(?:tg-slideshow|tg-collage)>|!\[[^\]]*\]\(https?:\/\/[^\s)]+\)/i.test(
      md
    );
  const dup = alreadyHasRichVisual || md.includes(first);
  return { shouldRender: !dup, effectiveType: 'photo', urls, suppressedByInlineVisual: dup };
}

/**
 * Builds native Rich markdown markup from the current external attachment
 * so user can move an attached cover/album/video/audio/doc directly into the article body.
 */
export function buildRichMarkupFromAttachment(params: {
  attachmentType: AttachmentKind;
  attachmentUrl?: string;
  attachmentUrls?: string[];
  title?: string;
}): string {
  const { effectiveType, urls } = resolveExternalAttachmentList(
    params.attachmentType,
    params.attachmentUrl,
    params.attachmentUrls
  );
  if (urls.length === 0 || effectiveType === 'none') return '';
  const cleanTitle = String(params.title || '').replace(/[\r\n"[\]]+/g, ' ').trim();

  if (effectiveType === 'album' && urls.length >= 2) {
    const lines = urls.slice(0, 10).map((u, idx) => `![Кадр ${idx + 1}](${u})`);
    return `\n<tg-slideshow>\n${lines.join('\n')}\n</tg-slideshow>\n`;
  }
  const first = urls[0];
  if (effectiveType === 'video') {
    return `\n<video src="${first}"${cleanTitle ? ` title="${cleanTitle}"` : ''}></video>\n`;
  }
  if (effectiveType === 'voice') {
    return `\n<audio src="${first}" data-voice="true"${cleanTitle ? ` title="${cleanTitle}"` : ''}></audio>\n`;
  }
  if (effectiveType === 'audio') {
    return `\n<audio src="${first}"${cleanTitle ? ` title="${cleanTitle}"` : ''}></audio>\n`;
  }
  if (effectiveType === 'document') {
    return `\n<tg-document src="${first}" caption="${cleanTitle || 'Файл'}"></tg-document>\n`;
  }
  return `\n![${cleanTitle || 'Иллюстрация'}](${first})\n`;
}

export function normalizeChannelMatchKey(raw?: string | null): string {
  const s = String(raw || '').trim();
  return !s ? '' : /^-?\d+$/.test(s) ? s : `@${s.replace(/^@+/, '').toLowerCase()}`;
}

export function buildEditorChannelOptions(
  currentUserId: string | number | undefined | null,
  externalChannels: any[] | undefined
): { id: string; title?: string; username?: string; telegramId?: string; isTeamChannel?: boolean }[] {
  const map = new Map<
    string,
    { id: string; title?: string; username?: string; telegramId?: string; isTeamChannel?: boolean }
  >();
  const currentNormUid = String(currentUserId || '').trim();
  if (Array.isArray(externalChannels)) {
    for (const ch of externalChannels) {
      const id = ch.username || (ch.telegramId ? String(ch.telegramId) : ch.id);
      if (!id) continue;
      const cleanLower = String(id).replace(/^@+/, '').toLowerCase();
      if ((cleanLower === 'sav_ai' || cleanLower === 'iirkibot') && !ch.id) continue;
      const isTeamChannel = Boolean(
        currentNormUid &&
          ch.userId &&
          String(ch.userId) !== currentNormUid &&
          !(currentNormUid === '16926299042' && String(ch.userId) === '169262990')
      );
      map.set(id, {
        id,
        title: ch.name || id,
        username: ch.username,
        telegramId: ch.telegramId ? String(ch.telegramId) : undefined,
        isTeamChannel
      });
    }
  }
  return Array.from(map.values());
}

export function createAllowedChannelFilter(
  channels: { id: string; username?: string; telegramId?: string }[]
): (candidates: string[]) => string[] {
  const lookup = new Map<string, string>();
  for (const ch of channels) {
    const k1 = normalizeChannelMatchKey(ch.id);
    const k2 = normalizeChannelMatchKey(ch.username);
    const k3 = normalizeChannelMatchKey(ch.telegramId);
    if (k1) lookup.set(k1, ch.id);
    if (k2) lookup.set(k2, ch.id);
    if (k3) lookup.set(k3, ch.id);
  }
  return (candidates: string[]): string[] => {
    const res: string[] = [];
    for (const raw of candidates) {
      const key = normalizeChannelMatchKey(raw);
      const canonical = key ? lookup.get(key) : undefined;
      if (canonical && !res.includes(canonical)) res.push(canonical);
    }
    return res;
  };
}
