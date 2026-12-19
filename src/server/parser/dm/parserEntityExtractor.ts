import { InlineButton } from '../../../types';
import { isSafePublicUrl } from '../extractors/parserUrlAndSafety';

export interface TelegramMessageEntity {
  type: string;
  offset: number;
  length: number;
  url?: string;
  user?: { id?: number; username?: string; first_name?: string };
  language?: string;
  custom_emoji_id?: string;
}

export interface ExtractedMessageContent {
  formatted: string;
  plain: string;
  hasExpandableQuote: boolean;
  hasTablesOrMarkdownHeadings: boolean;
  inlineButtons: InlineButton[][];
  detectedFormat: 'rich' | 'v2';
}

function escapeHtmlAttr(val: string): string {
  return String(val || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeHtmlTextSegment(val: string): string {
  return String(val || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function wrapTelegramEntity(ent: TelegramMessageEntity, innerHtml: string, rawSlice: string): string {
  switch (ent.type) {
    case 'bold':
      return `<b>${innerHtml}</b>`;
    case 'italic':
      return `<i>${innerHtml}</i>`;
    case 'underline':
      return `<u>${innerHtml}</u>`;
    case 'strikethrough':
      return `<s>${innerHtml}</s>`;
    case 'code':
      return `<code>${innerHtml}</code>`;
    case 'pre': {
      const lang = String(ent.language || '').trim();
      return lang
        ? `<pre><code class="language-${escapeHtmlAttr(lang)}">${innerHtml}</code></pre>`
        : `<pre>${innerHtml}</pre>`;
    }
    case 'spoiler':
      return `<tg-spoiler>${innerHtml}</tg-spoiler>`;
    case 'blockquote':
      return `<blockquote>${innerHtml}</blockquote>`;
    case 'expandable_blockquote':
      return `<blockquote expandable>${innerHtml}</blockquote>`;
    case 'text_link': {
      const safe = isSafePublicUrl(ent.url);
      return safe ? `<a href="${escapeHtmlAttr(safe)}">${innerHtml}</a>` : innerHtml;
    }
    case 'text_mention': {
      const uid = ent.user?.id;
      return uid ? `<a href="tg://user?id=${uid}">${innerHtml}</a>` : innerHtml;
    }
    case 'custom_emoji':
      return ent.custom_emoji_id
        ? `<tg-emoji emoji-id="${escapeHtmlAttr(ent.custom_emoji_id)}">${innerHtml}</tg-emoji>`
        : innerHtml;
    case 'url':
    case 'mention':
    case 'hashtag':
    case 'cashtag':
    case 'bot_command':
    case 'email':
    case 'phone_number':
      // Keep raw entities natural so Telegram auto-links them cleanly
      return innerHtml || escapeHtmlTextSegment(rawSlice);
    default:
      return innerHtml;
  }
}

interface EntityNode {
  entity: TelegramMessageEntity;
  start: number;
  end: number;
  children: EntityNode[];
}

const IGNORED_PLAIN_ENTITY_TYPES = new Set([
  'url',
  'mention',
  'hashtag',
  'cashtag',
  'bot_command',
  'email',
  'phone_number'
]);

/**
 * Converts Telegram message text/caption + UTF-16 offset entities array into nested HTML
 * preserving nested tags (<blockquote expandable>, <b>, <i>, <a href>, <tg-spoiler>, <pre>, etc.).
 */
export function extractTelegramEntitiesToHtml(
  rawText: string,
  entities: TelegramMessageEntity[]
): { formatted: string; plain: string; hasExpandableQuote: boolean } {
  const raw = String(rawText || '');
  if (!raw.trim()) {
    return { formatted: '', plain: '', hasExpandableQuote: false };
  }

  let hasExpandableQuote = false;
  const formattingEntities = (Array.isArray(entities) ? entities : [])
    .filter((e) => {
      if (!e || typeof e.offset !== 'number' || typeof e.length !== 'number' || e.length <= 0) {
        return false;
      }
      if (e.type === 'expandable_blockquote') {
        hasExpandableQuote = true;
      }
      return !IGNORED_PLAIN_ENTITY_TYPES.has(e.type);
    })
    .map((e) => ({
      entity: e,
      start: Math.max(0, Math.min(raw.length, e.offset)),
      end: Math.max(0, Math.min(raw.length, e.offset + e.length))
    }))
    .filter((item) => item.end > item.start)
    .sort((a, b) => a.start - b.start || b.end - a.end);

  if (formattingEntities.length === 0) {
    return { formatted: raw.trim(), plain: raw.trim(), hasExpandableQuote };
  }

  // Build hierarchical tree so nested entities (e.g. <b> inside <blockquote expandable>) stay intact
  const rootChildren: EntityNode[] = [];
  const stack: EntityNode[] = [];

  for (const item of formattingEntities) {
    const node: EntityNode = {
      entity: item.entity,
      start: item.start,
      end: item.end,
      children: []
    };

    while (stack.length > 0 && stack[stack.length - 1].end <= node.start) {
      stack.pop();
    }

    if (stack.length > 0) {
      const parent = stack[stack.length - 1];
      // Clamp partially overlapping children so HTML remains strictly well-formed
      if (node.end > parent.end) {
        node.end = parent.end;
      }
      if (node.end > node.start) {
        parent.children.push(node);
        stack.push(node);
      }
    } else {
      rootChildren.push(node);
      stack.push(node);
    }
  }

  const renderRange = (rangeStart: number, rangeEnd: number, children: EntityNode[]): string => {
    let html = '';
    let cursor = rangeStart;
    for (const child of children) {
      const cStart = Math.max(cursor, child.start);
      const cEnd = Math.min(rangeEnd, child.end);
      if (cStart > cursor) {
        html += escapeHtmlTextSegment(raw.slice(cursor, cStart));
      }
      if (cEnd > cStart) {
        const inner = renderRange(cStart, cEnd, child.children);
        html += wrapTelegramEntity(child.entity, inner, raw.slice(cStart, cEnd));
        cursor = cEnd;
      }
    }
    if (cursor < rangeEnd) {
      html += escapeHtmlTextSegment(raw.slice(cursor, rangeEnd));
    }
    return html;
  };

  const formatted = renderRange(0, raw.length, rootChildren).trim();
  return {
    formatted,
    plain: raw.trim(),
    hasExpandableQuote
  };
}

/**
 * Extracts inline URL buttons from an incoming Telegram message's reply_markup.inline_keyboard.
 */
export function extractInlineButtonsFromTelegramMessage(msg: any): InlineButton[][] {
  const rows: any[] = msg?.reply_markup?.inline_keyboard;
  if (!Array.isArray(rows) || rows.length === 0) return [];

  const result: InlineButton[][] = [];
  for (const row of rows) {
    if (!Array.isArray(row)) continue;
    const cleanRow: InlineButton[] = [];
    for (const btn of row) {
      const text = String(btn?.text || '').trim();
      const rawUrl = String(btn?.url || btn?.web_app?.url || '').trim();
      const url = isSafePublicUrl(rawUrl);
      const callbackData = String(btn?.callback_data || '').trim();
      if (!text) continue;
      if (url) {
        cleanRow.push({
          id: `ext_btn_${result.length}_${cleanRow.length}`,
          text,
          type: 'url',
          url,
          value: url
        });
      } else if (callbackData) {
        cleanRow.push({
          id: `ext_btn_${result.length}_${cleanRow.length}`,
          text,
          type: 'callback',
          callbackData,
          value: callbackData
        });
      }
    }
    if (cleanRow.length > 0) {
      result.push(cleanRow);
    }
  }
  return result;
}

/**
 * Determines whether an incoming Telegram message is best handled in Rich or v2 format.
 */
export function detectIncomingPostFormat(params: {
  formattedText: string;
  plainText: string;
  hasExpandableQuote: boolean;
  hasMedia: boolean;
}): 'rich' | 'v2' {
  const plain = String(params.plainText || '').trim();
  const formatted = String(params.formattedText || '').trim();

  if (params.hasExpandableQuote) return 'rich';
  if (/<blockquote\s+expandable>/i.test(formatted)) return 'rich';
  if (params.hasMedia && plain.length > 980) return 'rich';
  if (plain.length > 3800) return 'rich';
  if (/<table\b|^\s*\|.+\|.+\|/im.test(formatted) || /^#{1,4}\s+\S+/m.test(plain)) {
    return 'rich';
  }
  return 'v2';
}

export function extractFullTelegramMessageContent(msg: any, hasMedia: boolean): ExtractedMessageContent {
  const raw = String(msg?.text ?? msg?.caption ?? '');
  const entities: TelegramMessageEntity[] = Array.isArray(msg?.entities)
    ? msg.entities
    : Array.isArray(msg?.caption_entities)
    ? msg.caption_entities
    : [];

  const tree = extractTelegramEntitiesToHtml(raw, entities);
  const inlineButtons = extractInlineButtonsFromTelegramMessage(msg);
  const hasTablesOrMarkdownHeadings =
    /<table\b|^\s*\|.+\|.+\|/im.test(tree.formatted) || /^#{1,4}\s+\S+/m.test(tree.plain);

  const detectedFormat = detectIncomingPostFormat({
    formattedText: tree.formatted,
    plainText: tree.plain,
    hasExpandableQuote: tree.hasExpandableQuote,
    hasMedia
  });

  return {
    formatted: tree.formatted,
    plain: tree.plain,
    hasExpandableQuote: tree.hasExpandableQuote,
    hasTablesOrMarkdownHeadings,
    inlineButtons,
    detectedFormat
  };
}
