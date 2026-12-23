export const VK_MAX_TEXT_LENGTH = 16350;
export const VK_MAX_VIDEO_TITLE = 128;
export const VK_MAX_VIDEO_DESC = 5000;
export const VK_MAX_ATTACHMENTS = 10;
export const VK_MAX_VIDEO_BYTES = 1024 * 1024 * 1024; // 1 GB
export const VK_MAX_IMAGE_BYTES = 20 * 1024 * 1024;
export const VK_MAX_DOC_BYTES = 50 * 1024 * 1024;

export type VkAttachmentLayoutMode = 'carousel' | 'grid';
export type VkVideoKindMode = 'auto' | 'video' | 'clip';

/**
 * Strips Telegram HTML / Rich / Markdown markup cleanly to plain text acceptable by VK `wall.post`.
 * Preserves URLs, line breaks, and emoji, and caps strictly at 16,350 characters.
 */
export function stripMarkupForVk(rawText: string, maxLen = VK_MAX_TEXT_LENGTH): string {
  let out = String(rawText || '');

  // Convert HTML links to readable text + URL
  out = out.replace(/<a\s+[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_m, href, label) => {
    const cleanLabel = String(label || '').replace(/<[^>]+>/g, '').trim();
    const cleanHref = String(href || '').trim();
    if (!cleanHref) return cleanLabel;
    if (!cleanLabel || cleanLabel === cleanHref) return cleanHref;
    return `${cleanLabel} (${cleanHref})`;
  });

  // Unwrap Telegram Rich/HTML blocks & table syntax
  out = out
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|blockquote|details|summary|tr)>/gi, '\n')
    .replace(/<\/(td|th)>/gi, ' | ')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(
      /<\/?(tg-collage|tg-slideshow|tg-spoiler|strong|b|em|i|u|s|code|pre|span|p|div|ul|ol|h[1-6]|blockquote|details|summary|figure|figcaption|table|thead|tbody|tr|td|th)[^>]*>/gi,
      ''
    )
    .replace(/<img[^>]*>/gi, '')
    .replace(/<[^>]+>/g, '');

  // Decode HTML entities
  out = out
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");

  // Convert Markdown formatting & strip RSS/table separators
  out = out
    .replace(/!\[[^\]]*\]\(([^)]+)\)/g, '')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '$1 ($2)')
    .replace(/^\|?[\s:-]+\|[\s|:-]*$/gm, '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^>\s?/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*([^*\n]+)\*/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/\|\|([^|]+)\|\|/g, '$1')
    .replace(/`{3}[\s\S]*?`{3}/g, (block) => block.replace(/`{3}[a-zA-Z0-9_-]*\n?|`{3}/g, '').trim())
    .replace(/`([^`]+)`/g, '$1')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (out.length > maxLen) {
    out = `${out.slice(0, Math.max(0, maxLen - 3)).trimEnd()}...`;
  }
  return out;
}

/**
 * Cleans VK internal mention syntax (`[id123|Имя]`, `[club123|Название]`) into readable text.
 */
export function stripVkMarkupToText(rawText: string): string {
  return String(rawText || '')
    .replace(/\[(?:id|club|public|event)\d+\|([^\]]+)\]/gi, '$1')
    .replace(/\[([^\]]+)\|(https?:\/\/[^\]]+)\]/gi, '$1 ($2)')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Escapes HTML special characters for Telegram HTML / Rich output.
 */
export function escapeTelegramHtml(input: string): string {
  return String(input || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Pure zero-cost crossposting conversion (0 ИИрок) from VK post text to Telegram V2 or Rich.
 */
export function convertVkToTelegramFormat(
  rawVkText: string,
  format: 'v2' | 'rich' = 'v2',
  postUrl?: string
): string {
  const clean = stripVkMarkupToText(rawVkText);
  if (!clean) {
    return postUrl ? `<a href="${escapeTelegramHtml(postUrl)}">Открыть пост во ВКонтакте</a>` : '';
  }

  const lines = clean.split('\n').map((l) => l.trim());
  const firstNonEmpty = lines.find((l) => l.length > 0) || '';
  const bodyLines = lines.slice(lines.indexOf(firstNonEmpty) + 1).join('\n').trim();

  if (format === 'rich') {
    const escapedTitle = escapeTelegramHtml(firstNonEmpty);
    const escapedBody = escapeTelegramHtml(bodyLines);
    const parts = [
      `<h3>${escapedTitle}</h3>`,
      escapedBody ? escapedBody.split(/\n{2,}/).map((p) => `<p>${p.replace(/\n/g, '<br/>')}</p>`).join('\n') : ''
    ].filter(Boolean);
    if (postUrl) {
      parts.push(`<p><a href="${escapeTelegramHtml(postUrl)}">Источник во ВКонтакте</a></p>`);
    }
    return parts.join('\n\n');
  }

  // Telegram V2 HTML
  const escapedTitle = escapeTelegramHtml(firstNonEmpty);
  const escapedBody = escapeTelegramHtml(bodyLines);
  const parts = [
    `<b>${escapedTitle}</b>`,
    escapedBody
  ].filter(Boolean);
  if (postUrl) {
    parts.push(`<a href="${escapeTelegramHtml(postUrl)}">Источник во ВКонтакте</a>`);
  }
  return parts.join('\n\n').slice(0, 3900);
}

export function clampVkVideoMeta(title?: string, description?: string): {
  title: string;
  description: string;
} {
  const cleanTitle = stripMarkupForVk(title || '', VK_MAX_VIDEO_TITLE).replace(/\n+/g, ' ').trim();
  const cleanDesc = stripMarkupForVk(description || '', VK_MAX_VIDEO_DESC).trim();
  return {
    title: cleanTitle || 'Видео из ИИSMM',
    description: cleanDesc
  };
}
