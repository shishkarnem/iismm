import type { InlineButton } from '../../types';

export interface RichNotificationSendResult {
  ok: boolean;
  mode: 'rich_message' | 'send_message';
  messageId?: string;
  error?: string;
}

export interface UnifiedRichNotificationParams {
  chatId: number | string;
  htmlMessage: string;
  title?: string;
  replyMarkup?: any;
  fallbackSendHtml: (
    chatId: number | string,
    html: string,
    replyMarkup?: any
  ) => Promise<{ ok: boolean; error?: string }>;
}

const GREEN_EMOJI_MAP: Array<[RegExp, string]> = [
  [/✅/g, '✨'],
  [/🟢/g, '🔵'],
  [/💚/g, '🧡'],
  [/☑️/g, '✨']
];

function replaceGreenEmojis(input: string): string {
  let out = input;
  for (const [re, replacement] of GREEN_EMOJI_MAP) {
    out = out.replace(re, replacement);
  }
  return out;
}

function decodeHtmlEntities(input: string): string {
  return String(input || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&#x27;/gi, "'")
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code > 0 && code < 0x110000
        ? String.fromCodePoint(code)
        : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code < 0x110000
        ? String.fromCodePoint(code)
        : '';
    });
}

function escapeRichAttr(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function stripTagsPlain(value: string): string {
  return decodeHtmlEntities(String(value || '').replace(/<[^>]*>/g, '')).trim();
}

export function isSafeNotificationUrl(rawUrl: string): boolean {
  const clean = String(rawUrl || '').trim();
  if (!clean) return false;
  if (/^tg:\/\//i.test(clean)) return true;
  try {
    const parsed = new URL(clean);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function protectRawUrlsInLine(line: string): string {
  // Keep explicit markdown links [label](url) and inline code `...` untouched.
  const segments = line.split(/(`[^`]*`|\[[^\]]*\]\([^)]+\))/g);
  return segments
    .map((seg, idx) => {
      if (idx % 2 === 1) return seg;
      return seg.replace(/(https?:\/\/[^\s<>()"'`]+)/gi, (url) => {
        const trailing = url.match(/[.,;:!?»"'\]]+$/)?.[0] || '';
        const core = trailing ? url.slice(0, -trailing.length) : url;
        if (!isSafeNotificationUrl(core)) return url;
        return `\`${core}\`${trailing}`;
      });
    })
    .join('');
}

function convertInlineHtmlToMarkdown(rawHtml: string): string {
  let s = String(rawHtml || '').replace(/\r\n/g, '\n');

  // Preserve <pre>...</pre> blocks first via placeholders
  const codeBlocks: string[] = [];
  s = s.replace(/<pre\b[^>]*>([\s\S]*?)<\/pre>/gi, (_m, inner) => {
    const code = decodeHtmlEntities(String(inner || '').replace(/<[^>]*>/g, '')).trim();
    const token = `__RICH_PRE_${codeBlocks.length}__`;
    codeBlocks.push(`\`\`\`\n${code}\n\`\`\``);
    return `\n\n${token}\n\n`;
  });

  // Preserve <blockquote>...</blockquote> blocks cleanly
  const quoteBlocks: string[] = [];
  s = s.replace(/<blockquote\b[^>]*>([\s\S]*?)<\/blockquote>/gi, (_m, inner) => {
    const cleanedInner = convertInlineHtmlSegment(String(inner || ''))
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => `> ${l}`)
      .join('\n');
    const token = `__RICH_BQ_${quoteBlocks.length}__`;
    quoteBlocks.push(cleanedInner);
    return cleanedInner ? `\n\n${token}\n\n` : '\n';
  });

  s = convertInlineHtmlSegment(s);

  // Restore placeholders
  s = s.replace(/__RICH_BQ_(\d+)__/g, (_m, idx) => quoteBlocks[Number(idx)] || '');
  s = s.replace(/__RICH_PRE_(\d+)__/g, (_m, idx) => codeBlocks[Number(idx)] || '');

  return s.replace(/\n{3,}/g, '\n\n').trim();
}

function convertInlineHtmlSegment(input: string): string {
  let s = input;

  s = s.replace(/<br\s*\/?>/gi, '\n');

  // Convert safe <a href="...">label</a> to Markdown links
  s = s.replace(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_m, hrefRaw, labelRaw) => {
    const href = decodeHtmlEntities(String(hrefRaw || '')).trim();
    const label = stripTagsPlain(String(labelRaw || '')) || href;
    if (!isSafeNotificationUrl(href)) return label;
    return `[${label.replace(/[\[\]]/g, '')}](${href})`;
  });

  // Inline code
  s = s.replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, (_m, inner) => {
    const code = decodeHtmlEntities(String(inner || '').replace(/<[^>]*>/g, '')).replace(/`/g, "'");
    return code ? `\`${code}\`` : '';
  });

  // Strong / bold
  s = s.replace(/<(?:b|strong)\b[^>]*>([\s\S]*?)<\/(?:b|strong)>/gi, (_m, inner) => {
    const clean = String(inner || '').trim();
    return clean ? `**${clean}**` : '';
  });

  // Italic / emphasis
  s = s.replace(/<(?:i|em)\b[^>]*>([\s\S]*?)<\/(?:i|em)>/gi, (_m, inner) => {
    const clean = String(inner || '').trim();
    return clean ? `*${clean}*` : '';
  });

  // Strikethrough & underline fallback
  s = s.replace(/<(?:s|del|strike)\b[^>]*>([\s\S]*?)<\/(?:s|del|strike)>/gi, (_m, inner) => {
    const clean = String(inner || '').trim();
    return clean ? `~~${clean}~~` : '';
  });
  s = s.replace(/<\/?(?:u|ins|span|div|p)\b[^>]*>/gi, (tag) => (/^<\/(?:p|div)/i.test(tag) ? '\n' : ''));

  // Strip any remaining unknown HTML tags
  s = s.replace(/<[^>]+>/g, '');
  s = decodeHtmlEntities(s);

  // Clean up accidental double/broken bold markers on empty lines & suppress bare URL auto-previews
  return s
    .split('\n')
    .map((line) => {
      const trimmed = line.replace(/\s+$/g, '');
      if (!trimmed.trim()) return '';
      if (/^```/.test(trimmed)) return trimmed;
      return protectRawUrlsInLine(trimmed);
    })
    .join('\n');
}

export function htmlNotificationToRichMarkdown(
  html: string,
  explicitTitle?: string
): { title: string; markdown: string } {
  const normalized = replaceGreenEmojis(String(html || '').replace(/\r\n/g, '\n')).trim();
  let extractedTitle = replaceGreenEmojis(stripTagsPlain(explicitTitle || '')).trim();
  let bodyHtml = normalized;

  // Promote a leading bold heading line (with optional emoji prefix) to `## Заголовок`
  const leadingHeadingMatch = normalized.match(
    /^\s*((?:[^\w\s<]{1,6}\s+)*)<(?:b|strong)\b[^>]*>([\s\S]*?)<\/(?:b|strong)>\s*(?:\n+|$)([\s\S]*)$/i
  );
  if (leadingHeadingMatch) {
    const prefixEmoji = String(leadingHeadingMatch[1] || '').trim();
    const rawHeading = stripTagsPlain(leadingHeadingMatch[2] || '').replace(/\s+/g, ' ').trim();
    const combinedHeading = [prefixEmoji, rawHeading].filter(Boolean).join(' ').trim();
    if (combinedHeading) {
      extractedTitle = combinedHeading;
      bodyHtml = String(leadingHeadingMatch[3] || '').trim();
    }
  }

  let bodyMd = convertInlineHtmlToMarkdown(bodyHtml);

  // Collapse bold wrapping around empty/punctuation-only remnants
  bodyMd = bodyMd.replace(/\*\*\s*\*\*/g, '').replace(/\n{3,}/g, '\n\n').trim();

  // Format plain "Ключ: значение" metadata lines into consistent bold-label Rich lines
  bodyMd = bodyMd
    .split('\n')
    .map((line) => {
      const t = line.trim();
      if (!t || t.startsWith('>') || t.startsWith('**') || t.startsWith('```') || t.startsWith('#') || t.startsWith('- ')) {
        return line;
      }
      const kv = t.match(/^((?:[^\w\s<]{1,4}\s+)?[А-Яа-яЁёA-Za-z][А-Яа-яЁёA-Za-z0-9\s\-]{1,28}):\s+(.+)$/);
      if (kv && !/^https?:/i.test(t)) {
        return `**${kv[1].trim()}:** ${kv[2].trim()}`;
      }
      return line;
    })
    .join('\n');

  const safeTitle = extractedTitle || 'Уведомление';
  const markdownParts: string[] = [];
  if (extractedTitle) {
    markdownParts.push(`## ${extractedTitle}`);
  }
  if (bodyMd) {
    markdownParts.push(bodyMd);
  } else if (extractedTitle) {
    markdownParts.push(extractedTitle);
  }

  return {
    title: safeTitle,
    markdown: markdownParts.join('\n\n').trim()
  };
}

export function replyMarkupToInlineButtons(replyMarkup: any): InlineButton[][] {
  const rows = replyMarkup?.inline_keyboard;
  if (!Array.isArray(rows)) return [];

  const result: InlineButton[][] = [];
  rows.forEach((row: any, rIdx: number) => {
    if (!Array.isArray(row)) return;
    const mapped: InlineButton[] = [];
    row.forEach((btn: any, bIdx: number) => {
      const text = replaceGreenEmojis(String(btn?.text || '').trim());
      if (!text) return;
      const id = `ntf_${rIdx}_${bIdx}`;
      if (typeof btn?.url === 'string' && isSafeNotificationUrl(btn.url)) {
        mapped.push({ id, text, type: 'url', url: btn.url.trim() });
      } else if (typeof btn?.web_app?.url === 'string' && isSafeNotificationUrl(btn.web_app.url)) {
        mapped.push({ id, text, type: 'web_app', url: btn.web_app.url.trim() });
      } else if (typeof btn?.callback_data === 'string' && btn.callback_data.trim()) {
        mapped.push({ id, text, type: 'callback', callbackData: btn.callback_data.trim() });
      }
    });
    if (mapped.length > 0) result.push(mapped);
  });
  return result;
}

function buildRichButtonsMarkdown(inlineButtons: InlineButton[][]): {
  buttonsMarkdown: string;
  usedInlineRichButtons: boolean;
} {
  if (!inlineButtons || inlineButtons.length === 0) {
    return { buttonsMarkdown: '', usedInlineRichButtons: false };
  }

  const allSupported = inlineButtons.every((row) =>
    row.every((b) => b.type === 'url' || b.type === 'callback' || b.type === 'web_app')
  );
  if (!allSupported) {
    return { buttonsMarkdown: '', usedInlineRichButtons: false };
  }

  const rowBlocks: string[] = [];
  inlineButtons.forEach((row, rIdx) => {
    const btns: string[] = [];
    row.forEach((btn, bIdx) => {
      const label = escapeRichAttr(btn.text).replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const styleAttr = rIdx === 0 && bIdx === 0 ? ' style="primary"' : '';
      if (btn.type === 'url' && btn.url && isSafeNotificationUrl(btn.url)) {
        btns.push(`<tg-button type="url"${styleAttr} url="${escapeRichAttr(btn.url)}">${label}</tg-button>`);
      } else if (btn.type === 'web_app' && btn.url && isSafeNotificationUrl(btn.url)) {
        btns.push(`<tg-button type="web_app"${styleAttr} url="${escapeRichAttr(btn.url)}">${label}</tg-button>`);
      } else if (btn.type === 'callback' && btn.callbackData) {
        btns.push(
          `<tg-button type="callback_data"${styleAttr} callback_data="${escapeRichAttr(btn.callbackData)}">${label}</tg-button>`
        );
      }
    });
    if (btns.length > 0) {
      rowBlocks.push(`<tg-button-row align="center">\n  ${btns.join('\n  ')}\n</tg-button-row>`);
    }
  });

  return {
    buttonsMarkdown: rowBlocks.join('\n'),
    usedInlineRichButtons: rowBlocks.length > 0
  };
}

export async function sendUnifiedRichTelegramNotification(
  params: UnifiedRichNotificationParams
): Promise<RichNotificationSendResult> {
  const { title, markdown } = htmlNotificationToRichMarkdown(params.htmlMessage, params.title);
  const inlineButtons = replyMarkupToInlineButtons(params.replyMarkup);
  const { buttonsMarkdown, usedInlineRichButtons } = buildRichButtonsMarkdown(inlineButtons);
  const fullMarkdown = [markdown, buttonsMarkdown].filter(Boolean).join('\n\n').trim();

  if (fullMarkdown) {
    try {
      const { sendRichTelegramMessage } = await import('../telegramRich');
      const dummyReq: any = {
        id: `rich_notif_${Date.now()}`,
        channel: String(params.chatId),
        channels: [String(params.chatId)],
        title,
        messageFormat: 'rich',
        attachmentType: 'none',
        linkPreviewEnabled: false
      };

      const richRes = await sendRichTelegramMessage(title, fullMarkdown, dummyReq, {
        channels: [String(params.chatId)],
        telegramId: params.chatId,
        messageFormat: 'rich',
        includeTitleInPost: false,
        linkPreviewEnabled: false,
        attachmentType: 'none',
        inlineButtons: usedInlineRichButtons ? undefined : inlineButtons,
        isTest: true,
        __internalDedupClaimed: true
      });

      if (richRes.ok) {
        return {
          ok: true,
          mode: richRes.mode || 'rich_message',
          messageId: richRes.messageId
        };
      }
      console.warn(
        `[RichNotify] sendRichTelegramMessage failed for ${params.chatId}, using HTML fallback:`,
        richRes.error
      );
    } catch (err: any) {
      console.warn(
        `[RichNotify] Unexpected error sending Rich notification to ${params.chatId}:`,
        err?.message || err
      );
    }
  }

  const sanitizedFallbackHtml = replaceGreenEmojis(params.htmlMessage);
  const fallbackRes = await params.fallbackSendHtml(params.chatId, sanitizedFallbackHtml, params.replyMarkup);
  return {
    ok: fallbackRes.ok,
    mode: 'send_message',
    error: fallbackRes.error
  };
}
