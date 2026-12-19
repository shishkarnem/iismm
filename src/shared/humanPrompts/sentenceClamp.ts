/**
 * Clamps generated post or scenario text strictly to the last complete sentence
 * that fits within maxCharsLimit, preserving valid HTML / Telegram v2 / Rich tags.
 */

export function getVisibleCharCount(text: string, format: 'v2' | 'rich' = 'v2'): number {
  const s = String(text || '');
  if (!s) return 0;
  if (format === 'v2') {
    return s
      .replace(/```[A-Za-z0-9_-]*\r?\n?/g, '')
      .replace(/<[^>]+>/g, '')
      .length;
  }
  return s.length;
}

function computeClosingTagSuffix(fragment: string, format: 'v2' | 'rich'): string {
  const stack: string[] = [];
  const tokenRe =
    format === 'v2'
      ? /<\/?(b|strong|i|em|u|ins|s|strike|del|code|pre|blockquote|tg-spoiler|tg-emoji|a)(?:\s+[^>]*)?>/gi
      : /<\/?(blockquote|aside|details|summary|tg-button-row|tg-button)(?:\s+[^>]*)?>/gi;
  let tm: RegExpExecArray | null;
  while ((tm = tokenRe.exec(fragment)) !== null) {
    const full = tm[0];
    const tag = tm[1].toLowerCase();
    if (full.startsWith('</')) {
      const idx = stack.lastIndexOf(tag);
      if (idx !== -1) stack.splice(idx, 1);
    } else if (!full.endsWith('/>')) {
      stack.push(tag);
    }
  }
  let suffix = '';
  for (let k = stack.length - 1; k >= 0; k--) {
    suffix += `</${stack[k]}>`;
  }
  const countToken = (str: string, re: RegExp) => (str.match(re) || []).length;
  if (countToken(fragment, /\|\|/g) % 2 !== 0) suffix += '||';
  const hasUnclosedFence = countToken(fragment, /```/g) % 2 !== 0;
  const withoutFences = fragment.replace(/```[\s\S]*?```/g, '');
  const cleanedSingleScope = hasUnclosedFence
    ? withoutFences.replace(/```[\s\S]*$/, '')
    : withoutFences;
  if (countToken(cleanedSingleScope, /`/g) % 2 !== 0) suffix += '`';
  if (hasUnclosedFence) suffix += '\n```';
  return suffix;
}

/**
 * Finds all end-of-sentence indices inside `raw` up to `maxRawIdx`,
 * skipping decimal numbers (e.g. 3.5), URLs, and common abbreviations.
 */
function findSentenceEndPositions(raw: string, maxRawIdx: number): number[] {
  const limit = Math.min(raw.length, maxRawIdx);
  const positions: number[] = [];

  for (let i = 0; i < limit; i++) {
    const ch = raw[i];
    if (ch !== '.' && ch !== '!' && ch !== '?' && ch !== '…') continue;

    // Skip ellipsis sequences like '...' except the last dot
    if (ch === '.' && i + 1 < limit && raw[i + 1] === '.') continue;

    // Skip decimal numbers like 3.5 or 10.00
    if (ch === '.' && i > 0 && /\d/.test(raw[i - 1]) && i + 1 < raw.length && /\d/.test(raw[i + 1])) {
      continue;
    }

    // Skip URLs/domains like t.me, pro-talk.ru, example.com
    if (ch === '.' && i > 0 && /[a-zA-Z0-9-]/.test(raw[i - 1]) && i + 1 < raw.length && /[a-zA-Z]/.test(raw[i + 1])) {
      // Allow only if preceded by space or start? No, domains don't have spaces after dot; here next char is letter without space!
      continue;
    }

    // Check inside HTML tag <...> (do not match dots inside href="https://...")
    const beforeSlice = raw.slice(Math.max(0, i - 160), i);
    const lastLt = beforeSlice.lastIndexOf('<');
    const lastGt = beforeSlice.lastIndexOf('>');
    if (lastLt > lastGt) continue;

    // Skip numbered list prefixes at start of line (e.g. "1.", "8.", "<b>8.</b>", "• 8.")
    if (ch === '.') {
      const lineStart = raw.lastIndexOf('\n', i - 1) + 1;
      const beforeOnLine = raw.slice(lineStart, i);
      const strippedListPrefix = beforeOnLine
        .replace(/^(?:\s*(?:<(?:b|strong|i|em|u|code|tg-spoiler)>|[-•*🔹📌⚡➡️👉✅☑️]))+/gi, '')
        .trim();
      if (/^\d{1,3}$/.test(strippedListPrefix)) {
        continue;
      }

      // Skip common Russian abbreviations (т.д., т.п., т.е., др., пр., см., г., гг., руб., тыс., млн., млрд.)
      const abbrSlice = raw.slice(Math.max(0, i - 12), i + 1);
      if (/(?:^|[\s(«"])(?:т\.[дпе]|др|пр|см|стр|гг?|руб|тыс|млн|млрд|мин|сек|ч)\.$/i.test(abbrSlice)) {
        continue;
      }
    }

    // Include trailing closing quotes, parens, or closing inline HTML tags right after punctuation
    let endIdx = i + 1;
    while (endIdx < limit && /[»"')\]\s*]/.test(raw[endIdx]) && raw[endIdx] !== '\n') {
      endIdx++;
    }
    // Trim trailing spaces back if not followed by closing tag, keep tight right after punctuation/quote
    let tightEnd = i + 1;
    while (tightEnd < limit && /[»"')\]*]/.test(raw[tightEnd])) {
      tightEnd++;
    }
    // Include immediate closing HTML tag (e.g. </a>, </b>, </i>, </blockquote>, </tg-spoiler>) if attached
    const tailAfter = raw.slice(tightEnd, Math.min(raw.length, tightEnd + 32));
    const closeTagMatch = tailAfter.match(/^((?:\s*<\/(?:a|b|strong|i|em|u|ins|s|strike|del|code|blockquote|tg-spoiler|tg-emoji)>)+)/i);
    if (closeTagMatch) {
      tightEnd += closeTagMatch[1].length;
    }

    const nextChar = raw[tightEnd] || '';
    const isSentenceEndBoundary =
      tightEnd >= raw.length ||
      nextChar === '\n' ||
      nextChar === '\r' ||
      nextChar === ' ' ||
      nextChar === '\t' ||
      nextChar === '<';

    if (isSentenceEndBoundary) {
      positions.push(tightEnd);
    }
  }

  return positions;
}

function stripDanglingListOrHeadingLine(fragment: string): string {
  const lines = String(fragment || '').split('\n');
  while (lines.length > 1) {
    const last = lines[lines.length - 1].trim();
    const plainLast = last.replace(/<[^>]+>/g, '').trim();
    if (!plainLast) {
      lines.pop();
      continue;
    }
    // Drop dangling empty list marker like "8." or "8)" or "-" or "•"
    if (/^(?:\d{1,3}[.)]|[-•*🔹📌⚡➡️👉✅☑️])$/.test(plainLast)) {
      lines.pop();
      continue;
    }
    break;
  }
  return lines.join('\n').trimEnd();
}

export function truncateToLastSentenceFit(
  rawText: string,
  maxCharsLimit: number,
  format: 'v2' | 'rich' = 'v2'
): string {
  const clean = String(rawText || '').trim();
  const safeLimit = Math.max(80, Math.round(Number(maxCharsLimit) || 1024));
  if (!clean) return '';
  if (getVisibleCharCount(clean, format) <= safeLimit) return clean;

  // Preserve footer block separated by 🔻🔻🔻 if it fits within budget
  const footerMatch = clean.match(/\r?\n*((?:🔻){3,}[\s\S]+)$/u);
  const footerBlock = footerMatch?.[1]?.trim() || '';
  const footerStartIdx = footerMatch?.index ?? -1;
  if (
    footerBlock &&
    footerStartIdx > 80 &&
    getVisibleCharCount(footerBlock, format) + 120 <= safeLimit
  ) {
    const headRaw = clean.slice(0, footerStartIdx).trim();
    const headBudget = safeLimit - getVisibleCharCount(footerBlock, format) - 2;
    const clampedHead = truncateToLastSentenceFit(headRaw, headBudget, format);
    const combined = `${clampedHead}\n${footerBlock}`;
    if (getVisibleCharCount(combined, format) <= safeLimit) {
      return combined;
    }
  }

  // Find largest raw prefix index whose visible length fits safely inside safeLimit
  let maxRawIdx = clean.length;
  let lo = 0;
  let hi = clean.length;
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    let probe = clean.slice(0, mid);
    const lastLt = probe.lastIndexOf('<');
    const lastGt = probe.lastIndexOf('>');
    if (lastLt > lastGt) probe = probe.slice(0, lastLt);
    const closedProbe = `${probe}${computeClosingTagSuffix(probe, format)}`;
    if (getVisibleCharCount(closedProbe, format) <= safeLimit) {
      maxRawIdx = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  // 1. Prefer the LAST complete sentence boundary that fits within safeLimit
  const sentenceEnds = findSentenceEndPositions(clean, maxRawIdx);
  for (let idx = sentenceEnds.length - 1; idx >= 0; idx--) {
    const pos = sentenceEnds[idx];
    if (pos < 20) continue;
    let candidate = clean.slice(0, pos).trimEnd();
    const lastLt = candidate.lastIndexOf('<');
    const lastGt = candidate.lastIndexOf('>');
    if (lastLt > lastGt) candidate = candidate.slice(0, lastLt).trimEnd();
    candidate = stripDanglingListOrHeadingLine(candidate);
    const closed = `${candidate}${computeClosingTagSuffix(candidate, format)}`.trim();
    if (closed && getVisibleCharCount(closed, format) <= safeLimit) {
      return closed;
    }
  }

  // 2. Fallback if text has no sentence punctuation before maxRawIdx: try line break (paragraph / list item)
  let rawSlice = clean.slice(0, maxRawIdx);
  const lastLt = rawSlice.lastIndexOf('<');
  const lastGt = rawSlice.lastIndexOf('>');
  if (lastLt > lastGt) rawSlice = rawSlice.slice(0, lastLt);

  const lineBreakIdx = Math.max(rawSlice.lastIndexOf('\n\n'), rawSlice.lastIndexOf('\n'));
  if (lineBreakIdx > Math.floor(rawSlice.length * 0.45)) {
    const candidate = stripDanglingListOrHeadingLine(rawSlice.slice(0, lineBreakIdx).trimEnd());
    const closed = `${candidate}${computeClosingTagSuffix(candidate, format)}`.trim();
    if (closed && getVisibleCharCount(closed, format) <= safeLimit) {
      return closed;
    }
  }

  // 3. Last-resort word boundary fallback (only if text has a single giant sentence > maxChars)
  const spaceIdx = rawSlice.lastIndexOf(' ');
  const cutPos = spaceIdx > Math.floor(rawSlice.length * 0.5) ? spaceIdx : rawSlice.length;
  const fallback = stripDanglingListOrHeadingLine(
    rawSlice.slice(0, cutPos).replace(/[,:;\s-]+$/, '').trimEnd()
  );
  return `${fallback}${computeClosingTagSuffix(fallback, format)}`.trim();
}
