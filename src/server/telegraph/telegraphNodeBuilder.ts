import { normalizeProTalkMediaUrl } from '../../constants/proTalkStorage';
import { convertMarkdownToRssHtml } from '../crosspost/rss/rssContentHtml';
import type { TelegraphNode, TelegraphNodeElement } from './telegraphApi';

const ALLOWED_TAGS = new Set([
  'a', 'aside', 'b', 'blockquote', 'br', 'code', 'em', 'figcaption',
  'figure', 'h3', 'h4', 'hr', 'i', 'iframe', 'img', 'li', 'ol', 'p',
  'pre', 's', 'strong', 'u', 'ul', 'video'
]);

const VOID_TAGS = new Set(['br', 'hr', 'img']);
const TELEGRAPH_MAX_CONTENT_BYTES = 60_000; // safe margin under Telegraph 64 KB (65536 bytes) limit

export interface BuildTelegraphContentResult {
  nodes: TelegraphNode[];
  bytes: number;
  truncated: boolean;
  plainText: string;
  imageCount: number;
}

function decodeHtmlEntities(raw: string): string {
  return String(raw || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;|&#39;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_m, n: string) => {
      const code = Number(n);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex: string) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : '';
    })
    .replace(/&amp;/gi, '&');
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

function convertTablesToLists(html: string): string {
  return html.replace(/<table[^>]*>([\s\S]*?)<\/table>/gi, (_m, tableInner: string) => {
    const headers: string[] = [];
    const headerMatch = tableInner.match(/<thead[^>]*>([\s\S]*?)<\/thead>/i);
    if (headerMatch) {
      for (const th of headerMatch[1].matchAll(/<th[^>]*>([\s\S]*?)<\/th>/gi)) {
        headers.push(th[1].replace(/<[^>]+>/g, '').trim());
      }
    }
    const bodySection = tableInner.replace(/<thead[^>]*>[\s\S]*?<\/thead>/gi, '');
    const items: string[] = [];
    for (const r of bodySection.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
      const cells = Array.from(r[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)).map((c) =>
        c[1].replace(/\s+/g, ' ').trim()
      );
      if (!cells.length) continue;
      const parts = cells
        .map((val, idx) => {
          if (!val) return '';
          return headers[idx] ? `<strong>${headers[idx]}:</strong> ${val}` : val;
        })
        .filter(Boolean);
      if (parts.length) items.push(`<li>${parts.join(' · ')}</li>`);
    }
    return items.length ? `<ul>${items.join('')}</ul>` : '';
  });
}

function normalizeToTelegraphHtml(rawInput: string, baseUrl: string, title: string): string {
  // Pre-convert already-escaped Telegram/HTML tags into raw tags BEFORE convertMarkdownToRssHtml runs
  let html = convertMarkdownToRssHtml(rawInput || '', baseUrl);
  html = html
    .replace(/&amp;lt;/gi, '&lt;')
    .replace(/&amp;gt;/gi, '&gt;')
    .replace(/&amp;quot;/gi, '&quot;')
    .replace(/&amp;#39;/gi, '&#39;')
    .replace(/&amp;apos;/gi, '&apos;');

  // Restore safely escaped tags and drop Telegram custom wrappers from hybrid Markdown+HTML posts
  html = html
    .replace(/&lt;tg-button-row\b(?:(?!&gt;)[\s\S])*?&gt;[\s\S]*?&lt;\/tg-button-row&gt;/gi, '')
    .replace(/&lt;summary\b(?:(?!&gt;)[\s\S])*?&gt;([\s\S]*?)&lt;\/summary&gt;/gi, '<h4>$1</h4>')
    .replace(
      /&lt;a\s+href=(?:&quot;|&#39;|&apos;|"|')((?:(?!&quot;|&#39;|&apos;|"|')[\s\S])+)(?:&quot;|&#39;|&apos;|"|')(?:(?!&gt;)[\s\S])*?&gt;([\s\S]*?)&lt;\/a&gt;/gi,
      '<a href="$1">$2</a>'
    )
    .replace(/&lt;blockquote\b(?:(?!&gt;)[\s\S])*?&gt;/gi, '<blockquote>')
    .replace(/&lt;\/blockquote&gt;/gi, '</blockquote>')
    .replace(/&lt;aside\b(?:(?!&gt;)[\s\S])*?&gt;/gi, '<aside>')
    .replace(/&lt;\/aside&gt;/gi, '</aside>')
    .replace(/&lt;\/?(?:tg-slideshow|tg-collage|tg-spoiler|tg-emoji|tg-button-row|tg-button|details|div|span|font)\b(?:(?!&gt;)[\s\S])*?&gt;/gi, '')
    .replace(/&lt;(\/?)(strong|em|b|i|u|s|code|br|hr)\s*\/?&gt;/gi, (_m, slash: string, tag: string) => {
      const t = tag.toLowerCase();
      if (t === 'br' || t === 'hr') return `<${t} />`;
      return `<${slash}${t}>`;
    });

  // Drop scripts, styles, Telegram inline button rows, unsupported wrappers
  html = html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<tg-button-row\b[^>]*>[\s\S]*?<\/tg-button-row>/gi, '')
    .replace(/<p\s+class="tg-buttons"[^>]*>[\s\S]*?<\/p>/gi, '')
    .replace(/<\/?(?:div|span|font|section|article|header|footer|main|nav)\b[^>]*>/gi, '')
    .replace(/<\/?(?:tg-slideshow|tg-collage|tg-spoiler|tg-emoji|tg-button|ins|mark|small|sub|sup)\b[^>]*>/gi, '')
    .replace(/<\/?details[^>]*>/gi, '')
    .replace(/<summary[^>]*>([\s\S]*?)<\/summary>/gi, '<h4>$1</h4>');

  // Convert tables to readable lists (Telegraph does not support <table>)
  html = convertTablesToLists(html);

  // Telegraph only supports h3 and h4 headings (downgrade h1/h2 -> h3, h5/h6 -> h4)
  html = html
    .replace(/<h[12]\b[^>]*>/gi, '<h3>')
    .replace(/<\/h[12]>/gi, '</h3>')
    .replace(/<h[56]\b[^>]*>/gi, '<h4>')
    .replace(/<\/h[56]>/gi, '</h4>')
    .replace(/<del\b[^>]*>/gi, '<s>')
    .replace(/<\/del>/gi, '</s>')
    .replace(/<cite\b[^>]*>/gi, '<em>')
    .replace(/<\/cite>/gi, '</em>');

  // Split paragraphs containing <img> into standalone <figure><img /></figure>
  html = html.replace(/<p[^>]*>([\s\S]*?)<\/p>/gi, (full, inner: string) => {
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

  // Unwrap <p> around block elements
  html = html.replace(
    /<p[^>]*>\s*(<(?:figure|blockquote|aside|ul|ol|h3|h4|pre|hr)\b[\s\S]*?(?:<\/(?:figure|blockquote|aside|ul|ol|h3|h4|pre)>|\/>))\s*<\/p>/gi,
    '$1'
  );

  // Drop leading <h3> when it repeats the article title
  const norm = (s: string) =>
    decodeHtmlEntities(s.replace(/<[^>]+>/g, ' '))
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
  const titleNorm = norm(title);
  if (titleNorm) {
    html = html.replace(/^\s*<h3>([\s\S]*?)<\/h3>\s*/i, (m, inner: string) =>
      norm(inner) === titleNorm ? '' : m
    );
  }

  return html;
}

function parseAttr(attrStr: string, name: string): string {
  const re = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i');
  const m = attrStr.match(re);
  return decodeHtmlEntities(m?.[1] ?? m?.[2] ?? m?.[3] ?? '').trim();
}

function parseHtmlToTelegraphNodes(html: string, baseOrigin: string): TelegraphNode[] {
  const root: TelegraphNodeElement = { tag: '__root__', children: [] };
  const stack: TelegraphNodeElement[] = [root];
  const seenImages = new Set<string>();

  const current = () => stack[stack.length - 1];
  const pushNode = (node: TelegraphNode) => {
    const parent = current();
    if (!parent.children) parent.children = [];
    parent.children.push(node);
  };

  const tokenRe = /<!--[\s\S]*?-->|<\/?([a-zA-Z0-9-]+)([^>]*)>|([^<]+)/g;
  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(html)) !== null) {
    const full = match[0];
    if (full.startsWith('<!--')) continue;

    if (match[3] !== undefined) {
      const text = decodeHtmlEntities(match[3]);
      if (text) pushNode(text);
      continue;
    }

    const rawTag = (match[1] || '').toLowerCase();
    const isClosing = full.startsWith('</');
    const attrStr = match[2] || '';
    const isSelfClosing = full.endsWith('/>') || VOID_TAGS.has(rawTag);

    if (!ALLOWED_TAGS.has(rawTag)) continue;

    if (isClosing) {
      // Find matching open tag in stack and pop back to it
      for (let i = stack.length - 1; i > 0; i--) {
        if (stack[i].tag === rawTag) {
          stack.length = i;
          break;
        }
      }
      continue;
    }

    const el: TelegraphNodeElement = { tag: rawTag };

    if (rawTag === 'a') {
      const rawHref = parseAttr(attrStr, 'href');
      let resolved = rawHref;
      if (resolved.startsWith('/')) {
        try {
          resolved = new URL(resolved, baseOrigin).toString();
        } catch {
          resolved = '';
        }
      }
      if (resolved && isSafeHttpUrl(resolved)) {
        el.attrs = { href: stripUtmParams(resolved) };
      } else {
        // Invalid/unsafe href -> skip tag wrapper so text still appears
        continue;
      }
    } else if (rawTag === 'img' || rawTag === 'video' || rawTag === 'iframe') {
      const rawSrc = normalizeProTalkMediaUrl(parseAttr(attrStr, 'src')) || parseAttr(attrStr, 'src');
      if (!rawSrc || !isSafeHttpUrl(rawSrc)) continue;
      if (rawTag === 'img') {
        if (seenImages.has(rawSrc)) continue;
        seenImages.add(rawSrc);
      }
      el.attrs = { src: rawSrc };
    }

    pushNode(el);
    if (!isSelfClosing) {
      el.children = [];
      stack.push(el);
    }
  }

  return pruneNodes(root.children || []);
}

function pruneNodes(nodes: TelegraphNode[]): TelegraphNode[] {
  const out: TelegraphNode[] = [];
  for (const n of nodes) {
    if (typeof n === 'string') {
      const normalized = n.replace(/[ \t\r\n]+/g, ' ');
      if (normalized) out.push(normalized);
      continue;
    }
    if (VOID_TAGS.has(n.tag) || n.tag === 'video' || n.tag === 'iframe') {
      const cleanEl: TelegraphNodeElement = { tag: n.tag };
      if (n.attrs && (n.attrs.href || n.attrs.src)) cleanEl.attrs = n.attrs;
      out.push(cleanEl);
      continue;
    }
    const children = pruneNodes(n.children || []);
    const hasMeaningfulContent = children.some((c) =>
      typeof c === 'string' ? c.trim().length > 0 : true
    );
    if (!hasMeaningfulContent) continue;

    // Telegraph disallows empty-only <a> with no href
    if (n.tag === 'a' && !n.attrs?.href) {
      out.push(...children);
      continue;
    }

    const cleanEl: TelegraphNodeElement = { tag: n.tag, children };
    if (n.attrs && (n.attrs.href || n.attrs.src)) cleanEl.attrs = n.attrs;
    out.push(cleanEl);
  }
  return out;
}

function countImagesInNodes(nodes: TelegraphNode[]): number {
  let count = 0;
  for (const n of nodes) {
    if (typeof n === 'string') continue;
    if (n.tag === 'img') count++;
    if (n.children) count += countImagesInNodes(n.children);
  }
  return count;
}

function extractPlainTextFromNodes(nodes: TelegraphNode[]): string {
  const parts: string[] = [];
  const walk = (arr: TelegraphNode[]) => {
    for (const n of arr) {
      if (typeof n === 'string') {
        parts.push(n);
      } else if (n.children) {
        walk(n.children);
        if (['p', 'h3', 'h4', 'li', 'blockquote', 'aside', 'figure'].includes(n.tag)) {
          parts.push(' ');
        }
      }
    }
  };
  walk(nodes);
  return parts.join('').replace(/\s+/g, ' ').trim();
}

function enforceTelegraphSizeLimit(nodes: TelegraphNode[], maxBytes = TELEGRAPH_MAX_CONTENT_BYTES): {
  nodes: TelegraphNode[];
  bytes: number;
  truncated: boolean;
} {
  let json = JSON.stringify(nodes);
  let bytes = Buffer.byteLength(json, 'utf8');
  if (bytes <= maxBytes) return { nodes, bytes, truncated: false };

  const kept: TelegraphNode[] = [];
  for (const n of nodes) {
    const candidate = [...kept, n, { tag: 'p', children: ['… (материал сокращён под лимит Telegraph 64 КБ)'] }];
    const size = Buffer.byteLength(JSON.stringify(candidate), 'utf8');
    if (size > maxBytes) break;
    kept.push(n);
  }
  if (kept.length === 0) {
    const fallbackText = extractPlainTextFromNodes(nodes).slice(0, 6000);
    kept.push({ tag: 'p', children: [fallbackText || 'Публикация'] });
  } else {
    kept.push({ tag: 'p', children: ['… (материал сокращён под лимит Telegraph 64 КБ)'] });
  }
  bytes = Buffer.byteLength(JSON.stringify(kept), 'utf8');
  return { nodes: kept, bytes, truncated: true };
}

export function buildTelegraphContent(params: {
  title: string;
  bodyText: string;
  coverUrl?: string;
  videoUrl?: string;
  linkUrl?: string;
  sourceAttribution?: string;
}): BuildTelegraphContentResult {
  const baseOrigin = (() => {
    try {
      return params.linkUrl ? new URL(params.linkUrl).origin : 'https://iismm.ru';
    } catch {
      return 'https://iismm.ru';
    }
  })();

  const cleanTitle = String(params.title || 'Публикация').trim().slice(0, 256);
  const html = normalizeToTelegraphHtml(params.bodyText || '', params.linkUrl || baseOrigin, cleanTitle);
  const nodes = parseHtmlToTelegraphNodes(html, baseOrigin);

  // Strip whitespace-only root strings so Telegraph renders crisp top-level blocks
  const blockNodes: TelegraphNode[] = nodes.filter((n) =>
    typeof n === 'string' ? n.trim().length > 0 : true
  );

  // Prepend cover image if not already present inside content
  const rawCover = normalizeProTalkMediaUrl(params.coverUrl || '') || String(params.coverUrl || '').trim();
  const serializedBefore = JSON.stringify(blockNodes);
  if (rawCover && isSafeHttpUrl(rawCover) && !serializedBefore.includes(rawCover)) {
    blockNodes.unshift({
      tag: 'figure',
      children: [{ tag: 'img', attrs: { src: rawCover } }]
    });
  }

  // Append direct MP4 video if provided and not already embedded
  const rawVideo = String(params.videoUrl || '').trim();
  if (rawVideo && isSafeHttpUrl(rawVideo) && /\.(mp4|m4v|webm)(\?|#|$)/i.test(rawVideo) && !serializedBefore.includes(rawVideo)) {
    blockNodes.push({
      tag: 'figure',
      children: [{ tag: 'video', attrs: { src: rawVideo } }]
    });
  }

  // Optional source attribution link at the end
  if (params.sourceAttribution && params.linkUrl && isSafeHttpUrl(params.linkUrl)) {
    blockNodes.push({
      tag: 'aside',
      children: [
        `${params.sourceAttribution}: `,
        { tag: 'a', attrs: { href: stripUtmParams(params.linkUrl) }, children: [params.linkUrl] }
      ]
    });
  }

  // Ensure at least one valid content node
  if (blockNodes.length === 0) {
    blockNodes.push({ tag: 'p', children: [cleanTitle || 'Публикация'] });
  }

  const bounded = enforceTelegraphSizeLimit(blockNodes);
  return {
    nodes: bounded.nodes,
    bytes: bounded.bytes,
    truncated: bounded.truncated,
    plainText: extractPlainTextFromNodes(bounded.nodes).slice(0, 4000),
    imageCount: countImagesInNodes(bounded.nodes)
  };
}
