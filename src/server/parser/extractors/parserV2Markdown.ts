import { isSafePublicUrl } from './parserUrlAndSafety';

export interface TgEntity {
  type: string;
  offset: number;
  length: number;
  url?: string;
  language?: string;
  user?: { id?: number; username?: string; first_name?: string; last_name?: string };
  custom_emoji_id?: string;
  unix_time?: number;
  date_time_format?: string;
}

export function wrapWithWhitespacePreserved(text: string, prefix: string, suffix: string): string {
  if (!text) return '';
  if (text.includes('\n')) {
    return text
      .split('\n')
      .map((line) => (line.trim() ? wrapWithWhitespacePreserved(line, prefix, suffix) : line))
      .join('\n');
  }
  const leading = text.match(/^\s*/)?.[0] || '';
  const trailing = text.match(/\s*$/)?.[0] || '';
  const core = text.slice(leading.length, text.length - trailing.length);
  if (!core) return text;
  return `${leading}${prefix}${core}${suffix}${trailing}`;
}

export function preserveTelegramLineBreaks(md: string): string {
  if (!md) return '';
  const lines = String(md).replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  let inFence = false;
  const isBlockStart = (line: string) => {
    const t = line.trim();
    return (
      !t ||
      t.startsWith('```') ||
      /^#{1,6}\s/.test(t) ||
      /^---+$/.test(t) ||
      /^[-*+]\s/.test(t) ||
      /^\d+\.\s/.test(t) ||
      /^\|.*\|$/.test(t)
    );
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (trimmed.startsWith('```')) {
      inFence = !inFence;
      out.push(line);
      continue;
    }
    if (inFence) {
      out.push(line);
      continue;
    }

    const nextLine = i < lines.length - 1 ? lines[i + 1] : '';
    const nextTrimmed = nextLine.trim();
    const isQuoteLine = trimmed.startsWith('>');
    const nextIsQuoteLine = nextTrimmed.startsWith('>');

    if (
      trimmed &&
      nextTrimmed &&
      !line.endsWith('  ') &&
      (isQuoteLine && nextIsQuoteLine
        ? trimmed !== '>' && nextTrimmed !== '>'
        : !isBlockStart(line) && !isBlockStart(nextLine))
    ) {
      out.push(`${line}  `);
    } else {
      out.push(line);
    }
  }
  return out.join('\n');
}

export function telegramEntitiesToMarkdown(rawText: string, entities?: TgEntity[]): string {
  const text = String(rawText || '');
  if (!text) return '';
  if (!Array.isArray(entities) || entities.length === 0) {
    return preserveTelegramLineBreaks(text.replace(/\n{3,}/g, '\n\n').trim());
  }

  const valid = entities
    .filter(
      (e) =>
        e &&
        typeof e.offset === 'number' &&
        typeof e.length === 'number' &&
        e.length > 0 &&
        e.offset >= 0 &&
        e.offset < text.length
    )
    .map((e) => ({ ...e, end: Math.min(text.length, e.offset + e.length) }))
    .sort((a, b) => a.offset - b.offset || b.end - a.end);

  function renderRange(start: number, end: number, pool: typeof valid): string {
    let out = '';
    let cursor = start;

    for (let i = 0; i < pool.length; i++) {
      const ent = pool[i];
      if (ent.offset < cursor || ent.offset >= end) continue;
      const entEnd = Math.min(end, ent.end);
      if (entEnd <= ent.offset) continue;

      if (ent.offset > cursor) {
        out += text.slice(cursor, ent.offset);
      }

      const nested = pool.filter((other, idx) => idx !== i && other.offset >= ent.offset && other.end <= entEnd);
      const inner = renderRange(ent.offset, entEnd, nested);
      const rawSlice = text.slice(ent.offset, entEnd);

      switch (ent.type) {
        case 'bold':
          out += wrapWithWhitespacePreserved(inner, '**', '**');
          break;
        case 'italic':
          out += wrapWithWhitespacePreserved(inner, '*', '*');
          break;
        case 'strikethrough':
          out += wrapWithWhitespacePreserved(inner, '~~', '~~');
          break;
        case 'code': {
          const cleanCode = rawSlice.replace(/`/g, '');
          out += cleanCode.includes('\n')
            ? wrapWithWhitespacePreserved(cleanCode, '`', '`')
            : `\`${cleanCode}\``;
          break;
        }
        case 'pre': {
          const lang = (ent.language || '').replace(/[^a-zA-Z0-9_-]/g, '');
          out += `\n\n\`\`\`${lang}\n${rawSlice}\n\`\`\`\n\n`;
          break;
        }
        case 'text_link': {
          const safeUrl = isSafePublicUrl(ent.url);
          out += safeUrl ? `[${inner}](${safeUrl})` : inner;
          break;
        }
        case 'url': {
          const candidate = /^https?:\/\//i.test(rawSlice.trim()) ? rawSlice.trim() : `https://${rawSlice.trim()}`;
          const safeUrl = isSafePublicUrl(candidate);
          out += safeUrl ? `[${rawSlice}](${safeUrl})` : rawSlice;
          break;
        }
        case 'email': {
          const mail = rawSlice.trim();
          out += mail ? `[${mail}](mailto:${mail})` : rawSlice;
          break;
        }
        case 'phone_number': {
          const tel = rawSlice.trim().replace(/[^\d+]/g, '');
          out += tel ? `[${rawSlice.trim()}](tel:${tel})` : rawSlice;
          break;
        }
        case 'mention': {
          const handle = rawSlice.trim().replace(/^@/, '');
          out += handle ? `[${rawSlice}](https://t.me/${encodeURIComponent(handle)})` : rawSlice;
          break;
        }
        case 'text_mention': {
          const username = ent.user?.username ? String(ent.user.username).replace(/^@/, '') : '';
          out += username ? `[${inner}](https://t.me/${encodeURIComponent(username)})` : inner;
          break;
        }
        case 'underline':
        case 'spoiler':
        case 'date_time':
        case 'custom_emoji':
        case 'hashtag':
        case 'cashtag':
        case 'bot_command':
          out += inner;
          break;
        case 'blockquote': {
          const quoteLines = preserveTelegramLineBreaks(inner.trim()).split('\n');
          const quoted = quoteLines.map((line) => (line.trim() ? `> ${line}` : '>')).join('\n');
          out += `\n\n${quoted}\n\n`;
          break;
        }
        case 'expandable_blockquote': {
          const cleanedInner = preserveTelegramLineBreaks(inner.trim());
          if (cleanedInner) {
            out += `\n\n\`\`\`tg-collapse\n${JSON.stringify({ markdown: cleanedInner })}\n\`\`\`\n\n`;
          }
          break;
        }
        default:
          out += inner;
          break;
      }

      cursor = entEnd;
    }

    if (cursor < end) out += text.slice(cursor, end);
    return out;
  }

  return preserveTelegramLineBreaks(renderRange(0, text.length, valid).replace(/\n{3,}/g, '\n\n').trim());
}
