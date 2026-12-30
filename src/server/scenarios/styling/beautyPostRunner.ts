import { callProTalkBotApi, removeMarkdownEscaping } from '../../protalk';
import {
  applyScenarioTemplateVariables,
  buildScenarioMacroContext,
  normalizeRichGeneratedMarkdown,
  ScenarioMacroVars
} from '../scenarioAiHelpers';
import { clampV2MediaCaptionText, hasV2MediaInScenarioChain } from '../scenarioGraphHelpers';
import { resolvePostStyleForScenario } from './postStylesDb';
import {
  enforceParagraphsAndRichBlocks,
  repairAiCodeFences,
  sanitizeV2NoMarkdownHeadings
} from '../../formatting/textParagraphFormatter';
import { getPricingConfigFromDb } from '../../pricing/pricingService';
import { resolveBeautyLayoutPreset } from '../../../shared/beautyPostPresets';
import {
  combineSystemAndUserPrompt,
  getRequiredScenarioPrompt,
  renderPromptTemplate
} from '../prompts/scenarioPromptsRepo';
import { truncateToLastSentenceFit } from '../../../shared/humanPrompts/sentenceClamp';
import { sanitizeSlopCliches } from '../../../shared/humanPrompts/antiSlopRules';
import { recordTemplateExampleFromGeneration } from '../../templates/templateExampleTracker';
import { condenseTextSemanticallyIfOverLimit } from '../../protalk/semanticLengthGuard';
import { detectAiBotGreetingOrFiller } from '../../protalk/aiGreetingGuard';
import { ProTalkBotError } from '../../protalk/protalkBotTransport';
import { repairHyperlinksAndLinks } from '../../../utils/formatting/hyperlinkIntegrity';
import {
  buildFormattedTopicHeadingLine,
  buildSmartRulesFormattedText,
  buildV2TextStylingContext,
  ensureTopicHeadingAtTop,
  extractRichMediaPlaceholders,
  restoreRichMediaPlaceholders,
  stripAllCapsWords,
  visibleV2Length
} from './beautyFormatHelpers';
import { getPromptInfopovodVars } from '../../infopovods/infopovodService';

export { buildFormattedTopicHeadingLine, buildV2TextStylingContext };

async function callProTalkBeautyStylist(
  prompt: string,
  userId: string,
  signal?: AbortSignal
): Promise<string> {
  const { isAiErrorResponse, ProTalkBotError, throwIfAborted } = await import(
    '../../protalk/protalkBotTransport'
  );
  throwIfAborted(signal);
  const uniqueSuffix = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const reply = await callProTalkBotApi(
    prompt,
    undefined,
    undefined,
    `scen_beauty_${userId || 'global'}_${uniqueSuffix}`,
    { signal }
  );
  const aiErr = isAiErrorResponse(reply);
  if (aiErr) {
    throw new ProTalkBotError(`ИИ-оформитель вернул ошибку: ${aiErr}`, String(reply || ''));
  }
  let cleaned = String(reply || '').trim();
  const wrapperOpen = cleaned.match(/^```(?:markdown|html|md|text)\s*\r?\n/i);
  if (wrapperOpen) {
    cleaned = cleaned.slice(wrapperOpen[0].length).replace(/\r?\n```\s*$/i, '').trim();
  }
  const greetingErr = detectAiBotGreetingOrFiller(cleaned) || detectAiBotGreetingOrFiller(reply);
  if (greetingErr) {
    throw new ProTalkBotError(`${greetingErr} — оформление отменено, Иирки не списаны.`, cleaned);
  }
  if (!cleaned || cleaned.length <= 35 || isAiErrorResponse(cleaned)) {
    throw new ProTalkBotError(
      'ИИ-оформитель вернул пустой или слишком короткий ответ при выполнении второго шага красивого оформления.',
      cleaned
    );
  }
  return cleaned;
}

export async function runV2BeautyAiPolishPass(params: {
  sourceText: string;
  topic: string;
  config: Record<string, any>;
  macroVars: ScenarioMacroVars;
  cleanUserId: string;
  targetMinChars: number;
  targetMaxChars: number;
  hardCeiling: number;
  hasMediaCaption: boolean;
  v2Styling?: Awaited<ReturnType<typeof buildV2TextStylingContext>>;
  onSubProgress?: (fraction: number, detail: string) => void;
  signal?: AbortSignal;
}): Promise<{
  text: string;
  appliedStyle: string;
  presetTitle: string;
  usedExample: boolean;
}> {
  const {
    sourceText,
    topic,
    config,
    macroVars,
    cleanUserId,
    targetMinChars,
    targetMaxChars,
    hardCeiling,
    hasMediaCaption,
    onSubProgress,
    signal
  } = params;

  const v2Styling =
    params.v2Styling ||
    (await buildV2TextStylingContext({
      config,
      macroVars,
      topic,
      cleanUserId
    }));

  // STRICT DB lookup BEFORE calling ProTalk (zero hardcoded fallback!)
  const promptRecord = await getRequiredScenarioPrompt('format_beauty_post', 'v2');

  onSubProgress?.(
    0.66,
    `Шаг 2/2: ИИ-оформление поста v2${v2Styling.presetTitle ? ` («${v2Styling.presetTitle}»)` : ''} и калибровка длины...`
  );

  const safeTargetMax = Math.min(hardCeiling, Math.max(250, targetMaxChars));
  const safeTargetMin = Math.min(safeTargetMax, Math.max(150, targetMinChars));
  const defaultRulesText =
    'Оформи текст чисто в Telegram HTML v2 (<b>, <i>, <code>, <blockquote>, <tg-spoiler>), без markdown-решеток #, с одинарными переносами строк \\n или строго в ритме абзацев примера.';

  const v2InfoVars = await getPromptInfopovodVars(cleanUserId, 'text');
  const v2FallbackExtras = [
    v2InfoVars.infopovod_block && !promptRecord.user_prompt_template.includes('infopovod_block')
      ? v2InfoVars.infopovod_block
      : '',
    v2InfoVars.native_ad_rule && !promptRecord.user_prompt_template.includes('native_ad_rule')
      ? v2InfoVars.native_ad_rule
      : ''
  ]
    .filter(Boolean)
    .join('\n\n');
  const renderedUserPrompt = renderPromptTemplate(promptRecord.user_prompt_template, {
    topic,
    style_title: v2Styling.resolvedStyleTitle,
    style_prompt: v2Styling.resolvedStylePrompt || 'Естественная, живая и читабельная авторская подача.',
    extra_wishes: [v2Styling.extraWishes, v2FallbackExtras].filter(Boolean).join('\n\n'),
    preset_title: v2Styling.presetTitle || 'Свободное оформление v2',
    preset_rules: v2Styling.presetRules || defaultRulesText,
    target_min_chars: safeTargetMin,
    target_max_chars: safeTargetMax,
    has_media_caption: hasMediaCaption,
    heading_rule: v2Styling.headingRule,
    format_flags_rules: v2Styling.formatFlagsRules,
    example_section: v2Styling.exampleSection,
    source_text: sourceText,
    infopovod_block: v2InfoVars.infopovod_block,
    native_ad_rule: v2InfoVars.native_ad_rule
  });

  const stylistPrompt = combineSystemAndUserPrompt(promptRecord.system_prompt, renderedUserPrompt);
  const aiReply = await callProTalkBeautyStylist(stylistPrompt, cleanUserId, signal);

  onSubProgress?.(0.9, 'Шаг 2/2: Проверка HTML-тегов v2, абзацев и лимита Telegram...');

  const normalizeV2Reply = (rawStr: string) => {
    const repairedStr = repairAiCodeFences(
      repairHyperlinksAndLinks(
        removeMarkdownEscaping(rawStr),
        v2Styling.rawFormatExample || sourceText,
        'v2'
      )
    );
    return enforceParagraphsAndRichBlocks(sanitizeV2NoMarkdownHeadings(repairedStr), 'v2');
  };

  let formatted = normalizeV2Reply(aiReply);

  let expectedFooter = '';
  if (v2Styling.rawFormatExample) {
    const allFooterMatches = Array.from(v2Styling.rawFormatExample.matchAll(/(?:🔻){3,}/gu));
    const lastFooterMatch = allFooterMatches[allFooterMatches.length - 1];
    expectedFooter =
      lastFooterMatch && typeof lastFooterMatch.index === 'number'
        ? v2Styling.rawFormatExample.slice(lastFooterMatch.index).trim()
        : '';
    if (expectedFooter) {
      const footerTailToken = expectedFooter.replace(/[\s`]+/g, '').slice(-12);
      const hasFooter =
        formatted.includes('🔻🔻🔻') &&
        (!footerTailToken || formatted.replace(/[\s`]+/g, '').includes(footerTailToken));
      if (!hasFooter) {
        const withoutPartialFooter = formatted.replace(/\r?\n*🔻[\s\S]*$/u, '').trim();
        formatted = withoutPartialFooter ? `${withoutPartialFooter}\n${expectedFooter}` : formatted;
      }
    }
  }

  // Semantically condense via AI ONLY if exceeding Telegram hard limit (or grossly over soft target)
  formatted = await condenseTextSemanticallyIfOverLimit({
    text: formatted,
    format: 'v2',
    targetMaxChars: safeTargetMax,
    hardLimit: hardCeiling,
    expectedFooter,
    sourceLinksText: v2Styling.rawFormatExample || sourceText,
    extraNotes: v2Styling.extraWishes,
    invokeAi: (promptText) => callProTalkBeautyStylist(promptText, cleanUserId, signal),
    normalizeOutput: normalizeV2Reply,
    signal
  });

  if (expectedFooter) {
    const footerTailToken = expectedFooter.replace(/[\s`]+/g, '').slice(-12);
    const hasFooter =
      formatted.includes('🔻🔻🔻') &&
      (!footerTailToken || formatted.replace(/[\s`]+/g, '').includes(footerTailToken));
    if (!hasFooter) {
      const withoutPartialFooter = formatted.replace(/\r?\n*🔻[\s\S]*$/u, '').trim();
      if (visibleV2Length(withoutPartialFooter) + visibleV2Length(expectedFooter) + 2 <= hardCeiling) {
        formatted = `${withoutPartialFooter}\n${expectedFooter}`;
      } else {
        const bodyAllowance = Math.max(300, hardCeiling - visibleV2Length(expectedFooter) - 4);
        const trimmedHead = clampV2MediaCaptionText(withoutPartialFooter, bodyAllowance);
        formatted = `${trimmedHead}\n${expectedFooter}`;
      }
    }
  }

  // Clamp ONLY at Telegram's hard ceiling (4096 without media, <= 1024 with media), never at soft target
  formatted = clampV2MediaCaptionText(sanitizeV2NoMarkdownHeadings(formatted), hardCeiling);

  return {
    text: formatted,
    appliedStyle: v2Styling.resolvedStyleTitle,
    presetTitle: v2Styling.presetTitle,
    usedExample: Boolean(v2Styling.rawFormatExample)
  };
}

export async function executeBeautyPostNode(params: {
  config: Record<string, any>;
  runningContext: Record<string, any>;
  handoff: {
    effectiveTopic: string;
    effectiveText: string;
    effectiveSummary: string;
    effectiveImagePrompt: string;
  };
  allNodes?: any[];
  cleanUserId: string;
  scenarioFormat: 'v2' | 'rich';
  onSubProgress?: (fraction: number, detail: string) => void;
  signal?: AbortSignal;
}): Promise<{
  output: Record<string, any>;
  message: string;
  actualCost: number;
}> {
  const { config, runningContext, handoff, allNodes, cleanUserId, scenarioFormat, onSubProgress, signal } =
    params;
  const format: 'v2' | 'rich' =
    (config.messageFormat || runningContext.messageFormat || scenarioFormat) === 'rich'
      ? 'rich'
      : 'v2';

  const topic = String(
    handoff.effectiveTopic ||
      runningContext.topic ||
      runningContext.title ||
      config.fallbackTopic ||
      'Актуальный разбор'
  ).trim();

  const sourceText = String(handoff.effectiveText || runningContext.text || '').trim();
  const macroVars = buildScenarioMacroContext(runningContext, handoff, {
    topic,
    title: topic,
    text: sourceText
  });
  const engine: 'ai_stylist' | 'smart_rules' =
    config.formattingEngine === 'smart_rules' ? 'smart_rules' : 'ai_stylist';

  const styleOverrideRaw = applyScenarioTemplateVariables(
    String(config.stylePromptOverride || config.stylePrompt || '').trim(),
    macroVars
  ).trim();
  const resolvedStyle = await resolvePostStyleForScenario({
    styleId: config.postStyleId,
    styleTitle: config.postStyle,
    stylePromptOverride: styleOverrideRaw || undefined,
    userId: cleanUserId,
    messageFormat: format
  });
  resolvedStyle.prompt = applyScenarioTemplateVariables(resolvedStyle.prompt || '', macroVars).trim();

  const v2MediaInfo =
    format === 'v2'
      ? hasV2MediaInScenarioChain(allNodes, runningContext)
      : { hasMedia: false, signatureReserve: 0 };

  const upstreamTextNodeMax = Array.isArray(allNodes)
    ? Number(allNodes.find((n) => n?.type === 'ai_generate_text' && n?.enabled !== false)?.config?.maxChars || 0)
    : 0;
  const explicitConfiguredMax = Number(
    (format === 'rich' ? config.maxCharsRich : config.maxCharsV2) ?? config.maxChars ?? 0
  );
  const inheritedMax = explicitConfiguredMax > 0
    ? explicitConfiguredMax
    : Number(runningContext.maxChars || upstreamTextNodeMax || 0);

  const fullV2Ceiling = Math.max(
    400,
    4096 - v2MediaInfo.signatureReserve - (v2MediaInfo.signatureReserve > 0 ? 16 : 0)
  );
  const hardCeiling =
    format === 'rich'
      ? 32000
      : v2MediaInfo.hasMedia && !(inheritedMax > 1024)
      ? Math.max(250, 990 - v2MediaInfo.signatureReserve - 16)
      : fullV2Ceiling;

  const targetMaxChars =
    format === 'v2'
      ? inheritedMax > 0
        ? Math.min(hardCeiling, Math.max(250, inheritedMax))
        : hardCeiling
      : explicitConfiguredMax > 0
      ? Math.min(32000, Math.max(400, explicitConfiguredMax))
      : Math.min(32000, Math.max(inheritedMax > 0 ? inheritedMax + 1500 : 4800, sourceText.length + 1400));

  const targetMinChars =
    format === 'rich' && inheritedMax <= 0
      ? Math.max(350, Math.min(sourceText.length || 2000, Math.round(targetMaxChars * 0.78)))
      : Math.max(150, Math.round(targetMaxChars * 0.78));

  const activePreset = resolveBeautyLayoutPreset(
    format,
    format === 'rich' ? config.richLayoutPreset : config.v2LayoutPreset
  );

  if (!sourceText) {
    const includeHeadingFallback = config.includeTopicHeading !== false;
    const fallbackWithHeading = ensureTopicHeadingAtTop({
      bodyText: '',
      topic,
      format,
      includeTopicHeading: includeHeadingFallback,
      headingDecor: config.headingDecor || 'sparkle',
      headingTemplate: config.topicHeadingTemplate || '{{topic}}',
      macroVars
    });
    runningContext.text = fallbackWithHeading;
    runningContext.title = topic;
    runningContext.topic = topic;
    runningContext.includeTitleInPost = false;
    return {
      output: {
        title: topic,
        topic,
        text: fallbackWithHeading,
        messageFormat: format,
        includeTitleInPost: false,
        appliedStyle: resolvedStyle.title,
        formattingPreset: activePreset.id,
        maxLimitApplied: hardCeiling
      },
      message: `Добавлен оформленный заголовок по теме «${topic}»`,
      actualCost: 0
    };
  }

  if (engine === 'smart_rules') {
    onSubProgress?.(
      0.6,
      `Применение правил красивой верстки ${format === 'rich' ? 'Rich' : 'v2'} и заголовка с темой...`
    );
    let formatted = buildSmartRulesFormattedText({
      rawText: sourceText,
      topic,
      format,
      config,
      macroVars
    });
    const sanitizedFormatted = sanitizeSlopCliches(formatted);
    if (format === 'v2') {
      formatted = truncateToLastSentenceFit(sanitizeV2NoMarkdownHeadings(sanitizedFormatted), hardCeiling, 'v2');
    } else {
      formatted = truncateToLastSentenceFit(sanitizedFormatted, hardCeiling, 'rich');
    }
    runningContext.text = formatted;
    runningContext.title = topic;
    runningContext.topic = runningContext.topic || topic;
    runningContext.messageFormat = format;
    runningContext.includeTitleInPost = false;
    runningContext.styleMeta = {
      ...(runningContext.styleMeta || {}),
      styleId: resolvedStyle?.id !== 'none' ? resolvedStyle.id : runningContext.styleMeta?.styleId,
      styleTitle: resolvedStyle?.title !== 'Не выбрано' ? resolvedStyle.title : runningContext.styleMeta?.styleTitle,
      structureId: activePreset?.id !== 'none' ? activePreset.id : runningContext.styleMeta?.structureId,
      messageFormat: format
    };
    void recordTemplateExampleFromGeneration({
      templateIds: [resolvedStyle?.id, activePreset?.id],
      text: formatted
    });

    return {
      output: {
        title: topic,
        topic,
        text: formatted,
        messageFormat: format,
        includeTitleInPost: false,
        appliedStyle: resolvedStyle.title,
        formattingEngine: 'smart_rules',
        formattingPreset: activePreset.id,
        maxLimitApplied: hardCeiling
      },
      message: `Пост оформлен по правилам ${format === 'rich' ? 'Rich' : 'v2'} (${formatted.length} / ${hardCeiling} симв.)`,
      actualCost: 0
    };
  }

  if (format === 'v2') {
    onSubProgress?.(0.65, 'Системная нормализация разметки v2, абзацев и лимита Telegram...');
    const repaired = repairAiCodeFences(removeMarkdownEscaping(sourceText));
    const normalized = enforceParagraphsAndRichBlocks(sanitizeV2NoMarkdownHeadings(repaired), 'v2');
    const includeHeadingLegacy = config.includeTopicHeading !== false;
    const rawExampleLegacy = String(config.formatExampleV2 || config.formatExample || '').trim();
    const headed = ensureTopicHeadingAtTop({
      bodyText: normalized,
      topic,
      format: 'v2',
      includeTopicHeading: includeHeadingLegacy,
      headingDecor: config.headingDecor || 'sparkle',
      headingTemplate: config.topicHeadingTemplate || '{{topic}}',
      macroVars,
      preserveExistingHeading: Boolean(rawExampleLegacy) || !includeHeadingLegacy
    });
    const clampedV2 = clampV2MediaCaptionText(sanitizeV2NoMarkdownHeadings(headed), hardCeiling);
    runningContext.text = clampedV2;
    runningContext.title = topic;
    runningContext.topic = runningContext.topic || topic;
    runningContext.messageFormat = 'v2';
    runningContext.includeTitleInPost = false;
    return {
      output: {
        title: topic,
        topic,
        text: clampedV2,
        messageFormat: 'v2',
        includeTitleInPost: false,
        appliedStyle: resolvedStyle.title,
        formattingEngine: 'systemic_v2',
        formattingPreset: activePreset.id,
        maxLimitApplied: hardCeiling
      },
      message: `Системная проверка v2 завершена без ИИ-списания (${clampedV2.length} / ${hardCeiling} симв.)`,
      actualCost: 0
    };
  }

  // Rich AI Stylist mode
  const promptRecord = await getRequiredScenarioPrompt('format_beauty_post', format);

  onSubProgress?.(
    0.4,
    `Художественное оформление поста (Rich) в стиле «${resolvedStyle.title}»...`
  );

  const includeHeading = config.includeTopicHeading !== false;
  const headingLinePreview = buildFormattedTopicHeadingLine({
    topic,
    format,
    headingDecor: config.headingDecor || 'sparkle',
    headingTemplate: config.topicHeadingTemplate || '{{topic}}',
    macroVars
  });

  const extraWishes = applyScenarioTemplateVariables(
    String(config.customFormatNotes || ''),
    macroVars
  ).trim();

  const rawFormatExampleTpl = removeMarkdownEscaping(
    String(config.formatExampleRich || config.formatExample || '').trim()
  ).trim();
  const rawFormatExample = rawFormatExampleTpl
    ? applyScenarioTemplateVariables(rawFormatExampleTpl, macroVars).trim()
    : '';

  const isNonePreset = activePreset.id === 'none';
  const presetRulesText = isNonePreset ? '' : activePreset.rules.map((r) => `  * ${r}`).join('\n');

  const headingRule = rawFormatExample
    ? includeHeading
      ? `Соблюдай расположение заголовка в эталонном примере, подставляя сгенерированную тему «${topic}» в верхнюю часть без повторов.`
      : 'Не добавляй лишний заголовок вверху сверх того, что явно зафиксировано в эталонном примере.'
    : includeHeading
    ? `Первой строкой поставь заголовок со сгенерированной темой ровно так: ${headingLinePreview} (и далее пустая строка \\n\\n). Не повторяй этот заголовок во второй строке!`
    : 'Не добавляй главный заголовок # в самом верху — сразу переходи к лиду.';

  const formatFlagsRules = [
    config.richUseSubheadings !== false
      ? 'Раздели материал на логичные главы с подзаголовками ## и ### (пустая строка до и после).'
      : 'Не используй дополнительные подзаголовки ## внутри текста.',
    config.richUseBoldItalic !== false
      ? 'Используй **жирный текст**, *курсив* и `моноширинный код` уместно и точечно для смысловых акцентов, терминов и цифр — не выделяй курсивом целые диалоги, шутки и длинные фрагменты подряд.'
      : 'Используй нейтральное оформление без обильного **жирного** выделения.',
    config.richUseBlockquote !== false
      ? 'Используй > или <blockquote expandable>...</blockquote> только для уместной прямой цитаты, тезиса или важной справки — никогда не оборачивай в > обычные реплики диалогов («— ...»), строки анекдота или простое повествование.'
      : 'Не добавляй блоки цитат >.',
    config.richUseChecklist !== false
      ? 'Оформи практические шаги в виде интерактивного чек-листа (- [x] / - [ ]) с пустыми строками вокруг.'
      : 'Используй обычные списки через дефис вместо чек-листов [x].',
    config.richUseTable ||
    activePreset.id === 'analytical_review' ||
    activePreset.id === 'forecast_essay_rich'
      ? 'Включи компактную markdown-таблицу сравнения показателей | Колонка 1 | Колонка 2 | с разделителем | :--- | :--- | и пустыми строками вокруг.'
      : 'Таблицу в этот пост добавлять не нужно.',
    config.richUseDividers !== false
      ? 'Ставь горизонтальные разделители --- на отдельной строке между крупными разделами.'
      : 'Не используй разделители ---.',
    config.richFormatLinksClean !== false
      ? 'Все ссылки и URL (включая ссылку на источник) оформляй аккуратными гиперссылками [понятный текст](https://...) — никогда не оставляй голые URL подряд или сломанные скобки вида [текст]https://...'
      : 'Сохраняй исходные ссылки без искажения адресов.',
    config.richIncludeButtons !== false
      ? 'Если в посте есть реальная ссылка на источник, ключевой сервис или призыв к действию (и нет запрета на кнопки в эталонном примере), вставь в подходящем месте блок встроенных кнопок Telegram Bot API (<tg-button-row align="center">\\n  <tg-button type="url" style="primary" url="https://...">Открыть источник</tg-button>\\n</tg-button-row>; поддерживаются style="primary"|"success"|"danger", type="url" и type="copy_text" text="...", только реальные URL).'
      : 'Не добавляй теги <tg-button-row> и <tg-button> внутрь текста.'
  ].join('\n- ');

  const exampleSection = rawFormatExample
    ? `ОБЯЗАТЕЛЬНЫЙ ЭТАЛОННЫЙ ПРИМЕР ФОРМАТА И РАЗМЕТКИ ПОСТА (Rich):
ЭТО ГЛАВНЫЙ ШАБЛОН ОФОРМЛЕНИЯ — его структура и фиксированные блоки важнее общих правил!
1. Точно воспроизведи расположение заголовков, разделителей, блоков кода (\`\`\`Prompt ...\`\`\`, \`\`\`RR ...\`\`\`, \`\`\`SAV ...\`\`\`), ссылок, юзернеймов и хэштегов как в примере.
2. Каждый блок кода (\`\`\`Prompt, \`\`\`RR, \`\`\`SAV) ОБЯЗАТЕЛЬНО открывай и закрывай строго тремя обратными кавычками \`\`\` — КАТЕГОРИЧЕСКИ ЗАПРЕЩЕНО писать <pre>, <code> или </code></pre> вместо закрывающих \`\`\`!
3. Постоянные блоки шаблона (верхний заголовок рубрики, разделитель, блоки подвала, призывы и хэштеги, если они есть в примере) перенеси в итоговый пост ДОСЛОВНО, без экранирования обратным слешем.
4. Подставь сгенерированное содержание по текущей теме внутрь основного контентного блока.
"""
${rawFormatExample.slice(0, 3500)}
"""`
    : '';

  const { maskedText: maskedSourceText, mediaBlocks } = extractRichMediaPlaceholders(sourceText);
  const mediaHintLine =
    mediaBlocks.length > 0
      ? `В тексте присутствуют маркеры иллюстраций (${mediaBlocks.map((_, idx) => `[[MEDIA_${idx + 1}]]`).join(', ')}). ОБЯЗАТЕЛЬНО сохрани каждый маркер [[MEDIA_N]] на отдельной строке с пустыми строками вокруг в соответствующей главе и НЕ заменяй их на ссылки.`
      : '';
  const richInfoVars = await getPromptInfopovodVars(cleanUserId, 'text');
  const richFallbackExtras = [
    richInfoVars.infopovod_block && !promptRecord.user_prompt_template.includes('infopovod_block')
      ? richInfoVars.infopovod_block
      : '',
    richInfoVars.native_ad_rule && !promptRecord.user_prompt_template.includes('native_ad_rule')
      ? richInfoVars.native_ad_rule
      : ''
  ]
    .filter(Boolean)
    .join('\n\n');
  const effectiveExtraWishes = [extraWishes, mediaHintLine, richFallbackExtras].filter(Boolean).join('\n');
  const compactStylePrompt =
    mediaBlocks.length > 0 && resolvedStyle.prompt.length > 1500
      ? resolvedStyle.prompt.slice(0, 1500).trim()
      : resolvedStyle.prompt;

  const renderedUserPrompt = renderPromptTemplate(promptRecord.user_prompt_template, {
    topic,
    style_title: resolvedStyle.title,
    style_prompt: compactStylePrompt,
    extra_wishes: effectiveExtraWishes,
    preset_title: isNonePreset ? '' : activePreset.title,
    preset_rules: presetRulesText,
    target_min_chars: targetMinChars,
    target_max_chars: targetMaxChars,
    has_media_caption: false,
    heading_rule: headingRule,
    format_flags_rules: formatFlagsRules,
    example_section: exampleSection,
    source_text: maskedSourceText,
    infopovod_block: richInfoVars.infopovod_block,
    native_ad_rule: richInfoVars.native_ad_rule
  });
  const stylistPrompt = combineSystemAndUserPrompt(promptRecord.system_prompt, renderedUserPrompt);

  const aiReply = await callProTalkBeautyStylist(stylistPrompt, cleanUserId, signal);
  onSubProgress?.(0.86, 'Финальная проверка абзацев, шрифтов, лимитов Rich и заголовка...');

  const richLinkPool = [sourceText, String(runningContext.sourceUrl || ''), rawFormatExample]
    .filter(Boolean)
    .join('\n');

  const normalizeRichReply = (rawStr: string) => {
    const rep = repairAiCodeFences(rawStr)
      .replace(/(^|\n)(?:Источник|Ссылка|Подробнее):\s*(https?:\/\/[^\s<>()"'\]]+)/gi, '$1[Источник]($2)');
    const linked = repairHyperlinksAndLinks(rep, richLinkPool, 'rich');
    const preNorm = normalizeRichGeneratedMarkdown(linked);
    const cleanR = sanitizeSlopCliches(enforceParagraphsAndRichBlocks(stripAllCapsWords(preNorm), 'rich'));
    return ensureTopicHeadingAtTop({
      bodyText: cleanR,
      topic,
      format: 'rich',
      includeTopicHeading: includeHeading,
      headingDecor: config.headingDecor || 'sparkle',
      headingTemplate: config.topicHeadingTemplate || '{{topic}}',
      macroVars,
      preserveExistingHeading: Boolean(rawFormatExample) || mediaBlocks.length > 0
    });
  };

  let finalFormatted = normalizeRichReply(aiReply);
  finalFormatted = await condenseTextSemanticallyIfOverLimit({
    text: finalFormatted,
    format: 'rich',
    targetMaxChars,
    hardLimit: hardCeiling,
    sourceLinksText: richLinkPool,
    extraNotes: effectiveExtraWishes,
    invokeAi: (promptText) => callProTalkBeautyStylist(promptText, cleanUserId, signal),
    normalizeOutput: normalizeRichReply,
    signal
  });

  // Clamp ONLY at Rich platform hard ceiling (32 000 chars), never at soft target
  finalFormatted = truncateToLastSentenceFit(finalFormatted, hardCeiling, 'rich');
  if (mediaBlocks.length > 0) {
    finalFormatted = restoreRichMediaPlaceholders(finalFormatted, mediaBlocks);
  }

  const finalBeautyGreetingErr = detectAiBotGreetingOrFiller(finalFormatted, {
    sourceLength: String(runningContext.parsedText || sourceText || '').length
  });
  if (finalBeautyGreetingErr) {
    throw new ProTalkBotError(
      `${finalBeautyGreetingErr} — оформление отменено, Иирки не списаны.`,
      finalFormatted
    );
  }

  runningContext.text = finalFormatted;
  runningContext.title = topic;
  runningContext.topic = runningContext.topic || topic;
  runningContext.messageFormat = format;
  runningContext.includeTitleInPost = false;
  runningContext.styleMeta = {
    ...(runningContext.styleMeta || {}),
    styleId: resolvedStyle?.id !== 'none' ? resolvedStyle.id : runningContext.styleMeta?.styleId,
    styleTitle: resolvedStyle?.title !== 'Не выбрано' ? resolvedStyle.title : runningContext.styleMeta?.styleTitle,
    structureId: activePreset?.id !== 'none' ? activePreset.id : runningContext.styleMeta?.structureId,
    messageFormat: format
  };
  void recordTemplateExampleFromGeneration({
    templateIds: [resolvedStyle?.id, activePreset?.id],
    text: finalFormatted
  });

  const beautyCost = getPricingConfigFromDb().textAi.beautyPostAi;
  return {
    output: {
      title: topic,
      topic,
      text: finalFormatted,
      messageFormat: format,
      includeTitleInPost: false,
      appliedStyle: resolvedStyle.title,
      formattingEngine: 'ai_stylist',
      formattingPreset: activePreset.id,
      usedFormatExample: Boolean(rawFormatExample),
      maxLimitApplied: hardCeiling
    },
    message: `Пост красиво оформлен (Rich, макет «${activePreset.title}», стиль «${resolvedStyle.title}», ${finalFormatted.length} / ${hardCeiling} симв.)`,
    actualCost: beautyCost
  };
}
