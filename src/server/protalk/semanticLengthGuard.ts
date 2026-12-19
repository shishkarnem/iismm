import { getVisibleCharCount, truncateToLastSentenceFit } from '../../shared/humanPrompts/sentenceClamp';
import { isProTalkBotError, isScenarioAbortedError, throwIfAborted } from './protalkBotTransport';
import { repairHyperlinksAndLinks } from '../../utils/formatting/hyperlinkIntegrity';

export function extractExpectedFooterFromExample(exampleTextOrSection: string): string {
  const raw = String(exampleTextOrSection || '');
  const quotedMatch = raw.match(/"""\r?\n([\s\S]+?)\r?\n"""\s*$/);
  const body = quotedMatch?.[1] || raw;
  const allMatches = Array.from(body.matchAll(/(?:🔻){3,}/gu));
  const lastMatch = allMatches[allMatches.length - 1];
  return lastMatch && typeof lastMatch.index === 'number'
    ? body.slice(lastMatch.index).trim()
    : '';
}

export function enforceTelegramHardCeiling(params: {
  text: string;
  format: 'v2' | 'rich';
  hardLimit: number;
  expectedFooter?: string;
}): string {
  const { text, format, hardLimit, expectedFooter } = params;
  const curText = String(text || '').trim();
  if (!curText) return '';
  if (format === 'rich') {
    return getVisibleCharCount(curText, 'rich') > hardLimit
      ? truncateToLastSentenceFit(curText, hardLimit, 'rich')
      : curText;
  }

  if (expectedFooter) {
    const tailToken = expectedFooter.replace(/[\s`]+/g, '').slice(-12);
    const hasFooter =
      curText.includes('🔻🔻🔻') &&
      (!tailToken || curText.replace(/[\s`]+/g, '').includes(tailToken));
    if (!hasFooter) {
      const bodyOnly = curText.replace(/\r?\n*🔻[\s\S]*$/u, '').trim();
      if (getVisibleCharCount(bodyOnly, 'v2') + getVisibleCharCount(expectedFooter, 'v2') + 2 <= hardLimit) {
        return `${bodyOnly}\n${expectedFooter}`;
      }
      const bodyAllowance = Math.max(200, hardLimit - getVisibleCharCount(expectedFooter, 'v2') - 4);
      const trimmedHead = truncateToLastSentenceFit(bodyOnly, bodyAllowance, 'v2');
      return `${trimmedHead}\n${expectedFooter}`;
    }
  }

  return getVisibleCharCount(curText, 'v2') > hardLimit
    ? truncateToLastSentenceFit(curText, hardLimit, 'v2')
    : curText;
}

function extractOuterMarkdownReply(raw: string): string {
  let cleaned = String(raw || '').trim();
  const wrapperOpen = cleaned.match(/^```(?:markdown|html|md|text|json)\s*\r?\n/i);
  if (wrapperOpen) {
    cleaned = cleaned.slice(wrapperOpen[0].length).replace(/\r?\n```\s*$/i, '').trim();
  }
  if (cleaned.startsWith('{') && cleaned.endsWith('}')) {
    try {
      const parsed = JSON.parse(cleaned);
      if (parsed && typeof parsed.content === 'string' && parsed.content.trim()) {
        return parsed.content.trim();
      }
    } catch {
      // keep plain text
    }
  }
  return cleaned;
}

export async function condenseTextSemanticallyIfOverLimit(params: {
  text: string;
  format: 'v2' | 'rich';
  targetMaxChars: number;
  hardLimit: number;
  expectedFooter?: string;
  sourceLinksText?: string;
  extraNotes?: string;
  invokeAi: (prompt: string) => Promise<string>;
  normalizeOutput: (raw: string) => string;
  signal?: AbortSignal;
}): Promise<string> {
  const {
    text,
    format,
    targetMaxChars,
    hardLimit,
    expectedFooter,
    sourceLinksText,
    extraNotes,
    invokeAi,
    normalizeOutput,
    signal
  } = params;

  const original = String(text || '').trim();
  if (!original) return '';

  const visibleLen = getVisibleCharCount(original, format);
  const exceedsHard = visibleLen > hardLimit;
  const softLimitThreshold =
    format === 'rich' && hardLimit >= 20000
      ? Math.min(hardLimit, Math.max(Math.round(targetMaxChars * 1.6), targetMaxChars + 2200))
      : Math.max(Math.round(targetMaxChars * 1.3), targetMaxChars + 450);
  const significantlyOverTarget =
    hardLimit > targetMaxChars && visibleLen > softLimitThreshold;

  if (!exceedsHard && !significantlyOverTarget) {
    return original;
  }

  throwIfAborted(signal);

  const safeTarget = Math.max(
    180,
    Math.min(targetMaxChars, hardLimit > 1200 ? hardLimit - 120 : hardLimit - 40)
  );
  const formatInstruction =
    format === 'rich'
      ? 'формат Telegram Rich Markdown (пустые строки \\n\\n, заголовки #, **жирный**, *курсив*, гиперссылки строго [текст](url) без потери скобок, встроенные кнопки <tg-button-row>...</tg-button-row> если есть, без HTML-тегов <br>, <b>)'
      : 'формат Telegram HTML v2 (теги <b>, <i>, <code>, <blockquote>, <tg-spoiler>, <a href="...">текст</a>, одинарные переносы \\n, блоки кода ```Prompt...``` с закрывающими ```, без # и **)';

  const condensePrompt = `Текущий готовый текст поста получился слишком длинным: ${visibleLen} видимых символов при лимите Telegram ${hardLimit} и желаемом ориентире ~${safeTarget} символов.

Задача: АККУРАТНО И ПО СМЫСЛУ СОКРАТИ формулировки до ~${safeTarget} видимых символов (и СТРОГО не длиннее ${hardLimit} символов!), ЧТОБЫ НИЧЕГО НЕ ОБРЕЗАТЬ!
Критически важные требования:
1. КАТЕГОРИЧЕСКИ ЗАПРЕЩЕНО обрывать пост на середине списка, предложения, шага (например, «8.» без продолжения) или удалять концовку. Сокращай воду и длинные обороты внутри каждого блока и пункта, сохраняя всю логику, пользу, все пункты списка и живой авторский тон.
2. Обязательно сохрани ${formatInstruction}.
3. Обязательно сохрани все открытые и закрытые блоки кода (\`\`\`...\`\`\`), все гиперссылки [текст](url) и <a href="..."> без искажения скобок/URL и весь финальный подвал шаблона (если есть разделитель 🔻🔻🔻 с каналами/ботами/хэштегами — перенеси дословно в конец).
4. Не используй сплошной капслок (кроме явно заданных автором названий).
${extraNotes ? `5. Учти пожелания автора:\n${extraNotes.slice(0, 800)}\n` : ''}
Верни ТОЛЬКО готовый сокращённый текст поста без вводных слов и без обёрток.

Текст для смыслового сокращения:
"""
${original}
"""`;

  try {
    console.log(
      `[Semantic Length Guard] Visible length ${visibleLen} > limit (${exceedsHard ? `hard=${hardLimit}` : `soft=${softLimitThreshold}`}). Condensing via AI...`
    );
    const rawReply = await invokeAi(condensePrompt);
    throwIfAborted(signal);

    const extracted = extractOuterMarkdownReply(rawReply);
    if (!extracted || extracted.length < 30) return original;

    let normalized = normalizeOutput(extracted).trim();
    normalized = repairHyperlinksAndLinks(normalized, sourceLinksText || original, format).trim();

    if (expectedFooter) {
      const tailToken = expectedFooter.replace(/[\s`]+/g, '').slice(-12);
      const hasFooter =
        normalized.includes('🔻🔻🔻') &&
        (!tailToken || normalized.replace(/[\s`]+/g, '').includes(tailToken));
      if (!hasFooter) {
        const bodyOnly = normalized.replace(/\r?\n*🔻[\s\S]*$/u, '').trim();
        normalized = bodyOnly ? `${bodyOnly}\n${expectedFooter}` : original;
      }
    }

    const condensedVisible = getVisibleCharCount(normalized, format);
    const minAcceptable = Math.min(180, Math.round(safeTarget * 0.35));
    if (condensedVisible >= minAcceptable && condensedVisible < visibleLen) {
      return normalized;
    }
  } catch (err: any) {
    if (isScenarioAbortedError(err) || isProTalkBotError(err)) {
      throw err;
    }
    console.warn('[Semantic Length Guard] Fallback to original after error:', err?.message || err);
  }

  return original;
}
