import { removeMarkdownEscaping } from '../../protalk';
import {
  applyScenarioTemplateVariables,
  normalizeRichGeneratedMarkdown,
  ScenarioMacroVars
} from '../scenarioAiHelpers';
import { resolvePostStyleForScenario } from './postStylesDb';
import {
  enforceParagraphsAndRichBlocks,
  sanitizeV2NoMarkdownHeadings
} from '../../formatting/textParagraphFormatter';
import { resolveBeautyLayoutPreset } from '../../../shared/beautyPostPresets';

export function stripAllCapsWords(text: string): string {
  return String(text || '');
}

export function visibleV2Length(txt: string): number {
  return String(txt || '')
    .replace(/```[A-Za-z0-9_-]*\r?\n?/g, '')
    .replace(/<[^>]+>/g, '')
    .trim().length;
}

function getHeadingPrefix(decor?: string): string {
  switch (decor) {
    case 'pin':
      return '📌 ';
    case 'editorial':
      return '🔹 ';
    case 'clean':
      return '';
    case 'sparkle':
    default:
      return '✨ ';
  }
}

function normalizeComparableHeadingText(input: string): string {
  return String(input || '')
    .replace(/<[^>]+>/g, '')
    .replace(/[*_`~#>\[\]()]/g, '')
    .replace(/[\p{Emoji_Presentation}\p{Extended_Pictographic}\uFE0F]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function buildFormattedTopicHeadingLine(params: {
  topic: string;
  format: 'v2' | 'rich';
  headingDecor?: string;
  headingTemplate?: string;
  macroVars?: ScenarioMacroVars;
}): string {
  const cleanTopic = stripAllCapsWords(
    String(params.topic || '')
      .replace(/^#+\s*/, '')
      .replace(/<\/?(?:b|strong)>/gi, '')
      .trim()
  );
  if (!cleanTopic) return '';

  const tpl = String(params.headingTemplate || '{{topic}}').trim() || '{{topic}}';
  const expanded = applyScenarioTemplateVariables(tpl, {
    ...(params.macroVars || {}),
    topic: cleanTopic,
    title: params.macroVars?.title || cleanTopic
  });
  const filled = stripAllCapsWords(
    (expanded || cleanTopic)
      .replace(/^#+\s*/, '')
      .replace(/<\/?(?:b|strong)>/gi, '')
      .trim()
  ).trim();
  if (!filled) return '';

  const prefix = getHeadingPrefix(params.headingDecor);
  const startsWithEmoji = /^[\p{Emoji_Presentation}\p{Extended_Pictographic}]/u.test(filled);
  const appliedPrefix = startsWithEmoji && prefix ? '' : prefix;

  if (params.format === 'rich') {
    return `# ${appliedPrefix}${filled}`;
  }
  return `<b>${appliedPrefix}${filled}</b>`;
}

export function ensureTopicHeadingAtTop(params: {
  bodyText: string;
  topic: string;
  format: 'v2' | 'rich';
  includeTopicHeading: boolean;
  headingDecor?: string;
  headingTemplate?: string;
  macroVars?: ScenarioMacroVars;
  preserveExistingHeading?: boolean;
}): string {
  const body = String(params.bodyText || '').trim();
  const normTopic = normalizeComparableHeadingText(params.topic);
  const lines = body.split('\n');
  const firstNonEmptyIdx = lines.findIndex((l) => l.trim().length > 0);
  const lineMatchesNormTopic = (rawLine: string) => {
    if (!normTopic) return false;
    const plain = normalizeComparableHeadingText(rawLine);
    return (
      Boolean(plain) &&
      plain.length >= 4 &&
      (plain === normTopic ||
        plain.includes(normTopic) ||
        (normTopic.includes(plain) && plain.length >= Math.min(8, normTopic.length)))
    );
  };

  let matchedTopicLineIdx = -1;
  let hasTopH1Heading = false;
  let seenNonEmpty = 0;
  for (let i = 0; i < lines.length && seenNonEmpty < 5; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed) continue;
    if (/^```/.test(trimmed) || /^<(?:tg-collage|tg-slideshow)/i.test(trimmed)) break;
    seenNonEmpty += 1;
    if (params.format === 'rich' && /^#\s+\S/.test(trimmed)) {
      hasTopH1Heading = true;
    }
    if (matchedTopicLineIdx === -1 && lineMatchesNormTopic(trimmed)) {
      matchedTopicLineIdx = i;
    }
  }

  const firstLineMatchesTopic = firstNonEmptyIdx >= 0 && matchedTopicLineIdx === firstNonEmptyIdx;

  if (!params.includeTopicHeading || !params.topic.trim()) {
    if (!params.preserveExistingHeading && firstLineMatchesTopic && firstNonEmptyIdx >= 0) {
      const remaining = lines.slice(firstNonEmptyIdx + 1).join('\n').replace(/^\n+/, '').trim();
      return remaining || body;
    }
    return body;
  }

  if (matchedTopicLineIdx > firstNonEmptyIdx || (params.preserveExistingHeading && hasTopH1Heading)) {
    return body;
  }

  const headingLine = buildFormattedTopicHeadingLine({
    topic: params.topic,
    format: params.format,
    headingDecor: params.headingDecor,
    headingTemplate: params.headingTemplate,
    macroVars: params.macroVars
  });
  if (!headingLine) return body;

  const editorialRule =
    params.headingDecor === 'editorial' && params.format === 'v2'
      ? '\n⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯'
      : '';
  const headingBlock = `${headingLine}${editorialRule}`;

  if (firstNonEmptyIdx >= 0 && firstLineMatchesTopic) {
    let restStart = firstNonEmptyIdx + 1;
    while (restStart < lines.length) {
      const candidate = lines[restStart].trim();
      if (!candidate || /^[⎯─\-]{5,}$/.test(candidate)) {
        restStart += 1;
        continue;
      }
      const candPlain = normalizeComparableHeadingText(candidate);
      if (candPlain && normTopic && (candPlain === normTopic || candPlain.includes(normTopic))) {
        restStart += 1;
        continue;
      }
      break;
    }
    const headingSep = params.format === 'rich' ? '\n\n' : '\n';
    const afterHeading = lines.slice(restStart).join('\n').replace(/^\n+/, '').trim();
    return afterHeading ? `${headingBlock}${headingSep}${afterHeading}` : headingBlock;
  }

  const headingSep = params.format === 'rich' ? '\n\n' : '\n';
  return body ? `${headingBlock}${headingSep}${body}` : headingBlock;
}

function wrapMetricsWithCodeHtml(text: string): string {
  if (!text || text.includes('<code>')) return text;
  return text.replace(
    /(?<![A-Za-zА-Яа-яЁё0-9_/])(\d+(?:[.,]\d+)?\s*(?:%|сек\.?|мин\.?|ч\.?|час(?:а|ов)?|дн\.?|симв\.?|шт\.?|₽|\$|€))/gi,
    '<code>$1</code>'
  );
}

function isDialogueOrNarrativeLineBlock(text: string): boolean {
  const clean = String(text || '').replace(/<[^>]+>/g, '').trim();
  if (!clean) return false;
  const lines = clean
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (
    lines.some((l) =>
      /^(?:[—–-]\s+|«|["„]|(?:Он|Она|Они|Автор|Муж|Жена|Врач|Доктор|Босс|Начальник|Шеф|Менеджер|Друг|Коллега|Парень|Девушка|Мама|Папа|Сын|Дочь|Рекрутер|Робот|Кандидат|Клиент)\s*[:—–])/i.test(
        l
      )
    )
  ) {
    return true;
  }
  return false;
}

export function buildSmartRulesFormattedText(params: {
  rawText: string;
  topic: string;
  format: 'v2' | 'rich';
  config: Record<string, any>;
  macroVars?: ScenarioMacroVars;
}): string {
  const { rawText, topic, format, config, macroVars } = params;
  const cleaned = stripAllCapsWords(enforceParagraphsAndRichBlocks(rawText || '', format)).trim();
  const paragraphs = cleaned
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  let bodyOut = cleaned;

  if (format === 'v2') {
    const presetId = String(config.v2LayoutPreset || 'magazine_v2');
    const useBold = config.v2UseBoldAccents !== false;
    const useItalicLead = config.v2UseItalicLead !== false;
    const useMonospace = config.v2UseMonospace !== false;
    const useQuote = config.v2UseBlockquote !== false;
    const useBullets = config.v2UseEmojiBullets !== false;
    const formatExampleV2 = String(config.formatExampleV2 || config.formatExample || '');
    const useSpoiler = Boolean(
      config.v2UseSpoiler ||
        presetId === 'concise_digest_v2' ||
        /<tg-spoiler>|\|\|/.test(formatExampleV2)
    );
    const bulletMarker =
      presetId === 'expert_cards_v2' ? '📌 ' : presetId === 'concise_digest_v2' ? '⚡ ' : '🔹 ';

    const formattedBlocks = paragraphs.map((para, idx) => {
      let current = para
        .replace(/^\*\*([^*]+)\*\*$/, useBold ? '<b>$1</b>' : '$1')
        .replace(/\*\*([^*]+)\*\*/g, useBold ? '<b>$1</b>' : '$1');

      if (!useBold) {
        current = current.replace(/<\/?b>/gi, '');
      }

      if (useMonospace) {
        current = wrapMetricsWithCodeHtml(current);
      }

      if (
        idx === 0 &&
        useItalicLead &&
        !isDialogueOrNarrativeLineBlock(current) &&
        !current.includes('<i>') &&
        !current.startsWith('<b>') &&
        !current.startsWith('<blockquote') &&
        !/^[•🔹📌⚡\d]/.test(current) &&
        current.length >= 30 &&
        current.length < 220
      ) {
        return `<i>${current}</i>`;
      }
      if (/^[-•*]\s+/m.test(current)) {
        return current
          .split('\n')
          .map((line) => line.replace(/^[-•*]\s+/, useBullets ? bulletMarker : '• '))
          .join('\n');
      }
      if (
        presetId === 'expert_cards_v2' &&
        useBold &&
        idx > 0 &&
        idx < paragraphs.length - 1 &&
        !current.startsWith('<b>') &&
        !current.startsWith('<blockquote') &&
        current.length > 140
      ) {
        const sentenceSplit = current.match(/^([^.!?]{8,65}[.!?])\s+([\s\S]+)$/);
        if (sentenceSplit) {
          return `<b>${sentenceSplit[1]}</b> ${sentenceSplit[2]}`;
        }
      }
      if (
        idx === paragraphs.length - 1 &&
        paragraphs.length >= 3 &&
        useQuote &&
        !isDialogueOrNarrativeLineBlock(current) &&
        !current.includes('<blockquote') &&
        !/^[-•*\d]/.test(current) &&
        current.length >= 35 &&
        current.length <= 360
      ) {
        return `<blockquote>${useSpoiler ? '' : '💡 '}${current}</blockquote>`;
      }
      return current;
    });

    if (useSpoiler && formattedBlocks.length >= 2) {
      const lastIdx = formattedBlocks.length - 1;
      if (!formattedBlocks[lastIdx].includes('<tg-spoiler>')) {
        formattedBlocks[lastIdx] = `${formattedBlocks[lastIdx]}\n<tg-spoiler>Сохраните пост в закладки, чтобы применить на практике.</tg-spoiler>`;
      }
    }

    bodyOut = sanitizeV2NoMarkdownHeadings(formattedBlocks.join('\n'));
  } else {
    const richPresetId = String(config.richLayoutPreset || 'editorial_longread');
    const useSubheadings = config.richUseSubheadings !== false;
    const useBoldItalic = config.richUseBoldItalic !== false;
    const useQuote = config.richUseBlockquote !== false;
    const useChecklist = config.richUseChecklist !== false || richPresetId === 'step_by_step_guide';
    const useDividers = config.richUseDividers !== false;

    const formattedBlocks = paragraphs.map((para, idx) => {
      let current = para;
      if (!useBoldItalic) {
        current = current.replace(/\*\*([^*]+)\*\*/g, '$1');
      }
      if (richPresetId === 'step_by_step_guide' && useSubheadings && idx > 0 && !current.startsWith('#') && current.length > 160) {
        current = `### Шаг ${idx}\n\n${current}`;
      }
      if (useChecklist && /^[-*]\s+(?!\[[ x]\])/m.test(current)) {
        return current
          .split('\n')
          .map((line) => line.replace(/^[-*]\s+/, '- [x] '))
          .join('\n');
      }
      if (
        idx === paragraphs.length - 1 &&
        paragraphs.length >= 3 &&
        useQuote &&
        !isDialogueOrNarrativeLineBlock(current) &&
        !current.startsWith('>') &&
        !current.startsWith('#') &&
        !/^[-*\d]/.test(current) &&
        current.length >= 35 &&
        current.length <= 360
      ) {
        return `> ${current.replace(/\n/g, '\n> ')}`;
      }
      if (
        useSubheadings &&
        richPresetId !== 'step_by_step_guide' &&
        idx > 0 &&
        idx < paragraphs.length - 1 &&
        !current.startsWith('#') &&
        current.length > 220
      ) {
        const firstSentenceMatch = current.match(/^([^.!?]{10,65}[.!?])\s+([\s\S]+)$/);
        if (firstSentenceMatch) {
          const cleanSub = firstSentenceMatch[1].replace(/[.!?]+$/, '').trim();
          return `## ${cleanSub}\n\n${firstSentenceMatch[2].trim()}`;
        }
      }
      return current;
    });

    bodyOut = formattedBlocks.join(useDividers ? '\n\n---\n\n' : '\n\n');
    bodyOut = normalizeRichGeneratedMarkdown(bodyOut);
  }

  return ensureTopicHeadingAtTop({
    bodyText: bodyOut,
    topic,
    format,
    includeTopicHeading: config.includeTopicHeading !== false,
    headingDecor: config.headingDecor || 'sparkle',
    headingTemplate: config.topicHeadingTemplate || '{{topic}}',
    macroVars
  });
}

export function extractRichMediaPlaceholders(rawText: string): {
  maskedText: string;
  mediaBlocks: string[];
} {
  const mediaBlocks: string[] = [];
  const tokenRe =
    /```tg-(?:video|gallery|buttons|collapse)\r?\n[\s\S]*?\r?\n```|<(tg-slideshow|tg-collage|tg-button-row)\b[^>]*>[\s\S]*?<\/\1>|<figure>\s*<tg-document\b[^>]*>[\s\S]*?<\/figure>|<tg-document\b[^>]*?(?:\/>|>[\s\S]*?<\/tg-document>)|<video\b[^>]*?(?:\/>|>[\s\S]*?<\/video>)|<audio\b[^>]*?(?:\/>|>[\s\S]*?<\/audio>)|!\[[^\]]*\]\(https?:\/\/[^\s)]+\)/gi;
  const maskedText = String(rawText || '').replace(tokenRe, (match) => {
    const idx = mediaBlocks.push(match.trim());
    return `[[MEDIA_${idx}]]`;
  });
  return { maskedText, mediaBlocks };
}

export function restoreRichMediaPlaceholders(formattedText: string, mediaBlocks: string[]): string {
  if (!mediaBlocks.length) return formattedText;
  let result = String(formattedText || '');
  const missingBlocks: string[] = [];

  mediaBlocks.forEach((block, i) => {
    const marker = `[[MEDIA_${i + 1}]]`;
    if (result.includes(marker)) {
      const escaped = marker.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      result = result.replace(new RegExp(`\\n*${escaped}\\n*`, 'g'), `\n\n${block}\n\n`);
    } else if (!result.includes(block)) {
      missingBlocks.push(block);
    }
  });

  if (missingBlocks.length > 0) {
    const sections = result.split(/\n{2,}(?=##\s+)/);
    if (sections.length > 1) {
      let missIdx = 0;
      const rebuilt = sections.map((sec) => {
        if (missIdx >= missingBlocks.length) return sec;
        if (/^##\s+/.test(sec) && !/!\[[^\]]*\]\(https?:\/\//.test(sec)) {
          const lines = sec.split('\n');
          const heading = lines[0];
          const body = lines.slice(1).join('\n').trim();
          const block = missingBlocks[missIdx++];
          return body ? `${heading}\n\n${block}\n\n${body}` : `${heading}\n\n${block}`;
        }
        return sec;
      });
      result = rebuilt.join('\n\n');
      while (missIdx < missingBlocks.length) {
        result = `${result}\n\n${missingBlocks[missIdx++]}`;
      }
    } else {
      result = `${missingBlocks.join('\n\n')}\n\n${result}`;
    }
  }

  return result.replace(/\n{3,}/g, '\n\n').trim();
}

export async function buildV2TextStylingContext(params: {
  config: Record<string, any>;
  macroVars: ScenarioMacroVars;
  topic: string;
  cleanUserId: string;
}): Promise<{
  resolvedStyleTitle: string;
  resolvedStylePrompt: string;
  presetTitle: string;
  presetRules: string;
  includeTopicHeading: boolean;
  headingDecor: string;
  topicHeadingTemplate: string;
  headingRule: string;
  formatFlagsRules: string;
  rawFormatExample: string;
  exampleSection: string;
  extraWishes: string;
}> {
  const { config, macroVars, topic, cleanUserId } = params;

  const styleOverrideRaw = applyScenarioTemplateVariables(
    String(config.stylePromptOverride || config.styleDesc || config.stylePrompt || '').trim(),
    macroVars
  ).trim();
  const resolvedStyle = await resolvePostStyleForScenario({
    styleId: config.postStyleId,
    styleTitle: config.postStyle,
    stylePromptOverride: styleOverrideRaw || undefined,
    userId: cleanUserId,
    messageFormat: 'v2'
  });
  const resolvedStylePrompt = applyScenarioTemplateVariables(
    resolvedStyle.prompt || '',
    macroVars
  ).trim();

  const activePreset = resolveBeautyLayoutPreset('v2', config.v2LayoutPreset);
  const isNonePreset = activePreset.id === 'none';
  const presetRules = isNonePreset ? '' : activePreset.rules.map((r) => `  * ${r}`).join('\n');

  const includeTopicHeading =
    config.includeTopicHeading !== undefined
      ? Boolean(config.includeTopicHeading)
      : config.richIncludeHeadings !== false;
  const headingDecor = String(config.headingDecor || 'sparkle');
  const topicHeadingTemplate = String(config.topicHeadingTemplate || '{{topic}}');
  const headingLinePreview = buildFormattedTopicHeadingLine({
    topic,
    format: 'v2',
    headingDecor,
    headingTemplate: topicHeadingTemplate,
    macroVars
  });

  const extraWishes = applyScenarioTemplateVariables(
    String(config.customFormatNotes || ''),
    macroVars
  ).trim();

  const rawFormatExampleTpl = removeMarkdownEscaping(
    String(config.formatExampleV2 || config.formatExample || '').trim()
  ).trim();
  const rawFormatExample = rawFormatExampleTpl
    ? applyScenarioTemplateVariables(rawFormatExampleTpl, macroVars).trim()
    : '';

  const headingRule = rawFormatExample
    ? includeTopicHeading
      ? `Соблюдай расположение заголовка и отступы из эталонного примера, подставляя сгенерированную тему «${topic}» в верхнюю часть без повторов.`
      : 'Строго НЕ добавляй лишний дублирующий заголовок вверху сверх того, что уже задано в первой строке эталонного примера.'
    : includeTopicHeading
    ? `Первой строкой поставь заголовок со сгенерированной темой ровно так: ${headingLinePreview} (и далее одинарный перенос строки \\n без лишних пустых строк). Не повторяй этот заголовок во второй строке!`
    : 'Не добавляй технический заголовок темы в начале — сразу начинай с сильного первого абзаца.';

  const v2Flags: string[] = [
    config.v2UseBoldAccents !== false
      ? 'Выделяй ключевые смыслы и микро-подзаголовки тегом <b>жирный текст</b>.'
      : 'Не используй жирный шрифт <b> в основном тексте (кроме заголовка, если он включен).',
    config.v2UseItalicLead !== false
      ? 'Используй курсив <i>...</i> точечно и уместно (для короткой авторской ремарки или вводного акцента); никогда не оборачивай в курсив реплики диалогов, анекдоты целиком или длинные абзацы.'
      : 'Не используй курсивный лид <i> в первом абзаце.',
    config.v2UseMonospace !== false
      ? 'Оборачивай цифры, метрики, сервисы, промокоды и термины в <code>текст</code> (а многострочные промпты/коды — в ```Prompt...``` / ```...```).'
      : 'Не добавляй моноширинный тег <code> без необходимости.',
    config.v2UseBlockquote !== false
      ? 'Используй <blockquote>...</blockquote> только для реальной прямой цитаты, тезиса или ключевого вывода — никогда не помещай в цитату реплики диалогов («— ...»), строки анекдота или обычное повествование.'
      : 'Не добавляй блок цитаты <blockquote>.',
    config.v2UseSpoiler
      ? 'Добавь интригующую деталь или бонусный совет внутрь <tg-spoiler>скрытый текст</tg-spoiler>.'
      : 'Не добавляй спойлер <tg-spoiler>.',
    config.richIncludeLists === false
      ? 'Не используй списки — подавай текст чистыми абзацами.'
      : config.v2UseEmojiBullets !== false
      ? 'Списки (включая нумерованные 1., 1), 1️⃣ и пункты с 🔹 / •) оформляй аккуратно на отдельных строках.'
      : 'Перечисления и нумерованные списки оформляй строгими маркерами (• или 1. / 1)) без лишних декоративных эмодзи.'
  ];

  const exampleSection = rawFormatExample
    ? `ОБЯЗАТЕЛЬНЫЙ ЭТАЛОННЫЙ ПРИМЕР ФОРМАТА И РАЗМЕТКИ ПОСТА (Telegram v2):
ЭТО ГЛАВНЫЙ ШАБЛОН ОФОРМЛЕНИЯ — его структура, абзацы, переносы строк, последовательность блоков, нумерация, разделители и постоянный подвал важнее общих правил!
1. Точно воспроизведи расположение заголовков, **ритм абзацев и переносы строк (одинарные \\n или пустые строки — строго бери из примера)**, нумерацию этапов/пунктов, разделителей, блоков кода (\`\`\`Prompt ...\`\`\`, \`\`\`RR ...\`\`\`, \`\`\`SAV ...\`\`\`), ссылок, юзернеймов и хэштегов как в примере.
2. Каждый блок кода (\`\`\`Prompt, \`\`\`RR, \`\`\`SAV) ОБЯЗАТЕЛЬНО открывай и закрывай строго тремя обратными кавычками \`\`\` на отдельных строках — КАТЕГОРИЧЕСКИ ЗАПРЕЩЕНО писать <pre>, <code> или </code></pre> вместо закрывающих \`\`\`!
3. Постоянные блоки шаблона (верхний заголовок рубрики, разделитель вроде 🔻🔻🔻, блоки подвала, призывы, ссылки и хэштеги, если они есть в примере) перенеси в итоговый пост ДОСЛОВНО, без экранирования обратным слешем.
4. Сохраняй заданный масштаб и полноту примера (если в примере несколько этапов или длинный подробный промпт — раскрой их так же подробно и полно).
"""
${rawFormatExample.slice(0, 4000)}
"""`
    : '';

  return {
    resolvedStyleTitle: resolvedStyle.title,
    resolvedStylePrompt,
    presetTitle: isNonePreset ? '' : activePreset.title,
    presetRules,
    includeTopicHeading,
    headingDecor,
    topicHeadingTemplate,
    headingRule,
    formatFlagsRules: v2Flags.join('\n- '),
    rawFormatExample,
    exampleSection,
    extraWishes
  };
}
