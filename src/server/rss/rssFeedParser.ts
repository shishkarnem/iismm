import crypto from 'crypto';

export interface ParsedRssItem {
  guid: string;
  title: string;
  description: string;
  plainDescription: string;
  formattedHtml: string;
  formattedMarkdown: string;
  link: string;
  pubDateIso: string;
  pubDateMs: number;
  hasPubDate: boolean;
  author: string;
  categories: string[];
  mediaUrls: string[];
  feedUrl: string;
  feedTitle: string;
  contentHash: string;
}

export interface RssFeedFetchResult {
  feedUrl: string;
  feedTitle: string;
  notModified?: boolean;
  etag?: string;
  lastModified?: string;
  items: ParsedRssItem[];
  error?: string;
}

function decodeXmlEntities(input: string): string {
  if (!input) return '';
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&nbsp;/gi, ' ')
    .replace(/&mdash;/gi, '—')
    .replace(/&ndash;/gi, '–')
    .replace(/&laquo;/gi, '«')
    .replace(/&raquo;/gi, '»')
    .replace(/&hellip;/gi, '...')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;|&#039;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&');
}

function stripHtmlToReadableText(rawHtml: string): string {
  const decoded = decodeXmlEntities(rawHtml);
  const withBreaks = decoded
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|blockquote|h[1-6]|tr)>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, '');

  return withBreaks
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function htmlToTelegramHtml(rawHtml: string): string {
  const decoded = decodeXmlEntities(rawHtml);
  if (!decoded.trim()) return '';
  let text = decoded
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<img\b[^>]*>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<hr\s*\/?>/gi, '\n———\n')
    .replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_, _lvl, inner) => {
      const clean = stripHtmlToReadableText(inner);
      return clean ? `\n<b>${clean}</b>\n` : '';
    })
    .replace(/<strong\b[^>]*>([\s\S]*?)<\/strong>/gi, '<b>$1</b>')
    .replace(/<b\b[^>]*>([\s\S]*?)<\/b>/gi, '<b>$1</b>')
    .replace(/<em\b[^>]*>([\s\S]*?)<\/em>/gi, '<i>$1</i>')
    .replace(/<i\b[^>]*>([\s\S]*?)<\/i>/gi, '<i>$1</i>')
    .replace(/<u\b[^>]*>([\s\S]*?)<\/u>/gi, '<u>$1</u>')
    .replace(/<(?:s|strike|del)\b[^>]*>([\s\S]*?)<\/(?:s|strike|del)>/gi, '<s>$1</s>')
    .replace(/<blockquote\b[^>]*>([\s\S]*?)<\/blockquote>/gi, '<blockquote>$1</blockquote>')
    .replace(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, href, inner) => {
      const cleanInner = stripHtmlToReadableText(inner);
      return cleanInner ? `<a href="${href}">${cleanInner}</a>` : href;
    })
    .replace(/<li\b[^>]*>/gi, '\n• ')
    .replace(/<\/(?:li|p|div|tr|ul|ol)>/gi, '\n')
    .replace(/<p\b[^>]*>/gi, '')
    .replace(/<div\b[^>]*>/gi, '')
    .replace(/<(?!(?:\/?(?:b|i|u|s|code|pre|blockquote|tg-spoiler)\b|\/?a(?:\s|>)))[^>]+>/gi, '');

  return text
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function htmlToRichMarkdown(rawHtml: string): string {
  const decoded = decodeXmlEntities(rawHtml);
  if (!decoded.trim()) return '';
  let text = decoded
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<img\b[^>]*>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<hr\s*\/?>/gi, '\n\n---\n\n')
    .replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_, _lvl, inner) => {
      const clean = stripHtmlToReadableText(inner);
      return clean ? `\n\n## ${clean}\n\n` : '';
    })
    .replace(/<(?:b|strong)\b[^>]*>([\s\S]*?)<\/(?:b|strong)>/gi, '**$1**')
    .replace(/<(?:i|em)\b[^>]*>([\s\S]*?)<\/(?:i|em)>/gi, '*$1*')
    .replace(/<(?:s|strike|del)\b[^>]*>([\s\S]*?)<\/(?:s|strike|del)>/gi, '~~$1~~')
    .replace(/<blockquote\b[^>]*>([\s\S]*?)<\/blockquote>/gi, (_, inner) => {
      const clean = stripHtmlToReadableText(inner);
      return clean
        ? `\n\n${clean
            .split('\n')
            .map((line) => `> ${line}`)
            .join('\n')}\n\n`
        : '';
    })
    .replace(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, href, inner) => {
      const cleanInner = stripHtmlToReadableText(inner) || href;
      return `[${cleanInner}](${href})`;
    })
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<\/(?:li|p|div|tr|ul|ol)>/gi, '\n\n')
    .replace(/<[^>]+>/g, '');

  return text
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function extractTagInner(block: string, tagNames: string[]): string {
  for (const tag of tagNames) {
    const escTag = tag.replace(':', '\\:');
    const rx = new RegExp(`<${escTag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escTag}>`, 'i');
    const match = block.match(rx);
    if (match && match[1]) {
      const val = decodeXmlEntities(match[1]).trim();
      if (val) return val;
    }
  }
  return '';
}

function extractBestBodyHtml(block: string): string {
  const candidates: Array<{ raw: string; plainLen: number }> = [];
  for (const tag of ['yandex:full-text', 'content:encoded', 'content', 'description', 'summary']) {
    const escTag = tag.replace(':', '\\:');
    const rx = new RegExp(`<${escTag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escTag}>`, 'i');
    const match = block.match(rx);
    if (match && match[1]) {
      const decoded = decodeXmlEntities(match[1]).trim();
      if (decoded) {
        const plainLen = stripHtmlToReadableText(decoded).length;
        candidates.push({ raw: decoded, plainLen });
      }
    }
  }
  if (candidates.length === 0) return '';
  candidates.sort((a, b) => b.plainLen - a.plainLen);
  return candidates[0].raw;
}

function extractAllTagInners(block: string, tagName: string): string[] {
  const escTag = tagName.replace(':', '\\:');
  const rx = new RegExp(`<${escTag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escTag}>`, 'gi');
  const results: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = rx.exec(block)) !== null) {
    const clean = stripHtmlToReadableText(m[1] || '');
    if (clean) results.push(clean);
  }
  return results;
}

export function isJunkRssMediaUrl(rawUrl: string): boolean {
  const u = String(rawUrl || '').trim();
  if (!u || !/^https?:\/\//i.test(u)) return true;
  if (
    /(?:pixel|spacer|1x1|0x0|counter|top100|mc\.yandex|yadro\.ru|tns-counter|liveinternet|hotlog|openstat|spylog|doubleclick|adfox|an\.yandex|googlesyndication|googletagmanager|google-analytics|facebook\.com\/tr|vk\.com\/rtrg|stat\.|analytics|telemetry|beacon|favicon|\.ico(?:\?|$)|\.svg(?:\?|$)|anekdot\.ru\/r\/|\/r\/\?|sprite|badge|logo|avatar|icon)/i.test(
      u
    )
  ) {
    return true;
  }
  if (/[?&](?:w|width|h|height|size)=(?:1|0|1x1|0x0)(?:&|$)/i.test(u)) {
    return true;
  }
  return false;
}

function hasTinyImgDimensions(attrs: string): boolean {
  const wMatch = attrs.match(/\bwidth=["']?(\d+)/i);
  const hMatch = attrs.match(/\bheight=["']?(\d+)/i);
  if (wMatch && Number(wMatch[1]) > 0 && Number(wMatch[1]) <= 24) return true;
  if (hMatch && Number(hMatch[1]) > 0 && Number(hMatch[1]) <= 24) return true;
  const styleTiny = attrs.match(/\b(?:width|height)\s*:\s*(\d+)px/gi);
  if (styleTiny && styleTiny.some((part) => Number(part.match(/\d+/)?.[0] || 99) <= 24)) {
    return true;
  }
  return false;
}

function extractMediaUrlsFromItemBlock(block: string, rawDescriptionHtml: string): string[] {
  const urls: string[] = [];
  const pushUrl = (raw?: string) => {
    const u = decodeXmlEntities(String(raw || '')).trim();
    if (isJunkRssMediaUrl(u)) return;
    if (!urls.includes(u)) urls.push(u);
  };

  // <enclosure url="..." type="image/..." /> or video
  const encRx = /<(?:enclosure|media:content|media:thumbnail)\b([^>]*)>/gi;
  let em: RegExpExecArray | null;
  while ((em = encRx.exec(block)) !== null) {
    const attrs = em[1] || '';
    if (hasTinyImgDimensions(attrs)) continue;
    const urlMatch = attrs.match(/\burl=["']([^"']+)["']/i);
    const typeMatch = attrs.match(/\btype=["']([^"']+)["']/i);
    const mediaUrl = urlMatch?.[1] || '';
    const mediaType = (typeMatch?.[1] || '').toLowerCase();
    if (
      mediaUrl &&
      (!mediaType || mediaType.startsWith('image/') || mediaType.startsWith('video/'))
    ) {
      pushUrl(mediaUrl);
    }
  }

  // Fallback <img src="..."> inside description or content:encoded
  const htmlSources = [rawDescriptionHtml, block];
  for (const src of htmlSources) {
    const imgRx = /<img\b([^>]+)>/gi;
    let im: RegExpExecArray | null;
    while ((im = imgRx.exec(src)) !== null) {
      const attrs = im[1] || '';
      if (hasTinyImgDimensions(attrs)) continue;
      const srcM =
        attrs.match(/\bdata-(?:original|src|lazy-src)=["']([^"']+)["']/i) ||
        attrs.match(/\bsrc=["']([^"']+)["']/i);
      if (srcM?.[1]) pushUrl(srcM[1]);
    }
  }

  return urls.slice(0, 10);
}

function extractAtomLink(block: string): string {
  const relAlt = block.match(/<link\b[^>]*rel=["']alternate["'][^>]*href=["']([^"']+)["'][^>]*\/?>/i);
  if (relAlt?.[1]) return decodeXmlEntities(relAlt[1]).trim();
  const anyHref = block.match(/<link\b[^>]*href=["']([^"']+)["'][^>]*\/?>/i);
  if (anyHref?.[1]) return decodeXmlEntities(anyHref[1]).trim();
  return extractTagInner(block, ['link']);
}

export function parseRssPubDateMs(rawDate: string): { pubDateMs: number; pubDateIso: string; hasPubDate: boolean } {
  const clean = stripHtmlToReadableText(String(rawDate || '')).trim();
  if (!clean) return { pubDateMs: 0, pubDateIso: '', hasPubDate: false };

  const directMs = Date.parse(clean);
  if (Number.isFinite(directMs) && directMs > 0) {
    return { pubDateMs: directMs, pubDateIso: new Date(directMs).toISOString(), hasPubDate: true };
  }

  // Handle "DD.MM.YYYY" or "DD.MM.YYYY HH:mm(:ss)?" (default MSK +03:00)
  const ruMatch = clean.match(/^(\d{2})\.(\d{2})\.(\d{4})(?:[,\sT]+(\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (ruMatch) {
    const [, dd, mm, yyyy, hh = '00', min = '00', ss = '00'] = ruMatch;
    const ms = Date.parse(`${yyyy}-${mm}-${dd}T${hh}:${min}:${ss}+03:00`);
    if (Number.isFinite(ms) && ms > 0) {
      return { pubDateMs: ms, pubDateIso: new Date(ms).toISOString(), hasPubDate: true };
    }
  }

  // Handle "YYYY-MM-DD HH:mm:ss" without TZ
  const sqlMatch = clean.match(/^(\d{4})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (sqlMatch) {
    const [, yyyy, mm, dd, hh, min, ss = '00'] = sqlMatch;
    const ms = Date.parse(`${yyyy}-${mm}-${dd}T${hh}:${min}:${ss}+03:00`);
    if (Number.isFinite(ms) && ms > 0) {
      return { pubDateMs: ms, pubDateIso: new Date(ms).toISOString(), hasPubDate: true };
    }
  }

  return { pubDateMs: 0, pubDateIso: '', hasPubDate: false };
}

export function parseRssXmlString(xml: string, feedUrl: string): { feedTitle: string; items: ParsedRssItem[] } {
  const cleanXml = String(xml || '').trim();
  if (!cleanXml) return { feedTitle: feedUrl, items: [] };

  const headerPart = cleanXml.split(/<(?:item|entry)\b/i)[0] || cleanXml.slice(0, 1500);
  const feedTitle =
    stripHtmlToReadableText(extractTagInner(headerPart, ['title'])) ||
    (() => {
      try {
        return new URL(feedUrl).hostname;
      } catch {
        return feedUrl;
      }
    })();

  const isAtom = !/<item\b/i.test(cleanXml) && /<entry\b/i.test(cleanXml);
  const itemRx = isAtom ? /<entry\b[\s\S]*?<\/entry>/gi : /<item\b[\s\S]*?<\/item>/gi;
  const blocks = cleanXml.match(itemRx) || [];

  const items: ParsedRssItem[] = [];
  for (const block of blocks) {
    const title = stripHtmlToReadableText(extractTagInner(block, ['title']));
    const rawContent = extractBestBodyHtml(block);
    const plainDescription = stripHtmlToReadableText(rawContent);
    const formattedHtml = htmlToTelegramHtml(rawContent) || plainDescription;
    const formattedMarkdown = htmlToRichMarkdown(rawContent) || plainDescription;
    const link = isAtom ? extractAtomLink(block) : extractTagInner(block, ['link', 'guid']);
    const rawGuid = extractTagInner(block, ['guid', 'id']) || link || `${feedUrl}:${title}`;
    const rawDate = extractTagInner(block, ['pubDate', 'dc:date', 'published', 'updated']);
    const { pubDateMs, pubDateIso, hasPubDate } = parseRssPubDateMs(rawDate);
    const author = stripHtmlToReadableText(
      extractTagInner(block, ['dc:creator', 'author', 'name'])
    );
    const categories = extractAllTagInners(block, 'category');
    const mediaUrls = extractMediaUrlsFromItemBlock(block, rawContent);

    if (!title && !plainDescription && mediaUrls.length === 0) continue;

    const normBody = `${title} ${plainDescription}`.toLowerCase().replace(/\s+/g, ' ').trim();
    const contentHash = crypto.createHash('sha256').update(normBody).digest('hex');

    items.push({
      guid: rawGuid.slice(0, 500),
      title,
      description: plainDescription,
      plainDescription,
      formattedHtml,
      formattedMarkdown,
      link,
      pubDateIso,
      pubDateMs,
      hasPubDate,
      author,
      categories,
      mediaUrls,
      feedUrl,
      feedTitle,
      contentHash
    });
  }

  items.sort((a, b) => (b.pubDateMs || 0) - (a.pubDateMs || 0));
  return { feedTitle, items };
}

export async function fetchSingleRssFeed(
  feedUrl: string,
  options?: { etag?: string; lastModified?: string; timeoutMs?: number }
): Promise<RssFeedFetchResult> {
  const cleanUrl = String(feedUrl || '').trim();
  if (!/^https?:\/\//i.test(cleanUrl)) {
    return { feedUrl: cleanUrl, feedTitle: cleanUrl, items: [], error: 'Некорректная ссылка Rss' };
  }

  try {
    const headers: Record<string, string> = {
      'User-Agent': 'Mozilla/5.0 (compatible; FeedReader/1.0; +https://iismm.ru)',
      Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.8'
    };
    if (options?.etag) headers['If-None-Match'] = options.etag;
    if (options?.lastModified) headers['If-Modified-Since'] = options.lastModified;

    const res = await fetch(cleanUrl, {
      method: 'GET',
      headers,
      redirect: 'follow',
      signal: AbortSignal.timeout(options?.timeoutMs || 12000)
    });

    if (res.status === 304) {
      return {
        feedUrl: cleanUrl,
        feedTitle: cleanUrl,
        notModified: true,
        etag: options?.etag,
        lastModified: options?.lastModified,
        items: []
      };
    }

    if (!res.ok) {
      return {
        feedUrl: cleanUrl,
        feedTitle: cleanUrl,
        items: [],
        error: `Сервер вернул HTTP ${res.status}`
      };
    }

    const xml = await res.text();
    const parsed = parseRssXmlString(xml, cleanUrl);
    return {
      feedUrl: cleanUrl,
      feedTitle: parsed.feedTitle,
      etag: res.headers.get('etag') || undefined,
      lastModified: res.headers.get('last-modified') || undefined,
      items: parsed.items
    };
  } catch (err: any) {
    return {
      feedUrl: cleanUrl,
      feedTitle: cleanUrl,
      items: [],
      error: err?.message || 'Ошибка загрузки Rss-ленты'
    };
  }
}

export async function fetchAndMergeRssFeeds(urls: string[]): Promise<{
  items: ParsedRssItem[];
  feedErrors: Array<{ url: string; error: string }>;
  feedsMeta: Array<{ url: string; title: string; count: number }>;
}> {
  const cleanUrls = Array.from(
    new Set(urls.map((u) => String(u || '').trim()).filter((u) => /^https?:\/\//i.test(u)))
  ).slice(0, 10);

  const results = await Promise.all(cleanUrls.map((u) => fetchSingleRssFeed(u)));
  const allItems: ParsedRssItem[] = [];
  const feedErrors: Array<{ url: string; error: string }> = [];
  const feedsMeta: Array<{ url: string; title: string; count: number }> = [];

  for (const r of results) {
    if (r.error) {
      feedErrors.push({ url: r.feedUrl, error: r.error });
    } else {
      feedsMeta.push({ url: r.feedUrl, title: r.feedTitle, count: r.items.length });
      allItems.push(...r.items);
    }
  }

  allItems.sort((a, b) => b.pubDateMs - a.pubDateMs);
  return { items: allItems, feedErrors, feedsMeta };
}

function collectJsonLdArticleStrings(node: any, out: { body: string[]; desc: string[] }) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    node.forEach((el) => collectJsonLdArticleStrings(el, out));
    return;
  }
  if (typeof node.articleBody === 'string' && node.articleBody.trim()) {
    out.body.push(stripHtmlToReadableText(node.articleBody));
  }
  if (typeof node.description === 'string' && node.description.trim()) {
    out.desc.push(stripHtmlToReadableText(node.description));
  }
  if (Array.isArray(node['@graph'])) {
    collectJsonLdArticleStrings(node['@graph'], out);
  }
}

export function extractArticleDetailsFromHtml(
  html: string,
  pageUrl: string
): {
  paragraphs: string[];
  extraMediaUrls: string[];
} {
  const cleanHtml = String(html || '');
  if (!cleanHtml.trim()) return { paragraphs: [], extraMediaUrls: [] };

  const jsonLdOut = { body: [] as string[], desc: [] as string[] };
  const ldRx = /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let ldM: RegExpExecArray | null;
  while ((ldM = ldRx.exec(cleanHtml)) !== null) {
    try {
      const parsed = JSON.parse(ldM[1].trim());
      collectJsonLdArticleStrings(parsed, jsonLdOut);
    } catch {}
  }

  // Prefer focused article containers first, then fallback to meaningful <p> tags
  const focusedMatches =
    cleanHtml.match(/<p\b[^>]*class=["'][^"']*(?:topic-body__content-text|article__text|article-text|post-content|entry-content|js-mediator-article)[^"']*["'][^>]*>[\s\S]*?<\/p>/gi) ||
    [];
  const articleContainerMatch = cleanHtml.match(/<article\b[\s\S]*?<\/article>/i);
  const rawParagraphSources =
    focusedMatches.length >= 2
      ? focusedMatches
      : articleContainerMatch?.[0]?.match(/<p\b[^>]*>[\s\S]*?<\/p>/gi) ||
        cleanHtml.match(/<p\b[^>]*>[\s\S]*?<\/p>/gi) ||
        [];

  const seenP = new Set<string>();
  const paragraphs: string[] = [];
  for (const rawP of rawParagraphSources) {
    const text = stripHtmlToReadableText(rawP).replace(/\s+/g, ' ').trim();
    if (text.length < 38) continue;
    if (/^(?:подписывайтесь|читайте также|материалы по теме|реклама|cookie|©|все права защищены)/i.test(text)) {
      continue;
    }
    const key = text.toLowerCase();
    if (seenP.has(key)) continue;
    seenP.add(key);
    paragraphs.push(text);
    if (paragraphs.length >= 18) break;
  }

  const ldBodyBest = jsonLdOut.body.sort((a, b) => b.length - a.length)[0] || '';
  const ldDescBest = jsonLdOut.desc.sort((a, b) => b.length - a.length)[0] || '';
  if (ldBodyBest.length > paragraphs.join('\n\n').length) {
    const ldParas = ldBodyBest
      .split(/\n+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 30);
    if (ldParas.length > 0) {
      paragraphs.splice(0, paragraphs.length, ...ldParas);
    }
  } else if (paragraphs.length === 0 && ldDescBest.length > 40) {
    paragraphs.push(ldDescBest);
  }

  const extraMediaUrls: string[] = [];
  const pushMedia = (raw?: string) => {
    const u = decodeXmlEntities(String(raw || '')).trim();
    if (!u) return;
    let resolved = u;
    if (resolved.startsWith('//')) resolved = `https:${resolved}`;
    else if (resolved.startsWith('/')) {
      try {
        resolved = new URL(resolved, pageUrl).toString();
      } catch {
        return;
      }
    }
    if (isJunkRssMediaUrl(resolved)) return;
    if (!extraMediaUrls.includes(resolved)) extraMediaUrls.push(resolved);
  };

  const ogVideoRx = /<meta\b[^>]*property=["']og:video(?::url|:secure_url)?["'][^>]*content=["']([^"']+)["'][^>]*>/gi;
  let vm: RegExpExecArray | null;
  while ((vm = ogVideoRx.exec(cleanHtml)) !== null) {
    if (/\.(?:mp4|webm|mov|m4v)(\?|$)/i.test(vm[1])) pushMedia(vm[1]);
  }
  const videoTagRx = /<(?:video|source)\b[^>]*\bsrc=["']([^"']+\.(?:mp4|webm|mov|m4v)(?:\?[^"']*)?)["'][^>]*>/gi;
  while ((vm = videoTagRx.exec(cleanHtml)) !== null) {
    pushMedia(vm[1]);
  }
  const ogImgMatch =
    cleanHtml.match(/<meta\b[^>]*property=["']og:image(?::secure_url)?["'][^>]*content=["']([^"']+)["'][^>]*>/i) ||
    cleanHtml.match(/<meta\b[^>]*content=["']([^"']+)["'][^>]*property=["']og:image(?::secure_url)?["'][^>]*>/i);
  if (ogImgMatch?.[1]) pushMedia(ogImgMatch[1]);

  const twImgMatch =
    cleanHtml.match(/<meta\b[^>]*name=["']twitter:image(?::src)?["'][^>]*content=["']([^"']+)["'][^>]*>/i) ||
    cleanHtml.match(/<meta\b[^>]*content=["']([^"']+)["'][^>]*name=["']twitter:image(?::src)?["'][^>]*>/i);
  if (twImgMatch?.[1]) pushMedia(twImgMatch[1]);

  const mediaScopeHtml = articleContainerMatch?.[0] || cleanHtml;
  const isJunkMediaUrl = (u: string) => isJunkRssMediaUrl(u);
  const imgTagRx = /<img\b([^>]+)>/gi;
  let im: RegExpExecArray | null;
  while ((im = imgTagRx.exec(mediaScopeHtml)) !== null) {
    const attrs = im[1] || '';
    const wMatch = attrs.match(/\bwidth=["']?(\d+)/i);
    const hMatch = attrs.match(/\bheight=["']?(\d+)/i);
    if (wMatch && Number(wMatch[1]) > 0 && Number(wMatch[1]) < 90) continue;
    if (hMatch && Number(hMatch[1]) > 0 && Number(hMatch[1]) < 90) continue;
    const srcsetM = attrs.match(/\b(?:data-srcset|srcset)=["']([^"']+)["']/i);
    let candidate = '';
    if (srcsetM?.[1]) {
      const candidates = srcsetM[1]
        .split(',')
        .map((part) => part.trim().split(/\s+/)[0])
        .filter(Boolean);
      if (candidates.length > 0) candidate = candidates[candidates.length - 1];
    }
    if (!candidate) {
      const srcM =
        attrs.match(/\bdata-(?:original|src|lazy-src)=["']([^"']+)["']/i) ||
        attrs.match(/\bsrc=["']([^"']+)["']/i);
      candidate = srcM?.[1] || '';
    }
    if (candidate && !candidate.startsWith('data:') && !isJunkMediaUrl(candidate)) {
      pushMedia(candidate);
      if (extraMediaUrls.length >= 8) break;
    }
  }

  return { paragraphs, extraMediaUrls };
}

export async function enrichSparseRssItemFromLink(
  item: ParsedRssItem,
  timeoutMs = 12000
): Promise<ParsedRssItem> {
  if (!item || !/^https?:\/\//i.test(item.link || '')) return item;
  const currentPlain = (item.plainDescription || '').trim();
  const looksTruncated = /(?:\.\.\.|…|читать далее|подробнее|далее)\s*$/i.test(currentPlain);
  const needsMoreMedia = (item.mediaUrls?.length || 0) < 2;
  if (currentPlain.length >= 420 && !looksTruncated && !needsMoreMedia) return item;

  try {
    const res = await fetch(item.link, {
      method: 'GET',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'ru-RU,ru;q=0.9,en-US;q=0.8,en;q=0.7'
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(timeoutMs)
    });
    if (!res.ok) return item;
    const html = await res.text();
    const { paragraphs, extraMediaUrls } = extractArticleDetailsFromHtml(html, item.link);
    let fallbackMetaDesc = '';
    if (paragraphs.length === 0) {
      const metaMatch =
        html.match(/<meta\b[^>]*property=["']og:description["'][^>]*content=["']([^"']+)["'][^>]*>/i) ||
        html.match(/<meta\b[^>]*name=["']description["'][^>]*content=["']([^"']+)["'][^>]*>/i);
      if (metaMatch?.[1]) {
        fallbackMetaDesc = stripHtmlToReadableText(metaMatch[1]);
      }
    }
    if (paragraphs.length === 0 && !fallbackMetaDesc && extraMediaUrls.length === 0) return item;

    const candidateBody =
      paragraphs.length > 0 ? paragraphs.join('\n\n') : fallbackMetaDesc || currentPlain;
    const mergedPlain =
      candidateBody.length > currentPlain.length ? candidateBody : currentPlain;
    const mergedHtml =
      candidateBody.length > currentPlain.length
        ? mergedPlain
        : item.formattedHtml || mergedPlain;
    const mergedMd =
      candidateBody.length > currentPlain.length
        ? mergedPlain
        : item.formattedMarkdown || mergedPlain;
    const existingMedia = item.mediaUrls || [];
    const seenBasenames = new Set(
      existingMedia.map((u) => {
        const clean = u.split('?')[0].split('/').pop() || u;
        return clean.toLowerCase();
      })
    );
    const dedupedExtraMedia = extraMediaUrls.filter((u) => {
      if (existingMedia.includes(u)) return false;
      const base = (u.split('?')[0].split('/').pop() || u).toLowerCase();
      if (base && seenBasenames.has(base)) return false;
      if (base) seenBasenames.add(base);
      return true;
    });
    const mergedMedia = Array.from(new Set([...existingMedia, ...dedupedExtraMedia])).slice(0, 8);
    const normBody = `${item.title} ${mergedPlain}`.toLowerCase().replace(/\s+/g, ' ').trim();
    const contentHash = crypto.createHash('sha256').update(normBody).digest('hex');

    return {
      ...item,
      description: mergedPlain,
      plainDescription: mergedPlain,
      formattedHtml: mergedHtml,
      formattedMarkdown: mergedMd,
      mediaUrls: mergedMedia,
      contentHash
    };
  } catch {
    return item;
  }
}

export async function enrichSparseRssItemsBatch(
  items: ParsedRssItem[],
  timeoutMs = 12000,
  concurrency = 4
): Promise<ParsedRssItem[]> {
  if (!Array.isArray(items) || items.length === 0) return [];
  const out = [...items];
  for (let i = 0; i < items.length; i += concurrency) {
    const chunk = items.slice(i, i + concurrency);
    const enrichedChunk = await Promise.all(
      chunk.map((it) => enrichSparseRssItemFromLink(it, timeoutMs))
    );
    enrichedChunk.forEach((resItem, idx) => {
      out[i + idx] = resItem;
    });
  }
  return out;
}
