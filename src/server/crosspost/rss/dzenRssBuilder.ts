import { normalizeProTalkMediaUrl } from '../../../constants/proTalkStorage';
import { convertMarkdownToRssHtml } from './rssContentHtml';

export interface DzenFeedEntry {
  id: string;
  title: string;
  text: string;
  plainText: string;
  imageUrl: string;
  publishedAt: string;
  linkUrl: string;
  author?: string;
  category?: string;
  adult?: boolean;
  videoUrl?: string;
}

export interface DzenValidationSummary {
  totalItems: number;
  last30DaysItems: number;
  withCoverCount: number;
  meetsInitialDzenRules: boolean;
  warnings: string[];
  sampleTitles: string[];
}

export function escapeXmlDzen(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function sanitizeCdata(html: string): string {
  return String(html || '').replace(/\]\]>/g, ']]]]><![CDATA[>');
}

function stripUtmParams(rawUrl: string): string {
  const clean = String(rawUrl || '').trim();
  if (!clean) return '';
  try {
    const u = new URL(clean);
    const toRemove: string[] = [];
    u.searchParams.forEach((_v, k) => {
      if (/^utm_/i.test(k) || /^(fbclid|yclid|gclid|ref)$/i.test(k)) {
        toRemove.push(k);
      }
    });
    for (const k of toRemove) u.searchParams.delete(k);
    return u.toString();
  } catch {
    return clean;
  }
}

function guessImageMime(url: string): string {
  if (/\.png(\?|#|$)/i.test(url)) return 'image/png';
  if (/\.gif(\?|#|$)/i.test(url)) return 'image/gif';
  if (/\.webp(\?|#|$)/i.test(url)) return 'image/webp';
  return 'image/jpeg';
}

function sanitizeTitleForDzen(rawTitle: string, fallbackText: string): string {
  const candidate = String(rawTitle || fallbackText || 'Публикация')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (candidate.length <= 140) return candidate || 'Публикация';
  const cut = candidate.slice(0, 137);
  const lastSpace = cut.lastIndexOf(' ');
  return `${lastSpace > 80 ? cut.slice(0, lastSpace) : cut}...`;
}

function convertHtmlTablesToLists(html: string): string {
  return html.replace(/<table[^>]*>([\s\S]*?)<\/table>/gi, (_m, tableInner: string) => {
    const headers: string[] = [];
    const headerMatch = tableInner.match(/<thead[^>]*>([\s\S]*?)<\/thead>/i);
    if (headerMatch) {
      const ths = headerMatch[1].matchAll(/<th[^>]*>([\s\S]*?)<\/th>/gi);
      for (const th of ths) headers.push(th[1].replace(/<[^>]+>/g, '').trim());
    }
    const bodySection = tableInner.replace(/<thead[^>]*>[\s\S]*?<\/thead>/gi, '');
    const rowMatches = Array.from(bodySection.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi));
    const listItems: string[] = [];
    for (const r of rowMatches) {
      const cells = Array.from(r[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)).map((c) =>
        c[1].replace(/\s+/g, ' ').trim()
      );
      if (!cells.length) continue;
      const parts = cells
        .map((val, idx) => {
          if (!val) return '';
          const h = headers[idx];
          return h ? `<strong>${h}:</strong> ${val}` : val;
        })
        .filter(Boolean);
      if (parts.length > 0) listItems.push(`<li>${parts.join(' · ')}</li>`);
    }
    return listItems.length > 0 ? `<ul>${listItems.join('')}</ul>` : '';
  });
}

function sanitizeAnchorHrefForDzen(href: string, baseUrl: string): string {
  const trimmed = String(href || '').trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return stripUtmParams(trimmed);
  if (trimmed.startsWith('/')) {
    try {
      return new URL(trimmed, baseUrl).toString();
    } catch {
      return '';
    }
  }
  return '';
}

function strictSanitizeAttributesForDzen(html: string, baseUrl: string): string {
  // <a>: allow ONLY safe http(s) href
  let out = html.replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi, (_m, attrs: string, inner: string) => {
    const hrefMatch = attrs.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const rawHref = hrefMatch?.[1] || hrefMatch?.[2] || hrefMatch?.[3] || '';
    const safeHref = sanitizeAnchorHrefForDzen(rawHref, baseUrl);
    if (!safeHref) return inner;
    return `<a href="${escapeXmlDzen(safeHref)}">${inner}</a>`;
  });

  // <img>: allow ONLY safe http(s) src and alt
  out = out.replace(/<img\b([^>]*)>/gi, (_m, attrs: string) => {
    const srcMatch = attrs.match(/\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const altMatch = attrs.match(/\balt\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    const rawSrc = normalizeProTalkMediaUrl(srcMatch?.[1] || srcMatch?.[2] || srcMatch?.[3] || '');
    if (!rawSrc || !/^https?:\/\//i.test(rawSrc)) return '';
    const alt = escapeXmlDzen(altMatch?.[1] || altMatch?.[2] || '');
    return alt
      ? `<img src="${escapeXmlDzen(rawSrc)}" alt="${alt}" />`
      : `<img src="${escapeXmlDzen(rawSrc)}" />`;
  });

  // <source>: allow ONLY safe http(s) src and type
  out = out.replace(/<source\b([^>]*)>/gi, (_m, attrs: string) => {
    const srcMatch = attrs.match(/\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const rawSrc = normalizeProTalkMediaUrl(srcMatch?.[1] || srcMatch?.[2] || srcMatch?.[3] || '');
    if (!rawSrc || !/^https?:\/\//i.test(rawSrc)) return '';
    const typeMatch = attrs.match(/\btype\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    const safeType = (typeMatch?.[1] || typeMatch?.[2] || 'video/mp4').replace(/[^a-zA-Z0-9/+-]/g, '');
    return `<source src="${escapeXmlDzen(rawSrc)}" type="${safeType || 'video/mp4'}" />`;
  });

  return out;
}

function extractStandaloneImagesIntoFigures(html: string): string {
  // Split paragraphs containing one or more <img> tags so every image becomes a standalone <figure>
  return html.replace(/<p>([\s\S]*?)<\/p>/gi, (full, inner: string) => {
    if (!/<img\b/i.test(inner)) return full;
    const parts = inner.split(/(<img\b[^>]*>)/gi);
    const blocks: string[] = [];
    for (const part of parts) {
      if (/^<img\b/i.test(part)) {
        blocks.push(`<figure>${part}</figure>`);
      } else {
        const cleaned = part.replace(/^(?:\s|<br\s*\/?>)+|(?:\s|<br\s*\/?>)+$/gi, '').trim();
        if (cleaned) blocks.push(`<p>${cleaned}</p>`);
      }
    }
    return blocks.join('\n');
  });
}

function deduplicateFiguresAndStripDuplicateLeadTitle(html: string, title: string): string {
  const seenImgSrcs = new Set<string>();
  let out = html.replace(/<figure><img\b[^>]*src="([^"]+)"[^>]*\/?><\/figure>/gi, (match, src: string) => {
    if (seenImgSrcs.has(src)) return '';
    seenImgSrcs.add(src);
    return match;
  });

  // Drop leading <h2> only when it repeats the exact article <title>
  const normalizeCmp = (s: string) =>
    s
      .replace(/<[^>]+>/g, ' ')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
  const titleNorm = normalizeCmp(title);
  if (titleNorm) {
    out = out.replace(/^\s*<h2>([\s\S]*?)<\/h2>\s*/i, (match, hText: string) =>
      normalizeCmp(hText) === titleNorm ? '' : match
    );
  }
  return out;
}

/**
 * Converts post HTML/Markdown (including Telegram HTML V2, VK/OK crossposts, AI scenarios,
 * and hybrid Markdown+HTML longreads) into strict Dzen-compatible article HTML:
 * - wraps every standalone image in <figure><img .../></figure> and deduplicates repeated URLs
 * - restores escaped semantic tags (&lt;blockquote&gt;, &lt;b&gt;, &lt;i&gt;) from hybrid posts
 * - strips Telegram inline button rows, tg-spoiler, tg-emoji, classes, styles, scripts
 * - downgrades h1->h2, h5/h6->h4, converts tables to readable lists, pre/code to blockquote
 * - keeps only clean semantic tags supported by Dzen Studio RSS parser
 */
export function buildDzenArticleHtml(entry: DzenFeedEntry): string {
  const baseUrl = (() => {
    try {
      return new URL(entry.linkUrl).origin;
    } catch {
      return 'https://iismm.ru';
    }
  })();

  let html = convertMarkdownToRssHtml(entry.text || entry.plainText, entry.linkUrl);

  // Restore safely escaped semantic tags & remove escaped custom Telegram/HTML wrappers from hybrid posts
  html = html
    .replace(/&lt;tg-button-row\b(?:(?!&gt;)[\s\S])*?&gt;[\s\S]*?&lt;\/tg-button-row&gt;/gi, '')
    .replace(/&lt;summary\b(?:(?!&gt;)[\s\S])*?&gt;([\s\S]*?)&lt;\/summary&gt;/gi, '<h3>$1</h3>')
    .replace(/&lt;a\s+href=(?:&quot;|&#39;|&apos;|"|')((?:(?!&quot;|&#39;|&apos;|"|')[\s\S])+)(?:&quot;|&#39;|&apos;|"|')(?:(?!&gt;)[\s\S])*?&gt;([\s\S]*?)&lt;\/a&gt;/gi, '<a href="$1">$2</a>')
    .replace(/&lt;blockquote\b(?:(?!&gt;)[\s\S])*?&gt;/gi, '<blockquote>')
    .replace(/&lt;\/blockquote&gt;/gi, '</blockquote>')
    .replace(/&lt;\/?(?:aside|tg-slideshow|tg-collage|tg-spoiler|tg-emoji|tg-button-row|tg-button|details|div|span|font|hr|code)\b(?:(?!&gt;)[\s\S])*?&gt;/gi, '')
    .replace(/&lt;(\/?)(strong|em|b|i|u|br)\s*\/?&gt;/gi, (_m, slash: string, tag: string) => {
      const t = tag.toLowerCase();
      if (t === 'br') return '<br />';
      if (t === 'u') return '';
      if (t === 'b') return `<${slash}strong>`;
      if (t === 'i') return `<${slash}em>`;
      return `<${slash}${t}>`;
    });

  // Drop scripts, styles, Telegram inline button rows, unsupported wrappers
  html = html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<tg-button-row\b[^>]*>[\s\S]*?<\/tg-button-row>/gi, '')
    .replace(/<p\s+class="tg-buttons"[^>]*>[\s\S]*?<\/p>/gi, '')
    .replace(/<div\s+class="tg-gallery"[^>]*>/gi, '')
    .replace(/<\/?(?:div|span|font|section|article|header|footer|aside|main|nav)\b[^>]*>/gi, '')
    .replace(/<\/?(?:tg-slideshow|tg-collage|tg-spoiler|tg-emoji|tg-button|u|ins|mark|small|sub|sup|code)\b[^>]*>/gi, '')
    .replace(/<details[^>]*>/gi, '')
    .replace(/<\/details>/gi, '')
    .replace(/<summary[^>]*>([\s\S]*?)<\/summary>/gi, '<h3>$1</h3>')
    .replace(/<hr\s*\/?>/gi, '');

  // Convert Markdown/HTML tables to clean lists (Dzen RSS does not render <table>)
  html = convertHtmlTablesToLists(html);

  // Normalize semantic heading and inline tags for Dzen
  html = html
    .replace(/<h1\b[^>]*>/gi, '<h2>')
    .replace(/<\/h1>/gi, '</h2>')
    .replace(/<h[56]\b[^>]*>/gi, '<h4>')
    .replace(/<\/h[56]>/gi, '</h4>')
    .replace(/<b\b[^>]*>/gi, '<strong>')
    .replace(/<\/b>/gi, '</strong>')
    .replace(/<i\b[^>]*>/gi, '<em>')
    .replace(/<\/i>/gi, '</em>')
    .replace(/<del\b[^>]*>([\s\S]*?)<\/del>/gi, '$1')
    .replace(/<s\b[^>]*>([\s\S]*?)<\/s>/gi, '$1')
    .replace(/<pre\b[^>]*>([\s\S]*?)<\/pre>/gi, (_m, inner: string) => {
      const clean = inner.replace(/<[^>]+>/g, '').trim();
      return clean ? `<blockquote><p>${clean}</p></blockquote>` : '';
    })
    .replace(/<cite\b[^>]*>([\s\S]*?)<\/cite>/gi, '<p><em>$1</em></p>');

  // Strip unsafe attributes and normalize href/src on <a>, <img>, <source>
  html = strictSanitizeAttributesForDzen(html, baseUrl);

  // Strip attributes from remaining semantic tags (class/style/id/data-*/etc.)
  html = html.replace(/<(p|h2|h3|h4|ul|ol|li|blockquote|figure|figcaption|strong|em|video)\b[^>]*>/gi, '<$1>');

  // Convert double <br /> sequences inside paragraphs into clean paragraph breaks
  html = html.replace(/(?:<br\s*\/?>\s*){2,}/gi, '</p><p>');

  // Fix invalid nesting: unwrap <p> around block elements and split images into standalone <figure>
  html = html.replace(
    /<p>\s*(<(?:figure|blockquote|ul|ol|h2|h3|h4)\b[\s\S]*?<\/(?:figure|blockquote|ul|ol|h2|h3|h4)>)\s*<\/p>/gi,
    '$1'
  );
  html = extractStandaloneImagesIntoFigures(html);

  // If cover image exists and isn't already present in article HTML, prepend it in <figure>
  const cover = normalizeProTalkMediaUrl(entry.imageUrl) || entry.imageUrl;
  if (cover && /^https?:\/\//i.test(cover) && !html.includes(cover)) {
    const safeAlt = escapeXmlDzen(sanitizeTitleForDzen(entry.title, entry.plainText));
    html = `<figure><img src="${escapeXmlDzen(cover)}" alt="${safeAlt}" /></figure>\n${html}`;
  }

  // Wrap any remaining bare <blockquote>text</blockquote> with inner <p>
  html = html.replace(/<blockquote>(?!\s*<p>)([\s\S]*?)<\/blockquote>/gi, (_m, inner: string) => {
    const trimmed = inner.trim();
    return trimmed ? `<blockquote><p>${trimmed}</p></blockquote>` : '';
  });

  // Deduplicate repeated figure URLs & strip redundant leading title heading
  html = deduplicateFiguresAndStripDuplicateLeadTitle(html, sanitizeTitleForDzen(entry.title, entry.plainText));

  // Append video block cleanly if direct mp4 URL is provided
  if (entry.videoUrl && /\.(mp4|m4v)(\?|#|$)/i.test(entry.videoUrl) && !html.includes(entry.videoUrl)) {
    html += `\n<figure><video><source src="${escapeXmlDzen(entry.videoUrl)}" type="video/mp4" /></video></figure>`;
  }

  // Remove empty tags left after sanitization
  html = html
    .replace(/<figure>\s*<\/figure>/gi, '')
    .replace(/<p>\s*(?:&nbsp;|<br\s*\/?>|\s)*<\/p>/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return html;
}

export function buildDzenRssXml(params: {
  title: string;
  siteLink: string;
  feedSelfUrl: string;
  description: string;
  items: DzenFeedEntry[];
}): string {
  const { title, siteLink, feedSelfUrl, description, items } = params;

  const latestMs = items.reduce((max, item) => {
    const ms = Date.parse(item.publishedAt);
    return !Number.isNaN(ms) && ms > max ? ms : max;
  }, 0);
  const lastBuildDate = new Date(latestMs > 0 ? latestMs : Date.now()).toUTCString();

  let xml = `<?xml version="1.0" encoding="UTF-8"?>\n`;
  xml += `<rss version="2.0"\n`;
  xml += `  xmlns:atom="http://www.w3.org/2005/Atom"\n`;
  xml += `  xmlns:content="http://purl.org/rss/1.0/modules/content/"\n`;
  xml += `  xmlns:dc="http://purl.org/dc/elements/1.1/"\n`;
  xml += `  xmlns:media="http://search.yahoo.com/mrss/">\n`;
  xml += `  <channel>\n`;
  xml += `    <title>${escapeXmlDzen(title)}</title>\n`;
  xml += `    <link>${escapeXmlDzen(stripUtmParams(siteLink))}</link>\n`;
  xml += `    <description>${escapeXmlDzen(description)}</description>\n`;
  xml += `    <language>ru</language>\n`;
  xml += `    <lastBuildDate>${escapeXmlDzen(lastBuildDate)}</lastBuildDate>\n`;
  xml += `    <atom:link href="${escapeXmlDzen(feedSelfUrl)}" rel="self" type="application/rss+xml" />\n`;

  for (const item of items) {
    const cleanLink = stripUtmParams(item.linkUrl);
    const cleanTitle = sanitizeTitleForDzen(item.title, item.plainText);
    const pubMs = Date.parse(item.publishedAt);
    const pubRfc = Number.isNaN(pubMs) ? new Date().toUTCString() : new Date(pubMs).toUTCString();
    const cover = normalizeProTalkMediaUrl(item.imageUrl) || item.imageUrl;
    const hasHttpCover = Boolean(cover && /^https?:\/\//i.test(cover));
    const articleHtml = buildDzenArticleHtml(item);
    const summary = String(item.plainText || cleanTitle).replace(/\s+/g, ' ').trim().slice(0, 320);

    xml += `    <item>\n`;
    xml += `      <title>${escapeXmlDzen(cleanTitle)}</title>\n`;
    xml += `      <link>${escapeXmlDzen(cleanLink)}</link>\n`;
    xml += `      <pdalink>${escapeXmlDzen(cleanLink)}</pdalink>\n`;
    xml += `      <guid isPermaLink="false">${escapeXmlDzen(item.id)}</guid>\n`;
    xml += `      <pubDate>${escapeXmlDzen(pubRfc)}</pubDate>\n`;
    xml += `      <media:rating scheme="urn:simple">${item.adult ? 'adult' : 'nonadult'}</media:rating>\n`;
    if (item.author) {
      xml += `      <author>${escapeXmlDzen(item.author)}</author>\n`;
    }
    if (item.category) {
      xml += `      <category>${escapeXmlDzen(item.category)}</category>\n`;
    }
    if (hasHttpCover) {
      xml += `      <enclosure url="${escapeXmlDzen(cover)}" type="${escapeXmlDzen(guessImageMime(cover))}" />\n`;
    }
    if (item.videoUrl && /^https?:\/\//i.test(item.videoUrl)) {
      xml += `      <media:group>\n`;
      xml += `        <media:content url="${escapeXmlDzen(item.videoUrl)}" type="video/mp4" />\n`;
      if (hasHttpCover) {
        xml += `        <media:thumbnail url="${escapeXmlDzen(cover)}" />\n`;
      }
      xml += `      </media:group>\n`;
    }
    xml += `      <description><![CDATA[${sanitizeCdata(summary)}]]></description>\n`;
    if (articleHtml) {
      xml += `      <content:encoded><![CDATA[${sanitizeCdata(articleHtml)}]]></content:encoded>\n`;
    }
    xml += `    </item>\n`;
  }

  xml += `  </channel>\n</rss>\n`;
  return xml;
}

export function buildDzenValidationSummary(items: DzenFeedEntry[]): DzenValidationSummary {
  const nowMs = Date.now();
  const monthAgoMs = nowMs - 30 * 24 * 60 * 60 * 1000;
  let last30DaysItems = 0;
  let withCoverCount = 0;

  for (const item of items) {
    const ms = Date.parse(item.publishedAt);
    if (!Number.isNaN(ms) && ms >= monthAgoMs) last30DaysItems++;
    if (item.imageUrl && /^https?:\/\//i.test(item.imageUrl)) withCoverCount++;
  }

  const warnings: string[] = [];
  if (items.length < 10) {
    warnings.push(`В ленте сейчас ${items.length} публ. — для первой привязки Дзен обычно просит минимум 10 материалов.`);
  }
  if (last30DaysItems < 3) {
    warnings.push(`За последние 30 дней: ${last30DaysItems} публ. — желательно минимум 3 свежие статьи за месяц.`);
  }
  if (items.length > 0 && withCoverCount === 0) {
    warnings.push('У публикаций нет обложек — добавьте изображения (шириной от 700 px) для лучшего охвата в Дзене.');
  }

  return {
    totalItems: items.length,
    last30DaysItems,
    withCoverCount,
    meetsInitialDzenRules: items.length >= 10 && last30DaysItems >= 3,
    warnings,
    sampleTitles: items.slice(0, 3).map((i) => sanitizeTitleForDzen(i.title, i.plainText))
  };
}
