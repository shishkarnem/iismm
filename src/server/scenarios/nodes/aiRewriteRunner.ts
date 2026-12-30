import { DB } from '../../db';
import { enforceParagraphsAndRichBlocks } from '../../formatting/textParagraphFormatter';
import { callProTalkBotApi, removeMarkdownEscaping } from '../../protalk';
import { ProTalkBotError, throwIfAborted } from '../../protalk/protalkBotTransport';
import { detectAiBotGreetingOrFiller } from '../../protalk/aiGreetingGuard';
import { sanitizeSlopCliches } from '../../../shared/humanPrompts/antiSlopRules';
import { truncateToLastSentenceFit } from '../../../shared/humanPrompts/sentenceClamp';
import { getPricingConfigFromDb } from '../../pricing/pricingService';
import { formatIirkyCount } from '../../../shared/pricingConfig';
import {
  combineSystemAndUserPrompt,
  getRequiredScenarioPrompt,
  renderPromptTemplate
} from '../prompts/scenarioPromptsRepo';
import {
  applyScenarioTemplateVariables,
  buildScenarioMacroContext,
  normalizeRichGeneratedMarkdown
} from '../scenarioAiHelpers';
import { resolvePostStyleForScenario } from '../styling/postStylesDb';
import { hasV2MediaInScenarioChain } from '../scenarioGraphHelpers';
import { repairHyperlinksAndLinks } from '../../../utils/formatting/hyperlinkIntegrity';
import { condenseTextSemanticallyIfOverLimit } from '../../protalk/semanticLengthGuard';
import { getPromptInfopovodVars } from '../../infopovods/infopovodService';

function getProTalkCreds() {
  const settings = DB.getSettings();
  const botId = settings?.protalkBotId?.trim() || process.env.PROTALK_BOT_ID || '66275';
  const botToken =
    settings?.protalkBotToken?.trim() ||
    process.env.PROTALK_BOT_TOKEN ||
    'GaycdyJeSzd3Jja0E2S9jVTQiekUVkrE';
  return { botId, botToken };
}

export function detectStyleInNodeOrScenario(
  nodeConfig?: Record<string, any>,
  allNodes?: any[],
  runningContext?: Record<string, any>
): {
  hasExplicitStyle: boolean;
  styleId: string;
  styleTitle: string;
  stylePromptOverride: string;
} {
  const cfg = nodeConfig || {};
  const rawNodeStyleId = String(cfg.rewriteStyleId || cfg.postStyleId || '').trim();
  const rawNodeStyleTitle = String(cfg.rewriteStyleTitle || cfg.postStyle || '').trim();
  const rawNodeStyleDesc = String(cfg.stylePromptOverride || cfg.styleDesc || '').trim();

  if (rawNodeStyleId === 'none' || rawNodeStyleTitle.toLowerCase() === 'не выбрано') {
    return {
      hasExplicitStyle: Boolean(rawNodeStyleDesc),
      styleId: 'none',
      styleTitle: 'Не выбрано',
      stylePromptOverride: rawNodeStyleDesc
    };
  }

  if (rawNodeStyleId || rawNodeStyleDesc || rawNodeStyleTitle) {
    return {
      hasExplicitStyle: true,
      styleId: rawNodeStyleId,
      styleTitle: rawNodeStyleTitle,
      stylePromptOverride: rawNodeStyleDesc
    };
  }

  // Fallback: inspect upstream/scenario style in runningContext or sibling nodes
  const ctxMeta = runningContext?.styleMeta || {};
  if (ctxMeta.styleId && String(ctxMeta.styleId) !== 'none') {
    return {
      hasExplicitStyle: true,
      styleId: String(ctxMeta.styleId),
      styleTitle: String(ctxMeta.styleTitle || ''),
      stylePromptOverride: ''
    };
  }

  if (Array.isArray(allNodes)) {
    for (const n of allNodes) {
      if (!n || n.enabled === false) continue;
      if (n.type === 'ai_generate_text' || n.type === 'format_beauty_post') {
        const c = n.config || {};
        const sid = String(c.postStyleId || '').trim();
        const stitle = String(c.postStyle || '').trim();
        const sdesc = String(c.stylePromptOverride || c.styleDesc || '').trim();
        if (sid === 'none' || stitle.toLowerCase() === 'не выбрано') continue;
        if (sid || sdesc || (stitle && !stitle.includes('Стандартный'))) {
          return {
            hasExplicitStyle: true,
            styleId: sid,
            styleTitle: stitle,
            stylePromptOverride: sdesc
          };
        }
      }
    }
  }

  return {
    hasExplicitStyle: false,
    styleId: '',
    styleTitle: '',
    stylePromptOverride: ''
  };
}

function looksLikeAiMissingSourceRefusal(text: string): boolean {
  const clean = String(text || '').toLowerCase().replace(/\s+/g, ' ');
  return (
    /в исходнике\s+(?:есть\s+только|нет|отсутствует)|самого текста нет|пришлите (?:его|текст) сюда|не могу\s+(?:[а-яё]+\s+){0,3}(?:сделать\s+(?:рерайт|разбор)|переписать|написать|заполнить).{0,65}(?:нет текста|без текста|заголовок|исходник|додумывать|нет описания|нет фактов)|здесь есть только заголовок|только заголовок,\s*дата\s*и\s*ссылка|прид[её]тся додумывать факты|недостаточно исходных данных для|пришлите исходный текст|в запросе отсутствует (?:текст|исходник)/i.test(
      clean
    )
  );
}

export interface RewriteMediaItemHint {
  type?: string;
  url?: string;
  caption?: string;
  fileName?: string;
  mimeType?: string;
}

interface ShieldedMediaSlot {
  token: string;
  rawBlock: string;
  kind: 'gallery' | 'document' | 'video' | 'audio' | 'image' | 'buttons' | 'collapse';
}

function summarizeMediaInventory(mediaItems?: RewriteMediaItemHint[]): string {
  if (!Array.isArray(mediaItems) || mediaItems.length === 0) return '';
  const counts: Record<string, number> = {};
  const fileNames: string[] = [];
  for (const m of mediaItems) {
    const t = String(m?.type || 'photo').toLowerCase();
    counts[t] = (counts[t] || 0) + 1;
    if ((t === 'document' || t === 'audio' || t === 'voice') && m?.fileName) {
      fileNames.push(m.fileName);
    }
  }
  const parts: string[] = [];
  if (counts.photo) parts.push(`фото: ${counts.photo}`);
  if (counts.video || counts.animation) parts.push(`видео/GIF: ${(counts.video || 0) + (counts.animation || 0)}`);
  if (counts.document) parts.push(`документы: ${counts.document}`);
  if (counts.audio || counts.voice) parts.push(`аудио/голос: ${(counts.audio || 0) + (counts.voice || 0)}`);
  const namesNote = fileNames.length > 0 ? ` (${fileNames.slice(0, 5).join(', ')})` : '';
  return parts.length > 0 ? `${parts.join(', ')}${namesNote}` : '';
}

export function shieldInlineMediaBlocksForRewrite(
  rawText: string,
  fmt: 'v2' | 'rich'
): {
  proseText: string;
  slots: ShieldedMediaSlot[];
} {
  const slots: ShieldedMediaSlot[] = [];
  let text = String(rawText || '');

  const pushSlot = (rawBlock: string, kind: ShieldedMediaSlot['kind']): string => {
    const trimmed = rawBlock.trim();
    if (!trimmed) return '';
    if (fmt === 'v2') {
      return '';
    }
    const token = `TGMEDIASLOT${slots.length}TOKEN`;
    slots.push({ token, rawBlock: trimmed, kind });
    return `\n\n${token}\n\n`;
  };

  // 1. Fenced tg-* blocks (tg-gallery, tg-video, tg-buttons, tg-collapse)
  text = text.replace(/```tg-(video|gallery|buttons|collapse)\r?\n[\s\S]*?\r?\n```/gi, (match, kind) => {
    const k = String(kind || '').toLowerCase();
    return pushSlot(
      match,
      k === 'buttons' ? 'buttons' : k === 'collapse' ? 'collapse' : k === 'video' ? 'video' : 'gallery'
    );
  });

  // 2. Native Rich composite blocks (<tg-slideshow>, <tg-collage>, <tg-button-row>, <figure><tg-document>...</figure>)
  text = text.replace(/<(tg-(?:slideshow|collage))\b[^>]*>[\s\S]*?<\/\1>/gi, (match) =>
    pushSlot(match, 'gallery')
  );
  text = text.replace(/<tg-button-row\b[^>]*>[\s\S]*?<\/tg-button-row>/gi, (match) =>
    pushSlot(match, 'buttons')
  );
  text = text.replace(
    /<figure>\s*<tg-document\b[^>]*>[\s\S]*?(?:<\/tg-document>)?[\s\S]*?<\/figure>/gi,
    (match) => pushSlot(match, 'document')
  );

  // 3. Inline file/media tags (<tg-document>, <video>, <audio>)
  text = text.replace(
    /<tg-document\b[^>]*?(?:\/>|>[\s\S]*?<\/tg-document>)/gi,
    (match) => pushSlot(match, 'document')
  );
  text = text.replace(/<video\b[^>]*?(?:\/>|>[\s\S]*?<\/video>)/gi, (match) => pushSlot(match, 'video'));
  text = text.replace(/<audio\b[^>]*?(?:\/>|>[\s\S]*?<\/audio>)/gi, (match) => pushSlot(match, 'audio'));

  // 4. Standalone Markdown media images ![alt](url) (sparing tg://emoji custom emoji)
  text = text.replace(/!\[([^\]]*)\]\(([^\s)"]+)(?:\s+"[^"]*")?\)/gi, (match, _alt, url) => {
    if (String(url || '').toLowerCase().startsWith('tg://emoji')) return match;
    return pushSlot(match, 'image');
  });

  const proseText = text.replace(/\n{3,}/g, '\n\n').trim();
  return { proseText, slots };
}

export function restoreShieldedMediaSlots(
  rewrittenText: string,
  slots: ShieldedMediaSlot[],
  fmt: 'v2' | 'rich'
): string {
  if (fmt !== 'rich' || slots.length === 0) return rewrittenText;

  const restoredIndices = new Set<number>();
  let out = String(rewrittenText || '').replace(
    /(?:\*\*|__|\*|`|)?\s*TGMEDIASLOT(\d+)TOKEN\s*(?:\*\*|__|\*|`|)?/gi,
    (full, idxStr) => {
      const idx = Number(idxStr);
      const slot = slots[idx];
      if (!slot) return full;
      restoredIndices.add(idx);
      return `\n\n${slot.rawBlock}\n\n`;
    }
  );

  const missingMediaOrDocs: string[] = [];
  const missingButtons: string[] = [];
  slots.forEach((slot, idx) => {
    if (restoredIndices.has(idx)) return;
    if (slot.kind === 'buttons') {
      missingButtons.push(slot.rawBlock);
    } else {
      missingMediaOrDocs.push(slot.rawBlock);
    }
  });

  if (missingMediaOrDocs.length > 0) {
    out = `${out.trim()}\n\n${missingMediaOrDocs.join('\n\n')}`.trim();
  }
  if (missingButtons.length > 0) {
    out = `${out.trim()}\n\n${missingButtons.join('\n\n')}`.trim();
  }

  return out.replace(/\n{3,}/g, '\n\n').trim();
}

export async function rewriteContentWithOptionalStyle(params: {
  sourceText: string;
  topic?: string;
  sourceUrl?: string;
  messageFormat?: 'v2' | 'rich';
  rewriteInstructions?: string;
  useStyle?: boolean;
  styleId?: string;
  styleTitle?: string;
  stylePromptOverride?: string;
  userId?: string;
  hasMedia?: boolean;
  mediaItems?: RewriteMediaItemHint[];
  signatureReserve?: number;
  maxChars?: number;
  signal?: AbortSignal;
}): Promise<{
  text: string;
  usedStyle: boolean;
  resolvedStyleTitle: string;
  actualCost: number;
}> {
  throwIfAborted(params.signal);
  const fmt: 'v2' | 'rich' = params.messageFormat === 'rich' ? 'rich' : 'v2';
  const srcText = String(params.sourceText || '').trim();
  const { proseText, slots } = shieldInlineMediaBlocksForRewrite(srcText, fmt);
  const cleanSrcBody = proseText
    .replace(/TGMEDIASLOT\d+TOKEN/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/[\s\u200B-\u200D\uFEFF\u00A0]+/g, '');
  if (!cleanSrcBody || /^постиз[@a-z0-9_.-]*$/i.test(cleanSrcBody)) {
    throw new ProTalkBotError('Нет исходного текста для рерайта (ai_rewrite). Иирки не списаны.');
  }

  const pricing = getPricingConfigFromDb();
  const baseCost = Number(pricing.scenarioAi.aiRewritePrompt ?? 2);
  const styleExtraCost = Number(pricing.scenarioAi.aiRewriteStyleExtra ?? 1);

  const hasExplicitStyle = Boolean(
    (params.styleId && params.styleId !== 'none') ||
      (params.styleTitle && params.styleTitle.toLowerCase() !== 'не выбрано') ||
      String(params.stylePromptOverride || '').trim()
  );
  const effectiveUseStyle = Boolean(hasExplicitStyle && params.useStyle !== false);

  let styleTitleResolved = '';
  let stylePromptResolved = '';
  if (effectiveUseStyle) {
    const resolved = await resolvePostStyleForScenario({
      styleId: params.styleId,
      styleTitle: params.styleTitle,
      stylePromptOverride: params.stylePromptOverride,
      userId: params.userId,
      messageFormat: fmt
    });
    if (resolved && resolved.id !== 'none' && resolved.prompt) {
      styleTitleResolved = resolved.title;
      stylePromptResolved = resolved.prompt;
    }
  }

  const finalUseStyle = Boolean(effectiveUseStyle && stylePromptResolved);
  const actualCost = baseCost + (finalUseStyle ? styleExtraCost : 0);

  const configuredMax = Number(params.maxChars || 0);
  const hasV2Media = fmt === 'v2' && Boolean(params.hasMedia || (params.mediaItems && params.mediaItems.length > 0));
  const reserve = hasV2Media ? Math.max(0, Math.min(250, Number(params.signatureReserve || 0))) : 0;
  const preferCompactCaption =
    fmt === 'v2' &&
    ((configuredMax > 0 && configuredMax <= 1024) ||
      (hasV2Media && !(configuredMax > 1024)));
  const hardLimit =
    fmt === 'rich'
      ? 32000
      : preferCompactCaption
      ? Math.max(260, 990 - reserve)
      : 4096;
  const defaultV2Target = preferCompactCaption
    ? Math.min(860, Math.max(260, hardLimit - 60))
    : 2800;
  const targetMaxChars = Math.min(
    hardLimit,
    Math.max(180, configuredMax > 0 ? configuredMax : defaultV2Target)
  );

  const promptRecord = await getRequiredScenarioPrompt('ai_rewrite', 'default');
  const styleBlock = finalUseStyle
    ? `\nПрименяй выбранный авторский стиль канала «${styleTitleResolved || 'Фирменный стиль'}»:\n${stylePromptResolved}\n`
    : '';
  const baseInstr =
    String(params.rewriteInstructions || '').trim() ||
    'Перепиши живым человеческим языком от лица автора канала, сохранив факты, цифры и главную суть, но изменив формулировки и подачу.';

  const mediaInventory = summarizeMediaInventory(params.mediaItems);
  const richMediaHint =
    fmt === 'rich'
      ? [
          mediaInventory ? `К посту прикреплены вложения: ${mediaInventory}.` : '',
          slots.length > 0
            ? 'В тексте есть маркеры вложений/блоков вида TGMEDIASLOT0TOKEN — НЕ удаляй, НЕ переводи и НЕ изменяй эти маркеры, оставляй каждый на отдельной строке там, где он должен быть в посте.'
            : '',
          'Сохраняй ссылки на файлы [📎 ...](url) и раскрывающиеся цитаты <blockquote expandable>...</blockquote>.'
        ]
          .filter(Boolean)
          .join(' ')
      : '';
  const v2MediaHint =
    fmt === 'v2' && (hasV2Media || mediaInventory)
      ? mediaInventory
        ? ` К посту прикреплён единый медиаблок (${mediaInventory}). Учитывай, что фото и видео публикуются вместе одним общим постом с единой подписью.`
        : ' К посту прикреплено медиа или смешанный альбом (фото и видео), который выйдет одним постом с единой подписью.'
      : '';

  const richButtonsRule =
    'Все ссылки и URL оформляй аккуратными гиперссылками [текст ссылки](https://...), а ключевой призыв или ссылку на источник можно дополнить встроенной Rich-кнопкой: <tg-button-row align="center">\\n  <tg-button type="url" style="primary" url="https://...">Открыть материал</tg-button>\\n</tg-button-row> (поддерживаются style="primary"|"success"|"danger", type="url" и type="copy_text" text="...", только реальные URL).';
  const quoteItalicRule =
    'Цитаты (> или <blockquote>) ставь только для настоящей прямой цитаты, ключевого тезиса или выноски (никогда не оборачивай в цитаты реплики диалогов «— ...», строки анекдотов и обычное повествование), а курсив (*...* / <i>) применяй точечно для короткой ремарки или акцента, без курсива на целых диалогах и шутках.';
  const richTargetMinChars =
    fmt === 'rich' && configuredMax >= 2500
      ? Math.min(targetMaxChars, Math.max(2200, Math.round(targetMaxChars * 0.8)))
      : 0;
  const formatNote =
    fmt === 'rich'
      ? richTargetMinChars > 0
        ? `Формат Telegram Rich Markdown (допускаются #, ##, **жирный**, *курсив*, > цитата, <blockquote expandable>, ссылки [текст](url), списки и чек-листы - [ ] с пустой строкой \\n\\n между абзацами, целевой объём строго от ${richTargetMinChars} до ${targetMaxChars} символов). Если исходная новость короткая — разверни её в глубокий редакционный материал с подзаголовками ## (например: суть новости, техническая механика, влияние на отрасль и практические выводы), опираясь на факты исходника без выдумывания ложных имён/дат и с точным переносом всех ссылок. ${quoteItalicRule} ${richButtonsRule} ${richMediaHint}`
        : `Формат Telegram Rich Markdown (допускаются #, ##, **жирный**, *курсив*, > цитата, <blockquote expandable>, ссылки [текст](url), списки с пустой строкой \\n\\n между абзацами, целевой объём ~${targetMaxChars} симв.). Если текст длиннее — сокращай формулировки по смыслу, но не обрывай мысль и переноси все ссылки точно. ${quoteItalicRule} ${richButtonsRule} ${richMediaHint}`
      : preferCompactCaption
      ? `Формат Telegram HTML v2 с медиа/альбомом (один единый пост — подпись к медиа ограничена ${hardLimit} видимыми символами!).${v2MediaHint} Передай суть, ключевые факты, цифры, авторский вывод и важные ссылки максимально ёмко и живо (ориентир ~${targetMaxChars} видимых символов и строго не более ${hardLimit} видимых символов, теги <b>, <i>, <code>, <blockquote>, <a href="https://...">текст</a>, одинарные переносы \\n между абзацами, никаких # или **, без длинных многоэкранных блоков <blockquote expandable>, чтобы вложения и текст вышли одним неделимым постом с целым финальным предложением). Обязательно сохраняй ключевые гиперссылки <a href="...">...</a> без потери "<a " и без опечаток в URL. ${quoteItalicRule}`
      : `Формат Telegram HTML v2 (теги <b>, <i>, <code>, <blockquote>, <blockquote expandable>, <a href="https://...">текст</a>, одинарные переносы \\n между абзацами, никаких # или **, целевой ориентир ~${targetMaxChars} символов и предел Telegram ${hardLimit} символов; при наличии разделов в исходнике сохраняй структуру и пункты, сокращая только лишнюю воду без обрывания текста и с целым финальным предложением). Обязательно сохраняй все гиперссылки <a href="...">...</a> и точные URL из исходника без потери "<a " и без опечаток в адресах. ${quoteItalicRule}`;

  const rewriteInfoVars = await getPromptInfopovodVars(params.userId, 'text');
  const rewriteFallbackExtras = [
    rewriteInfoVars.infopovod_block && !promptRecord.user_prompt_template.includes('infopovod_block')
      ? rewriteInfoVars.infopovod_block
      : '',
    rewriteInfoVars.native_ad_rule && !promptRecord.user_prompt_template.includes('native_ad_rule')
      ? rewriteInfoVars.native_ad_rule
      : ''
  ]
    .filter(Boolean)
    .join('\n\n');
  const renderedUser = renderPromptTemplate(promptRecord.user_prompt_template, {
    topic: String(params.topic || '').trim(),
    source_url: String(params.sourceUrl || '').trim(),
    source_text: proseText,
    rewrite_instructions: `${baseInstr}\n${formatNote}${styleBlock}${rewriteFallbackExtras ? `\n\n${rewriteFallbackExtras}` : ''}`,
    message_format: fmt === 'rich' ? 'Rich Markdown' : 'Telegram HTML v2',
    infopovod_block: rewriteInfoVars.infopovod_block,
    native_ad_rule: rewriteInfoVars.native_ad_rule
  });

  const fullPrompt = combineSystemAndUserPrompt(promptRecord.system_prompt, renderedUser);
  const { botId, botToken } = getProTalkCreds();
  if (!botId || !botToken) {
    throw new ProTalkBotError('ProTalk API не настроен для рерайта текста.');
  }

  const rawOut = await callProTalkBotApi(fullPrompt, botId, botToken, params.userId, {
    signal: params.signal
  });
  throwIfAborted(params.signal);

  const normalizeRewriteOut = (rawStr: string) => {
    const repairedStr = repairHyperlinksAndLinks(rawStr, proseText, fmt);
    return sanitizeSlopCliches(
      enforceParagraphsAndRichBlocks(
        fmt === 'rich'
          ? normalizeRichGeneratedMarkdown(repairedStr)
          : removeMarkdownEscaping(repairedStr),
        fmt
      )
    );
  };

  let formatted = normalizeRewriteOut(rawOut);
  const greetingErrRaw =
    detectAiBotGreetingOrFiller(rawOut, { sourceLength: proseText.length }) ||
    detectAiBotGreetingOrFiller(formatted, { sourceLength: proseText.length });
  if (greetingErrRaw) {
    throw new ProTalkBotError(
      `${greetingErrRaw} — сценарий отменён, ИИрки не списаны.`,
      rawOut
    );
  }
  if (looksLikeAiMissingSourceRefusal(formatted)) {
    throw new ProTalkBotError(
      'Исходный пост не содержит текста для рерайта — публикация отменена, ИИрки не списаны.',
      rawOut
    );
  }
  if (fmt === 'rich' && richTargetMinChars > 0) {
    const minExpThreshold = Math.round(targetMaxChars * 0.72);
    const curVisibleLen = formatted.replace(/TGMEDIASLOT\d+TOKEN/g, '').trim().length;
    if (curVisibleLen < minExpThreshold) {
      throwIfAborted(params.signal);
      const expandExtras = [rewriteInfoVars.infopovod_block, rewriteInfoVars.native_ad_rule].filter(Boolean).join('\n');
      const expandPrompt = `Текущий черновик рерайта получился коротким (${curVisibleLen} символов), а нужен развёрнутый Telegram Rich Markdown материал объёмом от ${richTargetMinChars} до ${targetMaxChars} символов.${expandExtras ? `\n${expandExtras}` : ''}

Сохрани всю точную фактуру, заголовок #, ссылки (включая [Источник](...)) и все маркеры TGMEDIASLOT...TOKEN на отдельных строках (если есть).
Дополни и углуби аналитические разделы с подзаголовками ##, приведи понятный разбор значения новости для индустрии и пользователей, добавь (только там, где уместно) цитату > или <blockquote expandable>...</blockquote> без оборачивания реплик диалогов и практический блок/чек-лист (- [x] или нумерованный список). Не выдумывай фиктивные цитаты или статистику. Верни только готовый текст в Rich Markdown.

Текущий черновик (${curVisibleLen} симв.):
"""
${formatted}
"""

Исходный материал для сверки фактов:
"""
${proseText.slice(0, 3000)}
"""`;
      try {
        const expRaw = await callProTalkBotApi(expandPrompt, botId, botToken, params.userId, {
          signal: params.signal
        });
        const expNorm = normalizeRewriteOut(expRaw);
        const expLen = expNorm.replace(/TGMEDIASLOT\d+TOKEN/g, '').trim().length;
        if (expLen > curVisibleLen && expLen <= hardLimit) {
          formatted = expNorm;
        }
      } catch (expErr: any) {
        if (expErr instanceof ProTalkBotError) throw expErr;
        console.warn('[aiRewriteRunner] Rich expansion pass warning:', expErr?.message);
      }
    }
  }
  formatted = await condenseTextSemanticallyIfOverLimit({
    text: formatted,
    format: fmt,
    targetMaxChars,
    hardLimit,
    sourceLinksText: proseText,
    extraNotes: baseInstr,
    invokeAi: (condensePrompt) =>
      callProTalkBotApi(condensePrompt, botId, botToken, params.userId, {
        signal: params.signal
      }),
    normalizeOutput: normalizeRewriteOut,
    signal: params.signal
  });

  const clampedProse = repairHyperlinksAndLinks(
    truncateToLastSentenceFit(formatted, hardLimit, fmt).trim(),
    proseText,
    fmt
  ).trim();
  const visibleProseCheck = clampedProse.replace(/TGMEDIASLOT\d+TOKEN/g, '').trim();
  const finalGreetingErr = detectAiBotGreetingOrFiller(visibleProseCheck, {
    sourceLength: proseText.length
  });
  if (finalGreetingErr) {
    throw new ProTalkBotError(
      `${finalGreetingErr} — сценарий отменён, Иирки не списаны.`,
      rawOut
    );
  }
  if (!visibleProseCheck || visibleProseCheck.length < 15) {
    throw new ProTalkBotError('Нейросеть вернула пустой рерайт. Иирки не списаны.', rawOut);
  }
  if (looksLikeAiMissingSourceRefusal(visibleProseCheck)) {
    throw new ProTalkBotError(
      'Исходный пост не содержит текста для рерайта — публикация отменена, Иирки не списаны.',
      rawOut
    );
  }

  const finalCombined = restoreShieldedMediaSlots(clampedProse, slots, fmt);

  return {
    text: finalCombined,
    usedStyle: finalUseStyle,
    resolvedStyleTitle: styleTitleResolved,
    actualCost
  };
}

export async function executeAiRewriteNode(params: {
  config: Record<string, any>;
  runningContext: Record<string, any>;
  handoff: { effectiveText: string; effectiveTopic: string; formattedPayloadText: string };
  allNodes?: any[];
  cleanUserId: string;
  scenarioMeta?: { templateId?: string; messageFormat?: 'v2' | 'rich' | 'auto'; category?: string };
  onSubProgress?: (fraction: number, detail: string) => void;
  signal?: AbortSignal;
}) {
  const { config, runningContext, handoff, allNodes, cleanUserId, scenarioMeta, onSubProgress, signal } = params;
  const requestedFmt =
    config.messageFormat && config.messageFormat !== 'auto'
      ? config.messageFormat
      : runningContext.targetFormatOverride && runningContext.targetFormatOverride !== 'auto'
      ? runningContext.targetFormatOverride
      : runningContext.messageFormat && runningContext.messageFormat !== 'auto'
      ? runningContext.messageFormat
      : runningContext.detectedFormat ||
        (runningContext.parsedFromRssFeed
          ? 'v2'
          : scenarioMeta?.messageFormat && scenarioMeta.messageFormat !== 'auto'
          ? scenarioMeta.messageFormat
          : 'v2');
  const format: 'v2' | 'rich' = requestedFmt === 'rich' ? 'rich' : 'v2';

  const macroVars = buildScenarioMacroContext(runningContext, handoff);
  const rawCandidate = String(
    handoff.effectiveText || runningContext.parsedText || runningContext.text || ''
  ).trim();
  const cleanCandidate = rawCandidate
    .replace(/<[^>]+>/g, '')
    .replace(/[\s\u200B-\u200D\uFEFF\u00A0]+/g, '');
  const sourceText =
    cleanCandidate && !/^постиз[@a-z0-9_.-]*$/i.test(cleanCandidate) ? rawCandidate : '';

  if (!sourceText) {
    throw new ProTalkBotError(
      'Исходный пост не содержит текста (media_only_no_text). Цепочка прервана, Иирки не списаны.'
    );
  }
  if (runningContext.parsedFromRssFeed) {
    const strippedRssBody = sourceText
      .replace(/<a\b[^>]*>.*?<\/a>/gi, '')
      .replace(/\[Источник\]\([^\)]+\)/gi, '')
      .replace(/(?:Дата|Источник):\s*[^\n]+/gi, '')
      .replace(/<[^>]+>/g, '')
      .replace(/^[#*_\s]+/gm, '')
      .replace(
        String(runningContext.title || runningContext.topic || '')
          .replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
        ''
      )
      .replace(/\s+/g, '')
      .trim();
    if (!strippedRssBody || strippedRssBody.length < 25) {
      throw new ProTalkBotError(
        'В RSS-записи отсутствует текст статьи (только заголовок/ссылка) — публикация отменена, Иирки не списаны.'
      );
    }
  }

  const detectedStyle = detectStyleInNodeOrScenario(config, allNodes, runningContext);
  const useStyle = Boolean(detectedStyle.hasExplicitStyle && config.useScenarioStyle !== false);

  const v2MediaInfo =
    format === 'v2'
      ? hasV2MediaInScenarioChain(allNodes, runningContext)
      : { hasMedia: false, signatureReserve: 0 };

  const baseInstr = applyScenarioTemplateVariables(
    String(config.rewriteInstructions || ''),
    macroVars
  ).trim();
  const hunterAngleHints = [
    runningContext.whyShare ? `Почему это хочется переслать: ${runningContext.whyShare}` : '',
    runningContext.whatToShow ? `Наглядная деталь / что показать: ${runningContext.whatToShow}` : '',
    runningContext.discussionHook ? `Острый вопрос или эксперимент для обсуждения: ${runningContext.discussionHook}` : '',
    runningContext.coverIdea ? `Ориентир подачи/обложки: ${runningContext.coverIdea}` : ''
  ].filter(Boolean);
  const instr =
    hunterAngleHints.length > 0
      ? `${baseInstr}${baseInstr ? '\n\n' : ''}Акценты отбора инфоповода (используй органично, не копируй служебные метки):\n${hunterAngleHints.join('\n')}`
      : baseInstr;

  onSubProgress?.(
    0.45,
    useStyle
      ? `Рерайт текста с применением стиля канала...`
      : `Рерайт текста по промпту...`
  );

  const mediaItems: RewriteMediaItemHint[] | undefined = Array.isArray(runningContext.mediaItems)
    ? runningContext.mediaItems
    : Array.isArray(runningContext.styleMeta?.mediaItems)
    ? runningContext.styleMeta.mediaItems
    : undefined;

  const resolvedMaxCharsRaw =
    format === 'rich'
      ? config.maxCharsRich ?? config.maxChars
      : config.maxCharsV2 ?? config.maxChars;
  const res = await rewriteContentWithOptionalStyle({
    sourceText,
    topic: handoff.effectiveTopic || runningContext.title || runningContext.topic,
    sourceUrl: runningContext.sourceUrl || runningContext.postUrl,
    messageFormat: format,
    rewriteInstructions: instr,
    useStyle,
    styleId: detectedStyle.styleId,
    styleTitle: detectedStyle.styleTitle,
    stylePromptOverride: applyScenarioTemplateVariables(detectedStyle.stylePromptOverride, macroVars).trim(),
    userId: cleanUserId,
    hasMedia:
      v2MediaInfo.hasMedia ||
      (Array.isArray(runningContext.imageUrls) && runningContext.imageUrls.length > 0) ||
      (Array.isArray(runningContext.attachmentUrls) && runningContext.attachmentUrls.length > 0) ||
      (Array.isArray(mediaItems) && mediaItems.length > 0),
    mediaItems,
    signatureReserve: v2MediaInfo.signatureReserve,
    maxChars: resolvedMaxCharsRaw ? Number(resolvedMaxCharsRaw) : undefined,
    signal
  });

  const resolvedScenarioTplId =
    (config.scenarioId && String(config.scenarioId) !== 'none'
      ? String(config.scenarioId)
      : undefined) ||
    runningContext.styleMeta?.scenarioTemplateId ||
    scenarioMeta?.templateId;

  runningContext.text = res.text;
  runningContext.messageFormat = format;
  if (res.usedStyle || resolvedScenarioTplId) {
    runningContext.styleMeta = {
      ...(runningContext.styleMeta || {}),
      styleId: res.usedStyle ? (detectedStyle.styleId || runningContext.styleMeta?.styleId) : runningContext.styleMeta?.styleId,
      styleTitle: res.usedStyle ? (res.resolvedStyleTitle || runningContext.styleMeta?.styleTitle) : runningContext.styleMeta?.styleTitle,
      scenarioTemplateId: resolvedScenarioTplId,
      messageFormat: format
    };
  }

  const firstPlainLine =
    res.text
      .replace(/<[^>]+>/g, '')
      .split('\n')
      .map((l) => l.trim())
      .find(Boolean) || '';
  if (!runningContext.title && firstPlainLine) {
    runningContext.title = firstPlainLine.slice(0, 90);
  }

  return {
    output: {
      title: runningContext.title || runningContext.topic || '',
      text: res.text,
      usedStyle: res.usedStyle,
      styleTitle: res.resolvedStyleTitle,
      messageFormat: format
    },
    message: res.usedStyle
      ? `Рерайт выполнен с учётом стиля «${res.resolvedStyleTitle}» (${formatIirkyCount(res.actualCost)}, ${res.text.length} симв.)`
      : `Рерайт по промпту выполнен (${formatIirkyCount(res.actualCost)}, ${res.text.length} симв.)`,
    actualCost: res.actualCost
  };
}
