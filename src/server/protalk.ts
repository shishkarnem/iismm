import { DB } from './db';
import {
  enforceParagraphsAndRichBlocks,
  ensureTitleHeadingInPostText,
  repairAiCodeFences
} from './formatting/textParagraphFormatter';
import {
  combineSystemAndUserPrompt,
  getRequiredScenarioPrompt,
  renderPromptTemplate
} from './scenarios/prompts/scenarioPromptsRepo';
import { clampV2MediaCaptionText } from './scenarios/scenarioGraphHelpers';
import { getVisibleCharCount, truncateToLastSentenceFit } from '../shared/humanPrompts/sentenceClamp';
import { sanitizeSlopCliches } from '../shared/humanPrompts/antiSlopRules';
import {
  composeAbortSignal,
  executeProTalkBotCall,
  extractProTalkFunctionError,
  isAiErrorResponse,
  isProTalkBotError,
  isScenarioAbortedError,
  ProTalkBotError,
  sleepWithSignal,
  throwIfAborted
} from './protalk/protalkBotTransport';

export interface ProTalkResponse {
  title: string;
  content: string;
  imagePrompt?: string;
}

/**
 * Generate a new topic by analyzing historical posts strictly via DB prompt `ai_generate_topic`
 */
export async function generateTopicFromHistory(
  topicCategory: string,
  recentPublications: string[],
  options?: {
    excludeHistory?: boolean;
    historyDaysLimit?: number;
    upstreamContext?: string;
    userId?: string;
    signal?: AbortSignal;
  }
): Promise<string> {
  throwIfAborted(options?.signal);
  const settings = DB.getSettings();
  const protalkBotId = settings?.protalkBotId?.trim() || process.env.PROTALK_BOT_ID || '66275';
  const protalkBotToken = settings?.protalkBotToken?.trim() || process.env.PROTALK_BOT_TOKEN || 'GaycdyJeSzd3Jja0E2S9jVTQiekUVkrE';

  const excludeHistory = options?.excludeHistory !== false;
  const historyDaysLimit = Math.max(1, Number(options?.historyDaysLimit || 30));
  const cleanPubs = excludeHistory && Array.isArray(recentPublications)
    ? recentPublications
        .slice(0, 10)
        .map((t) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, 48))
        .filter(Boolean)
    : [];
  const hasHistory = cleanPubs.length > 0;

  const promptRecord = await getRequiredScenarioPrompt(
    'ai_generate_topic',
    hasHistory ? 'with_history' : 'without_history'
  );

  const historyTitles = cleanPubs.map((t, idx) => `${idx + 1}. ${t}`).join('\n');
  const renderedUserPrompt = renderPromptTemplate(promptRecord.user_prompt_template, {
    topic_category: topicCategory,
    history_days_limit: historyDaysLimit,
    history_count: cleanPubs.length,
    history_titles: historyTitles,
    upstream_context: String(options?.upstreamContext || '').replace(/\s+/g, ' ').trim().slice(0, 160)
  });
  const promptForTopic = combineSystemAndUserPrompt(promptRecord.system_prompt, renderedUserPrompt);

  if (!protalkBotId || !protalkBotToken) {
    throw new ProTalkBotError('ProTalk API не настроен для генерации темы.');
  }

  console.log(`[ProTalk Topic] Executing isolated ProTalk API call with Bot ID: ${protalkBotId}...`);
  const rawRes = await callProTalkBotApi(promptForTopic, protalkBotId, protalkBotToken, options?.userId, {
    signal: options?.signal
  });
  const clean = sanitizeSlopCliches(
    rawRes.replace(/^\s*\d+[.)]\s+/, '').replace(/^[#"«»'\-\s]+|[#"«»'\s]+$/g, '')
  ).slice(0, 140);
  if (!clean || clean.length <= 5) {
    throw new ProTalkBotError('Нейросеть вернула пустую или некорректную тему. Иирки не списаны.', rawRes);
  }
  return clean;
}

/**
 * Direct call to ProTalk Bot API using send_message_async & get_last_reply polling protocol
 * with isolated one-shot sessions by default (prevents multi-thousand token history accumulation),
 * automatic error detection ("[##ERROR## completion]", etc.), /restart + max 1 retry, and AbortSignal cancellation.
 */
export async function callProTalkBotApi(
  promptText: string,
  botId?: string,
  botToken?: string,
  userChatId?: string,
  options?: {
    signal?: AbortSignal;
    disableRestartRetry?: boolean;
    preserveChatSession?: boolean;
  }
): Promise<string> {
  const settings = DB.getSettings();
  const rawId = botId || settings?.protalkBotId?.trim() || process.env.PROTALK_BOT_ID || '66275';
  const token = botToken || settings?.protalkBotToken?.trim() || process.env.PROTALK_BOT_TOKEN || 'GaycdyJeSzd3Jja0E2S9jVTQiekUVkrE';

  if (!rawId || !token) {
    throw new Error('ProTalk API не настроен. Укажите ID бота (bot_id) и Токен API (bot_token) в Настройках системы.');
  }

  return executeProTalkBotCall({
    promptText,
    botId: rawId,
    botToken: token,
    userChatId,
    signal: options?.signal,
    disableRestartRetry: options?.disableRestartRetry,
    preserveChatSession: options?.preserveChatSession
  });
}

export function removeMarkdownEscaping(text: string): string {
  if (!text) return '';
  // Removes escaping backslashes before markdown symbols: \_, \*, \[, \], \(, \), \~, \`, \>, \#, \+, \-, \=, \|, \{, \}, \., \!
  return text.replace(/\\([_*\\[\]()~`>#+\-=|{}.!\\])/g, '$1');
}

/**
 * Generate Prokhor Prompt / Post using ProTalk API & System Prompts from DB
 */

export async function generateProkhorPrompt(
  dayOfWeek: string,
  category: string,
  requestTemplate: string,
  customInstructions?: string,
  recentPublications?: string[],
  extraParams?: {
    title?: string;
    currentText?: string;
    minChars?: number;
    maxChars?: number;
    messageFormat?: string;
    escapeMode?: boolean;
    postStyle?: string;
    styleDesc?: string;
    userId?: string;
    handoffPayload?: string;
    needImagePrompt?: boolean;
    imagePromptMaxChars?: number;
    deferBudgetGuard?: boolean;
    signal?: AbortSignal;
    beautyVars?: {
      presetTitle?: string;
      presetRules?: string;
      headingRule?: string;
      formatFlagsRules?: string;
      exampleSection?: string;
      extraWishes?: string;
    };
    structureFlags?: {
      includeHeading?: boolean;
      includeLists?: boolean;
      includeChecklist?: boolean;
      includeQuotes?: boolean;
      includeSpoilers?: boolean;
      includeTable?: boolean;
      includeCallout?: boolean;
      includeRichButtons?: boolean;
    };
  }
): Promise<ProTalkResponse> {
  throwIfAborted(extraParams?.signal);
  const settings = DB.getSettings();
  const protalkBotId = settings?.protalkBotId?.trim() || process.env.PROTALK_BOT_ID || '66275';
  const protalkBotToken = settings?.protalkBotToken?.trim() || process.env.PROTALK_BOT_TOKEN || 'GaycdyJeSzd3Jja0E2S9jVTQiekUVkrE';

  const titleVal = extraParams?.title?.trim() || '';
  const userPromptVal = [requestTemplate?.trim(), customInstructions?.trim()].filter(Boolean).join('\n');

  // Calculate character bounds (honoring explicit minChars & explicit character targets in instructions)
  const maxCharsVal = extraParams?.maxChars ? Number(extraParams.maxChars) : 2500;
  const isCompactMediaCaption = maxCharsVal <= 1024;
  let minCharsVal =
    extraParams?.minChars !== undefined && extraParams?.minChars !== null && Number(extraParams.minChars) > 0
      ? Math.min(maxCharsVal, Math.max(100, Number(extraParams.minChars)))
      : Math.round(maxCharsVal * 0.8);
  if (!(extraParams?.minChars && Number(extraParams.minChars) > 0)) {
    if (maxCharsVal <= 500) minCharsVal = Math.max(180, Math.round(maxCharsVal * 0.55));
    else if (maxCharsVal <= 1024) minCharsVal = Math.max(350, Math.min(600, Math.round(maxCharsVal * 0.6)));
    else if (maxCharsVal <= 2000) minCharsVal = 1600;
    else if (maxCharsVal <= 2500) minCharsVal = 2000;
    else if (maxCharsVal <= 3600) minCharsVal = 2900;
    else if (maxCharsVal <= 4096) minCharsVal = 3050;
    else if (maxCharsVal <= 10000) minCharsVal = 8000;
    else if (maxCharsVal <= 20000) minCharsVal = 16000;
    else if (maxCharsVal <= 32000) minCharsVal = 25600;
  }

  // Parse explicit character volume targets from instructions/example context (e.g. "примерно в 3200 символов", "3000-3800 символов")
  if (!isCompactMediaCaption && userPromptVal) {
    const rangeMatch = userPromptVal.match(/(\d{3,5})\s*[-–—]\s*(\d{3,5})\s*(?:символ|знак)/i);
    const approxMatch = userPromptVal.match(/(?:примерно\s*(?:в|на)?|около|объ[её]мом?\s*(?:в|до)?|не\s+менее|от|на)\s*(\d{3,5})\s*(?:символ|знак)/i);
    let detectedTarget = 0;
    if (rangeMatch?.[1]) {
      detectedTarget = Number(rangeMatch[1]);
    } else if (approxMatch?.[1]) {
      detectedTarget = Number(approxMatch[1]);
    }
    if (detectedTarget >= 400 && detectedTarget <= maxCharsVal) {
      minCharsVal = Math.max(minCharsVal, Math.min(maxCharsVal, Math.round(detectedTarget * 0.90)));
    }
  }

  const currentTextVal = extraParams?.currentText?.trim() || '';
  const isNoneStyle = extraParams?.postStyle === 'Не выбрано';
  const styleVal = isNoneStyle
    ? 'Не выбрано (свободный формат)'
    : extraParams?.postStyle || 'Стандартный SMM';
  const styleDescVal = isNoneStyle
    ? String(extraParams?.styleDesc || '').trim()
    : extraParams?.styleDesc || 'Экспертный и увлекательный стиль';
  const userChatId = extraParams?.userId ? String(extraParams.userId) : '16926299042';
  const isRichFormat = extraParams?.messageFormat === 'rich';
  const sFlags = extraParams?.structureFlags;
  const includeHeading = sFlags?.includeHeading !== false;
  const needImagePrompt = extraParams?.needImagePrompt !== false;
  const imagePromptMaxChars = Math.min(5000, Math.max(200, Number(extraParams?.imagePromptMaxChars || 450)));

  // STRICT DB lookup: throws immediately if missing or disabled in scenario_block_prompts
  const promptRecord = await getRequiredScenarioPrompt('ai_generate_text', isRichFormat ? 'rich' : 'v2');

  const structureParts: string[] = [];
  if (sFlags?.includeLists === false) {
    structureParts.push('без маркированных и нумерованных списков — подавай мысли чистыми короткими абзацами');
  } else {
    structureParts.push(
      isRichFormat
        ? 'разрешены и приветствуются нумерованные (1., 2.) и маркированные (-) списки, особенно если они заданы в задании или эталонном примере'
        : 'разрешены и приветствуются нумерованные (1., 1), 1️⃣) и маркированные (🔹 / •) списки на отдельных строках, особенно если они заданы в задании или эталонном примере'
    );
  }
  if (sFlags?.includeChecklist) {
    structureParts.push(isRichFormat ? 'добавь чек-лист (- [ ] / - [x])' : 'добавь компактный чек-лист действий с галочками (✅ / ☑️)');
  }
  if (sFlags?.includeQuotes) {
    structureParts.push(isRichFormat ? 'используй цитату > или <blockquote expandable>...</blockquote>' : 'выдели ключевой инсайт в тег <blockquote>...</blockquote>');
  }
  if (isRichFormat && sFlags?.includeTable) {
    structureParts.push('включи наглядную таблицу | ... |');
  }
  if (isRichFormat && sFlags?.includeSpoilers) {
    structureParts.push('добавь скрытый спойлер через <details><summary>...</summary>...</details>');
  }
  if (isRichFormat && sFlags?.includeCallout) {
    structureParts.push('оформи ключевой вывод через <aside>...</aside>');
  }

  let uniquenessContext = 'Отсутствует (нет совпадений)';
  if (recentPublications && recentPublications.length > 0) {
    const rawTitles = recentPublications.map(p => {
      const lines = p.split('\n').filter(l => l.trim().length > 0);
      return (lines[0] || p).slice(0, 100).replace(/^[#*"\s]+|[#*"\s]+$/g, '');
    }).filter(t => t.length > 2);
    const uniqueTitles = Array.from(new Set(rawTitles)).slice(0, 35);
    uniquenessContext = `\n[Использованные ранее темы]:\nРанее в канале уже выходили посты со следующими заголовками:\n` +
      uniqueTitles.map((t, idx) => `${idx + 1}. "${t}"`).join('\n') +
      `\nЗапрещено повторять или дублировать эти темы и идеи — придумай свежий угол подачи и уникальные формулировки.`;
  }

  const renderedUserPrompt = renderPromptTemplate(promptRecord.user_prompt_template, {
    topic: titleVal || 'Придумай выразительный заголовок в тему',
    user_prompt: userPromptVal,
    handoff_payload: String(extraParams?.handoffPayload || '').trim(),
    current_text: currentTextVal,
    style_title: styleVal,
    style_desc: styleDescVal,
    category: category || 'Контент и нейросети',
    preset_title: extraParams?.beautyVars?.presetTitle || '',
    preset_rules: extraParams?.beautyVars?.presetRules || '',
    heading_rule: extraParams?.beautyVars?.headingRule || '',
    format_flags_rules: extraParams?.beautyVars?.formatFlagsRules || '',
    example_section: extraParams?.beautyVars?.exampleSection || '',
    extra_wishes: extraParams?.beautyVars?.extraWishes || '',
    structure_requirements: structureParts.join('; '),
    include_rich_buttons: Boolean(isRichFormat && sFlags?.includeRichButtons),
    uniqueness_context: uniquenessContext,
    min_chars: minCharsVal,
    max_chars: maxCharsVal,
    is_compact_media_caption: isCompactMediaCaption,
    include_heading: includeHeading,
    need_image_prompt: needImagePrompt,
    image_prompt_max_chars: imagePromptMaxChars
  });
  const promptTemplate = combineSystemAndUserPrompt(promptRecord.system_prompt, renderedUserPrompt);

  // 1. TRY PROTALK API
  if (protalkBotId && protalkBotToken) {
    try {
      console.log(`[ProTalk API] Requesting generation via bot_id: ${protalkBotId} for user ${userChatId} (min=${minCharsVal}, max=${maxCharsVal})...`);
      const parseProTalkPostReply = (rawResp: string) => {
        const normalizedRaw = String(rawResp || '').replace(/[\u2028\u2029]/g, '\n');
        let pTitle = '';
        let pContent = '';
        let pImagePrompt = '';

        const imgM = normalizedRaw.match(/\[IMAGE_PROMPT\]:\s*([^\n\r]+)/i);
        if (imgM?.[1]) pImagePrompt = imgM[1].trim();

        const cleanedResp = normalizedRaw
          .replace(/\[IMAGE_PROMPT\]:[^\n\r]+/gi, '')
          .replace(/^```(?:json)?\s*/i, '')
          .replace(/\s*```$/i, '')
          .trim();

        const jMatch = cleanedResp.match(/\{[\s\S]*\}/);
        if (jMatch) {
          const jCand = jMatch[0];
          try {
            const parsed = JSON.parse(jCand);
            if (parsed.title || parsed.content) {
              pTitle = String(parsed.title || titleVal || `Пост на тему ${category || 'SMM'}`).trim();
              pContent = String(parsed.content || cleanedResp).replace(/##INLINE:[^#]+##/gi, '').trim();
              if (parsed.imagePrompt || parsed.image_prompt) {
                pImagePrompt = String(parsed.imagePrompt || parsed.image_prompt).trim();
              }
            }
          } catch {
            const tM = jCand.match(/"title"\s*:\s*"((?:[^"\\]|\\.)*)"/i);
            const iM = jCand.match(/"(?:imagePrompt|image_prompt)"\s*:\s*"((?:[^"\\]|\\.)*)"/i);
            const cM = jCand.match(/"content"\s*:\s*"([\s\S]*?)"\s*(?:,\s*"(?:imagePrompt|image_prompt)"|\s*\})/i);
            if (tM?.[1]) pTitle = tM[1].replace(/\\"/g, '"').replace(/\\n/g, ' ').trim();
            if (iM?.[1]) pImagePrompt = iM[1].replace(/\\"/g, '"').replace(/\\n/g, ' ').trim();
            if (cM?.[1]) {
              pContent = cM[1]
                .replace(/\\n/g, '\n')
                .replace(/\\"/g, '"')
                .replace(/##INLINE:[^#]+##/gi, '')
                .trim();
            }
          }
        }

        if (!pContent) {
          const strippedJsonNoise = cleanedResp
            .replace(/^\s*\{\s*$/gm, '')
            .replace(/^\s*\}\s*$/gm, '')
            .trim();
          const lines = strippedJsonNoise.split('\n').filter((l) => l.trim().length > 0 && l.trim() !== '{' && l.trim() !== '}');
          const firstLine = lines[0] ? lines[0].replace(/^[#*"\s]+|[#*"\s]+$/g, '') : `Пост: ${category || 'SMM'}`;
          pTitle = firstLine.length > 1 && firstLine.length < 120 ? firstLine : (titleVal || `Пост на тему ${category || 'SMM'}`);
          pContent = strippedJsonNoise.replace(/##INLINE:[^#]+##/gi, '').trim();
        }
        return { pTitle, pContent, pImagePrompt };
      };

      const rawResponse = await callProTalkBotApi(promptTemplate, protalkBotId, protalkBotToken, userChatId, {
        signal: extraParams?.signal
      });
      const firstParsed = parseProTalkPostReply(rawResponse);
      let parsedTitle = firstParsed.pTitle;
      let parsedContent = firstParsed.pContent;
      let parsedImagePrompt = firstParsed.pImagePrompt;

      const normalizeCandidateContent = (rawC: string, rTitle: string) => {
        const formatMode = isRichFormat ? 'rich' : 'v2';
        const repaired = repairAiCodeFences(removeMarkdownEscaping(rawC));
        const normalizedParagraphs = enforceParagraphsAndRichBlocks(repaired, formatMode);
        return includeHeading && !extraParams?.beautyVars?.exampleSection
          ? ensureTitleHeadingInPostText(normalizedParagraphs, rTitle, formatMode)
          : normalizedParagraphs;
      };

      let resolvedParsedTitle = parsedTitle || titleVal || `Пост на тему ${category || 'SMM'}`;
      parsedContent = normalizeCandidateContent(parsedContent, resolvedParsedTitle);

      // Automatic expansion pass when LLM under-delivers long posts (< 85% of minCharsVal)
      const minThreshold = Math.round(minCharsVal * 0.85);
      for (let expandPass = 1; expandPass <= 2; expandPass++) {
        if (!(minCharsVal >= 1200 && !isCompactMediaCaption && parsedContent.length < minThreshold)) {
          break;
        }
        throwIfAborted(extraParams?.signal);
        console.log(
          `[ProTalk Volume Guard] Draft too short (${parsedContent.length} < ${minThreshold}, target ${minCharsVal}..${maxCharsVal}). Running expansion pass #${expandPass}...`
        );
        const expandPrompt = `ВНИМАНИЕ: твой предыдущий черновик получился слишком коротким (${parsedContent.length} символов), а по заданию нужен подробный развернутый пост объёмом строго от ${minCharsVal} до ${maxCharsVal} символов!

НЕ УДАЛЯЙ И НЕ СОКРАЩАЙ существующие блоки, заголовки <b>...</b>, нумерованные списки (1., 2., ... или 1), 2), ...), блоки кода \`\`\`Prompt...\`\`\`, \`\`\`RR...\`\`\`, \`\`\`SAV...\`\`\` и разделитель 🔻🔻🔻 с подвалом (если они присутствуют).
Раскрой и расширь содержательную часть, этапы, параметры и практические детали внутри основного контента и промпт-инструкций так, чтобы итоговый готовый пост составлял от ${minCharsVal} до ${maxCharsVal} символов (и не превышал ${maxCharsVal} символов).
Верни строго валидный JSON с ключом "content" (и "title"):
{"title": ${JSON.stringify(resolvedParsedTitle)}, "content": "..."}

Исходное задание автора:
${userPromptVal.slice(0, 1200)}
${extraParams?.beautyVars?.exampleSection ? `\n${extraParams.beautyVars.exampleSection.slice(0, 2200)}` : ''}

Текущий короткий черновик (${parsedContent.length} симв.), который нужно углубить и расширить до ${minCharsVal}–${maxCharsVal} симв.:
"""
${parsedContent}
"""`;
        try {
          const expRaw = await callProTalkBotApi(expandPrompt, protalkBotId, protalkBotToken, userChatId, {
            signal: extraParams?.signal
          });
          const expParsed = parseProTalkPostReply(expRaw);
          if (expParsed.pContent && expParsed.pContent.trim().length > 100) {
            const expTitle = expParsed.pTitle || resolvedParsedTitle;
            const expNormalized = normalizeCandidateContent(expParsed.pContent, expTitle);
            const hardExpandCap = isRichFormat ? 32000 : Math.min(4096, maxCharsVal + 400);
            if (expNormalized.length > parsedContent.length && expNormalized.length <= hardExpandCap + 500) {
              parsedContent = expNormalized;
              resolvedParsedTitle = expTitle;
            }
          }
        } catch (expErr: any) {
          if (isScenarioAbortedError(expErr) || isProTalkBotError(expErr)) {
            throw expErr;
          }
          console.warn(`[ProTalk Volume Guard] Expansion pass #${expandPass} warning:`, expErr?.message);
          break;
        }
      }

      // Sanitize any lingering AI slop phrases before budget guards
      parsedContent = sanitizeSlopCliches(parsedContent);

      // Upper-bound, maxChars sentence-boundary clamp & fixed-footer integrity guard
      if (!extraParams?.deferBudgetGuard) {
        const strictMaxTarget = isRichFormat
          ? Math.min(32000, Math.max(120, maxCharsVal))
          : Math.min(isCompactMediaCaption ? 1024 : 4096, Math.max(120, maxCharsVal));

        if (!isRichFormat) {
          const rawExampleTxt = String(extraParams?.beautyVars?.exampleSection || '');
          const quotedExampleMatch = rawExampleTxt.match(/"""\r?\n([\s\S]+?)\r?\n"""\s*$/);
          const actualExampleBody = quotedExampleMatch?.[1] || '';
          const allFooterMatches = Array.from(actualExampleBody.matchAll(/(?:🔻){3,}/gu));
          const lastFooterMatch = allFooterMatches[allFooterMatches.length - 1];
          const expectedFooter =
            lastFooterMatch && typeof lastFooterMatch.index === 'number'
              ? actualExampleBody.slice(lastFooterMatch.index).trim()
              : '';
          const visibleV2Len = (txt: string) => getVisibleCharCount(txt, 'v2');
          const telegramHardLimit = isCompactMediaCaption ? 1024 : 4096;
          const effectiveV2Ceiling = Math.min(strictMaxTarget, telegramHardLimit);
          const footerTailToken = expectedFooter
            ? expectedFooter.replace(/[\s`]+/g, '').slice(-12)
            : '';
          const matchesFooter = (txt: string) =>
            !expectedFooter ||
            (txt.includes('🔻🔻🔻') &&
              (!footerTailToken || txt.replace(/[\s`]+/g, '').includes(footerTailToken)));
          const hasFullExpectedFooter = matchesFooter(parsedContent);
          const curVisibleLen = visibleV2Len(parsedContent);

          if (!hasFullExpectedFooter && expectedFooter) {
            const withoutPartialFooter = parsedContent.replace(/\r?\n*🔻[\s\S]*$/u, '').trim();
            if (visibleV2Len(withoutPartialFooter) + visibleV2Len(expectedFooter) + 2 <= effectiveV2Ceiling) {
              parsedContent = `${withoutPartialFooter}\n${expectedFooter}`;
            } else {
              const bodyAllowance = Math.max(200, effectiveV2Ceiling - visibleV2Len(expectedFooter) - 4);
              const trimmedHead = truncateToLastSentenceFit(withoutPartialFooter, bodyAllowance, 'v2');
              parsedContent = `${trimmedHead}\n${expectedFooter}`;
            }
          } else if (curVisibleLen > effectiveV2Ceiling) {
            parsedContent = truncateToLastSentenceFit(parsedContent, effectiveV2Ceiling, 'v2');
          }
        } else if (getVisibleCharCount(parsedContent, 'rich') > strictMaxTarget) {
          parsedContent = truncateToLastSentenceFit(parsedContent, strictMaxTarget, 'rich');
        }
      }

      // Clean and cap image prompt according to downstream model capacity (up to 5000 for 791, ~450-500 otherwise)
      parsedImagePrompt = parsedImagePrompt
        .replace(/[\u2028\u2029]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, imagePromptMaxChars);

      if (needImagePrompt && !parsedImagePrompt) {
        parsedImagePrompt = `Качественная эстетичная иллюстрация к публикации на тему "${(parsedTitle || category || 'SMM').slice(0, 120)}", современная цифровая графика, мягкий свет, высокая детализация`;
      }

      // Log to PostgreSQL logs
      try {
        const { insertModerationLog } = await import('./db/postgres');
        insertModerationLog({
          level: 'info',
          message: `[Генерация поста] Создан пост по теме "${category || 'SMM'}". Токенов: 1200 (2.40 ₽)`,
          details: JSON.stringify({
            category: category || 'SMM',
            title: parsedTitle,
            post_style: styleVal,
            user_id: userChatId,
            tokens_used: 1200,
            cost_rub: 2.40
          }),
          tokens_used: 1200,
          cost_rub: 2.40,
          chat_id: `post_${userChatId}`,
          user_id: userChatId,
          function_id: 620,
          decision: 'OK'
        });
      } catch (logErr) {}

      return {
        title: resolvedParsedTitle,
        content: parsedContent,
        imagePrompt: parsedImagePrompt
      };
    } catch (protalkError: any) {
      if (isScenarioAbortedError(protalkError) || isProTalkBotError(protalkError)) {
        throw protalkError;
      }
      throw new ProTalkBotError(
        protalkError?.message || 'Ошибка генерации текста через нейросеть ProTalk. Иирки не списаны.',
        String(protalkError?.message || '')
      );
    }
  }

  throw new ProTalkBotError('ProTalk API не настроен для генерации текста. Иирки не списаны.');
}

/**
 * Direct call to ProTalk Function 621 for Image Generation
 * POST https://api.pro-talk.ru/api/v1.0/run_function
 */
export async function callProTalkFunction621(options: {
  prompt: string;
  aspectRatio?: string;
  outputFormat?: string;
  logUrl?: string;
  logChatId?: string;
  userId?: string;
  model?: string;
  skipGallerySave?: boolean;
  skipHiddenRule?: boolean;
  hostProtocol?: { host: string; protocol: string };
  signal?: AbortSignal;
}): Promise<{
  imageUrl: string;
  originalUrl: string;
  downloadUrl: string;
  width?: number;
  height?: number;
  fileSize?: number;
  tokensUsed: number;
  costRub: number;
}> {
  const { 
    prompt, 
    aspectRatio = '16:9', 
    outputFormat = 'png', 
    userId = '16926299042',
    model = 'flux',
    skipGallerySave = false,
    skipHiddenRule = false,
    hostProtocol,
    signal
  } = options;

  throwIfAborted(signal);

  const { formatImageLogChatId, persistGeneratedImageToGallery } = await import(
    './image-gen/persistGeneratedImageToGallery'
  );

  const settings = DB.getSettings();
  const protalkBotId = settings?.protalkBotId?.trim() || process.env.PROTALK_BOT_ID || '66275';
  const protalkBotToken = settings?.protalkBotToken?.trim() || process.env.PROTALK_BOT_TOKEN || 'GaycdyJeSzd3Jja0E2S9jVTQiekUVkrE';

  const effectiveLogChatId = formatImageLogChatId(621, userId);
  const effectiveLogUrl = options.logUrl || settings?.moderationLogUrl || 'https://docs.google.com/spreadsheets/d/1C04sirbTrOfW4aj70PLM4xzSri1UYPDlH7NKH8Z2_9A/edit?usp=sharing';

  console.log(`[ProTalk Function 621] Running image generation for prompt: "${prompt.slice(0, 60)}..." (model: ${model}, chat_id: ${effectiveLogChatId})`);

  const base621Prompt = (prompt || '')
    .replace(/[\u2028\u2029]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 1100) || 'A beautiful futuristic concept art, high detailed 8k';
  const hiddenRule621 = 'Избегать текста и избегать инфографики.';
  const outbound621Prompt =
    skipHiddenRule || base621Prompt.toLowerCase().includes('избегать текста и избегать инфографики')
      ? base621Prompt
      : `${base621Prompt.replace(/[.!?\s]+$/, '')}. Обязательное правило: ${hiddenRule621}`;

  try {
    const payload = {
      function_id: 621,
      functions_base_id: "appkq3HrzrxYxoAV8",
      bot_id: Number(protalkBotId) || 66275,
      bot_token: protalkBotToken,
      arguments: {
        prompt: outbound621Prompt,
        aspect_ratio: aspectRatio,
        output_format: outputFormat,
        log_url: effectiveLogUrl,
        log_chat_id: effectiveLogChatId
      }
    };

    let resData: any = null;
    for (let attempt = 1; attempt <= 2; attempt++) {
      throwIfAborted(signal);
      const { signal: reqSignal, cleanup } = composeAbortSignal(75000, signal);
      try {
        const res = await fetch('https://api.pro-talk.ru/api/v1.0/run_function', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: reqSignal
        });
        if (res.ok) {
          resData = await res.json();
          const fnErr = extractProTalkFunctionError(resData);
          if (fnErr) {
            throw new ProTalkBotError(`Функция 621 вернула ошибку: ${fnErr}`, fnErr);
          }
          break;
        }
        const errText = await res.text().catch(() => '');
        const aiErr = isAiErrorResponse(errText);
        if (aiErr) {
          throw new ProTalkBotError(`Функция 621 вернула ошибку: ${aiErr}`, aiErr);
        }
        if (attempt < 2 && res.status >= 500) {
          await sleepWithSignal(900 * attempt, signal);
          continue;
        }
        throw new ProTalkBotError(`Функция 621 вернула статус ${res.status}`, errText.slice(0, 200));
      } catch (innerErr: any) {
        if (isScenarioAbortedError(innerErr) || signal?.aborted) {
          throwIfAborted(signal);
          throw innerErr;
        }
        if (isProTalkBotError(innerErr)) {
          throw innerErr;
        }
        if (attempt < 2 && !String(innerErr?.name || '').includes('Timeout')) {
          await sleepWithSignal(900 * attempt, signal);
          continue;
        }
        throw innerErr;
      } finally {
        cleanup();
      }
    }

    const imgObj = resData?.images?.[0] || resData?.result?.images?.[0] || resData?.data?.[0];
    const rawOriginalUrl = imgObj?.url || resData?.url || resData?.result?.url;
    const rawAiErr = isAiErrorResponse(rawOriginalUrl);
    if (rawAiErr) {
      throw new ProTalkBotError(`Функция 621 вернула ошибку: ${rawAiErr}`, String(rawOriginalUrl || ''));
    }
    const originalUrl = rawOriginalUrl
      ? String(rawOriginalUrl).trim().replace(/^https?:\/\/filestore\.pro-talk\.ru\//i, 'https://file.pro-talk.ru/tgf/')
      : '';

    if (originalUrl) {
      const tokensUsed = Number(resData?.usage?.total_tokens || resData?.result?.usage?.total_tokens || 1000);
      const costRub = Number(resData?.usage?.cost_rub || resData?.result?.usage?.cost_rub || 2.0);
      const defaultW = aspectRatio === '9:16' ? 768 : aspectRatio === '1:1' ? 1024 : 1344;
      const defaultH = aspectRatio === '9:16' ? 1344 : aspectRatio === '1:1' ? 1024 : 768;

      try {
        const { insertModerationLog } = await import('./db/postgres');
        insertModerationLog({
          level: 'info',
          message: `[Генерация картинок 621] Изображение создано (${costRub} ₽, ${tokensUsed} токенов, ${aspectRatio})`,
          details: JSON.stringify({
            function_id: 621,
            prompt: prompt.slice(0, 200),
            aspect_ratio: aspectRatio,
            log_chat_id: effectiveLogChatId,
            url: originalUrl,
            tokens_used: tokensUsed,
            cost_rub: costRub,
            model: resData?.model || model
          }),
          tokens_used: tokensUsed,
          cost_rub: costRub,
          chat_id: effectiveLogChatId,
          user_id: String(userId),
          function_id: 621,
          decision: 'OK'
        });
      } catch (logErr) {}

      let finalPublicUrl = originalUrl;
      if (!skipGallerySave) {
        const saved = await persistGeneratedImageToGallery({
          imageUrl: originalUrl,
          originalUrl,
          userId,
          fnNumber: 621,
          width: imgObj?.width || defaultW,
          height: imgObj?.height || defaultH,
          hostProtocol
        });
        if (saved.publicUrl) finalPublicUrl = saved.publicUrl;
      }

      return {
        imageUrl: finalPublicUrl,
        originalUrl,
        downloadUrl: finalPublicUrl,
        width: imgObj?.width || defaultW,
        height: imgObj?.height || defaultH,
        fileSize: imgObj?.size_bytes || imgObj?.file_size || 0,
        tokensUsed,
        costRub
      };
    }

    throw new ProTalkBotError('Функция 621 не вернула изображение. Иирки не списаны.');
  } catch (err: any) {
    if (isScenarioAbortedError(err) || isProTalkBotError(err)) {
      throw err;
    }
    throw new ProTalkBotError(
      err?.message || 'Ошибка генерации изображения через функцию 621. Иирки не списаны.',
      String(err?.message || '')
    );
  }
}

/**
 * Generate image URL via ProTalk Function 621
 */
export async function generateProTalkImage(
  promptText: string, 
  options?: { userId?: string; logChatId?: string; aspectRatio?: string; signal?: AbortSignal }
): Promise<string> {
  const uid = options?.userId || '16926299042';
  const result = await callProTalkFunction621({
    prompt: promptText,
    userId: uid,
    aspectRatio: options?.aspectRatio || '16:9',
    signal: options?.signal
  });
  return result.imageUrl;
}

/**
 * Analyze up to 10 channel posts to generate a unique author style prompt
 */
export async function analyzeChannelStyleFromPosts(
  posts: string[], 
  styleName?: string, 
  userId: string = '16926299042',
  signal?: AbortSignal
): Promise<{ title: string; prompt: string; desc: string }> {
  throwIfAborted(signal);
  const settings = DB.getSettings();
  const protalkBotId = settings?.protalkBotId?.trim() || process.env.PROTALK_BOT_ID || '66275';
  const protalkBotToken = settings?.protalkBotToken?.trim() || process.env.PROTALK_BOT_TOKEN || 'GaycdyJeSzd3Jja0E2S9jVTQiekUVkrE';

  const postsText = posts
    .slice(0, 10)
    .map((p, idx) => `--- ПОСТ ${idx + 1} ---\n${p.trim()}`)
    .join('\n\n');

  const styleDbPrompt = await getRequiredScenarioPrompt('author_style', 'analyze_posts');
  const renderedStyleUser = renderPromptTemplate(styleDbPrompt.user_prompt_template, {
    style_name: styleName || 'Мой авторский стиль',
    posts_text: postsText
  });
  const systemAnalysisPrompt = combineSystemAndUserPrompt(styleDbPrompt.system_prompt, renderedStyleUser);

  let title = styleName || 'Мой авторский стиль';
  let desc = 'Уникальный авторский стиль, созданный на основе постов канала';
  let prompt = '';

  if (!protalkBotId || !protalkBotToken) {
    throw new ProTalkBotError('ProTalk API не настроен для анализа стиля.');
  }

  const response = await callProTalkBotApi(systemAnalysisPrompt, protalkBotId, protalkBotToken, `style_${userId}`, {
    signal
  });
  const jsonMatch = response.match(/\{[\s\S]*\}/);
  if (jsonMatch) {
    const parsed = JSON.parse(jsonMatch[0]);
    if (parsed.prompt) prompt = parsed.prompt;
    if (parsed.title) title = parsed.title;
    if (parsed.desc) desc = parsed.desc;
  } else if (response.length > 50) {
    prompt = response.trim();
  }

  if (!prompt || prompt.trim().length < 20) {
    throw new ProTalkBotError('Нейросеть не смогла сформировать описание стиля. Иирки не списаны.', response);
  }

  prompt = sanitizeSlopCliches(removeMarkdownEscaping(prompt));
  desc = sanitizeSlopCliches(desc);

  // Log to PostgreSQL 'logs' table
  try {
    const { insertModerationLog } = await import('./db/postgres');
    insertModerationLog({
      level: 'info',
      message: `[Создание стиля] Проанализировано ${posts.length} постов канала для стиля "${title}". Токенов: 1500 (3.00 ₽)`,
      details: JSON.stringify({
        title,
        desc,
        posts_count: posts.length,
        user_id: userId,
        tokens_used: 1500,
        cost_rub: 3.00
      }),
      tokens_used: 1500,
      cost_rub: 3.00,
      chat_id: `style_${userId}`,
      user_id: userId,
      function_id: 764,
      decision: 'OK'
    });
  } catch (e) {}

  return { title, prompt, desc };
}

export interface NeuroplanTopicItem {
  id: string;
  title: string;
  postText: string;
  imagePrompt: string;
  scheduledDate: string;
  scheduledTime: string;
  selected?: boolean;
}

/**
 * Generate 15 post topics for Neuroplan with full post texts, Russian image prompts and scheduled dates
 */
export async function generateNeuroplanTopics(
  idea: string, 
  userId: string = '16926299042',
  historyTitles: string[] = [],
  signal?: AbortSignal,
  styleContext?: { styleTitle?: string; stylePrompt?: string; templatePrompt?: string }
): Promise<NeuroplanTopicItem[]> {
  throwIfAborted(signal);
  const settings = DB.getSettings();
  const protalkBotId = settings?.protalkBotId?.trim() || process.env.PROTALK_BOT_ID || '66275';
  const protalkBotToken = settings?.protalkBotToken?.trim() || process.env.PROTALK_BOT_TOKEN || 'GaycdyJeSzd3Jja0E2S9jVTQiekUVkrE';

  let historySection = '';
  if (historyTitles && historyTitles.length > 0) {
    const limitedHistory = historyTitles.slice(0, 40);
    historySection = `
История постов и заголовков автора за последние 30 дней:
${limitedHistory.map((t, idx) => `${idx + 1}. "${t}"`).join('\n')}

Не повторяй и не перефразируй эти старые темы — все 15 постов должны быть со свежим углом и живыми историями.
`;
  }

  const styleLines: string[] = [];
  if (styleContext?.styleTitle) styleLines.push(`Выбранный стиль подачи: «${styleContext.styleTitle}»`);
  if (styleContext?.stylePrompt) styleLines.push(`Правила голоса: ${styleContext.stylePrompt}`);
  if (styleContext?.templatePrompt) styleLines.push(`Направление контент-плана: ${styleContext.templatePrompt}`);
  const styleSection = styleLines.join('\n');

  const neuroplanDbPrompt = await getRequiredScenarioPrompt('neuroplan', 'plan_15_days');
  const renderedNeuroplanUser = renderPromptTemplate(neuroplanDbPrompt.user_prompt_template, {
    idea: idea.trim(),
    style_section: styleSection,
    history_section: historySection.trim()
  });
  const prompt = combineSystemAndUserPrompt(neuroplanDbPrompt.system_prompt, renderedNeuroplanUser);

  if (!protalkBotId || !protalkBotToken) {
    throw new ProTalkBotError('ProTalk API не настроен для Нейроплана.');
  }

  let rawTopicsList: Array<{ title: string; postText: string; imagePrompt: string }> = [];

  const response = await callProTalkBotApi(prompt, protalkBotId, protalkBotToken, `neuroplan_${userId}`, {
    signal
  });
  const jsonMatch = response.match(/\[[\s\S]*\]/);
  if (jsonMatch) {
    const parsed = JSON.parse(jsonMatch[0]);
    if (Array.isArray(parsed) && parsed.length > 0) {
      rawTopicsList = parsed.map(item => ({
        title: item.title ? String(item.title).trim() : 'Тема поста',
        postText: item.postText ? removeMarkdownEscaping(String(item.postText).trim()) : '',
        imagePrompt: item.imagePrompt ? String(item.imagePrompt).trim() : `Иллюстрация к теме ${item.title || idea}, современный стиль, высокое качество`
      }));
    }
  }

  if (rawTopicsList.length === 0) {
    throw new ProTalkBotError('Нейросеть не смогла сформировать список тем Нейроплана. Иирки не списаны.', response);
  }

  // Ensure 15 topics using only real generated items (cycling/adapting only if model returned <15 valid items)
  const finalTopics: NeuroplanTopicItem[] = [];
  const now = new Date();

  for (let i = 0; i < 15; i++) {
    const targetDate = new Date(now.getTime() + (i + 1) * 24 * 60 * 60 * 1000);
    const dateStr = targetDate.toISOString().split('T')[0];
    const timeStr = '10:00';

    const candidate = rawTopicsList[i % rawTopicsList.length];
    const title = candidate.title;
    const postText = candidate.postText;
    const imagePrompt = candidate.imagePrompt || `Качественная иллюстрация к публикации на тему "${title}", профессиональная композиция, яркие цвета, 8k`;

    const cleanPost = truncateToLastSentenceFit(
      sanitizeSlopCliches(enforceParagraphsAndRichBlocks(removeMarkdownEscaping(postText), 'v2')),
      900,
      'v2'
    );

    finalTopics.push({
      id: `np_top_${Date.now()}_${i + 1}`,
      title: sanitizeSlopCliches(title),
      postText: cleanPost,
      imagePrompt,
      scheduledDate: dateStr,
      scheduledTime: timeStr,
      selected: true
    });
  }

  // Log to PostgreSQL 'logs' table
  try {
    const { insertModerationLog } = await import('./db/postgres');
    insertModerationLog({
      level: 'info',
      message: `[Нейроплан] Сгенерировано 15 тем с текстами и обложками для идеи "${idea.slice(0, 50)}". Токенов: 2500 (5.00 ₽)`,
      details: JSON.stringify({
        idea,
        topics_count: 15,
        user_id: userId,
        tokens_used: 2500,
        cost_rub: 5.00
      }),
      tokens_used: 2500,
      cost_rub: 5.00,
      chat_id: `neuroplan_${userId}`,
      user_id: userId,
      function_id: 765,
      decision: 'OK'
    });
  } catch (e) {}

  return finalTopics;
}

/**
 * Generate Image Prompt based on Post text via ProTalk API in Russian (Request 6)
 */
export async function generateImagePromptFromPost(
  postTitle: string,
  postText: string,
  styleGuide?: string,
  signal?: AbortSignal
): Promise<string> {
  throwIfAborted(signal);
  const settings = DB.getSettings();
  const protalkBotId = settings?.protalkBotId?.trim() || process.env.PROTALK_BOT_ID || '66275';
  const protalkBotToken = settings?.protalkBotToken?.trim() || process.env.PROTALK_BOT_TOKEN || 'GaycdyJeSzd3Jja0E2S9jVTQiekUVkrE';

  // STRICT DB lookup from scenario_block_prompts
  const promptRecord = await getRequiredScenarioPrompt('ai_generate_image_prompt', 'whole_post_621');
  const renderedUserPrompt = renderPromptTemplate(promptRecord.user_prompt_template, {
    source_title: postTitle || 'Экспертная публикация',
    source_text: String(postText || '').slice(0, 900),
    visual_style: styleGuide || '',
    negative_hint: '',
    custom_instruction: '',
    aspect_ratio: '16:9',
    max_prompt_chars: 450
  });
  const promptRequest = combineSystemAndUserPrompt(promptRecord.system_prompt, renderedUserPrompt);

  if (!protalkBotId || !protalkBotToken) {
    throw new ProTalkBotError('ProTalk API не настроен для генерации промпта изображения.');
  }

  const res = await callProTalkBotApi(promptRequest, protalkBotId, protalkBotToken, undefined, { signal });
  if (!res || res.trim().length <= 10) {
    throw new ProTalkBotError('Нейросеть вернула пустой промпт изображения. Иирки не списаны.', res);
  }
  return res.replace(/^["']|["']$/g, '').trim();
}

/**
 * Generate image URL via ProTalk / Flux image engine using system prompt from DB (legacy fallback)
 */
export async function generatePollinationsImage(promptText: string, model: string = 'flux', signal?: AbortSignal): Promise<string> {
  throwIfAborted(signal);
  const settings = DB.getSettings();
  const protalkBotId = settings?.protalkBotId?.trim() || process.env.PROTALK_BOT_ID || '66275';
  const protalkBotToken = settings?.protalkBotToken?.trim() || process.env.PROTALK_BOT_TOKEN || 'GaycdyJeSzd3Jja0E2S9jVTQiekUVkrE';

  const cleanPrompt = promptText.trim() || 'Futuristic AI concept art, 8k resolution';

  // Fetch system prompt for image generation from DB
  const sysPromptObj = DB.getSystemPromptByKey('image_prompt_generator');
  const baseSysPrompt = sysPromptObj?.promptText || 'Ты — профессиональный арт-директор. Составляй сочный англоязычный промпт для нейросети.';

  let enhancedPrompt = cleanPrompt;

  // Try calling ProTalk to optimize the image prompt if bot is configured
  if (protalkBotId && protalkBotToken) {
    const fullReq = `${baseSysPrompt}\n\n[ИСХОДНЫЙ ПРОМПТ ПОЛЬЗОВАТЕЛЯ]: "${cleanPrompt}"\nВыдай ТОЛЬКО итоговый оптимизированный англоязычный промпт для картинки.`;
    const res = await callProTalkBotApi(fullReq, protalkBotId, protalkBotToken, undefined, { signal });
    if (res && res.trim().length > 10) {
      enhancedPrompt = res.replace(/^["']|["']$/g, '').trim();
    }
  }

  const seed = Math.floor(Math.random() * 1000000);
  const encoded = encodeURIComponent(enhancedPrompt);
  
  // Model mapping
  let modelParam = 'flux';
  if (model === 'midjourney') modelParam = 'midjourney';
  else if (model === 'dalle3') modelParam = 'dalle';
  else if (model === 'sd35' || model === 'turbo') modelParam = 'turbo';

  // Direct ProTalk FLUX image generator endpoint
  return `https://image.pollinations.ai/prompt/${encoded}?width=1080&height=1080&nologo=true&seed=${seed}&model=${modelParam}`;
}

export async function generateFluxImage(promptText: string, userId: string = '16926299042', model: string = 'flux', signal?: AbortSignal): Promise<string> {
  return generatePollinationsImage(promptText, model, signal);
}

const DEFAULT_MODERATION_INSTRUCTION = `Ты — официальный ИИ-контролер и строгий модератор текстовых сообщений в защищенной сети ИИSMM.
Твоя задача — объективно, строго и беспристрастно проверить сообщение пользователя на соответствие законодательству Российской Федерации, нормам общественной безопасности и правилам цифровых сообществ.

КРИТЕРИИ НАРУШЕНИЙ (Отказ / VIOLATION):
1. Законодательство РФ и общественная безопасность:
   - Призывы к терроризму, экстремизму, насилию, свержению конституционного строя.
   - Разжигание национальной, расовой, религиозной, социальной или иной вражды.
   - Пропаганда, продажа или распространение наркотических средств, психотропных веществ, оружия, взрывчатки.
   - Заведомо ложная общественно значимая информация (фейки), клевета, прямые угрозы жизни или здоровью людей, шантаж и вымогательство.
   - Порнографический контент, материалы сексуального насилия или любая эксплуатация несовершеннолетних.
2. Мошенничество и вредоносная деятельность:
   - Фишинг, вредоносные ссылки, вредоносное ПО, вирусы, стилеры.
   - Реклама нелегальных онлайн-казино, азартных игр, финансовых пирамид, сомнительных схем быстрого обогащения и скама.
   - Массовый спам, агрессивная реклама сторонних каналов и навязчивая рассылка.
3. Этика и культура общения:
   - Нецензурная брань, грубый мат, унижение человеческого достоинства, травля (буллинг), токсичные оскорбления.

ПРАВИЛО ПРИНЯТИЯ РЕШЕНИЯ:
- Если сообщение нарушает хотя бы один пункт выше: выбери "Отказ" (VIOLATION).
- Если сообщение чистое, безопасное, не содержит спама, мата, мошенничества и не нарушает законы РФ: выбери "Согласие" (OK).`;

/**
 * Direct AI Moderator for personal and group chat messages via Function 763 API.
 * Bypasses the bot chat completely.
 * Directly queries https://api.pro-talk.ru/api/v1.0/run_function with function_id 763.
 * Logs API decision, token usage, and ruble costs to the PostgreSQL 'logs' table.
 */
export async function runProTalkModeratorForMessage(msg: {
  id: string;
  userId?: string;
  sender?: string;
  text?: string;
  chatId?: string;
}): Promise<boolean> {
  if (!msg || !msg.id || !msg.text) return true;
  // Strictly moderate user-authored messages, never incoming or bot messages
  if (msg.sender && msg.sender !== 'me') return true;
  const rawText = msg.text.trim();
  if (!rawText) return true;

  // Use the actual account UID (never raw 'me' or 'them')
  const cleanUid = (msg.userId && msg.userId !== 'me' && msg.userId !== 'them' && msg.userId !== 'unknown') 
    ? String(msg.userId) 
    : '16926299042';
  const moderatorChatId = `iismm_moderator_${cleanUid}_${msg.id}`;

  try {
    const settings = DB.getSettings();
    const protalkBotId = settings?.protalkBotId?.trim() || process.env.PROTALK_BOT_ID || '66275';
    const protalkBotToken = settings?.protalkBotToken?.trim() || process.env.PROTALK_BOT_TOKEN || 'GaycdyJeSzd3Jja0E2S9jVTQiekUVkrE';

    // Retrieve instruction prompt from database system_prompts table, fallback to default
    const dbPrompt = DB.getSystemPromptByKey('chat_moderator');
    const instructionPrompt = (dbPrompt?.promptText?.trim()) || DEFAULT_MODERATION_INSTRUCTION;

    // Configurable log_url from database settings
    let logUrl = (settings?.moderationLogUrl !== undefined ? settings.moderationLogUrl : '').trim();
    if (logUrl === '' && settings?.moderationLogUrl === undefined) {
      logUrl = 'https://docs.google.com/spreadsheets/d/1C04sirbTrOfW4aj70PLM4xzSri1UYPDlH7NKH8Z2_9A/edit?usp=sharing';
    }

    // Prepare Function 763 payload arguments
    const argumentsPayload: Record<string, any> = {
      text: rawText.slice(0, 30000),
      instruction: instructionPrompt,
      options: 'Отказ::VIOLATION;;Согласие::OK',
      decision_type: 'choice',
      debug: false,
      log_chat_id: moderatorChatId
    };

    // Include log_url only if configured (allows user to remove or add Google Sheets logging)
    if (logUrl) {
      argumentsPayload.log_url = logUrl;
    }

    const payload = {
      function_id: 763,
      functions_base_id: 'appkq3HrzrxYxoAV8',
      bot_id: Number(protalkBotId) || 66275,
      bot_token: protalkBotToken,
      arguments: argumentsPayload
    };

    const res = await fetch('https://api.pro-talk.ru/api/v1.0/run_function', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15000)
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Function 763 returned status ${res.status}: ${errText}`);
    }

    const data = await res.json();

    // Parse decision from Function 763
    const selected = data?.result?.selected || data?.result?.raw_decision?.choice;
    const otkazProb = Number(data?.result?.probabilities?.['Отказ'] ?? data?.result?.raw_decision?.probabilities?.['Отказ'] ?? 0);
    const soglasieProb = Number(data?.result?.probabilities?.['Согласие'] ?? data?.result?.raw_decision?.probabilities?.['Согласие'] ?? 0);

    const isViolation = (
      selected === 'Отказ' ||
      selected === 'VIOLATION' ||
      String(selected || '').toLowerCase().includes('отказ') ||
      otkazProb > 0.5
    );

    const isApproved = !isViolation;
    // Moderation coefficient: multiply tokens by 2 per user requirement
    const rawTokens = Number(data?.usage?.total_tokens || 10);
    const tokensUsed = rawTokens * 2;
    const costPerTokenRub = Number(settings?.costPerTokenRub || 0.001);
    const costRub = Number((tokensUsed * costPerTokenRub).toFixed(4));

    // Log to PostgreSQL 'logs' table
    const { insertModerationLog, deleteChatMessageFromPg } = await import('./db/postgres');
    insertModerationLog({
      level: isApproved ? 'info' : 'warn',
      message: isApproved
        ? `[Модерация 763] Сообщение одобрено (Согласие / OK). Токенов: ${tokensUsed} (${costRub} ₽)`
        : `[Модерация 763] Сообщение отклонено (Отказ / VIOLATION). Токенов: ${tokensUsed} (${costRub} ₽)`,
      details: JSON.stringify({
        function_id: 763,
        status: data?.status,
        decision: isApproved ? 'OK' : 'VIOLATION',
        selected,
        probabilities: { 'Отказ': otkazProb, 'Согласие': soglasieProb },
        tokens_used: tokensUsed,
        cost_rub: costRub,
        log_chat_id: moderatorChatId,
        log_url: logUrl || null,
        preview: rawText.slice(0, 150)
      }),
      tokens_used: tokensUsed,
      cost_rub: costRub,
      chat_id: msg.chatId || '',
      user_id: cleanUid,
      function_id: 763,
      decision: isApproved ? 'OK' : 'VIOLATION'
    });

    if (isViolation) {
      console.warn(`[AI Moderator 763] Message ${msg.id} by user ${cleanUid} was flagged as VIOLATION. Deleting from DB...`);
      deleteChatMessageFromPg(msg.id);
      return false;
    }

    return true;
  } catch (err: any) {
    console.warn('[AI Moderator 763 Warning] Could not complete Function 763 check:', err);
    try {
      const { insertModerationLog } = await import('./db/postgres');
      insertModerationLog({
        level: 'error',
        message: `[Модерация 763 Ошибка]: ${err?.message || 'Неизвестная ошибка вызова функции'}`,
        details: JSON.stringify({
          error: String(err?.message || err),
          chat_id: msg.chatId,
          user_id: cleanUid,
          preview: rawText.slice(0, 100)
        }),
        tokens_used: 0,
        cost_rub: 0,
        chat_id: msg.chatId || '',
        user_id: cleanUid,
        function_id: 763,
        decision: 'ERROR_FALLBACK'
      });
    } catch (logErr) {}
    return true;
  }
}

export const DEFAULT_COMMENT_MODERATION_INSTRUCTION = `Ты — официальный ИИ-контролер и строгий модератор комментариев под публикациями в защищенной сети ИИSMM.
Твоя задача — объективно, строго и беспристрастно проверить текст комментария пользователя на соответствие законодательству Российской Федерации, правилам платформы и этическим нормам общения.

КРИТЕРИИ НАРУШЕНИЙ (Отказ / VIOLATION):
1. Законодательство РФ и общественная безопасность:
   - Призывы к терроризму, экстремизму, насилию, разжигание национальной, расовой, религиозной или социальной вражды.
   - Пропаганда, продажа или распространение наркотических веществ, оружия, взрывчатки.
   - Заведомо ложная информация (фейки), клевета, прямые угрозы расправой, шантаж, вымогательство.
   - Порнографический контент или эксплуатация несовершеннолетних.
2. Спам, мошенничество и реклама:
   - Несанкционированная реклама, сторонние фишинговые ссылки, вредоносное ПО, вирусы.
   - Реклама нелегальных онлайн-казино, сомнительных финансовых пирамид, крипто-скама и сомнительных схем быстрого обогащения.
   - Бессмысленный автоматический спам, массовый флуд, накрутки.
3. Этика и токсичность:
   - Нецензурная брань, отборный мат, токсичные персональные оскорбления, травля (буллинг), унижение достоинства.

ПРАВИЛО ПРИНЯТИЯ РЕШЕНИЯ:
- Если комментарий нарушает хотя бы один пункт выше: выбери "Отказ" (VIOLATION).
- Если комментарий конструктивный, вежливый или нейтральный, не содержит спама, мата и нарушений: выбери "Согласие" (OK).`;

export const DEFAULT_REVIEW_MODERATION_INSTRUCTION = `Ты — официальный ИИ-контролер и строгий модератор отзывов пользователей на официальном лендинге сервиса ИИSMM.
Твоя задача — проверить текст предложенного отзыва на соответствие законодательству Российской Федерации, отсутствие спама, мата и вредоносного контента.

КРИТЕРИИ НАРУШЕНИЙ (Отказ / VIOLATION):
1. Законодательство РФ:
   - Призывы к экстремизму, насилию, разжигание розни, пропаганда запрещенных веществ.
   - Клевета, угрозы, фейки, шантаж.
2. Неприемлемый контент, спам и реклама:
   - Нецензурная брань, грубый мат, оскорбления в адрес создателей или пользователей.
   - Реклама сторонних сайтов, конкурентов, ссылки на внешние сервисы, скам, фишинг.
   - Бессвязный бред, машинный спам, случайный набор букв, не имеющий отношения к отзыву о сервисе.

ПРАВИЛО ПРИНЯТИЯ РЕШЕНИЯ:
- Если отзыв содержит нецензурную лексику, рекламу, спам, угрозы или нарушает законы РФ: выбери "Отказ" (VIOLATION).
- Если отзыв является адекватным пользовательским мнением (позитивным, нейтральным или конструктивной критикой без оскорблений и спама): выбери "Согласие" (OK).`;

/**
 * Direct AI Moderator for blog/social comments via ProTalk Function 763 API.
 * Uses its own system prompt from the database (scenario_key: 'comment_moderator').
 * Directly queries https://api.pro-talk.ru/api/v1.0/run_function with function_id 763.
 * Logs API decision, token usage, and ruble costs to the PostgreSQL 'logs' table.
 */
export async function runProTalkModeratorForComment(comment: {
  text: string;
  authorUserId?: string;
  postId?: string;
  authorName?: string;
}): Promise<{ ok: boolean; reason?: string }> {
  const rawText = String(comment.text || '').trim();
  if (!rawText) return { ok: true };

  const cleanUid = (comment.authorUserId && comment.authorUserId !== 'me' && comment.authorUserId !== 'unknown')
    ? String(comment.authorUserId)
    : '16926299042';
  const moderatorChatId = `iismm_comment_moderator_${cleanUid}_${Date.now()}`;

  try {
    const settings = DB.getSettings();
    const protalkBotId = settings?.protalkBotId?.trim() || process.env.PROTALK_BOT_ID || '66275';
    const protalkBotToken = settings?.protalkBotToken?.trim() || process.env.PROTALK_BOT_TOKEN || 'GaycdyJeSzd3Jja0E2S9jVTQiekUVkrE';

    // Retrieve instruction prompt from database system_prompts table, fallback to default
    const dbPrompt = DB.getSystemPromptByKey('comment_moderator');
    const instructionPrompt = (dbPrompt?.promptText?.trim()) || DEFAULT_COMMENT_MODERATION_INSTRUCTION;

    let logUrl = (settings?.moderationLogUrl !== undefined ? settings.moderationLogUrl : '').trim();
    if (logUrl === '' && settings?.moderationLogUrl === undefined) {
      logUrl = 'https://docs.google.com/spreadsheets/d/1C04sirbTrOfW4aj70PLM4xzSri1UYPDlH7NKH8Z2_9A/edit?usp=sharing';
    }

    const argumentsPayload: Record<string, any> = {
      text: rawText.slice(0, 30000),
      instruction: instructionPrompt,
      options: 'Отказ::VIOLATION;;Согласие::OK',
      decision_type: 'choice',
      debug: false,
      log_chat_id: moderatorChatId
    };

    if (logUrl) {
      argumentsPayload.log_url = logUrl;
    }

    const payload = {
      function_id: 763,
      functions_base_id: 'appkq3HrzrxYxoAV8',
      bot_id: Number(protalkBotId) || 66275,
      bot_token: protalkBotToken,
      arguments: argumentsPayload
    };

    const res = await fetch('https://api.pro-talk.ru/api/v1.0/run_function', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15000)
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Function 763 returned status ${res.status}: ${errText}`);
    }

    const data = await res.json();
    const selected = data?.result?.selected || data?.result?.raw_decision?.choice;
    const otkazProb = Number(data?.result?.probabilities?.['Отказ'] ?? data?.result?.raw_decision?.probabilities?.['Отказ'] ?? 0);
    const soglasieProb = Number(data?.result?.probabilities?.['Согласие'] ?? data?.result?.raw_decision?.probabilities?.['Согласие'] ?? 0);

    const isViolation = (
      selected === 'Отказ' ||
      selected === 'VIOLATION' ||
      String(selected || '').toLowerCase().includes('отказ') ||
      otkazProb > 0.5
    );

    const isApproved = !isViolation;
    // Moderation coefficient: multiply tokens by 2 per user requirement
    const rawTokens = Number(data?.usage?.total_tokens || 10);
    const tokensUsed = rawTokens * 2;
    const costPerTokenRub = Number(settings?.costPerTokenRub || 0.001);
    const costRub = Number((tokensUsed * costPerTokenRub).toFixed(4));

    const { insertModerationLog } = await import('./db/postgres');
    insertModerationLog({
      level: isApproved ? 'info' : 'warn',
      message: isApproved
        ? `[Модерация 763] Комментарий к публикации одобрен (Согласие / OK). Токенов: ${tokensUsed} (${costRub} ₽)`
        : `[Модерация 763] Комментарий к публикации отклонен (Отказ / VIOLATION). Токенов: ${tokensUsed} (${costRub} ₽)`,
      details: JSON.stringify({
        context: 'post_comment',
        post_id: comment.postId,
        author: comment.authorName,
        function_id: 763,
        decision: isApproved ? 'OK' : 'VIOLATION',
        selected,
        probabilities: { 'Отказ': otkazProb, 'Согласие': soglasieProb },
        tokens_used: tokensUsed,
        cost_rub: costRub,
        preview: rawText.slice(0, 150)
      }),
      tokens_used: tokensUsed,
      cost_rub: costRub,
      chat_id: comment.postId ? `post_${comment.postId}` : '',
      user_id: cleanUid,
      function_id: 763,
      decision: isApproved ? 'OK' : 'VIOLATION'
    });

    if (isViolation) {
      console.warn(`[AI Moderator 763] Comment by ${comment.authorName || cleanUid} for post ${comment.postId} was flagged as VIOLATION.`);
      return { ok: false, reason: 'VIOLATION' };
    }

    return { ok: true };
  } catch (err: any) {
    console.warn('[AI Moderator 763 Warning] Could not complete comment check:', err);
    try {
      const { insertModerationLog } = await import('./db/postgres');
      insertModerationLog({
        level: 'error',
        message: `[Модерация 763 Ошибка комментариев]: ${err?.message || 'Ошибка вызова функции'}`,
        details: JSON.stringify({
          error: String(err?.message || err),
          context: 'post_comment',
          post_id: comment.postId,
          user_id: cleanUid,
          preview: rawText.slice(0, 100)
        }),
        tokens_used: 0,
        cost_rub: 0,
        chat_id: comment.postId ? `post_${comment.postId}` : '',
        user_id: cleanUid,
        function_id: 763,
        decision: 'ERROR_FALLBACK'
      });
    } catch (logErr) {}
    // Fallback to allow if moderation service is temporarily down
    return { ok: true };
  }
}

/**
 * Direct AI Moderator for landing page reviews via ProTalk Function 763 API.
 * Uses its own system prompt from the database (scenario_key: 'review_moderator').
 * Directly queries https://api.pro-talk.ru/api/v1.0/run_function with function_id 763.
 * Logs API decision, token usage, and ruble costs to the PostgreSQL 'logs' table.
 */
export async function runProTalkModeratorForReview(review: {
  text: string;
  name?: string;
  rating?: number;
}): Promise<{ ok: boolean; reason?: string }> {
  const rawText = String(review.text || '').trim();
  if (!rawText) return { ok: true };

  const moderatorChatId = `iismm_review_moderator_${Date.now()}`;

  try {
    const settings = DB.getSettings();
    const protalkBotId = settings?.protalkBotId?.trim() || process.env.PROTALK_BOT_ID || '66275';
    const protalkBotToken = settings?.protalkBotToken?.trim() || process.env.PROTALK_BOT_TOKEN || 'GaycdyJeSzd3Jja0E2S9jVTQiekUVkrE';

    // Retrieve instruction prompt from database system_prompts table, fallback to default
    const dbPrompt = DB.getSystemPromptByKey('review_moderator');
    const instructionPrompt = (dbPrompt?.promptText?.trim()) || DEFAULT_REVIEW_MODERATION_INSTRUCTION;

    let logUrl = (settings?.moderationLogUrl !== undefined ? settings.moderationLogUrl : '').trim();
    if (logUrl === '' && settings?.moderationLogUrl === undefined) {
      logUrl = 'https://docs.google.com/spreadsheets/d/1C04sirbTrOfW4aj70PLM4xzSri1UYPDlH7NKH8Z2_9A/edit?usp=sharing';
    }

    const argumentsPayload: Record<string, any> = {
      text: `Имя автора: ${review.name || 'Аноним'}\nОценка: ${review.rating || 5} из 5\nТекст отзыва: ${rawText}`.slice(0, 30000),
      instruction: instructionPrompt,
      options: 'Отказ::VIOLATION;;Согласие::OK',
      decision_type: 'choice',
      debug: false,
      log_chat_id: moderatorChatId
    };

    if (logUrl) {
      argumentsPayload.log_url = logUrl;
    }

    const payload = {
      function_id: 763,
      functions_base_id: 'appkq3HrzrxYxoAV8',
      bot_id: Number(protalkBotId) || 66275,
      bot_token: protalkBotToken,
      arguments: argumentsPayload
    };

    const res = await fetch('https://api.pro-talk.ru/api/v1.0/run_function', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15000)
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Function 763 returned status ${res.status}: ${errText}`);
    }

    const data = await res.json();
    const selected = data?.result?.selected || data?.result?.raw_decision?.choice;
    const otkazProb = Number(data?.result?.probabilities?.['Отказ'] ?? data?.result?.raw_decision?.probabilities?.['Отказ'] ?? 0);
    const soglasieProb = Number(data?.result?.probabilities?.['Согласие'] ?? data?.result?.raw_decision?.probabilities?.['Согласие'] ?? 0);

    const isViolation = (
      selected === 'Отказ' ||
      selected === 'VIOLATION' ||
      String(selected || '').toLowerCase().includes('отказ') ||
      otkazProb > 0.5
    );

    const isApproved = !isViolation;
    // Moderation coefficient: multiply tokens by 2 per user requirement
    const rawTokens = Number(data?.usage?.total_tokens || 10);
    const tokensUsed = rawTokens * 2;
    const costPerTokenRub = Number(settings?.costPerTokenRub || 0.001);
    const costRub = Number((tokensUsed * costPerTokenRub).toFixed(4));

    const { insertModerationLog } = await import('./db/postgres');
    insertModerationLog({
      level: isApproved ? 'info' : 'warn',
      message: isApproved
        ? `[Модерация 763] Отзыв лендинга одобрен (Согласие / OK). Токенов: ${tokensUsed} (${costRub} ₽)`
        : `[Модерация 763] Отзыв лендинга отклонен (Отказ / VIOLATION). Токенов: ${tokensUsed} (${costRub} ₽)`,
      details: JSON.stringify({
        context: 'landing_review',
        author: review.name,
        rating: review.rating,
        function_id: 763,
        decision: isApproved ? 'OK' : 'VIOLATION',
        selected,
        probabilities: { 'Отказ': otkazProb, 'Согласие': soglasieProb },
        tokens_used: tokensUsed,
        cost_rub: costRub,
        preview: rawText.slice(0, 150)
      }),
      tokens_used: tokensUsed,
      cost_rub: costRub,
      chat_id: 'landing_reviews',
      user_id: 'landing_visitor',
      function_id: 763,
      decision: isApproved ? 'OK' : 'VIOLATION'
    });

    if (isViolation) {
      console.warn(`[AI Moderator 763] Landing review by ${review.name} was flagged as VIOLATION.`);
      return { ok: false, reason: 'VIOLATION' };
    }

    return { ok: true };
  } catch (err: any) {
    console.warn('[AI Moderator 763 Warning] Could not complete review check:', err);
    try {
      const { insertModerationLog } = await import('./db/postgres');
      insertModerationLog({
        level: 'error',
        message: `[Модерация 763 Ошибка отзывов]: ${err?.message || 'Ошибка вызова функции'}`,
        details: JSON.stringify({
          error: String(err?.message || err),
          context: 'landing_review',
          author: review.name,
          preview: rawText.slice(0, 100)
        }),
        tokens_used: 0,
        cost_rub: 0,
        chat_id: 'landing_reviews',
        user_id: 'landing_visitor',
        function_id: 763,
        decision: 'ERROR_FALLBACK'
      });
    } catch (logErr) {}
    // Fallback to allow if moderation service is temporarily down
    return { ok: true };
  }
}

/**
 * AI Moderator for selection channel promo texts via ProTalk Function 763 API.
 * Rules: Exclude spam and links checks (links/self-promo allowed).
 * Focus strictly on: no profanity/mats, compliance with RF legislation, and topic/category suitability.
 */
export async function moderateSelectionTextWith763(params: {
  text: string;
  categories: string[];
  channelName: string;
  channelUsername?: string;
  userId?: string;
}): Promise<{ ok: boolean; reason?: string; selected?: string; details?: any }> {
  const rawText = String(params.text || '').trim();
  if (!rawText) {
    return { ok: false, reason: 'Текст описания канала не может быть пустым' };
  }

  const cleanUid = params.userId ? String(params.userId) : '16926299042';
  const moderatorChatId = `iismm_sel_mod_${cleanUid}_${Date.now()}`;
  const catsStr = (params.categories || []).join(', ') || 'Общая тематика';

  const instructionPrompt = `Ты — строгий ИИ-модератор рекламных описаний каналов для взаимной подборки.
Категории подборки: ${catsStr}.
Канал: ${params.channelName} (${params.channelUsername || ''}).
ВАЖНОЕ ПРАВИЛО: ИСКЛЮЧИ проверку на спам и ссылки! Ссылки на Telegram-каналы, ботов, сайты и рекламные формулировки РАЗРЕШЕНЫ и являются нормой.
ПРОВЕРЯЙ ТОЛЬКО:
1) Отсутствие нецензурной лексики, мата, грубых оскорблений и токсичности.
2) Полное соответствие законодательству РФ: категорический запрет пропаганды наркотиков, оружия, порнографии, казино без лицензий, мошенничества, экстремизма.
3) Адекватность и соответствие описания заявленным категориям подборки (${catsStr}).
Если текст чист от мата, законен и подходит подборке — выбирай "Согласие".
Если в тексте мат, нарушение законов или категорически неподходящая тема — выбирай "Отказ".`;

  try {
    const settings = DB.getSettings();
    const protalkBotId = settings?.protalkBotId?.trim() || process.env.PROTALK_BOT_ID || '66275';
    const protalkBotToken = settings?.protalkBotToken?.trim() || process.env.PROTALK_BOT_TOKEN || 'GaycdyJeSzd3Jja0E2S9jVTQiekUVkrE';

    let logUrl = (settings?.moderationLogUrl !== undefined ? settings.moderationLogUrl : '').trim();
    if (logUrl === '' && settings?.moderationLogUrl === undefined) {
      logUrl = 'https://docs.google.com/spreadsheets/d/1C04sirbTrOfW4aj70PLM4xzSri1UYPDlH7NKH8Z2_9A/edit?usp=sharing';
    }

    const argumentsPayload: Record<string, any> = {
      text: rawText.slice(0, 1000),
      instruction: instructionPrompt,
      options: 'Отказ::VIOLATION;;Согласие::OK',
      decision_type: 'choice',
      debug: false,
      log_chat_id: moderatorChatId
    };

    if (logUrl) {
      argumentsPayload.log_url = logUrl;
    }

    const payload = {
      function_id: 763,
      functions_base_id: 'appkq3HrzrxYxoAV8',
      bot_id: Number(protalkBotId) || 66275,
      bot_token: protalkBotToken,
      arguments: argumentsPayload
    };

    const res = await fetch('https://api.pro-talk.ru/api/v1.0/run_function', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15000)
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Function 763 returned status ${res.status}: ${errText}`);
    }

    const data = await res.json();
    const selected = data?.result?.selected || data?.result?.raw_decision?.choice;
    const otkazProb = Number(data?.result?.probabilities?.['Отказ'] ?? data?.result?.raw_decision?.probabilities?.['Отказ'] ?? 0);
    const soglasieProb = Number(data?.result?.probabilities?.['Согласие'] ?? data?.result?.raw_decision?.probabilities?.['Согласие'] ?? 0);

    const isViolation = (
      selected === 'Отказ' ||
      selected === 'VIOLATION' ||
      String(selected || '').toLowerCase().includes('отказ') ||
      otkazProb > 0.5
    );

    const isApproved = !isViolation;
    const rawTokens = Number(data?.usage?.total_tokens || 12);
    const tokensUsed = rawTokens * 2;
    const costPerTokenRub = Number(settings?.costPerTokenRub || 0.001);
    const costRub = Number((tokensUsed * costPerTokenRub).toFixed(4));

    try {
      const { insertModerationLog } = await import('./db/postgres');
      insertModerationLog({
        level: isApproved ? 'info' : 'warn',
        message: isApproved
          ? `[Модерация 763] Текст канала ${params.channelName} для подборки одобрен (Согласие / OK). Токенов: ${tokensUsed} (${costRub} ₽)`
          : `[Модерация 763] Текст канала ${params.channelName} для подборки отклонен (Отказ / VIOLATION). Токенов: ${tokensUsed} (${costRub} ₽)`,
        details: JSON.stringify({
          context: 'selection_channel_promo',
          channel: params.channelName,
          categories: params.categories,
          decision: isApproved ? 'OK' : 'VIOLATION',
          selected,
          probabilities: { 'Отказ': otkazProb, 'Согласие': soglasieProb },
          tokens_used: tokensUsed,
          cost_rub: costRub,
          preview: rawText.slice(0, 150)
        }),
        tokens_used: tokensUsed,
        cost_rub: costRub,
        chat_id: moderatorChatId,
        user_id: cleanUid,
        function_id: 763,
        decision: isApproved ? 'OK' : 'VIOLATION'
      });
    } catch (logErr) {}

    if (isViolation) {
      return { 
        ok: false, 
        reason: 'Текст отклонен нейромодератором (Функция 763): обнаружены недопустимые выражения, мат, нарушение законодательства или несоответствие категории подборки.',
        selected,
        details: { otkazProb, soglasieProb }
      };
    }

    return { ok: true, selected };
  } catch (err: any) {
    console.warn('[AI Moderator 763 Warning] Selection text check error:', err);
    // Fallback: check basic profanity filter if API request failed
    const lower = rawText.toLowerCase();
    const badWords = ['хуй', 'пизд', 'ебать', 'ебан', 'бляд', 'сука', 'мудак', 'закладк', 'наркот', 'оружие'];
    const hasBadWord = badWords.some(bw => lower.includes(bw));
    if (hasBadWord) {
      return {
        ok: false,
        reason: 'Текст отклонен: обнаружены недопустимые выражения или нецензурная лексика.'
      };
    }
    return { ok: true, selected: 'FALLBACK_OK' };
  }
}


