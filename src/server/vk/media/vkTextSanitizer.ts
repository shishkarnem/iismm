export const VK_MAX_TEXT_LENGTH = 16350;
export const VK_MAX_VIDEO_TITLE = 128;
export const VK_MAX_VIDEO_DESC = 5000;
export const VK_MAX_ATTACHMENTS = 10;
export const VK_MAX_VIDEO_BYTES = 1024 * 1024 * 1024; // 1 GB
export const VK_MAX_IMAGE_BYTES = 20 * 1024 * 1024;
export const VK_MAX_DOC_BYTES = 50 * 1024 * 1024;

export type VkAttachmentLayoutMode = 'carousel' | 'grid';
export type VkVideoKindMode = 'auto' | 'video' | 'clip';
export type VkUploadAssetKind = 'photo' | 'service' | 'story' | 'video' | 'clip' | 'doc';

export interface VkSanitizedPostResult {
  text: string;
  mediaUrls: string[];
  removedBlocks: string[];
}

const NAMED_HTML_ENTITIES: Record<string, string> = {
  nbsp: ' ',
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  mdash: '—',
  ndash: '–',
  laquo: '«',
  raquo: '»',
  ldquo: '“',
  rdquo: '”',
  lsquo: '‘',
  rsquo: '’',
  hellip: '…',
  copy: '©',
  reg: '®',
  trade: '™',
  bull: '•',
  middot: '·',
  deg: '°',
  plusmn: '±',
  times: '×',
  divide: '÷',
  euro: '€',
  rub: '₽',
  rarr: '→',
  larr: '←',
  uarr: '↑',
  darr: '↓',
  ensp: ' ',
  emsp: ' ',
  thinsp: ' '
};

export function decodeHtmlEntities(input: string): string {
  return String(input || '')
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&([a-zA-Z]+);/g, (full, name) => {
      const lower = String(name).toLowerCase();
      return Object.prototype.hasOwnProperty.call(NAMED_HTML_ENTITIES, lower)
        ? NAMED_HTML_ENTITIES[lower]
        : full;
    });
}

export function resolveVkMediaUrl(rawUrl: string): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/')) {
    const base = String(process.env.APP_URL || process.env.PUBLIC_APP_URL || 'https://iismm.ru')
      .trim()
      .replace(/\/+$/, '');
    return `${base}${trimmed}`;
  }
  return trimmed;
}

/**
 * Generates a guaranteed short ASCII filename for VK upload endpoints.
 * Prevents VK upload server rejections on >180-char `file.pro-talk.ru` paths
 * and Cyrillic/colon names like `Логотип: ООО Альфа Технологии.png`.
 */
export function buildSafeAsciiUploadFilename(
  kind: VkUploadAssetKind,
  contentType = '',
  rawUrl = ''
): string {
  const ct = String(contentType || '').split(';')[0].trim().toLowerCase();
  const pathClean = String(rawUrl || '').split('?')[0].split('#')[0].toLowerCase();

  let ext = '';
  if (ct === 'image/png') ext = 'png';
  else if (ct === 'image/webp') ext = 'webp';
  else if (ct === 'image/gif') ext = 'gif';
  else if (ct === 'image/jpeg' || ct === 'image/jpg') ext = 'jpg';
  else if (ct === 'video/mp4') ext = 'mp4';
  else if (ct === 'video/quicktime') ext = 'mov';
  else if (ct === 'video/webm') ext = 'webm';
  else if (ct === 'video/x-matroska') ext = 'mkv';
  else if (ct === 'video/x-msvideo') ext = 'avi';
  else if (ct === 'application/pdf') ext = 'pdf';
  else if (ct === 'application/zip') ext = 'zip';
  else if (ct === 'text/plain') ext = 'txt';
  else if (ct === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') ext = 'docx';
  else if (ct === 'application/msword') ext = 'doc';
  else if (ct === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') ext = 'xlsx';
  else if (ct === 'application/vnd.ms-excel') ext = 'xls';
  else if (ct === 'audio/mpeg') ext = 'mp3';
  else if (ct === 'audio/ogg') ext = 'ogg';

  if (!ext) {
    const m = pathClean.match(/\.([a-z0-9]{2,5})$/);
    if (m && /^(jpg|jpeg|png|webp|gif|bmp|mp4|mov|webm|mkv|avi|m4v|pdf|doc|docx|xls|xlsx|ppt|pptx|txt|csv|zip|rar|mp3|ogg|wav)$/.test(m[1])) {
      ext = m[1] === 'jpeg' ? 'jpg' : m[1];
    }
  }

  if (kind === 'clip') return `clip.${ext || 'mp4'}`;
  if (kind === 'video') return `video.${ext || 'mp4'}`;
  if (kind === 'story') return `story.${ext || 'jpg'}`;
  if (kind === 'service') return `service.${ext || 'png'}`;
  if (kind === 'photo') return `cover.${ext || 'jpg'}`;
  return `doc.${ext || 'pdf'}`;
}

function addMediaUrl(target: string[], raw: unknown): void {
  const s = decodeHtmlEntities(String(raw || '').trim()).replace(/^['"]+|['"]+$/g, '');
  if (!s) return;
  const resolved = resolveVkMediaUrl(s);
  if (/^https?:\/\//i.test(resolved)) {
    target.push(resolved);
  }
}

function collectUrlsFromJsonNode(node: unknown, out: string[], captionRef: { caption: string }): void {
  if (!node) return;
  if (typeof node === 'string') {
    const trimmed = node.trim();
    if (/^(https?:\/\/|\/[a-zA-Z0-9])/i.test(trimmed)) {
      addMediaUrl(out, trimmed);
    }
    return;
  }
  if (Array.isArray(node)) {
    for (const item of node) collectUrlsFromJsonNode(item, out, captionRef);
    return;
  }
  if (typeof node === 'object') {
    const obj = node as Record<string, unknown>;
    if (!captionRef.caption) {
      for (const ck of ['caption', 'title', 'description']) {
        if (typeof obj[ck] === 'string' && obj[ck].trim()) {
          captionRef.caption = String(obj[ck]).trim();
          break;
        }
      }
    }
    const urlKeys = ['url', 'src', 'href', 'videoUrl', 'video_url', 'fileUrl', 'file_url', 'mediaUrl', 'media_url', 'imageUrl', 'image_url'];
    for (const uk of urlKeys) {
      if (typeof obj[uk] === 'string') addMediaUrl(out, obj[uk]);
    }
    for (const ak of ['items', 'media', 'files', 'images', 'photos', 'videos', 'slides', 'gallery']) {
      if (obj[ak]) collectUrlsFromJsonNode(obj[ak], out, captionRef);
    }
  }
}

function tryParseJsonLoose(raw: string): any | null {
  const clean = decodeHtmlEntities(String(raw || '').trim());
  if (!clean || (!clean.startsWith('{') && !clean.startsWith('['))) return null;
  try {
    return JSON.parse(clean);
  } catch {
    return null;
  }
}

function extractMediaFromBlockBody(body: string, mediaOut: string[]): { caption: string } {
  const captionRef = { caption: '' };
  const parsed = tryParseJsonLoose(body);
  if (parsed !== null) {
    collectUrlsFromJsonNode(parsed, mediaOut, captionRef);
    return captionRef;
  }

  let m: RegExpExecArray | null;
  const mdImgRe = /!\[[^\]]*\]\(([^)\s]+)\)/gi;
  while ((m = mdImgRe.exec(body)) !== null) {
    addMediaUrl(mediaOut, m[1]);
  }
  const attrRe = /\b(?:src|data-src|href|url|video-url|file-url)\s*=\s*["']([^"']+)["']/gi;
  while ((m = attrRe.exec(body)) !== null) {
    addMediaUrl(mediaOut, m[1]);
  }
  const capAttr = body.match(/\bcaption\s*=\s*["']([^"']+)["']/i);
  if (capAttr && capAttr[1]) {
    captionRef.caption = decodeHtmlEntities(capAttr[1]).trim();
  }
  // Bare URL fallback inside tg-video/tg-gallery fenced blocks
  const bareUrlRe = /https?:\/\/[^\s"'<>)\]]+/gi;
  while ((m = bareUrlRe.exec(body)) !== null) {
    addMediaUrl(mediaOut, m[0]);
  }
  return captionRef;
}

function formatExternalLink(label: string, url: string): string {
  const cleanUrl = decodeHtmlEntities(String(url || '').trim());
  const cleanLabel = decodeHtmlEntities(String(label || '').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
  if (!cleanUrl) return cleanLabel;
  if (!cleanLabel) return cleanUrl;
  const normLabel = cleanLabel.replace(/^https?:\/\//i, '').replace(/\/+$/, '').toLowerCase();
  const normUrl = cleanUrl.replace(/^https?:\/\//i, '').replace(/\/+$/, '').toLowerCase();
  if (normLabel === normUrl || cleanLabel === cleanUrl) return cleanUrl;
  return `${cleanLabel}: ${cleanUrl}`;
}

function formatTableRows(rows: string[][]): string {
  const cleanedRows = rows
    .map((cells) => cells.map((c) => decodeHtmlEntities(c.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim()))
    .filter((cells) => cells.some(Boolean));
  if (cleanedRows.length === 0) return '';
  if (cleanedRows.length === 1) {
    return cleanedRows[0].filter(Boolean).join(' · ');
  }
  const header = cleanedRows[0];
  const body = cleanedRows.slice(1);
  const canPairWithHeader = header.length >= 2 && header.every((h) => h.length > 0 && h.length <= 40);
  if (!canPairWithHeader) {
    return cleanedRows.map((r) => r.filter(Boolean).join(' · ')).join('\n');
  }
  return body
    .map((row) => {
      const parts: string[] = [];
      for (let i = 0; i < row.length; i++) {
        const val = row[i];
        if (!val) continue;
        const colName = header[i];
        parts.push(colName ? `${colName}: ${val}` : val);
      }
      return parts.join(' · ');
    })
    .filter(Boolean)
    .join('\n');
}

function convertMarkdownTables(input: string): string {
  const lines = input.split('\n');
  const out: string[] = [];
  let i = 0;
  const isSepLine = (line: string) => /^\s*\|?(?:\s*:?-{2,}:?\s*\|)+\s*:?-{0,}:?\s*\|?\s*$/.test(line);
  const isTableLine = (line: string) => {
    const t = line.trim();
    return t.includes('|') && !/^\s*\|{2}/.test(t) && t.replace(/[^|]/g, '').length >= 2;
  };
  const splitCells = (line: string): string[] => {
    const t = line.trim().replace(/^\|/, '').replace(/\|$/, '');
    return t.split('|').map((c) => c.trim());
  };

  while (i < lines.length) {
    if (i + 1 < lines.length && isTableLine(lines[i]) && isSepLine(lines[i + 1])) {
      const rows: string[][] = [splitCells(lines[i])];
      i += 2;
      while (i < lines.length && isTableLine(lines[i]) && !isSepLine(lines[i])) {
        rows.push(splitCells(lines[i]));
        i += 1;
      }
      const formatted = formatTableRows(rows);
      if (formatted) out.push(formatted);
      continue;
    }
    if (isSepLine(lines[i])) {
      i += 1;
      continue;
    }
    out.push(lines[i]);
    i += 1;
  }
  return out.join('\n');
}

function unpackCollapseBody(rawBody: string): string {
  const parsed = tryParseJsonLoose(rawBody);
  if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    const title = typeof obj.title === 'string' ? obj.title.trim() : typeof obj.summary === 'string' ? obj.summary.trim() : '';
    const content =
      typeof obj.markdown === 'string'
        ? obj.markdown
        : typeof obj.text === 'string'
        ? obj.text
        : typeof obj.content === 'string'
        ? obj.content
        : typeof obj.body === 'string'
        ? obj.body
        : typeof obj.html === 'string'
        ? obj.html
        : '';
    if (content || title) {
      const normalizedContent = content.replace(/\\n/g, '\n').replace(/\\t/g, ' ');
      return [title, normalizedContent].filter(Boolean).join('\n');
    }
  }
  return decodeHtmlEntities(rawBody);
}

function unpackButtonsBody(rawBody: string): string {
  const parsed = tryParseJsonLoose(rawBody);
  const lines: string[] = [];
  const visit = (item: any) => {
    if (!item) return;
    if (Array.isArray(item)) {
      item.forEach(visit);
      return;
    }
    if (typeof item === 'object') {
      if (Array.isArray(item.buttons)) {
        item.buttons.forEach(visit);
        return;
      }
      if (Array.isArray(item.rows)) {
        item.rows.forEach(visit);
        return;
      }
      const label = String(item.text || item.label || '').trim();
      const url = String(item.url || item.href || '').trim();
      if (url && /^https?:\/\//i.test(url)) {
        lines.push(formatExternalLink(label, url));
      } else if (item.copy_text && label) {
        lines.push(`${label}: ${String(item.copy_text).trim()}`);
      }
    }
  };
  if (parsed !== null) {
    visit(parsed);
    return lines.join('\n');
  }
  return '';
}

function cleanInlineJunk(input: string): string {
  return input
    // Remove zero-width, BOM, soft hyphen, and stray C0/C1 control chars (keep \n, \t, and \u200D ZWJ for compound emojis)
    .replace(/[\u200B\u200C\u200E\u200F\u202A-\u202E\u2060-\u206F\uFEFF\u00AD]/g, '')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '');
}

/**
 * Canonical sanitizer & inline media extractor for ALL VK wall publications
 * (Post Editor, TG -> VK auto-crosspost, RSS -> VK, Scenarios).
 */
export function extractAndSanitizeForVk(
  rawText: string,
  extraMediaUrls: string[] = [],
  maxLen = VK_MAX_TEXT_LENGTH
): VkSanitizedPostResult {
  const extractedMedia: string[] = [];
  const removedBlocks: string[] = [];

  for (const u of extraMediaUrls || []) {
    addMediaUrl(extractedMedia, u);
  }

  let out = String(rawText || '').replace(/\r\n?/g, '\n');

  // 1. Handle fenced ```tg-video / tg-gallery / tg-collage / tg-slideshow / tg-carousel / tg-collapse / tg-buttons blocks
  out = out.replace(/```(tg-[a-z-]+)[^\n]*\n([\s\S]*?)```/gi, (_m, tagRaw, bodyRaw) => {
    const tag = String(tagRaw || '').toLowerCase();
    const body = String(bodyRaw || '').trim();
    if (tag === 'tg-collapse') {
      removedBlocks.push('tg-collapse');
      return `\n${unpackCollapseBody(body)}\n`;
    }
    if (tag === 'tg-buttons') {
      removedBlocks.push('tg-buttons');
      const btns = unpackButtonsBody(body);
      return btns ? `\n${btns}\n` : '\n';
    }
    if (
      tag === 'tg-video' ||
      tag === 'tg-gallery' ||
      tag === 'tg-collage' ||
      tag === 'tg-slideshow' ||
      tag === 'tg-carousel' ||
      tag === 'tg-media'
    ) {
      removedBlocks.push(tag);
      const { caption } = extractMediaFromBlockBody(body, extractedMedia);
      return caption ? `\n${caption}\n` : '\n';
    }
    return `\n${body}\n`;
  });

  // 2. Handle HTML <tg-collapse ...>...</tg-collapse>
  out = out.replace(/<tg-collapse\b[^>]*>([\s\S]*?)<\/tg-collapse>/gi, (_m, inner) => {
    removedBlocks.push('tg-collapse');
    return `\n${unpackCollapseBody(String(inner || ''))}\n`;
  });

  // 3. Handle HTML media containers (<tg-video>, <tg-gallery>, <tg-collage>, <tg-slideshow>, <tg-carousel>, <tg-document>, <video>, <audio>)
  out = out.replace(
    /<(tg-video|tg-gallery|tg-collage|tg-slideshow|tg-carousel|tg-media|tg-document|video|audio)\b([^>]*)(?:\/>|>([\s\S]*?)<\/\1>)/gi,
    (_m, tagRaw, attrsRaw, innerRaw) => {
      const tag = String(tagRaw || '').toLowerCase();
      removedBlocks.push(tag);
      const combined = `${String(attrsRaw || '')}\n${String(innerRaw || '')}`;
      const { caption } = extractMediaFromBlockBody(combined, extractedMedia);
      return caption ? `\n${caption}\n` : '\n';
    }
  );

  // 4. Standalone <img ...> and <source ...> tags — extract src & drop tag
  out = out.replace(/<(?:img|source)\b([^>]*)\/?>/gi, (_m, attrsRaw) => {
    const attrs = String(attrsRaw || '');
    const srcMatch = attrs.match(/\b(?:src|data-src)\s*=\s*["']([^"']+)["']/i);
    if (srcMatch && srcMatch[1]) {
      addMediaUrl(extractedMedia, srcMatch[1]);
    }
    return '';
  });

  // 5. Handle Telegram Rich buttons (<tg-button-row> / <tg-button>)
  out = out.replace(/<tg-button(?=\s|>)([^>]*)>([\s\S]*?)<\/tg-button>/gi, (_m, attrsRaw, labelRaw) => {
    const attrs = String(attrsRaw || '');
    const typeMatch = attrs.match(/\btype\s*=\s*["']([^"']+)["']/i);
    const btnType = (typeMatch?.[1] || 'url').toLowerCase();
    const label = decodeHtmlEntities(String(labelRaw || '').replace(/<[^>]+>/g, '')).trim();
    if (btnType === 'url') {
      const urlMatch = attrs.match(/\burl\s*=\s*["']([^"']+)["']/i);
      if (urlMatch && urlMatch[1]) {
        return `\n${formatExternalLink(label, urlMatch[1])}\n`;
      }
    }
    if (btnType === 'copy_text') {
      const textMatch = attrs.match(/\btext\s*=\s*["']([^"']+)["']/i);
      if (textMatch && textMatch[1]) {
        const copyVal = decodeHtmlEntities(textMatch[1]).trim();
        return label ? `\n${label}: ${copyVal}\n` : `\n${copyVal}\n`;
      }
    }
    return label ? `\n${label}\n` : '';
  });
  out = out.replace(/<\/?tg-button-row\b[^>]*>/gi, '\n');

  // 6. Preserve inner content of <tg-emoji>, <tg-time>, <tg-spoiler>, <tg-expandable-quote>
  out = out.replace(/<tg-emoji\b[^>]*>([\s\S]*?)<\/tg-emoji>/gi, '$1');
  out = out.replace(/<tg-time\b[^>]*>([\s\S]*?)<\/tg-time>/gi, '$1');
  out = out.replace(/<\/?(?:tg-spoiler|tg-expandable-quote|tg-link|aside|figure)\b[^>]*>/gi, '\n');
  out = out.replace(/<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/gi, '\n$1\n');

  // 7. Handle generic fenced code blocks (Prompt, RR, SAV, markdown, json, etc.) — keep text without backticks
  out = out.replace(/```([a-zA-Z0-9_+#.-]*)[ \t]*\n?([\s\S]*?)```/g, (_m, _lang, inner) => {
    const cleanInner = String(inner || '').trim();
    const maybeJson = tryParseJsonLoose(cleanInner);
    if (maybeJson && typeof maybeJson === 'object' && !Array.isArray(maybeJson)) {
      const md =
        typeof maybeJson.markdown === 'string'
          ? maybeJson.markdown
          : typeof maybeJson.text === 'string'
          ? maybeJson.text
          : '';
      if (md.trim()) {
        return `\n${md.replace(/\\n/g, '\n').trim()}\n`;
      }
    }
    return cleanInner ? `\n${cleanInner}\n` : '\n';
  });

  // 8. Handle HTML <table> blocks cleanly before generic tag stripping
  out = out.replace(/<table\b[^>]*>([\s\S]*?)<\/table>/gi, (_m, tableInner) => {
    const rows: string[][] = [];
    const trRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
    let trMatch: RegExpExecArray | null;
    while ((trMatch = trRe.exec(String(tableInner || ''))) !== null) {
      const cells: string[] = [];
      const cellRe = /<(?:th|td)\b[^>]*>([\s\S]*?)<\/(?:th|td)>/gi;
      let cellMatch: RegExpExecArray | null;
      while ((cellMatch = cellRe.exec(trMatch[1])) !== null) {
        cells.push(cellMatch[1]);
      }
      if (cells.length > 0) rows.push(cells);
    }
    const formatted = formatTableRows(rows);
    return formatted ? `\n${formatted}\n` : '\n';
  });

  // 9. Convert HTML anchor tags to clean `Название: https://...`
  out = out.replace(/<a\s+[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_m, href, label) => {
    return formatExternalLink(String(label || ''), String(href || ''));
  });

  // 10. Convert remaining structural HTML tags to clean line breaks / bullets
  out = out
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<hr\s*\/?>/gi, '\n\n')
    .replace(/<\/(p|div|li|h[1-6]|blockquote|details|summary|tr|section|article|header|footer)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<\/?[a-zA-Z][a-zA-Z0-9:-]*(?:\s+[^>]*)?\/?>/g, '');

  // 11. Decode named & numeric HTML entities (twice to catch double-escaped &quot;markdown&quot;)
  out = decodeHtmlEntities(decodeHtmlEntities(out));

  // 12. Fix [#alias|...|...] tokens cleanly
  out = out.replace(/\[#alias\|([^\]]+)\]/gi, (_m, body) => {
    const parts = String(body || '').split('|').map((p) => p.trim()).filter(Boolean);
    if (parts.length === 0) return '';
    if (parts.length === 1) return parts[0];
    const urlPart = parts.find((p) => /^https?:\/\//i.test(p));
    const labelPart = parts.find((p) => p !== urlPart);
    if (urlPart) return formatExternalLink(labelPart || '', urlPart);
    return labelPart || parts[0];
  });

  // 13. Extract standalone Markdown images `![alt](url)` and remove from text
  out = out.replace(/!\[[^\]]*\]\(\s*([^)\s]+)(?:\s+"[^"]*")?\s*\)/g, (_m, url) => {
    addMediaUrl(extractedMedia, url);
    return '';
  });

  // 14. Convert Markdown links (allowing leading/trailing spaces inside brackets, e.g. `[ Codex Cloud](https://...)`)
  out = out.replace(/\[\s*([^\]]*?)\s*\]\(\s*(https?:\/\/[^)\s]+)\s*\)/gi, (_m, label, url) => {
    return formatExternalLink(label, url);
  });

  // 15. Convert Markdown tables cleanly
  out = convertMarkdownTables(out);

  // 16. Protect URLs and VK internal mentions before stripping Markdown emphasis characters
  const urlPlaceholders: string[] = [];
  out = out.replace(/https?:\/\/[^\s<>)\]]+/gi, (url) => {
    const idx = urlPlaceholders.length;
    urlPlaceholders.push(url);
    return `\u0000VKURL${idx}\u0000`;
  });

  // Strip Markdown formatting & stray symbols
  out = out
    .replace(/^[ \t]*#{1,6}[ \t]+/gm, '')
    .replace(/^[ \t]*>[ \t]?/gm, '')
    .replace(/^[ \t]*(?:[-*_][ \t]*){3,}$/gm, '')
    .replace(/^[ \t]*[-*][ \t]+/gm, '• ')
    .replace(/\*\*([^*\n]+)\*\*/g, '$1')
    .replace(/__([^_\n]+)__/g, '$1')
    .replace(/(^|[\s(«"'])\*([^*\n]+)\*(?=[\s).,!?:;»"']|$)/gm, '$1$2')
    .replace(/~~([^~\n]+)~~/g, '$1')
    .replace(/\|\|([^|\n]+)\|\|/g, '$1')
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/`+/g, '');

  // Restore protected URLs
  out = out.replace(/\u0000VKURL(\d+)\u0000/g, (_m, idxStr) => urlPlaceholders[Number(idxStr)] || '');

  // Clean invisible/control junk & normalize spacing
  out = cleanInlineJunk(out)
    .replace(/^[ \t]+/gm, '')
    .replace(/[ \t]+$/gm, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  // Safety cap for VK wall.post text length
  if (out.length > maxLen) {
    out = `${out.slice(0, Math.max(0, maxLen - 3)).trimEnd()}...`;
  }

  // Dedupe & cap attachments at VK wall.post limit (10)
  const dedupedMedia = Array.from(new Set(extractedMedia)).slice(0, VK_MAX_ATTACHMENTS);

  return {
    text: out,
    mediaUrls: dedupedMedia,
    removedBlocks: Array.from(new Set(removedBlocks))
  };
}

/**
 * Strips Telegram HTML / Rich / Markdown markup cleanly to plain text acceptable by VK `wall.post`.
 * Preserves URLs (`Название: https://...`), line breaks, and emoji, and caps strictly at 16,350 characters.
 */
export function stripMarkupForVk(rawText: string, maxLen = VK_MAX_TEXT_LENGTH): string {
  return extractAndSanitizeForVk(rawText, [], maxLen).text;
}

/**
 * Cleans VK internal mention syntax (`[id123|Имя]`, `[club123|Название]`) into readable text.
 */
export function stripVkMarkupToText(rawText: string): string {
  return cleanInlineJunk(String(rawText || ''))
    .replace(/\[(?:id|club|public|event)\d+\|([^\]]+)\]/gi, '$1')
    .replace(/\[([^\]]+)\|(https?:\/\/[^\]]+)\]/gi, (_m, label, url) => formatExternalLink(label, url))
    .replace(/\r\n?/g, '\n')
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
