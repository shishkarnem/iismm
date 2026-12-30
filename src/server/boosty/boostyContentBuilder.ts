import { normalizeProTalkMediaUrl } from '../../constants/proTalkStorage';
import { isSafeExternalHttpUrl } from './boostyClient';

export type BoostyAccessLevel = 'public' | 'subscribers' | 'paid';

export const BOOSTY_LIMITS = {
  TITLE_MAX: 180,
  TEASER_RECOMMENDED: 260,
  TEASER_MAX: 600,
  TAGS_MAX: 10,
  TAG_MAX_LEN: 40,
  IMAGES_MAX: 20,
  SAFE_TEXT_CHARS: 20000,
  HARD_TEXT_CHARS: 60000
};

export interface BoostyBlock {
  type: 'text' | 'image' | 'link';
  content?: string;
  url?: string;
  title?: string;
}

export interface BoostyPayload {
  type: 'boosty_post';
  title: string;
  text: string;
  teaserText: string;
  images: string[];
  videoUrl?: string;
  tags: string[];
  accessLevel: BoostyAccessLevel;
  priceRub: number;
  disableComments: boolean;
  sourceUrl?: string;
  blocks: BoostyBlock[];
}

export interface BoostyConvertResult {
  title: string;
  bodyText: string;
  teaserText: string;
  plainText: string;
  images: string[];
  videoUrl: string;
  tags: string[];
  accessLevel: BoostyAccessLevel;
  priceRub: number;
  disableComments: boolean;
  sizeChars: number;
  warnings: string[];
  payload: BoostyPayload;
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

export function normalizeBoostyTags(rawTags: string | string[] | undefined): string[] {
  const source = Array.isArray(rawTags)
    ? rawTags
    : String(rawTags || '').split(/[,;\n#]+/g);

  const out: string[] = [];
  const seen = new Set<string>();
  for (const part of source) {
    const cleaned = String(part || '')
      .trim()
      .toLowerCase()
      .replace(/^#+/, '')
      .replace(/[^\p{L}\p{N}\s_-]+/gu, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, BOOSTY_LIMITS.TAG_MAX_LEN);
    if (!cleaned || cleaned.length < 2) continue;
    if (seen.has(cleaned)) continue;
    seen.add(cleaned);
    out.push(cleaned);
    if (out.length >= BOOSTY_LIMITS.TAGS_MAX) break;
  }
  return out;
}

function extractInlineTags(text: string): string[] {
  const matches = String(text || '').match(/#[\p{L}\p{N}_]{2,32}/gu) || [];
  return normalizeBoostyTags(matches);
}

/**
 * Converts Telegram Rich/HTML, VK/OK plain text, LJ/Dzen HTML, or Markdown
 * into a clean Boosty-ready post with title, teaser, blocks, images, and tags.
 */
export function buildBoostyPost(params: {
  title?: string;
  bodyText: string;
  teaserText?: string;
  coverUrl?: string;
  imageUrls?: string[];
  videoUrl?: string;
  linkUrl?: string;
  tags?: string | string[];
  accessLevel?: BoostyAccessLevel | string;
  priceRub?: number;
  disableComments?: boolean;
  sourceAttribution?: string;
}): BoostyConvertResult {
  const warnings: string[] = [];
  const images: string[] = [];
  const seenImages = new Set<string>();

  const pushImage = (raw: string) => {
    const normalized = normalizeProTalkMediaUrl(String(raw || '').trim()) || String(raw || '').trim();
    if (!normalized || !isSafeExternalHttpUrl(normalized)) return;
    if (/\.(mp4|mov|webm|m4v)(\?|#|$)/i.test(normalized)) return;
    if (seenImages.has(normalized)) return;
    if (images.length >= BOOSTY_LIMITS.IMAGES_MAX) {
      if (!warnings.some((w) => w.includes('20 изображений'))) {
        warnings.push('В Boosty рекомендовано до 20 изображений на пост — лишние пропущены.');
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

  // Extract inline Markdown images
  body = body.replace(/!\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, (_m, url: string) => {
    if (!/^tg:\/\//i.test(url)) pushImage(url);
    return '';
  });

  // Extract inline HTML <img>
  body = body.replace(/<img\b[^>]*src\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>/gi, (_m, a, b, c) => {
    pushImage(a || b || c || '');
    return '';
  });

  if (/<(?:script|style|iframe|object|embed)\b/i.test(body)) {
    warnings.push('Опасные HTML-теги (script/style/iframe) автоматически удалены.');
  }
  if (/<tg-button-row\b/i.test(body)) {
    warnings.push('Интерактивные кнопки Telegram убраны — в Boosty добавьте ссылки прямо в текст.');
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
    .replace(/<summary[^>]*>([\s\S]*?)<\/summary>/gi, '\n$1\n')
    .replace(/<\/?details[^>]*>/gi, '');

  // Convert HTML structure to clean readable text/links (Boosty editor supports paragraphs, lists, quotes, links)
  body = body
    .replace(/<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/gi, '\n\n$1\n\n')
    .replace(/<(?:strong|b)[^>]*>([\s\S]*?)<\/(?:strong|b)>/gi, '$1')
    .replace(/<(?:em|i)[^>]*>([\s\S]*?)<\/(?:em|i)>/gi, '$1')
    .replace(/<(?:s|del|strike)[^>]*>([\s\S]*?)<\/(?:s|del|strike)>/gi, '$1')
    .replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, '$1')
    .replace(/<blockquote[^>]*>([\s\S]*?)<\/blockquote>/gi, (_m, inner: string) =>
      `\n\n${inner
        .replace(/<[^>]+>/g, '')
        .trim()
        .split('\n')
        .map((line) => `«${line.trim()}»`)
        .join('\n')}\n\n`
    )
    .replace(/<a\b[^>]*href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a>/gi, (_m, a, b, c, inner: string) => {
      const rawHref = (a || b || c || '').trim();
      const label = inner.replace(/<[^>]+>/g, '').trim();
      if (!rawHref || !isSafeExternalHttpUrl(rawHref)) return label;
      const cleanHref = stripUtmParams(rawHref);
      return label && label !== cleanHref ? `${label} (${cleanHref})` : cleanHref;
    })
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, '• $1\n')
    .replace(/<\/?(?:ul|ol)[^>]*>/gi, '\n')
    .replace(/<hr\s*\/?>/gi, '\n———\n')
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

  // Strip remaining unknown HTML tags & decode entities
  body = decodeHtmlEntities(body.replace(/<[^>]+>/g, ''));

  // Convert Markdown links to clean readable "label (url)" & drop unsafe schemes / tg://
  body = body.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label: string, url: string) => {
    if (!isSafeExternalHttpUrl(url)) return label;
    const clean = stripUtmParams(url);
    return label && label !== clean ? `${label} (${clean})` : clean;
  });
  body = body.replace(/tg:\/\/[^\s)]+/gi, '');

  // Clean Markdown headings/emphasis markers for crisp Boosty paste
  body = body
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  // Resolve title
  const firstLine = body.split('\n').map((l) => l.trim()).find(Boolean) || '';
  const rawTitle = String(params.title || firstLine || 'Новый пост для Boosty').trim();
  if (rawTitle.length > BOOSTY_LIMITS.TITLE_MAX) {
    warnings.push(`Заголовок сокращён до ${BOOSTY_LIMITS.TITLE_MAX} символов по правилам Boosty.`);
  }
  const title = trimOnWordBoundary(rawTitle.replace(/[\r\n]+/g, ' '), BOOSTY_LIMITS.TITLE_MAX);

  // Source attribution
  const cleanLink = params.linkUrl && isSafeExternalHttpUrl(params.linkUrl) ? stripUtmParams(params.linkUrl) : '';
  if (params.sourceAttribution && cleanLink && !body.includes(cleanLink)) {
    body = `${body}\n\n${params.sourceAttribution}: ${cleanLink}`.trim();
  }

  // Video link
  const videoCandidate = String(params.videoUrl || '').trim();
  const videoUrl = isSafeExternalHttpUrl(videoCandidate) ? stripUtmParams(videoCandidate) : '';
  if (videoUrl && !body.includes(videoUrl)) {
    body = `${body}\n\nВидео: ${videoUrl}`.trim();
  }

  // Normalize tags
  let tags = normalizeBoostyTags(params.tags);
  if (tags.length === 0) {
    tags = extractInlineTags(params.bodyText);
  }
  const rawTagCount = Array.isArray(params.tags)
    ? params.tags.filter(Boolean).length
    : String(params.tags || '').split(/[,;\n#]+/g).filter((x) => x.trim().length >= 2).length;
  if (rawTagCount > BOOSTY_LIMITS.TAGS_MAX) {
    warnings.push(`Оставлены первые ${BOOSTY_LIMITS.TAGS_MAX} тегов (лимит Boosty).`);
  }

  // Access level & price
  const accessLevel: BoostyAccessLevel =
    params.accessLevel === 'subscribers' || params.accessLevel === 'paid'
      ? params.accessLevel
      : 'public';
  const rawPrice = Number(params.priceRub || 0);
  const priceRub =
    accessLevel === 'paid' && Number.isFinite(rawPrice) && rawPrice > 0
      ? Math.min(100000, Math.round(rawPrice))
      : 0;
  if (accessLevel === 'paid' && priceRub === 0) {
    warnings.push('Для разовой покупки укажите цену в рублях (например, 199 ₽).');
  }

  // Auto-generate teaser for subscribers/paid posts if empty
  const explicitTeaser = String(params.teaserText || '').trim();
  const rawTeaser = explicitTeaser
    ? explicitTeaser
    : accessLevel !== 'public'
    ? body.split(/\n\n+/)[0] || body.slice(0, BOOSTY_LIMITS.TEASER_RECOMMENDED)
    : '';
  const teaserText = rawTeaser ? trimOnWordBoundary(rawTeaser, BOOSTY_LIMITS.TEASER_MAX) : '';
  if (explicitTeaser.length > BOOSTY_LIMITS.TEASER_MAX) {
    warnings.push(`Тизер сокращён до ${BOOSTY_LIMITS.TEASER_MAX} символов.`);
  }

  // Text length check
  const sizeChars = body.length;
  if (sizeChars > BOOSTY_LIMITS.HARD_TEXT_CHARS) {
    warnings.push(`Очень длинный текст (${sizeChars} симв.) — лучше разбить на 2 поста Boosty.`);
  } else if (sizeChars > BOOSTY_LIMITS.SAFE_TEXT_CHARS) {
    warnings.push(`Объёмный лонгрид (${sizeChars} симв.) — проверьте удобство чтения на мобильных.`);
  }

  // Build Boosty-style blocks array for Webhook bridges
  const blocks: BoostyBlock[] = [];
  for (const img of images) {
    blocks.push({ type: 'image', url: img });
  }
  const paragraphs = body.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  for (const p of paragraphs) {
    blocks.push({ type: 'text', content: p });
  }
  if (videoUrl) {
    blocks.push({ type: 'link', url: videoUrl, title: 'Видео' });
  }

  const disableComments = Boolean(params.disableComments);
  const payload: BoostyPayload = {
    type: 'boosty_post',
    title,
    text: body,
    teaserText,
    images,
    videoUrl: videoUrl || undefined,
    tags,
    accessLevel,
    priceRub,
    disableComments,
    sourceUrl: cleanLink || undefined,
    blocks
  };

  const plainText = body.replace(/\s+/g, ' ').trim().slice(0, 4000);
  const tagsLine = tags.length ? `\n\nТеги: ${tags.join(', ')}` : '';
  const teaserBlock =
    teaserText && accessLevel !== 'public'
      ? `\n\n--- Тизер (виден всем) ---\n${teaserText}\n--- Полный пост ---`
      : '';
  const copyBundle = `${title}${teaserBlock}\n\n${body}${tagsLine}`.trim();

  return {
    title,
    bodyText: body,
    teaserText,
    plainText,
    images,
    videoUrl,
    tags,
    accessLevel,
    priceRub,
    disableComments,
    sizeChars,
    warnings,
    payload,
    copyBundle
  };
}
