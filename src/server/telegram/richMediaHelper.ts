import { normalizeProTalkMediaUrl } from '../../constants/proTalkStorage';
import { isVideoMediaUrl } from '../../utils/urlUtils';
import type { InlineButton } from '../../types';
import { convertWebpToPngIfNeeded } from './v2ApiHelpers';

export const MAX_RICH_MEDIA_ATTACHMENTS = 50;

export type TelegramAttachmentKind =
  | 'none'
  | 'photo'
  | 'document'
  | 'video'
  | 'audio'
  | 'album'
  | 'video_note'
  | 'voice';

export interface InputRichMessageMediaItem {
  id: string;
  media: {
    type: 'photo' | 'video' | 'audio' | 'voice_note' | 'document' | 'animation';
    media: string;
    caption?: string;
    title?: string;
    performer?: string;
  };
}

export function resolveRichPublicBaseUrl(): string {
  const envUrl = String(
    process.env.APP_URL || process.env.PUBLIC_APP_URL || process.env.BASE_URL || ''
  )
    .trim()
    .replace(/\/+$/, '');
  if (envUrl && /^https?:\/\//i.test(envUrl)) {
    return envUrl;
  }
  return 'http://127.0.0.1:3000';
}

export async function postRichMessageWithRateLimit(
  url: string,
  channelKey: string,
  buildInit: () => RequestInit,
  timeoutMs: number
): Promise<any> {
  const { telegramSendSemaphore, telegramRateGuard, extractTelegramRetryAfterSec } = await import(
    '../scheduler/concurrencyPools'
  );
  return telegramSendSemaphore.run(async () => {
    await telegramRateGuard.waitTurn(channelKey);
    const res = await fetch(url, { ...buildInit(), signal: AbortSignal.timeout(timeoutMs) });
    let data = await res.json().catch(() => null as any);
    const retrySec =
      res.status === 429 || data?.error_code === 429 ? extractTelegramRetryAfterSec(data) : null;
    if (retrySec) {
      telegramRateGuard.recordRetryAfter(channelKey, retrySec);
      if (retrySec <= 15) {
        await new Promise((r) => setTimeout(r, retrySec * 1000 + 300));
        const retryRes = await fetch(url, { ...buildInit(), signal: AbortSignal.timeout(timeoutMs) });
        data = await retryRes.json().catch(() => null as any);
      }
    }
    return data;
  });
}

/**
 * Normalizes any ProTalk or legacy URL for Dialog AI / Telegram /sendRichMessage.
 * Preserves canonical `https://file.pro-talk.ru/tgf/...` and rewrites broken `filestore.pro-talk.ru`.
 */
export function toCanonicalRichMediaUrl(rawUrl?: string | null): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  let normalized = normalizeProTalkMediaUrl(trimmed);
  if (normalized.startsWith('/')) {
    normalized = `${resolveRichPublicBaseUrl()}${normalized}`;
  } else if (/^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?\//i.test(normalized)) {
    const base = resolveRichPublicBaseUrl();
    normalized = normalized.replace(/^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?/i, base);
  }
  return normalized;
}

/**
 * Telegram Bot API Rich Message supports photo, video, audio, voice_note, document, and animation natively.
 * Only circular video notes (`video_note`) still require a native V2 companion `sendVideoNote` message.
 */
export function isRichCompanionNativeAttachment(attachmentType?: string): boolean {
  return attachmentType === 'video_note';
}

/**
 * Detects whether a Rich payload uses Telegram Bot API 10.3 / 10.4 formatting constructs
 * (<tg-button>, <tg-button-row>, <tg-document>, <blockquote expandable>, compact tables, or explicit media[]).
 */
export function containsBotApi103Features(markdown: string, mediaArray?: InputRichMessageMediaItem[]): boolean {
  if (Array.isArray(mediaArray) && mediaArray.length > 0) return true;
  if (!markdown) return false;
  return /<tg-button(?:-row)?\b|<tg-document\b|<blockquote\s+expandable\b|<table\b[^>]*\bcompact\b/i.test(
    markdown
  );
}

/**
 * Escapes double quotes cleanly for Markdown media titles / HTML attributes.
 */
function escapeAttr(val: string): string {
  return String(val || '').replace(/"/g, '&quot;').trim();
}

export function convertFencedTgBlocksToRich(rawMarkdown: string): string {
  let md = rawMarkdown || '';
  md = md.replace(/```tg-gallery\r?\n([\s\S]*?)\r?\n```/gi, (full, body) => {
    try {
      const arr = JSON.parse(String(body || '').trim());
      if (!Array.isArray(arr) || arr.length === 0) return full;
      const visuals: string[] = [];
      const extras: string[] = [];
      for (const el of arr) {
        const u = toCanonicalRichMediaUrl(el?.url);
        if (!u) continue;
        const cap = escapeAttr(el?.caption || el?.fileName || '');
        const t = String(el?.type || '').toLowerCase();
        if (t === 'document') {
          extras.push(`<tg-document src="${u}"${cap ? ` caption="${cap}"` : ''}></tg-document>`);
        } else if (t === 'audio' || t === 'voice') {
          extras.push(`<audio src="${u}"${t === 'voice' ? ' data-voice="true"' : ''}${cap ? ` title="${cap}"` : ''}></audio>`);
        } else if (t === 'video' || t === 'animation') {
          visuals.push(`<video src="${u}"${cap ? ` title="${cap}"` : ''}></video>`);
        } else {
          visuals.push(cap ? `![${cap}](${u})` : `![](${u})`);
        }
      }
      const chunks: string[] = [];
      if (visuals.length >= 2) {
        chunks.push(`<tg-slideshow>\n${visuals.join('\n')}\n</tg-slideshow>`);
      } else if (visuals.length === 1) {
        chunks.push(visuals[0]);
      }
      if (extras.length > 0) chunks.push(extras.join('\n\n'));
      return chunks.join('\n\n') || full;
    } catch {
      return full;
    }
  });
  md = md.replace(/```tg-video\r?\n([\s\S]*?)\r?\n```/gi, (full, body) => {
    try {
      const obj = JSON.parse(String(body || '').trim());
      const u = toCanonicalRichMediaUrl(obj?.url);
      if (!u) return full;
      const cap = escapeAttr(obj?.caption || '');
      return `<video src="${u}"${cap ? ` title="${cap}"` : ''}></video>`;
    } catch {
      return full;
    }
  });
  md = md.replace(/```tg-collapse\r?\n([\s\S]*?)\r?\n```/gi, (full, body) => {
    try {
      const obj = JSON.parse(String(body || '').trim());
      const inner = String(obj?.text || '').trim();
      if (!inner) return '';
      const heading = obj?.title ? `**${String(obj.title).trim()}**\n` : '';
      return `<blockquote expandable>${heading}${inner}</blockquote>`;
    } catch {
      return full;
    }
  });
  md = md.replace(/```tg-buttons\r?\n([\s\S]*?)\r?\n```/gi, (full, body) => {
    try {
      const rows = JSON.parse(String(body || '').trim());
      if (!Array.isArray(rows) || rows.length === 0) return full;
      const normRows = Array.isArray(rows[0]) ? rows : [rows];
      return normRows
        .map((row: any[]) => {
          const btns = (Array.isArray(row) ? row : [])
            .filter((b: any) => b?.text && b?.url)
            .map((b: any) => `<tg-button type="url" url="${escapeAttr(b.url)}">${String(b.text)}</tg-button>`)
            .join('\n  ');
          return btns ? `<tg-button-row>\n  ${btns}\n</tg-button-row>` : '';
        })
        .filter(Boolean)
        .join('\n\n');
    } catch {
      return full;
    }
  });
  return md;
}

/**
 * Converts <tg-document ...>, <video src="...">, and <audio src="..."> tags inside Rich Markdown
 * into Telegram Bot API `InputRichMessageMedia` items + `tg://<type>?id=...` references
 * (or standard `![](url)` Markdown links) so /sendRichMessage handles them natively without RICH_MESSAGE_*_NO_MEDIA_FOUND.
 */
export function compileRichInlineMediaAndBlocks(rawMarkdown: string): {
  markdown: string;
  media: InputRichMessageMediaItem[];
} {
  let md = rawMarkdown || '';
  const media: InputRichMessageMediaItem[] = [];
  let seq = 1;

  const pushMedia = (
    type: InputRichMessageMediaItem['media']['type'],
    rawUrl: string,
    caption?: string,
    extra?: { title?: string; performer?: string }
  ): string => {
    const cleanUrl = toCanonicalRichMediaUrl(rawUrl);
    if (!cleanUrl) return '';
    const existing = media.find((m) => m.media.media === cleanUrl && m.media.type === type);
    if (existing) {
      return existing.id;
    }
    const id = `m${seq++}_${type}`;
    const item: InputRichMessageMediaItem = {
      id,
      media: {
        type,
        media: cleanUrl
      }
    };
    if (caption && caption.trim()) {
      item.media.caption = caption.trim();
    }
    if (extra?.title?.trim()) {
      item.media.title = extra.title.trim();
    }
    if (extra?.performer?.trim()) {
      item.media.performer = extra.performer.trim();
    }
    media.push(item);
    return id;
  };

  const formatStandaloneMediaMd = (scheme: 'document' | 'video' | 'audio' | 'photo', id: string, caption?: string) => {
    const cleanCap = String(caption || '').replace(/[\r\n]+/g, ' ').replace(/"/g, "'").trim();
    return cleanCap
      ? `\n\n![](tg://${scheme}?id=${id} "${cleanCap}")\n\n`
      : `\n\n![](tg://${scheme}?id=${id})\n\n`;
  };

  // 0. Normalize <video src="..."> inside <tg-collage> / <tg-slideshow> before general standalone block pass
  md = md.replace(/<(tg-(?:collage|slideshow))([^>]*)>([\s\S]*?)<\/\1>/gi, (_, tag, attrs, inner) => {
    let nextInner = String(inner || '');
    nextInner = nextInner.replace(/<video\b([^>]*?)>([\s\S]*?)<\/video>/gi, (__, vAttrs, vInner) => {
      const srcM = String(vAttrs || '').match(/\bsrc=["']([^"']+)["']/i);
      if (!srcM?.[1]) return '';
      const capM = String(vAttrs || '').match(/\b(?:title|caption|alt)=["']([^"']*)["']/i);
      const cap = (capM?.[1] || vInner || '').replace(/<[^>]+>/g, '').trim();
      const id = pushMedia('video', srcM[1], cap);
      if (!id) return '';
      const cleanCap = cap.replace(/[\r\n]+/g, ' ').replace(/"/g, "'").trim();
      return cleanCap ? `![${cleanCap}](tg://video?id=${id} "${cleanCap}")` : `![](tg://video?id=${id})`;
    });
    const cleanLines = nextInner.split('\n').map((l: string) => l.trim()).filter(Boolean);
    return `<${tag}${attrs}>\n${cleanLines.join('\n')}\n</${tag}>`;
  });

  // 1. <figure><tg-document src="..."></tg-document><figcaption>...</figcaption></figure>
  md = md.replace(
    /<figure>\s*<tg-document\b[^>]*\bsrc=["']([^"']+)["'][^>]*>(?:<\/tg-document>)?\s*(?:<figcaption>([\s\S]*?)<\/figcaption>)?\s*<\/figure>/gi,
    (_, src, caption) => {
      const cap = String(caption || '').replace(/<[^>]+>/g, '').trim();
      const id = pushMedia('document', src, cap);
      if (!id) return '';
      return formatStandaloneMediaMd('document', id, cap);
    }
  );

  // 2. Standalone <tg-document src="..." caption="..."></tg-document> or self-closing <tg-document ... />
  md = md.replace(
    /<tg-document\b([^>]*?)(?:\/>|><\/tg-document>|>([\s\S]*?)<\/tg-document>)/gi,
    (_, attrs, inner) => {
      const srcMatch = String(attrs || '').match(/\bsrc=["']([^"']+)["']/i);
      if (!srcMatch?.[1]) return '';
      const capMatch = String(attrs || '').match(/\bcaption=["']([^"']*)["']/i);
      const cap = (capMatch?.[1] || inner || '').replace(/<[^>]+>/g, '').trim();
      const id = pushMedia('document', srcMatch[1], cap);
      if (!id) return '';
      return formatStandaloneMediaMd('document', id, cap);
    }
  );

  // 3. Legacy <video src="...">...</video> -> standalone block ![](tg://video?id=...)
  md = md.replace(
    /<video\b([^>]*?)>([\s\S]*?)<\/video>/gi,
    (_, attrs, inner) => {
      const srcMatch = String(attrs || '').match(/\bsrc=["']([^"']+)["']/i);
      if (!srcMatch?.[1]) return '';
      const capMatch = String(attrs || '').match(/\b(?:title|caption|alt)=["']([^"']*)["']/i);
      const cap = (capMatch?.[1] || inner || '').replace(/<[^>]+>/g, '').trim();
      const id = pushMedia('video', srcMatch[1], cap);
      if (!id) return '';
      return formatStandaloneMediaMd('video', id, cap);
    }
  );

  // 4. <audio src="...">...</audio> -> standalone block ![](tg://audio?id=...)
  // Note: Telegram Bot API uses tg://audio?id=... for BOTH audio and voice_note InputRichMessageMedia types!
  md = md.replace(
    /<audio\b([^>]*?)>([\s\S]*?)<\/audio>/gi,
    (_, attrs, inner) => {
      const srcMatch = String(attrs || '').match(/\bsrc=["']([^"']+)["']/i);
      if (!srcMatch?.[1]) return '';
      const capMatch = String(attrs || '').match(/\b(?:title|caption)=["']([^"']*)["']/i);
      const perfMatch = String(attrs || '').match(/\bperformer=["']([^"']*)["']/i);
      const isVoice = /\bdata-voice=["']?true/i.test(attrs) || /\.ogg(\?|$)/i.test(srcMatch[1]);
      const cap = (capMatch?.[1] || inner || '').replace(/<[^>]+>/g, '').trim();
      const id = pushMedia(isVoice ? 'voice_note' : 'audio', srcMatch[1], cap, {
        title: capMatch?.[1],
        performer: perfMatch?.[1]
      });
      if (!id) return '';
      return formatStandaloneMediaMd('audio', id, cap);
    }
  );

  // 5. Compile Markdown ![](videoUrl) (both inside <tg-collage>/<tg-slideshow> and standalone) to InputRichMessageMedia video
  md = md.replace(/!\[([^\]]*)\]\((https?:\/\/[^\s)"]+)(?:\s+"([^"]*)")?\)/gi, (full, alt, url, titleCap) => {
    if (!isVideoMediaUrl(url)) return full;
    const cap = String(titleCap || alt || '').trim();
    const id = pushMedia('video', url, cap);
    if (!id) return full;
    const cleanCap = cap.replace(/[\r\n]+/g, ' ').replace(/"/g, "'").trim();
    return cleanCap ? `![${alt}](tg://video?id=${id} "${cleanCap}")` : `![${alt}](tg://video?id=${id})`;
  });

  // Safely ensure any line outside collage/slideshow starting with standalone ![](...) media block has blank lines before/after
  const mdLines = md.split('\n');
  const spacedLines: string[] = [];
  let inGroup = false;
  for (let i = 0; i < mdLines.length; i++) {
    const line = mdLines[i];
    const trimmed = line.trim();
    if (/^<tg-(?:collage|slideshow)\b/i.test(trimmed)) inGroup = true;
    const isMediaLine =
      !inGroup &&
      /^!\[[^\]]*\]\((?:tg:\/\/(?:photo|video|document|audio)\?id=|https?:\/\/).+\)$/.test(trimmed);
    if (isMediaLine && spacedLines.length > 0 && spacedLines[spacedLines.length - 1].trim() !== '') {
      spacedLines.push('');
    }
    spacedLines.push(line);
    if (isMediaLine && i + 1 < mdLines.length && mdLines[i + 1].trim() !== '') {
      spacedLines.push('');
    }
    if (/<\/tg-(?:collage|slideshow)>/i.test(trimmed)) inGroup = false;
  }
  md = spacedLines.join('\n');

  return { markdown: md, media };
}

export function countRichMediaAttachments(
  markdown: string,
  mediaItems?: InputRichMessageMediaItem[]
): number {
  const md = markdown || '';
  let count = 0;
  const referencedIds = new Set<string>();

  const mdImgRe = /!\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
  let m: RegExpExecArray | null;
  while ((m = mdImgRe.exec(md)) !== null) {
    const rawTarget = (m[1] || '').trim();
    const lower = rawTarget.toLowerCase();
    if (!lower || lower.startsWith('tg://emoji') || lower.startsWith('tg://time')) continue;
    const idM = rawTarget.match(/^tg:\/\/(?:photo|video|document|audio|voice)\?id=([^&\s]+)/i);
    if (idM?.[1]) referencedIds.add(idM[1]);
    count++;
  }

  const tagRe = /<(?:tg-document|video|audio)\b[^>]*\bsrc=["'][^"']+["'][^>]*>/gi;
  while (tagRe.exec(md) !== null) {
    count++;
  }

  if (Array.isArray(mediaItems)) {
    for (const item of mediaItems) {
      if (item?.id && !referencedIds.has(item.id)) {
        count++;
      }
    }
  }
  return count;
}

export function enforceRichMediaLimit(
  markdown: string,
  mediaItems: InputRichMessageMediaItem[],
  maxAttachments: number = MAX_RICH_MEDIA_ATTACHMENTS
): {
  markdown: string;
  media: InputRichMessageMediaItem[];
  trimmedCount: number;
  totalBefore: number;
} {
  const totalBefore = countRichMediaAttachments(markdown, mediaItems);
  if (totalBefore <= maxAttachments) {
    return { markdown, media: mediaItems, trimmedCount: 0, totalBefore };
  }

  let used = 0;
  const keptIds = new Set<string>();

  let nextMd = (markdown || '').replace(
    /!\[([^\]]*)\]\(([^)\s]+)(\s+"[^"]*")?\)/g,
    (full, _alt, target) => {
      const lower = String(target || '').trim().toLowerCase();
      if (!lower || lower.startsWith('tg://emoji') || lower.startsWith('tg://time')) {
        return full;
      }
      if (used < maxAttachments) {
        used++;
        const idM = String(target).match(/^tg:\/\/(?:photo|video|document|audio|voice)\?id=([^&\s]+)/i);
        if (idM?.[1]) keptIds.add(idM[1]);
        return full;
      }
      return '';
    }
  );

  nextMd = nextMd.replace(
    /<(?:figure>\s*<tg-document\b[^>]*>[\s\S]*?<\/figure>|<tg-document\b[^>]*>(?:<\/tg-document>)?|<video\b[^>]*>[\s\S]*?<\/video>|<audio\b[^>]*>[\s\S]*?<\/audio>)/gi,
    (full) => {
      if (used < maxAttachments) {
        used++;
        return full;
      }
      return '';
    }
  );

  // Clean up empty collage/slideshow tags if all items inside were dropped
  nextMd = nextMd
    .replace(/<(tg-(?:collage|slideshow))\b[^>]*>\s*<\/\1>/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  const nextMedia = (mediaItems || []).filter((item) => {
    if (keptIds.has(item.id)) return true;
    const isReferencedInOriginal = new RegExp(`tg://[a-z_]+\\?id=${item.id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i').test(markdown || '');
    if (isReferencedInOriginal) return false;
    if (used < maxAttachments) {
      used++;
      return true;
    }
    return false;
  });

  return {
    markdown: nextMd,
    media: nextMedia,
    trimmedCount: Math.max(0, totalBefore - maxAttachments),
    totalBefore
  };
}

export interface RichSourceMediaHint {
  type?: string;
  url?: string;
  posterUrl?: string;
  caption?: string;
  fileName?: string;
  mimeType?: string;
}

function resolveRichItemKind(
  url: string,
  idx: number,
  attachmentType: TelegramAttachmentKind,
  hints?: RichSourceMediaHint[]
): 'photo' | 'video' | 'document' | 'audio' | 'voice_note' {
  const norm = toCanonicalRichMediaUrl(url);
  const matched =
    (Array.isArray(hints)
      ? hints.find((h) => toCanonicalRichMediaUrl(h?.url) === norm) || hints[idx]
      : undefined);
  const rawHint = String(matched?.type || '').toLowerCase().trim();
  if (rawHint === 'video' || rawHint === 'animation') return 'video';
  if (rawHint === 'voice' || rawHint === 'voice_note') return 'voice_note';
  if (rawHint === 'audio') return 'audio';
  if (rawHint === 'document') return 'document';
  if (rawHint === 'photo') return 'photo';

  if (isVideoMediaUrl(url)) return 'video';
  const cleanPath = url.split('?')[0].toLowerCase();
  if (/\.(?:pdf|docx?|xlsx?|pptx?|zip|rar|7z|csv|txt|json|xml|md)$/i.test(cleanPath)) return 'document';
  if (/\.(?:ogg|opus)$/i.test(cleanPath)) return attachmentType === 'voice' ? 'voice_note' : 'audio';
  if (/\.(?:mp3|wav|m4a|flac|aac)$/i.test(cleanPath)) return 'audio';

  if (attachmentType === 'video') return 'video';
  if (attachmentType === 'document') return 'document';
  if (attachmentType === 'voice') return 'voice_note';
  if (attachmentType === 'audio') return 'audio';
  return 'photo';
}

/**
 * Infers Rich-compatible visual embedding for photo, album, mixed photo+video+document+audio, video, audio, voice, or document attachments.
 * Uses Bot API 10.3 `InputRichMessageMedia` + standalone `![](tg://<type>?id=...)` blocks
 * for video/audio/voice/document, and `![](url)` / `<tg-slideshow>` for photo & mixed visual albums.
 */
export function buildRichAttachmentMarkdownBlock(params: {
  attachmentType?: TelegramAttachmentKind;
  attachmentUrl?: string;
  attachmentUrls?: string[];
  existingMarkdown: string;
  audioTitle?: string;
  audioPerformer?: string;
  sourceMediaHints?: RichSourceMediaHint[];
  existingMediaItems?: InputRichMessageMediaItem[];
}): { markdownBlock: string; mediaItems: InputRichMessageMediaItem[] } {
  const {
    attachmentType = 'none',
    attachmentUrl = '',
    attachmentUrls = [],
    existingMarkdown,
    audioTitle,
    audioPerformer,
    sourceMediaHints,
    existingMediaItems = []
  } = params;
  const md = existingMarkdown || '';

  if (attachmentType === 'none' || isRichCompanionNativeAttachment(attachmentType)) {
    return { markdownBlock: '', mediaItems: [] };
  }

  const normalizedList = Array.from(
    new Set(
      [...(Array.isArray(attachmentUrls) ? attachmentUrls : []), attachmentUrl]
        .map((u) => toCanonicalRichMediaUrl(u))
        .filter(Boolean)
    )
  );

  if (normalizedList.length === 0) {
    return { markdownBlock: '', mediaItems: [] };
  }

  const existingCompiledUrls = new Set(
    existingMediaItems.map((m) => toCanonicalRichMediaUrl(m?.media?.media)).filter(Boolean)
  );
  const missingList = normalizedList.filter((u) => !md.includes(u) && !existingCompiledUrls.has(u));
  if (missingList.length === 0) {
    return { markdownBlock: '', mediaItems: [] };
  }

  const mediaItems: InputRichMessageMediaItem[] = [];
  const visualEntries: Array<{ url: string; kind: 'photo' | 'video'; caption?: string }> = [];
  const docBlocks: string[] = [];
  const audioBlocks: string[] = [];

  missingList.slice(0, MAX_RICH_MEDIA_ATTACHMENTS).forEach((u, idx) => {
    const origIdx = normalizedList.indexOf(u);
    const kind = resolveRichItemKind(u, origIdx >= 0 ? origIdx : idx, attachmentType, sourceMediaHints);
    const hint = Array.isArray(sourceMediaHints)
      ? sourceMediaHints.find((h) => toCanonicalRichMediaUrl(h?.url) === u) || sourceMediaHints[origIdx]
      : undefined;

    if (kind === 'document') {
      const id = `att_doc_${idx + 1}`;
      const cap = String(hint?.caption || hint?.fileName || '').replace(/[\r\n]+/g, ' ').replace(/"/g, "'").trim();
      mediaItems.push({
        id,
        media: { type: 'document', media: u, ...(cap ? { caption: cap } : {}) }
      });
      docBlocks.push(cap ? `![](tg://document?id=${id} "${cap}")` : `![](tg://document?id=${id})`);
      return;
    }

    if (kind === 'voice_note' || kind === 'audio') {
      const id = `att_${kind === 'voice_note' ? 'voice' : 'audio'}_${idx + 1}`;
      const captionParts = [audioPerformer?.trim(), audioTitle?.trim() || hint?.caption || hint?.fileName].filter(Boolean);
      const audioMeta: InputRichMessageMediaItem['media'] = {
        type: kind,
        media: u
      };
      if (kind === 'audio') {
        if (audioTitle?.trim()) audioMeta.title = audioTitle.trim();
        if (audioPerformer?.trim()) audioMeta.performer = audioPerformer.trim();
      }
      if (captionParts.length > 0) audioMeta.caption = captionParts.join(' — ');
      mediaItems.push({ id, media: audioMeta });
      const cleanTitle = captionParts.join(' — ').replace(/[\r\n]+/g, ' ').replace(/"/g, "'").trim();
      audioBlocks.push(cleanTitle ? `![](tg://audio?id=${id} "${cleanTitle}")` : `![](tg://audio?id=${id})`);
      return;
    }

    visualEntries.push({
      url: u,
      kind: kind === 'video' ? 'video' : 'photo',
      caption: hint?.caption
    });
  });

  const blocksOut: string[] = [];
  const hasExistingGallery = /<(?:tg-slideshow|tg-collage)>[\s\S]*?<\/(?:tg-slideshow|tg-collage)>/i.test(md);

  if (visualEntries.length >= 2 && !hasExistingGallery) {
    const lines = visualEntries.slice(0, 10).map((entry, idx) => {
      if (entry.kind === 'video') {
        const vidId = `att_vid_${idx + 1}`;
        mediaItems.push({ id: vidId, media: { type: 'video', media: entry.url } });
        return `![](tg://video?id=${vidId})`;
      }
      return `![](${entry.url})`;
    });
    blocksOut.push(`<tg-slideshow>\n${lines.join('\n')}\n</tg-slideshow>`);
  } else if (visualEntries.length > 0) {
    for (let i = 0; i < visualEntries.length; i++) {
      const entry = visualEntries[i];
      if (entry.kind === 'video') {
        const vidId = visualEntries.length === 1 ? 'att_video' : `att_vid_${i + 1}`;
        mediaItems.push({ id: vidId, media: { type: 'video', media: entry.url } });
        blocksOut.push(`![](tg://video?id=${vidId})`);
      } else {
        blocksOut.push(`![](${entry.url})`);
      }
    }
  }

  for (const d of docBlocks) blocksOut.push(d);
  for (const a of audioBlocks) blocksOut.push(a);

  return {
    markdownBlock: blocksOut.join('\n\n'),
    mediaItems
  };
}

/**
 * Extracts Bot API 10.3 `<tg-button-row>` and `<tg-button>` elements when degrading a Rich message
 * to V2 HTML so raw `<tg-button>` tags never leak and clickable buttons/links remain functional.
 */
export function extractRichButtonsForV2Fallback(markdown: string): {
  cleanedText: string;
  extractedRows: InlineButton[][];
} {
  if (!markdown) return { cleanedText: '', extractedRows: [] };

  const extractedRows: InlineButton[][] = [];
  let text = markdown;

  const parseSingleButton = (attrs: string, label: string): InlineButton | null => {
    const cleanLabel = String(label || '').replace(/<[^>]+>/g, '').trim();
    if (!cleanLabel) return null;
    const typeM = attrs.match(/\btype=["']([^"']+)["']/i);
    const styleM = attrs.match(/\bstyle=["']([^"']+)["']/i);
    const urlM = attrs.match(/\burl=["']([^"']+)["']/i);
    const dataM = attrs.match(/\b(?:callback-data|callback_data|data)=["']([^"']+)["']/i);
    const copyM = attrs.match(/\b(?:copy-text|copy_text|text)=["']([^"']+)["']/i);

    const btnType = (typeM?.[1] || (urlM ? 'url' : copyM ? 'copy_text' : 'callback_data')).toLowerCase();
    const rawStyle = (styleM?.[1] || '').toLowerCase();
    const style: InlineButton['style'] =
      rawStyle === 'primary' || rawStyle === 'success' || rawStyle === 'danger' ? rawStyle : undefined;

    if (btnType === 'url' && urlM?.[1]) {
      return {
        id: `rb_${Math.random().toString(36).slice(2, 7)}`,
        text: cleanLabel,
        type: 'url',
        url: urlM[1],
        style
      };
    }
    if (btnType === 'web_app' && urlM?.[1]) {
      return {
        id: `rb_${Math.random().toString(36).slice(2, 7)}`,
        text: cleanLabel,
        type: 'web_app',
        url: urlM[1],
        style
      };
    }
    if (btnType === 'copy_text' && copyM?.[1]) {
      return {
        id: `rb_${Math.random().toString(36).slice(2, 7)}`,
        text: cleanLabel,
        type: 'copy_text',
        value: copyM[1],
        style
      };
    }
    if (btnType === 'callback_data' && dataM?.[1]) {
      return {
        id: `rb_${Math.random().toString(36).slice(2, 7)}`,
        text: cleanLabel,
        type: 'callback',
        callbackData: dataM[1],
        style
      };
    }
    return null;
  };

  // Extract <tg-button-row>...</tg-button-row>
  text = text.replace(/<tg-button-row\b[^>]*>([\s\S]*?)<\/tg-button-row>/gi, (_, inner) => {
    const rowBtns: InlineButton[] = [];
    const btnRe = /<tg-button\b([^>]*)>([\s\S]*?)<\/tg-button>/gi;
    let m: RegExpExecArray | null;
    while ((m = btnRe.exec(inner)) !== null) {
      const parsed = parseSingleButton(m[1] || '', m[2] || '');
      if (parsed) rowBtns.push(parsed);
    }
    if (rowBtns.length > 0) {
      extractedRows.push(rowBtns);
    }
    return '';
  });

  // Replace inline <tg-button> not inside a row with readable Markdown link / bold text
  text = text.replace(/<tg-button\b([^>]*)>([\s\S]*?)<\/tg-button>/gi, (_, attrs, label) => {
    const cleanLabel = String(label || '').trim();
    const urlM = String(attrs || '').match(/\burl=["']([^"']+)["']/i);
    if (urlM?.[1]) {
      return `[${cleanLabel || urlM[1]}](${urlM[1]})`;
    }
    const copyM = String(attrs || '').match(/\b(?:copy-text|copy_text|text)=["']([^"']+)["']/i);
    if (copyM?.[1]) {
      return `\`${copyM[1]}\``;
    }
    return `**${cleanLabel}**`;
  });

  // Clean <tg-document> in V2 text fallback
  text = text.replace(/<tg-document\b([^>]*?)(?:\/>|><\/tg-document>|>([\s\S]*?)<\/tg-document>)/gi, (_, attrs, inner) => {
    const srcM = String(attrs || '').match(/\bsrc=["']([^"']+)["']/i);
    const capM = String(attrs || '').match(/\bcaption=["']([^"']*)["']/i);
    const label = (capM?.[1] || inner || 'Файл').trim();
    return srcM?.[1] ? `[📄 ${label}](${srcM[1]})` : '';
  });

  return {
    cleanedText: text.replace(/\n{3,}/g, '\n\n').trim(),
    extractedRows
  };
}

/**
 * Ensures `<tg-button type="copy_text" ...>` uses Telegram Bot API 10.3's required `text="..."` attribute
 * rather than `copy-text="..."` or `copy_text="..."`.
 */
export function normalizeBotApi103ButtonAttrs(markdown: string): string {
  if (!markdown) return '';
  return markdown.replace(/<tg-button\b([^>]*)>/gi, (_full, attrs) => {
    let updated = attrs.replace(/\b(?:callback-data|callback_data)=/gi, 'data=');
    if (/\btype=["']copy_text["']/i.test(updated)) {
      updated = updated.replace(/\b(?:copy-text|copy_text)=("[^"]*"|'[^']*')/i, 'text=$1');
    }
    return `<tg-button${updated}>`;
  });
}

function sniffRichBufferKind(
  buf: Buffer,
  url: string,
  rawCt: string,
  fallbackKind: 'photo' | 'video' | 'audio' | 'voice_note' | 'document' | 'animation'
): { resolvedKind: 'photo' | 'video' | 'audio' | 'voice_note' | 'document' | 'animation'; sniffedMime?: string; sniffedExt?: string } {
  if (buf.length >= 12) {
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47) {
      return { resolvedKind: 'photo', sniffedMime: 'image/png', sniffedExt: 'png' };
    }
    if (buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF) {
      return { resolvedKind: 'photo', sniffedMime: 'image/jpeg', sniffedExt: 'jpg' };
    }
    if (buf.toString('ascii', 0, 4) === 'GIF8') {
      return { resolvedKind: fallbackKind === 'animation' ? 'animation' : 'photo', sniffedMime: 'image/gif', sniffedExt: 'gif' };
    }
    if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
      return { resolvedKind: 'photo', sniffedMime: 'image/webp', sniffedExt: 'webp' };
    }
    if (
      buf.toString('ascii', 4, 8) === 'ftyp' ||
      ['moov', 'wide', 'mdat'].includes(buf.toString('ascii', 4, 8))
    ) {
      return { resolvedKind: fallbackKind === 'animation' ? 'animation' : 'video', sniffedMime: 'video/mp4', sniffedExt: 'mp4' };
    }
    if (buf[0] === 0x1A && buf[1] === 0x45 && buf[2] === 0xDF && buf[3] === 0xA3) {
      return { resolvedKind: 'video', sniffedMime: 'video/webm', sniffedExt: 'webm' };
    }
    if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'AVI ') {
      return { resolvedKind: 'video', sniffedMime: 'video/x-msvideo', sniffedExt: 'avi' };
    }
    if (buf.toString('ascii', 0, 4) === '%PDF') {
      return { resolvedKind: 'document', sniffedMime: 'application/pdf', sniffedExt: 'pdf' };
    }
    if (buf[0] === 0x50 && buf[1] === 0x4B && buf[2] === 0x03 && buf[3] === 0x04) {
      return { resolvedKind: 'document', sniffedMime: 'application/zip', sniffedExt: 'zip' };
    }
    if (buf.toString('ascii', 0, 4) === 'OggS') {
      return { resolvedKind: fallbackKind === 'voice_note' ? 'voice_note' : 'audio', sniffedMime: 'audio/ogg', sniffedExt: 'ogg' };
    }
    if ((buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) || (buf[0] === 0xFF && (buf[1] & 0xE6) === 0xE2)) {
      return { resolvedKind: 'audio', sniffedMime: 'audio/mpeg', sniffedExt: 'mp3' };
    }
  }
  if (rawCt.startsWith('video/') || isVideoMediaUrl(url)) {
    return { resolvedKind: fallbackKind === 'animation' ? 'animation' : 'video' };
  }
  if (rawCt.startsWith('image/')) {
    return { resolvedKind: 'photo' };
  }
  return { resolvedKind: fallbackKind };
}

function guessMimeAndExt(url: string, contentType: string | null, kind: string): { mime: string; ext: string } {
  const cleanCt = String(contentType || '').split(';')[0].trim().toLowerCase();
  const cleanPath = String(url || '').split('?')[0].toLowerCase();
  const extMatch = cleanPath.match(/\.([a-z0-9]{2,5})$/);
  const extFromUrl = extMatch ? extMatch[1] : '';

  if (kind === 'photo') {
    if (extFromUrl === 'png' || cleanCt === 'image/png') return { mime: 'image/png', ext: 'png' };
    if (extFromUrl === 'webp' || cleanCt === 'image/webp') return { mime: 'image/webp', ext: 'webp' };
    return { mime: cleanCt.startsWith('image/') ? cleanCt : 'image/jpeg', ext: extFromUrl || 'jpg' };
  }
  if (kind === 'video' || kind === 'animation') {
    return { mime: cleanCt.startsWith('video/') ? cleanCt : 'video/mp4', ext: extFromUrl || 'mp4' };
  }
  if (kind === 'voice_note') {
    return { mime: 'audio/ogg', ext: extFromUrl || 'ogg' };
  }
  if (kind === 'audio') {
    return { mime: cleanCt.startsWith('audio/') ? cleanCt : 'audio/mpeg', ext: extFromUrl || 'mp3' };
  }
  return {
    mime: cleanCt && cleanCt !== 'application/octet-stream' ? cleanCt : 'application/octet-stream',
    ext: extFromUrl || 'bin'
  };
}

/**
 * Downloads remote HTTP media URLs (including optional inline markdown photos) and builds a FormData
 * payload with `attach://...` references so /sendRichMessage works natively even when Telegram's remote
 * URL fetcher cannot retrieve ProTalk/proxied URLs directly.
 */
export async function buildRichMultipartFormData(params: {
  chatId: string;
  markdown: string;
  mediaItems: InputRichMessageMediaItem[];
  replyMarkup?: any;
  protectContent?: boolean;
  includeMarkdownPhotos?: boolean;
}): Promise<{ formData: FormData; attachedCount: number }> {
  const { chatId, markdown, mediaItems, replyMarkup, protectContent, includeMarkdownPhotos = false } = params;
  const fd = new FormData();
  fd.append('chat_id', chatId);

  let nextMd = markdown;
  const clonedMedia: InputRichMessageMediaItem[] = mediaItems.map((item) => ({
    id: item.id,
    media: { ...item.media }
  }));

  let attachIdx = 0;

  const downloadToBlob = async (
    url: string,
    kind: 'photo' | 'video' | 'audio' | 'voice_note' | 'document' | 'animation',
    preferredTitle?: string
  ): Promise<{ blob: Blob; filename: string; resolvedKind: 'photo' | 'video' | 'audio' | 'voice_note' | 'document' | 'animation' } | null> => {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
      if (!res.ok) return null;
      const arr = await res.arrayBuffer();
      if (!arr || arr.byteLength === 0) return null;
      const rawCt = String(res.headers.get('content-type') || '').toLowerCase();
      let finalBuffer: Buffer = Buffer.from(arr);
      const sniffed = sniffRichBufferKind(finalBuffer, url, rawCt, kind);
      const resolvedKind = sniffed.resolvedKind;
      const guessed = guessMimeAndExt(url, rawCt, resolvedKind);
      let finalMime = sniffed.sniffedMime || guessed.mime;
      const ext = sniffed.sniffedExt || guessed.ext;
      const disp = res.headers.get('content-disposition') || '';
      const dispMatch = disp.match(/filename\*?=(?:UTF-8'')?["']?([^"';\n]+)["']?/i);
      const rawDispName = dispMatch?.[1] ? decodeURIComponent(dispMatch[1].trim()) : '';
      const safeTitle = String(preferredTitle || '')
        .replace(/[\\/:*?"<>|\r\n]+/g, ' ')
        .trim()
        .slice(0, 48);
      const idx = ++attachIdx;
      const filename =
        rawDispName ||
        (safeTitle ? `${safeTitle}.${ext}` : `${resolvedKind || 'media'}_${idx}.${ext}`);
      let finalFilename = filename;
      if (resolvedKind === 'photo') {
        const converted = await convertWebpToPngIfNeeded(finalBuffer, finalFilename, finalMime);
        if (converted.converted) {
          finalBuffer = converted.buffer;
          finalMime = converted.contentType;
          finalFilename = converted.filename;
        }
      }
      return {
        blob: new Blob([new Uint8Array(finalBuffer)], { type: finalMime }),
        filename: finalFilename,
        resolvedKind
      };
    } catch {
      return null;
    }
  };

  for (const item of clonedMedia) {
    const rawUrl = item.media?.media || '';
    if (!/^https?:\/\//i.test(rawUrl)) continue;
    const downloaded = await downloadToBlob(rawUrl, item.media.type, item.media.title || item.media.caption);
    if (downloaded) {
      const fieldKey = `rich_file_${attachIdx}`;
      fd.append(fieldKey, downloaded.blob, downloaded.filename);
      item.media.media = `attach://${fieldKey}`;
      if (item.media.type === 'photo' && downloaded.resolvedKind === 'video') {
        item.media.type = 'video';
        nextMd = nextMd.replace(
          new RegExp(`tg://photo\\?id=${item.id.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\$&')}`, 'g'),
          `tg://video?id=${item.id}`
        );
      }
    }
  }

  if (includeMarkdownPhotos) {
    const urlToTargetRef = new Map<string, { id: string; kind: 'photo' | 'video' }>();
    const photoMatches = Array.from(nextMd.matchAll(/!\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)/g));
    for (const m of photoMatches) {
      const mediaUrl = m[2];
      if (!mediaUrl || urlToTargetRef.has(mediaUrl)) continue;
      if (clonedMedia.length >= MAX_RICH_MEDIA_ATTACHMENTS) break;
      const initialKind = isVideoMediaUrl(mediaUrl) ? 'video' : 'photo';
      const downloaded = await downloadToBlob(mediaUrl, initialKind);
      if (downloaded) {
        const finalKind: 'photo' | 'video' = downloaded.resolvedKind === 'video' ? 'video' : 'photo';
        const mediaId = `${finalKind === 'video' ? 'vd' : 'ph'}_${attachIdx}`;
        const fieldKey = `rich_file_${attachIdx}`;
        fd.append(fieldKey, downloaded.blob, downloaded.filename);
        clonedMedia.push({
          id: mediaId,
          media: { type: finalKind, media: `attach://${fieldKey}` }
        });
        urlToTargetRef.set(mediaUrl, { id: mediaId, kind: finalKind });
      }
    }
    if (urlToTargetRef.size > 0) {
      nextMd = nextMd.replace(/!\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)/g, (full, alt, url) => {
        const ref = urlToTargetRef.get(url);
        return ref ? `![${alt}](tg://${ref.kind}?id=${ref.id})` : full;
      });
    }
  }

  const richObj: any = { markdown: nextMd };
  if (clonedMedia.length > 0) {
    richObj.media = clonedMedia;
  }
  fd.append('rich_message', JSON.stringify(richObj));
  if (replyMarkup) {
    fd.append('reply_markup', JSON.stringify(replyMarkup));
  }
  if (protectContent) {
    fd.append('protect_content', 'true');
  }

  return { formData: fd, attachedCount: attachIdx };
}

