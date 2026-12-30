import { normalizeProTalkMediaUrl } from '../../constants/proTalkStorage';
import { convertMarkdownToRssHtml } from '../crosspost/rss/rssContentHtml';

export interface BuildLjHtmlResult {
  html: string;
  plainText: string;
  imageCount: number;
}

function escapeAttr(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function stripUtmParams(rawUrl: string): string {
  const clean = String(rawUrl || '').trim();
  if (!clean) return '';
  try {
    const u = new URL(clean);
    const remove: string[] = [];
    u.searchParams.forEach((_v, k) => {
      if (/^utm_/i.test(k) || /^(fbclid|yclid|gclid|ref)$/i.test(k)) remove.push(k);
    });
    for (const k of remove) u.searchParams.delete(k);
    return u.toString();
  } catch {
    return clean;
  }
}

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function convertTablesToReadableHtml(html: string): string {
  return html.replace(/<table[^>]*>([\s\S]*?)<\/table>/gi, (_m, inner: string) => {
    const cleaned = inner
      .replace(/<table[^>]*>/gi, '')
      .replace(/<th\b[^>]*>/gi, '<th style="border:1px solid #e2e8f0;padding:8px;text-align:left;background:#f8fafc;">')
      .replace(/<td\b[^>]*>/gi, '<td style="border:1px solid #e2e8f0;padding:8px;">');
    return `<table style="border-collapse:collapse;width:100%;margin:12px 0;">${cleaned}</table>`;
  });
}

function insertLjCut(html: string, cutText?: string): string {
  const label = String(cutText || '').trim();
  if (!label) return html;
  if (/<lj-cut\b/i.test(html)) return html;

  // Place <lj-cut> after the first real text paragraph (skip leading cover image block)
  const blocks = html.match(/<(?:p|figure|h[2-4]|blockquote|ul|ol|table)\b[\s\S]*?<\/(?:p|figure|h[2-4]|blockquote|ul|ol|table)>/gi);
  if (!blocks || blocks.length < 2) return html;

  const isImageOnlyBlock = (b: string) => /^<(?:figure\b|p>\s*<img\b)/i.test(b.trim());
  const insertAfterIdx = isImageOnlyBlock(blocks[0]) && blocks.length >= 3 ? 1 : 0;
  const anchor = blocks[insertAfterIdx];
  const pos = html.indexOf(anchor);
  if (pos === -1) return html;

  const splitAt = pos + anchor.length;
  const safeLabel = escapeAttr(label.slice(0, 80));
  return `${html.slice(0, splitAt)}\n<lj-cut text="${safeLabel}">\n${html.slice(splitAt)}\n</lj-cut>`;
}

/**
 * Converts Markdown, HTML, and hybrid Telegram Rich posts into clean LiveJournal HTML
 * (compatible with opt_preformatted=1 and classic <lj-cut>).
 */
export function buildLiveJournalHtml(params: {
  title: string;
  bodyText: string;
  coverUrl?: string;
  videoUrl?: string;
  linkUrl?: string;
  ljCutText?: string;
  sourceAttribution?: string;
}): BuildLjHtmlResult {
  const baseOrigin = (() => {
    try {
      return params.linkUrl ? new URL(params.linkUrl).origin : 'https://iismm.ru';
    } catch {
      return 'https://iismm.ru';
    }
  })();

  let html = convertMarkdownToRssHtml(params.bodyText || '', params.linkUrl || baseOrigin);

  // Unescape double-escaped entities produced by Markdown escaping of hybrid posts
  html = html
    .replace(/&amp;lt;/gi, '&lt;')
    .replace(/&amp;gt;/gi, '&gt;')
    .replace(/&amp;quot;/gi, '&quot;')
    .replace(/&amp;#39;/gi, '&#39;')
    .replace(/&amp;apos;/gi, '&apos;');

  // Restore safe semantic tags and remove custom Telegram widgets
  html = html
    .replace(/&lt;tg-button-row\b(?:(?!&gt;)[\s\S])*?&gt;[\s\S]*?&lt;\/tg-button-row&gt;/gi, '')
    .replace(/&lt;summary\b(?:(?!&gt;)[\s\S])*?&gt;([\s\S]*?)&lt;\/summary&gt;/gi, '<h3>$1</h3>')
    .replace(
      /&lt;a\s+href=(?:&quot;|&#39;|&apos;|"|')((?:(?!&quot;|&#39;|&apos;|"|')[\s\S])+)(?:&quot;|&#39;|&apos;|"|')(?:(?!&gt;)[\s\S])*?&gt;([\s\S]*?)&lt;\/a&gt;/gi,
      '<a href="$1">$2</a>'
    )
    .replace(/&lt;blockquote\b(?:(?!&gt;)[\s\S])*?&gt;/gi, '<blockquote>')
    .replace(/&lt;\/blockquote&gt;/gi, '</blockquote>')
    .replace(/&lt;\/?(?:aside|tg-slideshow|tg-collage|tg-spoiler|tg-emoji|tg-button-row|tg-button|details|div|span|font)\b(?:(?!&gt;)[\s\S])*?&gt;/gi, '')
    .replace(/&lt;(\/?)(strong|em|b|i|u|s|code|br|hr)\s*\/?&gt;/gi, (_m, slash: string, tag: string) => {
      const t = tag.toLowerCase();
      if (t === 'br' || t === 'hr') return `<${t} />`;
      return `<${slash}${t}>`;
    });

  // Drop scripts, styles, Telegram inline button rows & wrappers
  html = html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, '')
    .replace(/<tg-button-row\b[^>]*>[\s\S]*?<\/tg-button-row>/gi, '')
    .replace(/<p\s+class="tg-buttons"[^>]*>[\s\S]*?<\/p>/gi, '')
    .replace(/<\/?(?:div|span|font|section|article|header|footer|aside|main|nav)\b[^>]*>/gi, '')
    .replace(/<\/?(?:tg-slideshow|tg-collage|tg-spoiler|tg-emoji|tg-button|ins|mark)\b[^>]*>/gi, '')
    .replace(/<\/?details[^>]*>/gi, '')
    .replace(/<summary[^>]*>([\s\S]*?)<\/summary>/gi, '<h3>$1</h3>');

  // Downgrade h1 -> h2 so entry doesn't fight LJ page h1
  html = html
    .replace(/<h1\b[^>]*>/gi, '<h2>')
    .replace(/<\/h1>/gi, '</h2>');

  // Sanitize <a> (strip UTM, drop tg:// and javascript:)
  html = html.replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi, (_m, attrs: string, inner: string) => {
    const hrefMatch = attrs.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    let rawHref = (hrefMatch?.[1] || hrefMatch?.[2] || hrefMatch?.[3] || '').trim();
    if (rawHref.startsWith('/')) {
      try {
        rawHref = new URL(rawHref, baseOrigin).toString();
      } catch {
        rawHref = '';
      }
    }
    if (!rawHref || !isSafeHttpUrl(rawHref)) return inner;
    return `<a href="${escapeAttr(stripUtmParams(rawHref))}" target="_blank" rel="noopener noreferrer">${inner}</a>`;
  });

  // Sanitize and deduplicate <img> with responsive max-width
  const seenImages = new Set<string>();
  html = html.replace(/<img\b([^>]*)>/gi, (_m, attrs: string) => {
    const srcMatch = attrs.match(/\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const altMatch = attrs.match(/\balt\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    const rawSrc = normalizeProTalkMediaUrl(srcMatch?.[1] || srcMatch?.[2] || srcMatch?.[3] || '');
    if (!rawSrc || !isSafeHttpUrl(rawSrc)) return '';
    if (seenImages.has(rawSrc)) return '';
    seenImages.add(rawSrc);
    const alt = escapeAttr(altMatch?.[1] || altMatch?.[2] || '');
    return `<img src="${escapeAttr(rawSrc)}"${alt ? ` alt="${alt}"` : ''} style="max-width:100%;height:auto;border-radius:8px;" />`;
  });

  // Add subtle readable styling to tables and blockquotes
  html = convertTablesToReadableHtml(html);
  html = html.replace(
    /<blockquote\b[^>]*>/gi,
    '<blockquote style="border-left:3px solid #ec4899;padding:8px 14px;margin:12px 0;background:#fdf2f8;">'
  );

  // Unwrap stray <p> immediately before block tags produced when HTML is passed into Markdown converter
  html = html
    .replace(/<p>\s*(<(?:h[2-4]|blockquote|table|ul|ol|figure)\b)/gi, '$1')
    .replace(/(<\/(?:h[2-4]|blockquote|table|ul|ol|figure)>)\s*<\/p>/gi, '$1');

  // Drop leading <h2> if it duplicates exact post title
  const norm = (s: string) =>
    s
      .replace(/<[^>]+>/g, ' ')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
  const titleNorm = norm(params.title || '');
  if (titleNorm) {
    html = html.replace(/^\s*<h2>([\s\S]*?)<\/h2>\s*/i, (m, inner: string) =>
      norm(inner) === titleNorm ? '' : m
    );
  }

  // Prepend cover image if missing
  const cover = normalizeProTalkMediaUrl(params.coverUrl || '') || String(params.coverUrl || '').trim();
  if (cover && isSafeHttpUrl(cover) && !seenImages.has(cover)) {
    seenImages.add(cover);
    const alt = escapeAttr(String(params.title || '').slice(0, 140));
    html = `<p><img src="${escapeAttr(cover)}"${alt ? ` alt="${alt}"` : ''} style="max-width:100%;height:auto;border-radius:8px;" /></p>\n${html}`;
  }

  // Append direct video link if provided
  const video = String(params.videoUrl || '').trim();
  if (video && isSafeHttpUrl(video) && /\.(mp4|m4v|webm)(\?|#|$)/i.test(video) && !html.includes(video)) {
    html += `\n<p><video controls src="${escapeAttr(video)}" style="max-width:100%;border-radius:8px;"></video></p>`;
  }

  // Insert classic <lj-cut> if requested
  if (params.ljCutText && params.ljCutText.trim()) {
    html = insertLjCut(html, params.ljCutText);
  }

  // Optional source attribution
  if (params.sourceAttribution && params.linkUrl && isSafeHttpUrl(params.linkUrl)) {
    const cleanLink = stripUtmParams(params.linkUrl);
    html += `\n<p><em>${escapeAttr(params.sourceAttribution)}: <a href="${escapeAttr(cleanLink)}" target="_blank" rel="noopener noreferrer">${escapeAttr(cleanLink)}</a></em></p>`;
  }

  // Clean empty paragraphs
  html = html
    .replace(/<figure>\s*<\/figure>/gi, '')
    .replace(/<p>\s*(?:&nbsp;|<br\s*\/?>|\s)*<\/p>/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  const plainText = html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 4000);

  return {
    html: html || `<p>${escapeAttr(params.title || 'Публикация')}</p>`,
    plainText,
    imageCount: seenImages.size
  };
}
