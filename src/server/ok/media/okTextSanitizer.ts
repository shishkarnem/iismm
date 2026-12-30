/**
 * Sanitizes Telegram V2/Rich HTML, Markdown and RSS content into clean OK.ru mediatopic text
 * and extracts structured attachments (photos, videos, documents, audio, links, polls).
 */

export interface OkSanitizedPoll {
  question: string;
  answers: string[];
  multi?: boolean;
}

export interface OkSanitizedDocument {
  url: string;
  title?: string;
}

export interface OkSanitizedPayload {
  text: string;
  mediaUrls: string[];
  videoUrls: string[];
  photoUrls: string[];
  documents: OkSanitizedDocument[];
  audioUrls: string[];
  linkUrl?: string;
  poll?: OkSanitizedPoll;
  warnings: string[];
}

const VIDEO_EXT_RX = /\.(?:mp4|mov|webm|m4v)(?:\?|#|$)/i;
const AUDIO_EXT_RX = /\.(?:mp3|ogg|wav|m4a|flac)(?:\?|#|$)/i;
const DOC_EXT_RX = /\.(?:pdf|docx?|xlsx?|pptx?|zip|rar|csv|txt)(?:\?|#|$)/i;

function decodeEntities(raw: string): string {
  return String(raw || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&mdash;/gi, '—')
    .replace(/&ndash;/gi, '–')
    .replace(/&laquo;/gi, '«')
    .replace(/&raquo;/gi, '»')
    .replace(/&hellip;/gi, '...')
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&');
}

function isHttpUrl(raw?: string): boolean {
  return /^https?:\/\/[^\s"'<>)]+$/i.test(String(raw || '').trim());
}

function extractUrlsFromText(chunk: string): string[] {
  const out: string[] = [];
  const rx = /https?:\/\/[^\s"'<>)]+/gi;
  let m: RegExpExecArray | null;
  while ((m = rx.exec(String(chunk || ''))) !== null) {
    const cleaned = m[0].replace(/[.,;]+$/, '').trim();
    if (cleaned && !out.includes(cleaned)) out.push(cleaned);
  }
  return out;
}

export function extractAndSanitizeForOk(
  rawContent: string,
  extraMediaUrls: string[] = [],
  options?: {
    linkUrl?: string;
    poll?: OkSanitizedPoll;
    maxTextLength?: number;
  }
): OkSanitizedPayload {
  const warnings: string[] = [];
  const extractedMedia: string[] = [];
  const documents: OkSanitizedDocument[] = [];
  const audioUrls: string[] = [];

  const pushUrl = (raw?: string, label?: string) => {
    const u = String(raw || '').trim();
    if (!isHttpUrl(u)) return;
    if (DOC_EXT_RX.test(u)) {
      if (!documents.some((d) => d.url === u)) documents.push({ url: u, title: label });
      return;
    }
    if (AUDIO_EXT_RX.test(u)) {
      if (!audioUrls.includes(u)) audioUrls.push(u);
      return;
    }
    if (!extractedMedia.includes(u)) extractedMedia.push(u);
  };

  extraMediaUrls.forEach((u) => pushUrl(u));

  let src = String(rawContent || '').replace(/\r\n/g, '\n');

  // 1. Fenced ```tg-video / tg-gallery / tg-collage / tg-slideshow / tg-carousel / tg-document blocks
  src = src.replace(
    /```(tg-(?:video|gallery|collage|slideshow|carousel|document|media|buttons|collapse))\b[^\n]*\n([\s\S]*?)```/gi,
    (_full, tag: string, inner: string) => {
      const lower = String(tag || '').toLowerCase();
      if (lower === 'tg-buttons' || lower === 'tg-collapse') {
        const urls = extractUrlsFromText(inner);
        return urls.length > 0 ? '' : '';
      }
      const urls = extractUrlsFromText(inner);
      urls.forEach((u) => pushUrl(u));
      return '';
    }
  );

  // 2. HTML containers (<tg-collage>, <tg-slideshow>, <tg-carousel>, <tg-video>, <tg-document>, <video>, <audio>)
  src = src.replace(
    /<(tg-video|tg-gallery|tg-collage|tg-slideshow|tg-carousel|tg-media|tg-document|video|audio)\b([^>]*)(?:\/>|>([\s\S]*?)<\/\1>)/gi,
    (_full, tag: string, attrs: string, inner = '') => {
      const srcAttr = String(attrs || '').match(/\b(?:src|url|href)=["']([^"']+)["']/i)?.[1];
      const titleAttr = String(attrs || '').match(/\b(?:title|name|caption)=["']([^"']+)["']/i)?.[1];
      if (tag.toLowerCase() === 'tg-document' && srcAttr) {
        pushUrl(srcAttr, titleAttr);
        return '';
      }
      if (srcAttr) pushUrl(srcAttr, titleAttr);
      extractUrlsFromText(inner).forEach((u) => pushUrl(u));
      return '';
    }
  );

  // 3. Markdown images ![alt](url)
  src = src.replace(/!\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/gi, (_m, alt: string, url: string) => {
    pushUrl(url, alt);
    return '';
  });

  // 4. Remove inline button blocks
  src = src.replace(/<tg-button(?:-row)?\b[\s\S]*?<\/tg-button(?:-row)?>/gi, '');
  src = src.replace(/<tg-button\b[^>]*\/?>/gi, '');

  // 5. Convert HTML anchors to readable OK text with link
  src = src.replace(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_m, href: string, inner: string) => {
    const cleanHref = decodeEntities(href).trim();
    const cleanLabel = decodeEntities(inner.replace(/<[^>]+>/g, '')).trim();
    if (!isHttpUrl(cleanHref)) return cleanLabel;
    if (!cleanLabel || cleanLabel === cleanHref) return cleanHref;
    return `${cleanLabel} (${cleanHref})`;
  });

  // 6. Preserve block structure
  src = src
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|blockquote|h[1-6]|tr)>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '• ')
    .replace(/<blockquote\b[^>]*>/gi, '«')
    .replace(/<\/blockquote>/gi, '»\n')
    .replace(/<hr\s*\/?>/gi, '\n———\n')
    .replace(/<[^>]+>/g, '');

  // 7. Clean basic markdown markers while keeping readable emphasis structure
  src = decodeEntities(src)
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '$1 ($2)');

  // 8. Append poll fallback cleanly if poll is present (OK mediatopic API supports poll reliably via text when app lacks poll scope)
  if (options?.poll && options.poll.question && options.poll.answers?.length >= 2) {
    const pollLines = [
      '',
      `Опрос: ${options.poll.question.trim()}`,
      ...options.poll.answers.slice(0, 10).map((a, idx) => `${idx + 1}. ${String(a || '').trim()}`)
    ];
    src = `${src.trim()}\n${pollLines.join('\n')}`;
    warnings.push('Опрос оформлен в тексте поста для совместимости с правами приложения OK.ru.');
  }

  // 9. Append structured cards for documents & audio (OK.ru doesn't accept raw PDF/MP3 binary inside mediatopic.post)
  if (documents.length > 0) {
    const docLines = documents.slice(0, 5).map((d) => `Документ: ${d.title ? `${d.title} — ` : ''}${d.url}`);
    src = `${src.trim()}\n\n${docLines.join('\n')}`.trim();
    warnings.push(`Документов в виде ссылок-карточек: ${Math.min(documents.length, 5)}.`);
  }
  if (audioUrls.length > 0) {
    const audioLines = audioUrls.slice(0, 5).map((u) => `Аудио: ${u}`);
    src = `${src.trim()}\n\n${audioLines.join('\n')}`.trim();
    warnings.push(`Аудиофайлов в виде ссылок-карточек: ${Math.min(audioUrls.length, 5)}.`);
  }

  src = src
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  const maxLen = options?.maxTextLength || 4000;
  if (src.length > maxLen) {
    src = `${src.slice(0, Math.max(100, maxLen - 1)).trim()}…`;
    warnings.push(`Текст аккуратно сокращён до лимита OK.ru (${maxLen} символов).`);
  }

  const videoUrls = extractedMedia.filter((u) => VIDEO_EXT_RX.test(u));
  const photoUrls = extractedMedia.filter((u) => !VIDEO_EXT_RX.test(u));
  const resolvedLink = isHttpUrl(options?.linkUrl) ? String(options?.linkUrl).trim() : undefined;

  if (photoUrls.length > 10) {
    warnings.push(`Найдено ${photoUrls.length} фото — в пост OK.ru уйдут первые 10.`);
  }
  if (videoUrls.length > 3) {
    warnings.push(`Найдено ${videoUrls.length} видео — в пост OK.ru уйдут первые 3.`);
  }

  return {
    text: src,
    mediaUrls: [...photoUrls.slice(0, 10), ...videoUrls.slice(0, 3)],
    photoUrls: photoUrls.slice(0, 10),
    videoUrls: videoUrls.slice(0, 3),
    documents,
    audioUrls,
    linkUrl: resolvedLink,
    poll: options?.poll,
    warnings
  };
}
