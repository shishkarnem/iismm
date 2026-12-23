// Общие чистые хелперы для разбора блоков кода (```), починки непарных HTML-тегов (<b>...<b>)
// и дедупликации заголовков постов в предпросмотрах, лентах и на сервере.

export interface ExtractedCodeFence {
  lang: string;
  code: string;
  nextIndex: number;
  trailingLine?: string;
}

/**
 * Извлекает fenced code block начиная с lines[startIndex], который начинается с ```.
 * Корректно обрабатывает:
 * 1) Однострочные блоки ```код``` (опционально с текстом после закрывающих ```)
 * 2) Многострочные блоки, где закрывающие ``` стоят на отдельной строке
 * 3) Многострочные блоки, где закрывающие ``` приклеены к концу контентной строки (например `...шаблонов.````)
 */
export function extractClosedCodeFence(lines: string[], startIndex: number): ExtractedCodeFence | null {
  if (startIndex < 0 || startIndex >= lines.length) return null;
  const trimmed = lines[startIndex].trim();
  if (!trimmed.startsWith('```')) return null;

  const afterOpen = trimmed.slice(3);
  const sameLineCloseIdx = afterOpen.indexOf('```');
  if (sameLineCloseIdx !== -1) {
    const rawCode = afterOpen.slice(0, sameLineCloseIdx);
    const trailingLine = afterOpen.slice(sameLineCloseIdx + 3).trim() || undefined;
    return {
      lang: '',
      code: rawCode.replace(/^\n+|\n+$/g, ''),
      nextIndex: startIndex + 1,
      trailingLine,
    };
  }

  const lang = afterOpen.trim();
  const codeLines: string[] = [];
  let j = startIndex + 1;
  let trailingLine: string | undefined;

  while (j < lines.length) {
    const curLine = lines[j];
    const closeIdx = curLine.indexOf('```');
    if (closeIdx !== -1) {
      const beforeClose = curLine.slice(0, closeIdx);
      if (beforeClose.trim().length > 0) {
        codeLines.push(beforeClose.replace(/\s+$/, ''));
      }
      const afterClose = curLine.slice(closeIdx + 3).trim();
      if (afterClose) {
        trailingLine = afterClose;
      }
      j++;
      break;
    }
    codeLines.push(curLine);
    j++;
  }

  return {
    lang,
    code: codeLines.join('\n'),
    nextIndex: j,
    trailingLine,
  };
}

const INLINE_HTML_CANONICAL: Record<string, string> = {
  b: 'b',
  strong: 'b',
  i: 'i',
  em: 'i',
  u: 'u',
  ins: 'u',
  s: 's',
  del: 's',
  strike: 's',
  'tg-spoiler': 'tg-spoiler',
  sup: 'sup',
  sub: 'sub',
};

interface HtmlTagMatch {
  index: number;
  length: number;
  raw: string;
  isClose: boolean;
  rawTag: string;
  canon: string;
}

/**
 * Чинит опечатки в HTML-разметке постов внутри каждого абзаца (вне блоков кода ``` и `...`):
 * - парный открывающий тег вместо закрывающего: `<b>Заголовок<b>` -> `<b>Заголовок</b>`
 * - незакрытый перед новым таким же тегом в соседней строке: `<b>Первая\n<b>Вторая</b>` -> `<b>Первая</b>\n<b>Вторая</b>`
 * - незакрытый к концу абзаца тег закрывается автоматически, не протекая на следующие абзацы
 * - лишние закрывающие теги без пары удаляются
 */
export function repairMalformedInlineHtmlTags(text: string): string {
  if (!text || !text.includes('<')) return text;

  const masked: string[] = [];
  const stash = (m: string) => {
    const idx = masked.length;
    masked.push(m);
    return `\uE002M${idx}\uE002`;
  };

  let safeText = text
    .replace(/```[\s\S]*?```/g, stash)
    .replace(/`[^`\n]+`/g, stash)
    .replace(/<tg-emoji\b[^>]*>[\s\S]*?<\/tg-emoji>/gi, stash)
    .replace(/<tg-time\b[^>]*>[\s\S]*?<\/tg-time>/gi, stash)
    .replace(/<tg-button\b[^>]*>[\s\S]*?<\/tg-button>/gi, stash)
    .replace(/<tg-document\b[^>]*>(?:[\s\S]*?<\/tg-document>)?/gi, stash)
    .replace(/<blockquote\b[^>]*>/gi, stash);

  safeText = safeText.replace(
    /(^|[\s\uE002])(?:<)?expandable>\s*(?=[\s\S]*?<\/blockquote>)/gi,
    (_, lead) => `${lead && !/\n$/.test(lead) ? `${lead.replace(/[ \t]+$/, '')}\n` : lead}<blockquote expandable>`
  );

  safeText = safeText
    .replace(/<\/?(?:tg-)?(?:collage|slideshow|carousel|button-row|details|summary|aside|blockquote|cite|figure|video|audio|table)\b[^>]*>/gi, stash)
    .replace(/<a\b[^>]*>|<\/a>/gi, stash)
    .replace(/<br\s*\/?>/gi, stash);

  const segments = safeText.split(/((?:\r?\n){2,})/);
  const tagRegex = /<(\/?)(b|strong|i|em|u|ins|s|del|strike|tg-spoiler|sup|sub)(?:\s[^>]*)?>/gi;

  const repairedSegments = segments.map((seg, segIdx) => {
    if (segIdx % 2 === 1 || !seg.includes('<')) return seg;

    const matches: HtmlTagMatch[] = [];
    tagRegex.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = tagRegex.exec(seg)) !== null) {
      const rawTag = m[2].toLowerCase();
      const canon = INLINE_HTML_CANONICAL[rawTag] || rawTag;
      matches.push({
        index: m.index,
        length: m[0].length,
        raw: m[0],
        isClose: m[1] === '/',
        rawTag,
        canon,
      });
    }

    if (matches.length === 0) return seg;

    const openStack: { rawTag: string; canon: string }[] = [];
    let out = '';
    let cursor = 0;

    for (let idx = 0; idx < matches.length; idx++) {
      const cur = matches[idx];
      out += seg.slice(cursor, cur.index);
      cursor = cur.index + cur.length;

      if (!cur.isClose) {
        let alreadyOpenPos = -1;
        for (let k = openStack.length - 1; k >= 0; k--) {
          if (openStack[k].canon === cur.canon) {
            alreadyOpenPos = k;
            break;
          }
        }

        if (alreadyOpenPos === -1) {
          openStack.push({ rawTag: cur.rawTag, canon: cur.canon });
          out += `<${cur.rawTag}>`;
        } else {
          // Ищем следующий тег того же канонического типа в текущем абзаце
          const nextSame = matches.slice(idx + 1).find((nm) => nm.canon === cur.canon);
          if (nextSame && nextSame.isClose) {
            // Первый тег забыли закрыть перед новой открытой парой: закрываем всё вплоть до alreadyOpenPos и открываем новый
            while (openStack.length > alreadyOpenPos) {
              const popped = openStack.pop()!;
              out += `</${popped.rawTag}>`;
            }
            openStack.push({ rawTag: cur.rawTag, canon: cur.canon });
            out += `<${cur.rawTag}>`;
          } else {
            // Повторный открывающий тег без пары закрытия: это опечатка вроде `<b>Заголовок<b>`
            while (openStack.length > alreadyOpenPos) {
              const popped = openStack.pop()!;
              out += `</${popped.rawTag}>`;
            }
          }
        }
      } else {
        let matchPos = -1;
        for (let k = openStack.length - 1; k >= 0; k--) {
          if (openStack[k].canon === cur.canon) {
            matchPos = k;
            break;
          }
        }
        if (matchPos !== -1) {
          while (openStack.length > matchPos) {
            const popped = openStack.pop()!;
            out += `</${popped.rawTag}>`;
          }
        }
        // Лишний закрывающий тег без пары пропускается
      }
    }

    out += seg.slice(cursor);
    while (openStack.length > 0) {
      const popped = openStack.pop()!;
      out += `</${popped.rawTag}>`;
    }
    return out;
  });

  safeText = repairedSegments.join('');
  safeText = safeText.replace(/\uE002M(\d+)\uE002/g, (_, idxStr) => masked[Number(idxStr)] || '');

  // Fix crossed formatting tags around links: e.g. <b><a href="...">text</b></a> -> <b><a href="...">text</a></b>
  const inlineTagNames = 'b|strong|i|em|u|ins|s|del|strike|sup|sub|tg-spoiler';
  const wrapCrossRe = new RegExp(
    `<(${inlineTagNames})\\b[^>]*>(<a\\b[^>]*>)([\\s\\S]*?)<\\/\\1><\\/a>`,
    'gi'
  );
  const anchorCrossRe = new RegExp(
    `(<a\\b[^>]*>)<(${inlineTagNames})\\b[^>]*>([\\s\\S]*?)<\\/a><\\/\\2>`,
    'gi'
  );
  for (let pass = 0; pass < 3; pass++) {
    const before = safeText;
    safeText = safeText
      .replace(wrapCrossRe, '<$1>$2$3</a></$1>')
      .replace(anchorCrossRe, '$1<$2>$3</$2></a>');
    if (safeText === before) break;
  }

  return safeText;
}

function normalizeTitleForComparison(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/\\([_*\[\]()~`>#+\-=|{}.!\\])/g, '$1')
    .replace(/^\s*#{1,6}\s+/, '')
    .replace(/^\s*(?:\*\*>|>)\s*/, '')
    .replace(/<\/?[a-z0-9-]+(?:\s+[^>]*)?>/gi, '')
    .replace(/\|\|/g, '')
    .replace(/[*_~`]/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^[\s"'«»“”„]+|[\s"'«»“”„.:!?]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function titlesLookEquivalent(lineNorm: string, titleNorm: string): boolean {
  if (!lineNorm || !titleNorm || titleNorm.length < 3) return false;
  if (lineNorm === titleNorm) return true;
  // Учитываем усечённые заголовки с многоточием (например из календаря/архива)
  const cleanTitlePrefix = titleNorm.replace(/\.{2,}$/, '').trim();
  if (cleanTitlePrefix.length >= 12 && lineNorm.startsWith(cleanTitlePrefix)) {
    return true;
  }
  const cleanLinePrefix = lineNorm.replace(/\.{2,}$/, '').trim();
  if (cleanLinePrefix.length >= 12 && titleNorm.startsWith(cleanLinePrefix)) {
    return true;
  }
  return false;
}

function findDuplicateTitleLineIndex(lines: string[], title?: string): number {
  const titleNorm = normalizeTitleForComparison(title || '');
  if (!titleNorm) return -1;

  const firstIdx = lines.findIndex((l) => l.trim().length > 0);
  if (firstIdx === -1) return -1;

  const trimmed = lines[firstIdx].trim();
  if (trimmed.startsWith('```') || /^<(?:tg-)?(?:collage|slideshow|carousel|details|table)\b/i.test(trimmed)) {
    return -1;
  }

  const lineNorm = normalizeTitleForComparison(trimmed);
  if (titlesLookEquivalent(lineNorm, titleNorm)) {
    return firstIdx;
  }
  return -1;
}

/**
 * Проверяет, содержит ли первая непустая строка текста публикации (# заголовок или дублирующий title).
 */
export function hasTitleOrHeadingInBody(content: string, title?: string): boolean {
  if (!content) return false;
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const titleNorm = normalizeTitleForComparison(title || '');
  let checked = 0;

  for (let i = 0; i < lines.length && checked < 5; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed) continue;
    if (trimmed.startsWith('```') || /^<(?:tg-)?(?:collage|slideshow|carousel|details|table)\b/i.test(trimmed)) {
      break;
    }
    checked++;
    if (checked === 1 && /^\s*#{1,4}\s+\S/.test(trimmed)) {
      return true;
    }
    if (titleNorm) {
      const lineNorm = normalizeTitleForComparison(trimmed);
      if (
        titlesLookEquivalent(lineNorm, titleNorm) ||
        (titleNorm.length >= 12 && lineNorm.includes(titleNorm))
      ) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Удаляет дублирующуюся строку заголовка из начала тела поста при рендеринге карточек/модалок,
 * где заголовок поста уже выведен отдельной шапкой `title`. Сохраняет строку рубрики над ним.
 */
export function stripDuplicateTitleFromPostContent(content: string, title?: string): string {
  if (!content || !title) return content;
  const normalized = content.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const matchIdx = findDuplicateTitleLineIndex(lines, title);
  if (matchIdx === -1) return content;

  const remaining = [...lines.slice(0, matchIdx), ...lines.slice(matchIdx + 1)];
  // Убираем лишнюю пустую строку, оставшуюся после вырезанного заголовка
  const joined = remaining.join('\n').replace(/^\n+/, '').replace(/\n{3,}/g, '\n\n');
  return joined;
}

export function isGenericPostTitle(title?: string): boolean {
  const clean = String(title || '')
    .trim()
    .replace(/^#+\s*/, '')
    .replace(/<\/?(?:b|strong)>/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return true;
  return /^(?:новый\s+пост(?:\s+без\s+названия)?(?:\s*\(\d+\))?|черновик\s+поста|новая\s+публикация|автопубликация|публикация(?:\s+из\s+(?:бд|базы\s+данных))?|пост(?:\s+из\s+сценария)?|тестовое\s+сообщение|без\s+названия)$/i.test(
    clean
  );
}

/**
 * Синхронизирует заголовок поста в начале текста публикации:
 * - при includeTitle=false удаляет заголовок (# ... или совпадающий с title/previousTitle) из начала текста;
 * - при includeTitle=true вставляет или обновляет заголовок (# ... для Rich, <b>...</b> для V2).
 */
export function syncTitleHeadingInPostText(
  text: string,
  title: string,
  opts: {
    includeTitle: boolean;
    messageFormat: 'rich' | 'markdown_v2' | 'html' | 'v2';
    previousTitle?: string;
  }
): string {
  const normalized = String(text || '').replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const firstIdx = lines.findIndex((l) => l.trim().length > 0);
  const isRich = opts.messageFormat === 'rich';

  const cleanTitle = String(title || '')
    .trim()
    .replace(/^#+\s*/, '')
    .replace(/<\/?(?:b|strong)>/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  const cleanPrev = String(opts.previousTitle || '')
    .trim()
    .replace(/^#+\s*/, '')
    .replace(/<\/?(?:b|strong)>/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  const findHeadingLineIdx = (): number => {
    if (firstIdx === -1) return -1;
    const firstTrimmed = lines[firstIdx].trim();
    if (/^#\s+\S/.test(firstTrimmed)) {
      return firstIdx;
    }
    const byCurr = cleanTitle ? findDuplicateTitleLineIndex(lines, cleanTitle) : -1;
    if (byCurr !== -1) return byCurr;
    const byPrev = cleanPrev ? findDuplicateTitleLineIndex(lines, cleanPrev) : -1;
    if (byPrev !== -1) return byPrev;
    return -1;
  };

  const headingIdx = findHeadingLineIdx();

  const removeHeadingAt = (idx: number): string => {
    if (idx === -1) return normalized;
    const nextLines = [...lines];
    nextLines.splice(idx, 1);
    if (idx < nextLines.length && nextLines[idx].trim() === '') {
      nextLines.splice(idx, 1);
    }
    return nextLines.join('\n').replace(/^\n+/, '');
  };

  if (!opts.includeTitle) {
    return removeHeadingAt(headingIdx);
  }

  if (!cleanTitle || isGenericPostTitle(cleanTitle)) {
    if (headingIdx !== -1 && cleanPrev && findDuplicateTitleLineIndex(lines, cleanPrev) === headingIdx) {
      return removeHeadingAt(headingIdx);
    }
    return normalized;
  }

  const headingLine = isRich ? `# ${cleanTitle}` : `<b>${cleanTitle}</b>`;

  if (headingIdx !== -1) {
    const nextLines = [...lines];
    nextLines[headingIdx] = headingLine;
    return nextLines.join('\n');
  }

  if (firstIdx === -1) {
    return isRich ? `${headingLine}\n\n` : normalized;
  }

  const trimmedBody = normalized.replace(/^\n+/, '');
  const separator = isRich ? (/^!\[/.test(trimmedBody) ? '\n' : '\n\n') : '\n';
  return `${headingLine}${separator}${trimmedBody}`;
}

