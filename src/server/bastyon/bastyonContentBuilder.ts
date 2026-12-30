import { normalizeProTalkMediaUrl } from '../../constants/proTalkStorage';
import { isSafeExternalHttpUrl } from './bastyonRpc';

export const BASTYON_LIMITS = {
  CAPTION_RECOMMENDED: 100,
  CAPTION_MAX: 140,
  TAGS_MAX: 5,
  TAG_MAX_LEN: 32,
  IMAGES_MAX: 10,
  SAFE_BYTES: 32 * 1024,
  HARD_BYTES: 60 * 1024
};

export interface BastyonSharePayload {
  type: 'share';
  caption: string;
  message: string;
  images: string[];
  tags: string[];
  lang: 'ru' | 'en';
  url?: string;
  settings: {
    v: string;
    repost: boolean;
  };
}

export interface BastyonConvertResult {
  caption: string;
  message: string;
  plainText: string;
  images: string[];
  videoUrl: string;
  tags: string[];
  lang: 'ru' | 'en';
  sizeBytes: number;
  warnings: string[];
  sharePayload: BastyonSharePayload;
  copyBundle: string;
}

function stripUtmParams(rawUrl: string): string {
  const clean = String(rawUrl || '').trim();
  if (!clean) return '';
  try {
    const u = new URL(clean);
    const toDelete: string[] = [];
    u.searchParams.forEach((_v, k) => {
      if (/^utm_/i.test(k) || /^(fbclid|yclid|gclid|ref)$/i.test(k)) toDelete.push(k);
    });
    for (const k of toDelete) u.searchParams.delete(k);
    return u.toString();
  } catch {
    return clean;
  }
}

function decodeHtmlEntities(text: string): string {
  return String(text || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

function trimOnWordBoundary(text: string, maxLen: number): string {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  const sliced = clean.slice(0, maxLen - 1);
  const lastSpace = sliced.lastIndexOf(' ');
  const cut = lastSpace > maxLen * 0.6 ? sliced.slice(0, lastSpace) : sliced;
  return `${cut.trim()}…`;
}

export function normalizeBastyonTags(rawTags: string | string[] | undefined): string[] {
  const source = Array.isArray(rawTags)
    ? rawTags
    : String(rawTags || '')
        .split(/[,;\n#]+/g);

  const out: string[] = [];
  const seen = new Set<string>();
  for (const part of source) {
    const cleaned = String(part || '')
      .trim()
      .toLowerCase()
      .replace(/^#+/, '')
      .replace(/[^\p{L}\p{N}_-]+/gu, '')
      .replace(/^[-_]+|[-_]+$/g, '')
      .slice(0, BASTYON_LIMITS.TAG_MAX_LEN);
    if (!cleaned || cleaned.length < 2) continue;
    if (seen.has(cleaned)) continue;
    seen.add(cleaned);
    out.push(cleaned);
    if (out.length >= BASTYON_LIMITS.TAGS_MAX) break;
  }
  return out;
}

function extractInlineTags(text: string): string[] {
  const matches = String(text || '').match(/#[\p{L}\p{N}_]{2,32}/gu) || [];
  return normalizeBastyonTags(matches);
}

/**
 * Converts HTML, Markdown, and Telegram Rich content into clean Bastyon-compliant Markdown.
 * Follows Pocketnet/Bastyon rules: no scripts/iframes/TG widgets, clean links (no UTM/tg://),
 * max 5 normalized tags, up to 10 deduplicated HTTPS/HTTP images, title <= 140 chars.
 */
export function buildBastyonPost(params: {
  title?: string;
  bodyText: string;
  coverUrl?: string;
  imageUrls?: string[];
  videoUrl?: string;
  linkUrl?: string;
  tags?: string | string[];
  lang?: 'ru' | 'en' | string;
  sourceAttribution?: string;
}): BastyonConvertResult {
  const warnings: string[] = [];
  const images: string[] = [];
  const seenImages = new Set<string>();

  const pushImage = (raw: string) => {
    const normalized = normalizeProTalkMediaUrl(String(raw || '').trim()) || String(raw || '').trim();
    if (!normalized || !isSafeExternalHttpUrl(normalized)) return;
    if (/\.(mp4|mov|webm|m4v)(\?|#|$)/i.test(normalized)) return;
    if (seenImages.has(normalized)) return;
    if (images.length >= BASTYON_LIMITS.IMAGES_MAX) {
      if (!warnings.some((w) => w.includes('10 изображений'))) {
        warnings.push('В Bastyon можно прикрепить до 10 изображений — лишние пропущены.');
      }
      return;
    }
    seenImages.add(normalized);
    images.push(normalized);
  };

  if (params.coverUrl) pushImage(params.coverUrl);
  if (Array.isArray(params.imageUrls)) {
    for (const u of params.imageUrls) pushImage(u);
  }

  let body = String(params.bodyText || '');

  // Extract inline Markdown images before stripping
  body = body.replace(/!\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, (_m, url: string) => {
    if (!/^tg:\/\//i.test(url)) pushImage(url);
    return '';
  });

  // Extract inline HTML <img> URLs before stripping
  body = body.replace(/<img\b[^>]*src\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>/gi, (_m, a, b, c) => {
    const url = a || b || c || '';
    pushImage(url);
    return '';
  });

  // Drop scripts, styles, iframes, Telegram button rows, LJ-cuts
  if (/<(?:script|style|iframe|object|embed)\b/i.test(body)) {
    warnings.push('Опасные HTML-теги (script/style/iframe) автоматически удалены по правилам Bastyon.');
  }
  body = body
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, '')
    .replace(/<object[\s\S]*?<\/object>/gi, '')
    .replace(/<embed[^>]*>/gi, '')
    .replace(/<tg-button-row\b[^>]*>[\s\S]*?<\/tg-button-row>/gi, '')
    .replace(/<p\s+class="tg-buttons"[^>]*>[\s\S]*?<\/p>/gi, '')
    .replace(/<\/?(?:tg-slideshow|tg-collage|tg-spoiler|tg-emoji|tg-button|lj-cut|lj-user|lj-comm)\b[^>]*>/gi, '')
    .replace(/<summary[^>]*>([\s\S]*?)<\/summary>/gi, '\n### $1\n')
    .replace(/<\/?details[^>]*>/gi, '');

  // Convert common HTML tags to clean Bastyon Markdown
  body = body
    .replace(/<h1[^>]*>([\s\S]*?)<\/h1>/gi, '\n\n## $1\n\n')
    .replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, '\n\n## $1\n\n')
    .replace(/<h[3-6][^>]*>([\s\S]*?)<\/h[3-6]>/gi, '\n\n### $1\n\n')
    .replace(/<(?:strong|b)[^>]*>([\s\S]*?)<\/(?:strong|b)>/gi, '**$1**')
    .replace(/<(?:em|i)[^>]*>([\s\S]*?)<\/(?:em|i)>/gi, '*$1*')
    .replace(/<(?:s|del|strike)[^>]*>([\s\S]*?)<\/(?:s|del|strike)>/gi, '~~$1~~')
    .replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, '`$1`')
    .replace(/<blockquote[^>]*>([\s\S]*?)<\/blockquote>/gi, (_m, inner: string) =>
      `\n\n${inner
        .replace(/<[^>]+>/g, '')
        .trim()
        .split('\n')
        .map((line) => `> ${line.trim()}`)
        .join('\n')}\n\n`
    )
    .replace(/<a\b[^>]*href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a>/gi, (_m, a, b, c, inner: string) => {
      const rawHref = (a || b || c || '').trim();
      const label = inner.replace(/<[^>]+>/g, '').trim() || rawHref;
      if (!rawHref || !isSafeExternalHttpUrl(rawHref)) return label;
      const cleanHref = stripUtmParams(rawHref);
      return `[${label}](${cleanHref})`;
    })
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, '- $1\n')
    .replace(/<\/?(?:ul|ol)[^>]*>/gi, '\n')
    .replace(/<hr\s*\/?>/gi, '\n---\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<p[^>]*>/gi, '')
    .replace(/<tr[^>]*>([\s\S]*?)<\/tr>/gi, (_m, row: string) => {
      const cells = Array.from(row.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)).map((cm) =>
        cm[1].replace(/<[^>]+>/g, '').trim()
      );
      return cells.length ? `${cells.join(' | ')}\n` : '';
    })
    .replace(/<\/?(?:table|thead|tbody|tfoot|div|span|font|section|article|header|footer|aside|main|nav|figure|figcaption|u|ins|mark)\b[^>]*>/gi, '');

  // Strip any remaining unknown HTML tags safely
  body = body.replace(/<[^>]+>/g, '');
  body = decodeHtmlEntities(body);

  // Strip UTM params from Markdown links & drop unsafe schemes
  body = body.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label: string, url: string) => {
    if (!isSafeExternalHttpUrl(url)) return label;
    return `[${label}](${stripUtmParams(url)})`;
  });

  // Remove tg:// bare links
  body = body.replace(/tg:\/\/[^\s)]+/gi, '');

  // Normalize whitespace & line breaks
  body = body
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  // Resolve clean caption / title
  const firstLinePlain = body
    .split('\n')
    .map((l) => l.replace(/^[#>*\s-]+/, '').trim())
    .find(Boolean) || '';
  const rawTitle = String(params.title || firstLinePlain || 'Публикация').trim();
  if (rawTitle.length > BASTYON_LIMITS.CAPTION_MAX) {
    warnings.push(`Заголовок сокращён до ${BASTYON_LIMITS.CAPTION_MAX} символов по правилам Bastyon.`);
  }
  const caption = trimOnWordBoundary(rawTitle.replace(/[\r\n]+/g, ' '), BASTYON_LIMITS.CAPTION_MAX);

  // Avoid duplicating exact title as first heading line
  const norm = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
  const titleNorm = norm(caption);
  if (titleNorm) {
    body = body.replace(/^#{1,3}\s+([^\n]+)\n+/, (m, heading: string) =>
      norm(heading) === titleNorm ? '' : m
    );
  }

  // Optional source attribution
  const cleanLink = params.linkUrl && isSafeExternalHttpUrl(params.linkUrl) ? stripUtmParams(params.linkUrl) : '';
  if (params.sourceAttribution && cleanLink && !body.includes(cleanLink)) {
    body = `${body}\n\n*${params.sourceAttribution}:* [${cleanLink}](${cleanLink})`.trim();
  }

  // Tags (explicit first, fallback to hashtags found in text)
  let tags = normalizeBastyonTags(params.tags);
  if (tags.length === 0) {
    tags = extractInlineTags(params.bodyText);
  }
  const rawTagCount = Array.isArray(params.tags)
    ? params.tags.filter(Boolean).length
    : String(params.tags || '')
        .split(/[,;\n#]+/g)
        .filter((x) => x.trim().length >= 2).length;
  if (rawTagCount > BASTYON_LIMITS.TAGS_MAX) {
    warnings.push(`Оставлены первые ${BASTYON_LIMITS.TAGS_MAX} тегов (лимит Bastyon).`);
  }

  // Optional direct video URL
  const videoCandidate = String(params.videoUrl || '').trim();
  const videoUrl = isSafeExternalHttpUrl(videoCandidate) ? stripUtmParams(videoCandidate) : '';
  if (videoUrl && !body.includes(videoUrl)) {
    body = `${body}\n\n[Смотреть видео](${videoUrl})`.trim();
  }

  const lang: 'ru' | 'en' = params.lang === 'en' ? 'en' : 'ru';
  const sharePayload: BastyonSharePayload = {
    type: 'share',
    caption,
    message: body,
    images,
    tags,
    lang,
    url: cleanLink || videoUrl || undefined,
    settings: {
      v: 'a',
      repost: false
    }
  };

  const sizeBytes = Buffer.byteLength(JSON.stringify(sharePayload), 'utf8');
  if (sizeBytes > BASTYON_LIMITS.HARD_BYTES) {
    warnings.push(
      `Размер поста (${Math.round(sizeBytes / 1024)} КБ) превышает лимит транзакции Pocketnet (~60 КБ). Сократите текст.`
    );
  } else if (sizeBytes > BASTYON_LIMITS.SAFE_BYTES) {
    warnings.push(
      `Объёмный пост (${Math.round(sizeBytes / 1024)} КБ) — рекомендуем укладываться в 32 КБ для быстрой публикации в блокчейн.`
    );
  }

  const plainText = body
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1')
    .replace(/[*_~`#>]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 4000);

  const tagsLine = tags.length ? `\n\n${tags.map((t) => `#${t}`).join(' ')}` : '';
  const copyBundle = `${caption}\n\n${body}${tagsLine}`.trim();

  return {
    caption,
    message: body,
    plainText,
    images,
    videoUrl,
    tags,
    lang,
    sizeBytes,
    warnings,
    sharePayload,
    copyBundle
  };
}
