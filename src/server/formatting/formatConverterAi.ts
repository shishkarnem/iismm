import { DB } from '../db';
import { getPricingConfigFromDb } from '../pricing/pricingService';
import { callProTalkBotApi, removeMarkdownEscaping } from '../protalk';
import { ProTalkBotError, throwIfAborted } from '../protalk/protalkBotTransport';
import { condenseTextSemanticallyIfOverLimit } from '../protalk/semanticLengthGuard';
import { sanitizeSlopCliches } from '../../shared/humanPrompts/antiSlopRules';
import { truncateToLastSentenceFit } from '../../shared/humanPrompts/sentenceClamp';
import { repairHyperlinksAndLinks } from '../../utils/formatting/hyperlinkIntegrity';
import { enforceParagraphsAndRichBlocks } from './textParagraphFormatter';
import { normalizeRichGeneratedMarkdown } from '../scenarios/scenarioAiHelpers';
import {
  RewriteMediaItemHint,
  restoreShieldedMediaSlots,
  shieldInlineMediaBlocksForRewrite
} from '../scenarios/nodes/aiRewriteRunner';

export type OutputFormatMode = 'auto' | 'v2' | 'rich';

export function resolveOutputFormatMode(
  raw: unknown,
  fallback: OutputFormatMode = 'auto'
): OutputFormatMode {
  const clean = String(raw || '').trim().toLowerCase();
  if (clean === 'rich') return 'rich';
  if (clean === 'v2') return 'v2';
  if (clean === 'auto') return 'auto';
  return fallback;
}

export function detectPostContentFormat(text: string, hint?: unknown): 'v2' | 'rich' {
  const s = String(text || '').trim();
  const cleanHint = String(hint || '').trim().toLowerCase();
  const hasRichMarkup =
    /^#{1,4}\s+\S/m.test(s) ||
    /\*\*[^*\n]{2,}\*\*/.test(s) ||
    /<(tg-slideshow|tg-collage|tg-document|tg-button-row)\b/i.test(s) ||
    /```tg-(?:gallery|video|buttons|collapse)\b/i.test(s) ||
    /!\[[^\]]*\]\([^)]+\)/.test(s);
  if (hasRichMarkup) return 'rich';

  const hasHtmlV2Tags = /<(?:b|strong|i|em|u|s|code|pre|a\s+href=)/i.test(s);
  if (hasHtmlV2Tags) return 'v2';

  if (cleanHint === 'rich') return 'rich';
  if (cleanHint === 'v2') return 'v2';
  return 'v2';
}

function getProTalkCredsForFormat() {
  const settings = DB.getSettings();
  const botId = settings?.protalkBotId?.trim() || process.env.PROTALK_BOT_ID || '66275';
  const botToken =
    settings?.protalkBotToken?.trim() ||
    process.env.PROTALK_BOT_TOKEN ||
    'GaycdyJeSzd3Jja0E2S9jVTQiekUVkrE';
  return { botId, botToken };
}

export async function convertPostFormatWithAi1Iirka(params: {
  sourceText: string;
  topic?: string;
  sourceUrl?: string;
  fromFormat: 'v2' | 'rich';
  toFormat: 'v2' | 'rich';
  userId?: string;
  hasMedia?: boolean;
  mediaItems?: RewriteMediaItemHint[];
  signatureReserve?: number;
  maxChars?: number;
  signal?: AbortSignal;
}): Promise<{
  text: string;
  converted: boolean;
  targetFormat: 'v2' | 'rich';
  actualCost: number;
}> {
  throwIfAborted(params.signal);
  const srcText = String(params.sourceText || '').trim();
  const targetFmt: 'v2' | 'rich' = params.toFormat === 'rich' ? 'rich' : 'v2';

  if (!srcText || params.fromFormat === targetFmt) {
    return {
      text: srcText,
      converted: false,
      targetFormat: targetFmt,
      actualCost: 0
    };
  }

  const pricing = getPricingConfigFromDb();
  const convertCost = Math.max(0, Number(pricing.scenarioAi.formatConvertAi ?? 1));
  const { proseText, slots } = shieldInlineMediaBlocksForRewrite(srcText, targetFmt);
  const cleanBody = proseText
    .replace(/TGMEDIASLOT\d+TOKEN/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/[\s\u200B-\u200D\uFEFF\u00A0]+/g, '');

  if (!cleanBody) {
    return {
      text: srcText,
      converted: false,
      targetFormat: targetFmt,
      actualCost: 0
    };
  }

  const configuredMax = Number(params.maxChars || 0);
  const hasV2Media =
    targetFmt === 'v2' &&
    Boolean(params.hasMedia || (Array.isArray(params.mediaItems) && params.mediaItems.length > 0));
  const reserve = hasV2Media
    ? Math.max(0, Math.min(250, Number(params.signatureReserve || 0)))
    : 0;
  const preferCompactCaption =
    targetFmt === 'v2' &&
    ((configuredMax > 0 && configuredMax <= 1024) || (hasV2Media && !(configuredMax > 1024)));
  const hardLimit =
    targetFmt === 'rich'
      ? 32000
      : preferCompactCaption
      ? Math.max(260, 990 - reserve)
      : 4096;
  const targetMaxChars =
    configuredMax > 0
      ? Math.min(hardLimit, Math.max(180, configuredMax))
      : targetFmt === 'rich'
      ? 6000
      : preferCompactCaption
      ? Math.min(880, Math.max(260, hardLimit - 40))
      : 3400;

  const { botId, botToken } = getProTalkCredsForFormat();
  if (!botId || !botToken) {
    throw new ProTalkBotError('ProTalk API не настроен для преобразования формата поста.');
  }

  const slotHint =
    targetFmt === 'rich' && slots.length > 0
      ? ' В исходнике есть маркеры вложений вида TGMEDIASLOT0TOKEN — сохрани каждый такой маркер на отдельной строке без перевода и изменений.'
      : '';
  const sourceNote = params.sourceUrl ? `\nИсточник: ${params.sourceUrl}` : '';
  const topicNote = params.topic ? `\nТема/заголовок: ${params.topic}` : '';

  const prompt =
    targetFmt === 'rich'
      ? `Ты редактор Telegram-постов. Переведи готовый пост в структурированный формат Telegram Rich Markdown без искажения смысла, без выдумывания новых фактов и без полной переписи авторской мысли.

Правила формата Rich Markdown:
1. Начни с одного чёткого заголовка # Заголовок (без капслока).
2. Разбей материал на логичные абзацы с пустой строкой \\n\\n между ними; при наличии нескольких смысловых блоков добавь аккуратные подзаголовки ## и списки/цитаты (> или <blockquote expandable>...</blockquote>), если они уместны.
3. Используй Markdown-разметку: **жирный**, *курсив*, [текст ссылки](https://...).
4. Сохрани все факты, цифры, имена и все ссылки точно в исходном виде.${slotHint}
5. Не используй капслок, не добавляй вступлений вроде «Вот переделанный пост:». Верни только готовый текст.${topicNote}${sourceNote}

Исходный текст:
"""
${proseText}
"""`
      : `Ты редактор Telegram-постов. Преобразуй готовый пост из формата Rich/Markdown в аккуратный классический Telegram Html v2, сохранив суть, факты, цифры и ссылки без выдумывания деталей.

Правила формата Telegram Html v2:
1. Разрешены только Telegram Html-теги: <b>жирный</b>, <i>курсив</i>, <code>код</code>, <blockquote>цитата</blockquote>, <a href="https://...">текст</a>. Никаких #, **, * и Markdown-ссылок [текст](url).
2. Между абзацами ставь одинарные переносы строк, не лепи текст сплошной стеной.
3. ${
          preferCompactCaption
            ? `К посту прикреплено медиа или альбом — текст пойдёт в единую подпись! Уложись строго в лимит до ${hardLimit} видимых символов (ориентир ~${targetMaxChars} симв.) с законченным финальным предложением.`
            : `Соблюдай предел Telegram ${hardLimit} видимых символов (ориентир до ${targetMaxChars} симв.) и заверши текст целым предложением.`
        }
4. Не используй капслок и не добавляй служебных комментариев. Верни только готовый текст поста.${topicNote}${sourceNote}

Исходный текст:
"""
${proseText}
"""`;

  const rawOut = await callProTalkBotApi(prompt, botId, botToken, params.userId, {
    signal: params.signal
  });
  throwIfAborted(params.signal);

  const normalizeOut = (rawStr: string) => {
    const repaired = repairHyperlinksAndLinks(rawStr, proseText, targetFmt);
    return sanitizeSlopCliches(
      enforceParagraphsAndRichBlocks(
        targetFmt === 'rich'
          ? normalizeRichGeneratedMarkdown(repaired)
          : removeMarkdownEscaping(repaired),
        targetFmt
      )
    );
  };

  let formatted = normalizeOut(rawOut);
  formatted = await condenseTextSemanticallyIfOverLimit({
    text: formatted,
    format: targetFmt,
    targetMaxChars,
    hardLimit,
    sourceLinksText: proseText,
    invokeAi: (condensePrompt) =>
      callProTalkBotApi(condensePrompt, botId, botToken, params.userId, {
        signal: params.signal
      }),
    normalizeOutput: normalizeOut,
    signal: params.signal
  });

  const clamped = repairHyperlinksAndLinks(
    truncateToLastSentenceFit(formatted, hardLimit, targetFmt).trim(),
    proseText,
    targetFmt
  ).trim();
  const visibleCheck = clamped.replace(/TGMEDIASLOT\d+TOKEN/g, '').trim();
  if (!visibleCheck || visibleCheck.length < 10) {
    throw new ProTalkBotError('Не удалось преобразовать формат поста. Иирки не списаны.', rawOut);
  }

  return {
    text: restoreShieldedMediaSlots(clamped, slots, targetFmt),
    converted: true,
    targetFormat: targetFmt,
    actualCost: convertCost
  };
}
