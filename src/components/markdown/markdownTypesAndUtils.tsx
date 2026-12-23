import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Code, Copy, Check, Clock, ExternalLink, ZoomIn, ZoomOut, X } from 'lucide-react';
import {
  RichButtonChip,
  parseTgButtonElement
} from '../post-editor/preview/RichButtonsAndMediaPreview';
import { CachedMediaImage } from '../CachedMediaImage';
import { normalizeProTalkMediaUrl } from '../../constants/proTalkStorage';
import { repairMalformedInlineHtmlTags } from '../../utils/formatting/postTitleAndTagHelpers';

export interface LightboxImageItem {
  url: string;
  alt?: string;
}

export interface MarkdownRendererProps {
  content: string;
  format?: 'v2' | 'rich' | 'markdown' | 'html' | 'auto';
  isCompact?: boolean;
  maxLines?: number;
  attachmentType?: string;
  attachmentUrl?: string;
  attachmentUrls?: string[];
  inlineButtons?: Array<Array<{ text: string; url?: string; callback_data?: string; callbackData?: string; style?: string; color?: string; type?: string }>>;
  signature?: string;
  uppercaseHeader?: boolean;
  enableImageZoom?: boolean;
  onImageClick?: (url: string, alt?: string) => void;
}

export interface ParsedRichBlock {
  type: string;
  [key: string]: any;
}

export interface V2Block {
  type: 'empty' | 'quote' | 'expandable_quote' | 'codeblock' | 'line' | 'image';
  content?: string;
  code?: string;
  lang?: string;
  url?: string;
  alt?: string;
}

export function getInlineButtonStyleClasses(style?: string, color?: string): string {
  const s = String(style || color || 'default').toLowerCase().trim();
  switch (s) {
    case 'primary':
    case 'blue':
      return 'bg-sky-500 hover:bg-sky-600 text-white border border-sky-600 shadow-2xs';
    case 'danger':
    case 'red':
      return 'bg-rose-500 hover:bg-rose-600 text-white border border-rose-600 shadow-2xs';
    case 'success':
    case 'green':
      return 'bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 hover:brightness-105 text-white border border-pink-300 shadow-2xs';
    case 'orange':
    case 'amber':
      return 'bg-orange-500 hover:bg-orange-600 text-white border border-orange-600 shadow-2xs';
    case 'brand':
    case 'gradient':
      return 'bg-gradient-to-r from-sky-400 via-pink-500 to-orange-400 hover:opacity-95 text-white border border-pink-300 shadow-2xs';
    case 'default':
    default:
      return 'bg-slate-200/90 hover:bg-slate-200 text-slate-900 border border-slate-300 shadow-2xs';
  }
}

export function LightTelegramSpoiler({ children }: { children: React.ReactNode; [key: string]: any }) {
  const [isRevealed, setIsRevealed] = useState(false);

  return (
    <span
      onClick={(e) => {
        e.stopPropagation();
        setIsRevealed(prev => !prev);
      }}
      className={`relative inline-block cursor-pointer select-none transition-all duration-200 rounded-md align-middle mx-0.5 ${
        isRevealed
          ? 'bg-pink-100/90 border border-pink-300 text-slate-900 px-1.5 py-0.5'
          : 'bg-gradient-to-r from-sky-200 via-pink-200 to-orange-200 text-transparent border border-pink-300 px-2 py-0.5 overflow-hidden shadow-2xs'
      }`}
      title={isRevealed ? 'Спойлер открыт (нажмите, чтобы скрыть)' : 'Нажмите, чтобы прочитать спойлер'}
    >
      {!isRevealed && (
        <span
          className="absolute inset-0 pointer-events-none opacity-80 animate-pulse flex items-center justify-center text-pink-600 text-[14px] font-bold"
          style={{
            backgroundImage: 'radial-gradient(#ec4899 1.5px, transparent 1.5px)',
            backgroundSize: '5px 5px',
          }}
        >
          🔒
        </span>
      )}
      <span className={isRevealed ? '' : 'invisible'}>
        {children}
      </span>
    </span>
  );
}

export function LightTelegramCodeBlock({ code, lang, isCompact = false }: { code: string; lang?: string; isCompact?: boolean; [key: string]: any }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = (e: React.MouseEvent) => {
    e.stopPropagation();
    navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div
      onClick={handleCopy}
      title="нажмите на блок для копирования кода"
      className={`${isCompact ? 'my-1.5' : 'my-2.5'} rounded-2xl border border-pink-300 bg-gradient-to-r from-sky-50/70 via-pink-50/70 via-orange-50/70 via-pink-50/70 to-sky-50/70 backdrop-blur-xs overflow-hidden shadow-2xs cursor-pointer hover:border-pink-400 transition-all group`}
    >
      <div className={`flex items-center justify-between ${isCompact ? 'px-2.5 py-1' : 'px-3.5 py-1.5'} bg-gradient-to-r from-sky-100/90 via-pink-100/90 via-orange-100/90 to-sky-100/90 border-b border-pink-200 text-[14px] font-mono text-slate-800 font-bold`}>
        <span className="flex items-center space-x-1.5">
          <Code size={14} className="text-pink-600 shrink-0" />
          <span className="text-[14px] font-bold text-slate-800 lowercase">{lang || 'код'}</span>
        </span>
        <button
          type="button"
          onClick={handleCopy}
          className="flex items-center space-x-1.5 text-pink-700 hover:text-pink-900 font-bold cursor-pointer px-2.5 py-0.5 rounded-xl bg-white/90 hover:bg-white border border-pink-200 shadow-2xs transition-all text-[14px]"
        >
          {copied ? (
            <>
              <Check size={14} className="text-pink-600 shrink-0" />
              <span className="text-pink-700 font-bold text-[14px]">скопировано</span>
            </>
          ) : (
            <>
              <Copy size={14} className="text-pink-600 shrink-0" />
              <span className="text-[14px]">копировать</span>
            </>
          )}
        </button>
      </div>
      <pre className={`${isCompact ? 'p-2.5 max-h-24' : 'p-3.5'} text-[14px] font-mono text-slate-900 overflow-x-auto whitespace-pre-wrap select-all bg-white/80 leading-relaxed font-medium`}>
        <code>{code}</code>
      </pre>
    </div>
  );
}

export function isTableDelimiterRow(lineStr?: string): boolean {
  if (!lineStr) return false;
  const trimmed = lineStr.trim();
  if (!trimmed) return false;
  if (!/^\|?(\s*:?-{1,}:?\s*\|)+\s*:?-{1,}:?\s*\|?$/.test(trimmed) &&
      !/^:?-{1,}:?(\s*\|\s*:?-{1,}:?)+$/.test(trimmed)) {
    return false;
  }
  return true;
}

const SAFE_ENTITY_MAP: Record<string, string> = {
  '&quot;': '"',
  '&#39;': "'",
  '&#x27;': "'",
  '&apos;': "'",
  '&laquo;': '«',
  '&raquo;': '»',
  '&mdash;': '—',
  '&ndash;': '–',
  '&hellip;': '…',
  '&nbsp;': ' ',
  '&amp;': '&'
};

function decodeSafeHtmlEntities(str: string): string {
  if (!str || !str.includes('&')) return str;
  return str.replace(
    /&(?:quot|#39|#x27|apos|laquo|raquo|mdash|ndash|hellip|nbsp|amp);/gi,
    (m) => SAFE_ENTITY_MAP[m.toLowerCase()] ?? m
  );
}

interface InlineStyleCtx {
  bold?: boolean;
  italic?: boolean;
}

const SAFE_LINK_SCHEME_RE = /^(?:https?:\/\/|tg:\/\/|mailto:|#|\/(?!\/))/i;

function isSafeLinkUrl(url: string): boolean {
  const trimmed = (url || '').trim();
  if (!trimmed) return false;
  return SAFE_LINK_SCHEME_RE.test(trimmed);
}

const HTML_TAG_ALIASES: Record<string, string[]> = {
  b: ['b', 'strong'],
  strong: ['b', 'strong'],
  i: ['i', 'em'],
  em: ['i', 'em'],
  u: ['u', 'ins'],
  ins: ['u', 'ins'],
  s: ['s', 'del', 'strike'],
  del: ['s', 'del', 'strike'],
  strike: ['s', 'del', 'strike'],
  sup: ['sup'],
  sub: ['sub'],
  'tg-spoiler': ['tg-spoiler'],
  a: ['a'],
  'tg-emoji': ['tg-emoji'],
  'tg-time': ['tg-time'],
  'tg-button': ['tg-button'],
};

function findMatchingHtmlClose(
  src: string,
  contentStart: number,
  tagName: string
): { contentEnd: number; tagEnd: number } | null {
  const lower = tagName.toLowerCase();
  const aliases = HTML_TAG_ALIASES[lower] || [lower];
  const escaped = aliases.map((a) => a.replace('-', '\\-')).join('|');
  const scanRe = new RegExp(`<(\\/?)(${escaped})(?:\\s[^>]*)?>`, 'gi');
  scanRe.lastIndex = contentStart;
  let depth = 1;
  let m: RegExpExecArray | null;
  while ((m = scanRe.exec(src)) !== null) {
    if (m[1] === '/') {
      depth--;
      if (depth === 0) {
        return { contentEnd: m.index, tagEnd: m.index + m[0].length };
      }
    } else {
      depth++;
    }
  }
  return null;
}

function parseMarkdownLinkAt(
  src: string,
  startIdx: number
): { label: string; url: string; endIdx: number } | null {
  if (src[startIdx] !== '[') return null;
  let bracketDepth = 0;
  let i = startIdx;
  while (i < src.length) {
    const ch = src[i];
    if (ch === '\\' && i + 1 < src.length) {
      i += 2;
      continue;
    }
    if (ch === '`') {
      const closeTick = src.indexOf('`', i + 1);
      if (closeTick !== -1) {
        i = closeTick + 1;
        continue;
      }
    }
    if (ch === '[') bracketDepth++;
    else if (ch === ']') {
      bracketDepth--;
      if (bracketDepth === 0) break;
    }
    i++;
  }
  if (bracketDepth !== 0 || i >= src.length) return null;
  const label = src.slice(startIdx + 1, i);
  if (src[i + 1] !== '(') return null;

  let parenDepth = 0;
  let j = i + 1;
  while (j < src.length) {
    const ch = src[j];
    if (ch === '\\' && j + 1 < src.length) {
      j += 2;
      continue;
    }
    if (ch === '(') parenDepth++;
    else if (ch === ')') {
      parenDepth--;
      if (parenDepth === 0) break;
    }
    j++;
  }
  if (parenDepth !== 0 || j >= src.length) return null;
  const rawDest = src.slice(i + 2, j).trim();
  const urlMatch = rawDest.match(/^(\S+)(?:\s+["'][\s\S]*["'])?$/);
  const url = urlMatch ? urlMatch[1] : rawDest;
  if (!url) return null;
  return { label, url, endIdx: j + 1 };
}

function findClosingMdDelimiter(
  src: string,
  fromIdx: number,
  delim: string,
  allowNewline = false
): number {
  const len = delim.length;
  let i = fromIdx;
  while (i <= src.length - len) {
    const ch = src[i];
    if (!allowNewline && ch === '\n') return -1;

    // Skip inline code spans
    if (ch === '`') {
      const closeTick = src.indexOf('`', i + 1);
      if (closeTick !== -1 && (allowNewline || !src.slice(i + 1, closeTick).includes('\n'))) {
        i = closeTick + 1;
        continue;
      }
    }

    // Skip markdown links/images so _ or * inside URLs do not prematurely close formatting
    if (ch === '[' || (ch === '!' && src[i + 1] === '[')) {
      const linkStart = ch === '!' ? i + 1 : i;
      const parsed = parseMarkdownLinkAt(src, linkStart);
      if (parsed) {
        i = parsed.endIdx;
        continue;
      }
    }

    // Skip HTML anchor/opening tags so _ or * inside href="..." do not break formatting
    if (ch === '<') {
      const tagEnd = src.indexOf('>', i + 1);
      if (tagEnd !== -1 && (allowNewline || !src.slice(i, tagEnd).includes('\n'))) {
        if (/^<[a-zA-Z\/]/.test(src.slice(i, tagEnd + 1))) {
          i = tagEnd + 1;
          continue;
        }
      }
    }

    if (src.startsWith(delim, i)) {
      // Do not close single * or _ on the first char of ** or __ unless inside ***
      if (len === 1 && (delim === '*' || delim === '_' || delim === '~')) {
        if (src[i + 1] === delim) {
          // Skip exact double run inside single-delimiter span (e.g. *[**bold**](url)*)
          const innerDoubleEnd = src.indexOf(delim + delim, i + 2);
          if (innerDoubleEnd !== -1 && (allowNewline || !src.slice(i + 2, innerDoubleEnd).includes('\n'))) {
            i = innerDoubleEnd + 2;
            continue;
          }
        }
        // For single _, require non-word boundary after closing delimiter
        if (delim === '_' && i + 1 < src.length && /[a-zA-Z0-9А-Яа-яЁё]/.test(src[i + 1])) {
          i++;
          continue;
        }
      }
      if (i > fromIdx) return i;
    }

    i++;
  }
  return -1;
}

function getAnchorClassName(styleCtx?: InlineStyleCtx): string {
  const weightClass = styleCtx?.bold ? 'font-extrabold' : 'font-semibold';
  const italicClass = styleCtx?.italic ? 'italic' : '';
  return `text-pink-600 ${weightClass} ${italicClass} underline decoration-pink-300 hover:text-pink-800 hover:decoration-pink-600 transition-colors inline-flex items-baseline gap-0.5 break-words`.replace(/\s+/g, ' ').trim();
}

function renderPlainSegmentWithUrls(
  seg: string,
  keyPrefix: string,
  styleCtx?: InlineStyleCtx
): React.ReactNode {
  if (!seg) return null;
  const urlSegments = seg.split(/(https?:\/\/[^\s<>"')]+)/g);
  if (urlSegments.length === 1) {
    return decodeSafeHtmlEntities(seg);
  }
  const weightClass = styleCtx?.bold ? 'font-extrabold' : 'font-semibold';
  const italicClass = styleCtx?.italic ? 'italic' : '';
  return (
    <React.Fragment key={keyPrefix}>
      {urlSegments.map((piece, sIdx) =>
        /^https?:\/\//i.test(piece) && isSafeLinkUrl(piece) ? (
          <a
            key={`${keyPrefix}_u_${sIdx}`}
            href={piece}
            target="_blank"
            rel="noreferrer"
            className={`text-sky-700 hover:text-pink-600 underline decoration-pink-300 ${weightClass} ${italicClass} break-all`.replace(/\s+/g, ' ').trim()}
          >
            {piece}
          </a>
        ) : (
          <React.Fragment key={`${keyPrefix}_t_${sIdx}`}>{decodeSafeHtmlEntities(piece)}</React.Fragment>
        )
      )}
    </React.Fragment>
  );
}

function parseTelegramInlineNodes(
  input: string,
  format: 'v2' | 'rich',
  onImageClick?: (url: string, alt?: string) => void,
  styleCtx?: InlineStyleCtx,
  depth = 0
): React.ReactNode[] {
  if (!input || depth > 12) return input ? [decodeSafeHtmlEntities(input)] : [];

  const nodes: React.ReactNode[] = [];
  let plainBuf = '';
  let i = 0;
  let k = 0;

  const flushPlain = () => {
    if (!plainBuf) return;
    nodes.push(
      <React.Fragment key={`p_${depth}_${k++}`}>
        {renderPlainSegmentWithUrls(plainBuf, `p_${depth}_${k}`, styleCtx)}
      </React.Fragment>
    );
    plainBuf = '';
  };

  while (i < input.length) {
    const ch = input[i];

    // 1. Fenced code block ```...```
    if (ch === '`' && input.startsWith('```', i)) {
      const end = input.indexOf('```', i + 3);
      if (end !== -1) {
        flushPlain();
        const innerCode = input.slice(i + 3, end);
        const langMatch = innerCode.match(/^([a-zA-Z0-9_-]+)[ \t]*\n([\s\S]*)$/);
        const codeLang = langMatch ? langMatch[1] : undefined;
        const rawCode = (langMatch ? langMatch[2] : innerCode).replace(/^\n+|\n+$/g, '');
        nodes.push(<LightTelegramCodeBlock key={`cb_${depth}_${k++}`} code={rawCode} lang={codeLang} />);
        i = end + 3;
        continue;
      }
    }

    // 2. Inline code `...`
    if (ch === '`') {
      const end = input.indexOf('`', i + 1);
      if (end !== -1 && end > i + 1 && !input.slice(i + 1, end).includes('\n')) {
        flushPlain();
        nodes.push(
          <code
            key={`c_${depth}_${k++}`}
            className="bg-white/80 text-pink-700 font-mono text-[14px] px-2 py-0.5 rounded-lg border border-pink-300 shadow-2xs select-all font-semibold mx-0.5"
          >
            {input.slice(i + 1, end)}
          </code>
        );
        i = end + 1;
        continue;
      }
    }

    // 3. Markdown spoiler ||...||
    if (ch === '|' && input.startsWith('||', i)) {
      const end = findClosingMdDelimiter(input, i + 2, '||', true);
      if (end !== -1) {
        flushPlain();
        const inner = input.slice(i + 2, end);
        nodes.push(
          <LightTelegramSpoiler key={`sp_${depth}_${k++}`}>
            {parseTelegramInlineNodes(inner, format, onImageClick, styleCtx, depth + 1)}
          </LightTelegramSpoiler>
        );
        i = end + 2;
        continue;
      }
    }

    // 4. HTML tags
    if (ch === '<') {
      // <br> / <br/>
      const brMatch = input.slice(i).match(/^<br\s*\/?>/i);
      if (brMatch) {
        flushPlain();
        nodes.push(<br key={`br_${depth}_${k++}`} />);
        i += brMatch[0].length;
        continue;
      }

      const openMatch = input
        .slice(i)
        .match(/^<(b|strong|i|em|u|ins|s|del|strike|sup|sub|tg-spoiler|tg-emoji|tg-time|tg-button|a)(\s[^>]*)?>/i);
      if (openMatch) {
        const tag = openMatch[1].toLowerCase();
        const attrs = openMatch[2] || '';
        const contentStart = i + openMatch[0].length;
        const closed = findMatchingHtmlClose(input, contentStart, tag);
        if (closed) {
          const inner = input.slice(contentStart, closed.contentEnd);
          flushPlain();
          const key = `ht_${depth}_${k++}`;

          if (tag === 'tg-spoiler') {
            nodes.push(
              <LightTelegramSpoiler key={key}>
                {parseTelegramInlineNodes(inner, format, onImageClick, styleCtx, depth + 1)}
              </LightTelegramSpoiler>
            );
          } else if (tag === 'u' || tag === 'ins') {
            nodes.push(
              <span key={key} className="underline decoration-pink-500 decoration-2 font-medium">
                {parseTelegramInlineNodes(inner, format, onImageClick, styleCtx, depth + 1)}
              </span>
            );
          } else if (tag === 'b' || tag === 'strong') {
            nodes.push(
              <strong key={key} className="font-extrabold text-slate-950">
                {parseTelegramInlineNodes(inner, format, onImageClick, { ...styleCtx, bold: true }, depth + 1)}
              </strong>
            );
          } else if (tag === 'i' || tag === 'em') {
            nodes.push(
              <em key={key} className="italic">
                {parseTelegramInlineNodes(inner, format, onImageClick, { ...styleCtx, italic: true }, depth + 1)}
              </em>
            );
          } else if (tag === 's' || tag === 'del' || tag === 'strike') {
            nodes.push(
              <del key={key} className="line-through text-slate-500 font-medium">
                {parseTelegramInlineNodes(inner, format, onImageClick, styleCtx, depth + 1)}
              </del>
            );
          } else if (tag === 'sup') {
            nodes.push(
              <sup key={key} className="text-[14px] font-semibold">
                {parseTelegramInlineNodes(inner, format, onImageClick, styleCtx, depth + 1)}
              </sup>
            );
          } else if (tag === 'sub') {
            nodes.push(
              <sub key={key} className="text-[14px] font-semibold">
                {parseTelegramInlineNodes(inner, format, onImageClick, styleCtx, depth + 1)}
              </sub>
            );
          } else if (tag === 'tg-emoji') {
            const idMatch = attrs.match(/emoji-id=["']?(\d+)["']?/i);
            const emojiId = idMatch ? idMatch[1] : '';
            const emojiChar = inner || '✨';
            nodes.push(
              <span
                key={key}
                className="inline-flex items-center space-x-1 bg-white/95 border border-pink-300 px-1.5 py-0.5 rounded-lg text-pink-700 font-bold text-[14px] shadow-2xs mx-0.5 align-middle"
                title={`Telegram Premium Emoji ID: ${emojiId}`}
              >
                <span>{emojiChar}</span>
                <span className="text-[14px] text-pink-500">💎</span>
              </span>
            );
          } else if (tag === 'tg-time') {
            nodes.push(
              <span
                key={key}
                className="inline-flex items-center space-x-1 bg-white/95 border border-pink-300 px-2 py-0.5 rounded-lg text-pink-700 font-mono text-[14px] font-semibold shadow-2xs mx-0.5 align-middle"
              >
                <Clock size={14} className="text-pink-600 shrink-0" />
                <span>{inner || 'Время'}</span>
              </span>
            );
          } else if (tag === 'tg-button') {
            const parsedBtn = parseTgButtonElement(input.slice(i, closed.tagEnd));
            if (parsedBtn) {
              nodes.push(<RichButtonChip key={key} btn={parsedBtn} inline />);
            } else {
              nodes.push(inner);
            }
          } else if (tag === 'a') {
            const hrefMatch = attrs.match(/href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
            const url = (hrefMatch?.[1] || hrefMatch?.[2] || hrefMatch?.[3] || '').trim();
            if (url && isSafeLinkUrl(url)) {
              const renderedLabel = inner
                ? parseTelegramInlineNodes(inner, format, onImageClick, styleCtx, depth + 1)
                : url;
              nodes.push(
                <a
                  key={key}
                  href={url}
                  target={url.startsWith('#') ? undefined : '_blank'}
                  rel="noreferrer"
                  className={getAnchorClassName(styleCtx)}
                >
                  <span>{renderedLabel}</span>
                  <ExternalLink size={12} className="shrink-0 text-pink-500 self-center" />
                </a>
              );
            } else {
              nodes.push(...parseTelegramInlineNodes(inner, format, onImageClick, styleCtx, depth + 1));
            }
          }

          i = closed.tagEnd;
          continue;
        }
      }
    }

    // 5. Markdown images & custom emoji & links
    if (ch === '!' && input[i + 1] === '[') {
      const parsed = parseMarkdownLinkAt(input, i + 1);
      if (parsed) {
        if (parsed.url.startsWith('tg://emoji')) {
          const emojiId = parsed.url.match(/id=(\d+)/)?.[1] || '';
          flushPlain();
          nodes.push(
            <span
              key={`em_${depth}_${k++}`}
              className="inline-flex items-center space-x-1 bg-white/95 border border-pink-300 px-1.5 py-0.5 rounded-lg text-pink-700 font-bold text-[14px] shadow-2xs mx-0.5 align-middle"
              title={`Telegram Premium Emoji ID: ${emojiId}`}
            >
              <span>{parsed.label || '✨'}</span>
              <span className="text-[14px] text-pink-500">💎</span>
            </span>
          );
          i = parsed.endIdx;
          continue;
        }
        const imgUrl = normalizeProTalkMediaUrl(parsed.url) || parsed.url;
        if (imgUrl && isSafeLinkUrl(imgUrl)) {
          flushPlain();
          nodes.push(
            <ZoomableMarkdownImage
              key={`im_${depth}_${k++}`}
              url={imgUrl}
              alt={parsed.label}
              onImageClick={onImageClick}
            />
          );
          i = parsed.endIdx;
          continue;
        }
      }
    }

    if (ch === '[') {
      const parsed = parseMarkdownLinkAt(input, i);
      if (parsed) {
        if (parsed.url.startsWith('tg://emoji')) {
          const emojiId = parsed.url.match(/id=(\d+)/)?.[1] || '';
          flushPlain();
          nodes.push(
            <span
              key={`em2_${depth}_${k++}`}
              className="inline-flex items-center space-x-1 bg-white/95 border border-pink-300 px-1.5 py-0.5 rounded-lg text-pink-700 font-bold text-[14px] shadow-2xs mx-0.5 align-middle"
              title={`Telegram Premium Emoji ID: ${emojiId}`}
            >
              <span>{parsed.label || '✨'}</span>
              <span className="text-[14px] text-pink-500">💎</span>
            </span>
          );
          i = parsed.endIdx;
          continue;
        }
        // Invisible-label image link: [​](https://...)
        if (/^[\u200B\s]*$/.test(parsed.label) && /^https?:\/\//i.test(parsed.url)) {
          const imgUrl = normalizeProTalkMediaUrl(parsed.url) || parsed.url;
          flushPlain();
          nodes.push(
            <ZoomableMarkdownImage
              key={`im2_${depth}_${k++}`}
              url={imgUrl}
              alt=""
              onImageClick={onImageClick}
            />
          );
          i = parsed.endIdx;
          continue;
        }
        if (isSafeLinkUrl(parsed.url)) {
          flushPlain();
          const renderedLabel = parsed.label
            ? parseTelegramInlineNodes(parsed.label, format, onImageClick, styleCtx, depth + 1)
            : parsed.url;
          nodes.push(
            <a
              key={`ml_${depth}_${k++}`}
              href={parsed.url}
              target={parsed.url.startsWith('#') ? undefined : '_blank'}
              rel="noreferrer"
              className={getAnchorClassName(styleCtx)}
            >
              <span>{renderedLabel}</span>
              <ExternalLink size={12} className="shrink-0 text-pink-500 self-center" />
            </a>
          );
          i = parsed.endIdx;
          continue;
        }
      }
    }

    // 6. ***bold+italic***
    if (ch === '*' && input.startsWith('***', i)) {
      const end = findClosingMdDelimiter(input, i + 3, '***', false);
      if (end !== -1) {
        flushPlain();
        nodes.push(
          <strong key={`bi_${depth}_${k++}`} className="font-extrabold text-slate-950">
            <em className="italic">
              {parseTelegramInlineNodes(
                input.slice(i + 3, end),
                format,
                onImageClick,
                { bold: true, italic: true },
                depth + 1
              )}
            </em>
          </strong>
        );
        i = end + 3;
        continue;
      }
    }

    // 7. **bold**
    if (ch === '*' && input.startsWith('**', i)) {
      const end = findClosingMdDelimiter(input, i + 2, '**', false);
      if (end !== -1) {
        flushPlain();
        nodes.push(
          <strong key={`b_${depth}_${k++}`} className="font-extrabold text-slate-950">
            {parseTelegramInlineNodes(
              input.slice(i + 2, end),
              format,
              onImageClick,
              { ...styleCtx, bold: true },
              depth + 1
            )}
          </strong>
        );
        i = end + 2;
        continue;
      }
    }

    // 8. __underline__
    if (ch === '_' && input.startsWith('__', i)) {
      const end = findClosingMdDelimiter(input, i + 2, '__', false);
      if (end !== -1) {
        flushPlain();
        nodes.push(
          <span key={`u_${depth}_${k++}`} className="underline decoration-pink-500 decoration-2 font-medium">
            {parseTelegramInlineNodes(input.slice(i + 2, end), format, onImageClick, styleCtx, depth + 1)}
          </span>
        );
        i = end + 2;
        continue;
      }
    }

    // 9. ~~strikethrough~~
    if (ch === '~' && input.startsWith('~~', i)) {
      const end = findClosingMdDelimiter(input, i + 2, '~~', false);
      if (end !== -1) {
        flushPlain();
        nodes.push(
          <del key={`ss_${depth}_${k++}`} className="line-through text-slate-500 font-medium">
            {parseTelegramInlineNodes(input.slice(i + 2, end), format, onImageClick, styleCtx, depth + 1)}
          </del>
        );
        i = end + 2;
        continue;
      }
    }

    // 10. Single * (rich -> italic, v2 -> bold)
    if (ch === '*' && input[i + 1] !== '*' && input[i + 1] !== ' ' && input[i + 1] !== undefined) {
      const end = findClosingMdDelimiter(input, i + 1, '*', false);
      if (end !== -1 && input[end - 1] !== ' ') {
        flushPlain();
        const inner = input.slice(i + 1, end);
        if (format === 'rich') {
          nodes.push(
            <em key={`it_${depth}_${k++}`} className="italic">
              {parseTelegramInlineNodes(inner, format, onImageClick, { ...styleCtx, italic: true }, depth + 1)}
            </em>
          );
        } else {
          nodes.push(
            <strong key={`bv_${depth}_${k++}`} className="font-extrabold text-slate-950">
              {parseTelegramInlineNodes(inner, format, onImageClick, { ...styleCtx, bold: true }, depth + 1)}
            </strong>
          );
        }
        i = end + 1;
        continue;
      }
    }

    // 11. Single _italic_ (safe around URLs with underscores)
    if (
      ch === '_' &&
      input[i + 1] !== '_' &&
      input[i + 1] !== ' ' &&
      input[i + 1] !== undefined &&
      (i === 0 || !/[a-zA-Z0-9А-Яа-яЁё]/.test(input[i - 1]))
    ) {
      const end = findClosingMdDelimiter(input, i + 1, '_', false);
      if (end !== -1 && input[end - 1] !== ' ') {
        flushPlain();
        nodes.push(
          <em key={`iu_${depth}_${k++}`} className="italic">
            {parseTelegramInlineNodes(
              input.slice(i + 1, end),
              format,
              onImageClick,
              { ...styleCtx, italic: true },
              depth + 1
            )}
          </em>
        );
        i = end + 1;
        continue;
      }
    }

    // 12. Single ~strikethrough~
    if (ch === '~' && input[i + 1] !== '~' && input[i + 1] !== ' ' && input[i + 1] !== undefined) {
      const end = findClosingMdDelimiter(input, i + 1, '~', false);
      if (end !== -1 && input[end - 1] !== ' ') {
        flushPlain();
        nodes.push(
          <del key={`s1_${depth}_${k++}`} className="line-through text-slate-500 font-medium">
            {parseTelegramInlineNodes(input.slice(i + 1, end), format, onImageClick, styleCtx, depth + 1)}
          </del>
        );
        i = end + 1;
        continue;
      }
    }

    // 13. Math $$...$$ and $...$
    if (ch === '$' && input.startsWith('$$', i)) {
      const end = input.indexOf('$$', i + 2);
      if (end !== -1 && end > i + 2) {
        flushPlain();
        const content = input.slice(i + 2, end).trim();
        nodes.push(
          <span
            key={`mm_${depth}_${k++}`}
            className="my-1.5 px-3 py-1.5 rounded-xl bg-white/95 border border-pink-300 font-mono text-[14px] text-pink-700 shadow-2xs font-bold inline-block overflow-x-auto text-center"
          >
            $${content}$$
          </span>
        );
        i = end + 2;
        continue;
      }
    }

    if (ch === '$' && input[i + 1] !== '$') {
      const end = input.indexOf('$', i + 1);
      if (end !== -1 && end > i + 1 && !input.slice(i + 1, end).includes('\n')) {
        flushPlain();
        nodes.push(
          <code
            key={`m_${depth}_${k++}`}
            className="bg-pink-50 text-pink-700 font-mono text-[14px] px-2 py-0.5 rounded-lg border border-pink-300 shadow-2xs font-semibold mx-0.5"
          >
            ${input.slice(i + 1, end)}$
          </code>
        );
        i = end + 1;
        continue;
      }
    }

    plainBuf += ch;
    i++;
  }

  flushPlain();
  return nodes;
}

export function formatTelegramInline(
  text: string,
  format: 'v2' | 'rich' = 'rich',
  onImageClick?: (url: string, alt?: string) => void
): React.ReactNode {
  if (!text) return null;

  let cleaned = text;
  if (format === 'v2') {
    cleaned = cleaned.replace(/\\([_*\[\]()~`>#+\-=|{}.!\\])/g, '$1');
  }
  cleaned = repairMalformedInlineHtmlTags(cleaned);

  return (
    <span className={cleaned.includes('\n') ? 'whitespace-pre-wrap' : undefined}>
      {parseTelegramInlineNodes(cleaned, format, onImageClick, undefined, 0)}
    </span>
  );
}

export const ZoomableMarkdownImage: React.FC<{
  url: string;
  alt?: string;
  isCompact?: boolean;
  onImageClick?: (url: string, alt?: string) => void;
}> = ({ url, alt, isCompact = false, onImageClick }) => {
  const cleanUrl = normalizeProTalkMediaUrl(url) || url;
  const caption = alt && alt.trim() && alt !== 'alt' ? alt.trim() : '';
  const clickable = Boolean(onImageClick);

  const innerContent = (
    <span className="block rounded-[14.5px] p-1.5 bg-gradient-to-br from-sky-50/75 via-pink-50/75 via-orange-50/75 via-pink-50/75 to-sky-50/75 backdrop-blur-xs">
      <span className="relative flex justify-center items-center">
        <CachedMediaImage
          src={cleanUrl}
          alt={caption || 'Изображение'}
          className={
            isCompact
              ? 'w-auto h-auto max-w-full max-h-[420px] object-contain rounded-xl mx-auto block'
              : 'w-auto h-auto max-w-full max-h-[80vh] object-contain rounded-xl mx-auto block'
          }
        />
        {clickable && (
          <span className="absolute bottom-2 right-2 px-2.5 py-1 rounded-xl text-white text-[14px] font-bold shadow-md bg-gradient-to-r from-sky-400/95 via-pink-500/95 to-orange-400/95 flex items-center gap-1 pointer-events-none opacity-95 group-hover:opacity-100 transition-opacity">
            <ZoomIn className="w-4 h-4 shrink-0" />
            {!isCompact && <span className="hidden sm:inline">Увеличить</span>}
          </span>
        )}
      </span>
      {!isCompact && caption && (
        <span className="block text-center text-[14px] text-slate-800 font-medium pt-1.5 pb-0.5 px-2 break-words">
          {caption}
        </span>
      )}
    </span>
  );

  if (clickable) {
    return (
      <span className="my-2.5 flex justify-center w-full max-w-full">
        <button
          type="button"
          onClick={e => {
            e.stopPropagation();
            onImageClick?.(cleanUrl, caption || 'Изображение');
          }}
          title="Нажмите, чтобы открыть изображение в полном размере"
          className="group w-fit max-w-full p-[1.5px] rounded-2xl bg-gradient-to-r from-sky-400 via-pink-500 via-orange-400 via-pink-500 to-sky-400 shadow-xs hover:shadow-md transition-all cursor-zoom-in text-left block"
        >
          {innerContent}
        </button>
      </span>
    );
  }

  return (
    <span className="my-2.5 flex justify-center w-full max-w-full">
      <span className="block w-fit max-w-full p-[1.5px] rounded-2xl bg-gradient-to-r from-sky-400 via-pink-500 via-orange-400 via-pink-500 to-sky-400 shadow-2xs">
        {innerContent}
      </span>
    </span>
  );
}

export const ImageLightboxModal: React.FC<{
  image: LightboxImageItem | null;
  onClose: () => void;
}> = ({ image, onClose }) => {
  const [zoomed, setZoomed] = useState(false);

  useEffect(() => {
    setZoomed(false);
  }, [image?.url]);

  useEffect(() => {
    if (!image) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [image, onClose]);

  if (!image || typeof document === 'undefined') return null;

  const cleanUrl = normalizeProTalkMediaUrl(image.url) || image.url;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={image.alt || 'Просмотр изображения'}
      onClick={onClose}
      className="fixed inset-0 z-[320] flex items-center justify-center p-2.5 sm:p-6 bg-gradient-to-br from-sky-100/60 via-pink-100/60 via-orange-100/60 via-pink-100/60 to-sky-100/60 backdrop-blur-md"
    >
      <div
        onClick={e => e.stopPropagation()}
        className="w-fit max-w-[96vw] max-h-[92vh] flex flex-col p-[2px] rounded-3xl shadow-2xl bg-gradient-to-r from-sky-400 via-pink-500 via-orange-400 via-pink-500 to-sky-400"
      >
        <div className="rounded-[22px] flex flex-col max-h-[91vh] overflow-hidden bg-gradient-to-br from-sky-50/90 via-pink-50/90 via-orange-50/90 via-pink-50/90 to-sky-50/90 backdrop-blur-xl">
          <div className="px-3.5 py-2.5 sm:px-5 sm:py-3 border-b border-pink-300/70 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="min-w-0 flex-1 text-[14px] sm:text-[15px] font-bold text-slate-900 truncate pr-2">
              {image.alt?.trim() || 'Просмотр изображения'}
            </div>

            <div className="flex items-center gap-2 shrink-0 ml-auto">
              <button
                type="button"
                onClick={() => setZoomed(prev => !prev)}
                className="px-3 py-1.5 rounded-xl text-white font-bold text-[14px] shadow-xs hover:opacity-95 transition-all cursor-pointer inline-flex items-center gap-1.5 bg-gradient-to-r from-sky-400 via-pink-500 via-orange-400 via-pink-500 to-sky-400"
                title={zoomed ? 'Уместить в экран' : 'Показать крупнее'}
              >
                {zoomed ? <ZoomOut className="w-4 h-4 shrink-0" /> : <ZoomIn className="w-4 h-4 shrink-0" />}
                <span>{zoomed ? 'По экрану' : 'Крупнее'}</span>
              </button>

              <a
                href={cleanUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex px-3 py-1.5 rounded-xl text-white font-bold text-[14px] shadow-xs hover:opacity-95 transition-all items-center gap-1.5 no-underline bg-gradient-to-r from-sky-400 via-pink-500 via-orange-400 via-pink-500 to-sky-400"
                title="Открыть оригинал в новой вкладке"
              >
                <ExternalLink className="w-4 h-4 shrink-0" />
                <span>Оригинал</span>
              </a>

              <button
                type="button"
                onClick={onClose}
                className="px-3 py-1.5 rounded-xl text-white font-bold text-[14px] shadow-xs hover:opacity-95 transition-all cursor-pointer inline-flex items-center gap-1 bg-gradient-to-r from-sky-400 via-pink-500 via-orange-400 via-pink-500 to-sky-400"
                title="Закрыть просмотр"
              >
                <X className="w-4 h-4 shrink-0" />
                <span>Закрыть</span>
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-auto p-2.5 sm:p-4 flex items-center justify-center">
            <CachedMediaImage
              src={cleanUrl}
              alt={image.alt || 'Изображение'}
              className={
                zoomed
                  ? 'w-auto h-auto max-w-none min-w-[min(1150px,155vw)] sm:min-w-[1150px] rounded-2xl shadow-sm block cursor-zoom-out'
                  : 'w-auto h-auto max-w-[90vw] max-h-[75vh] object-contain rounded-2xl shadow-sm block mx-auto cursor-zoom-in'
              }
              onClick={() => setZoomed(prev => !prev)}
            />
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
