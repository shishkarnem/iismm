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
import { truncateToLastSentenceFit } from '../shared/humanPrompts/sentenceClamp';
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
import { buildAiDedupSignature, runWithAiHourlyDedup } from './notifications/aiCallDedupGuard';
import { pickRandomMorningTimeMsk } from '../utils/schedule/morningTimeRandomizer';
import { moderateImagePromptWith763 } from './protalk/protalkModeration';
import {
  condenseTextSemanticallyIfOverLimit,
  enforceTelegramHardCeiling,
  extractExpectedFooterFromExample
} from './protalk/semanticLengthGuard';
import { getPromptInfopovodVars } from './infopovods/infopovodService';

export interface ProTalkResponse {
  title: string;
  content: string;
  imagePrompt?: string;
}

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
  const topicInfoVars = await getPromptInfopovodVars(options?.userId, 'text');
  const renderedUserPrompt = renderPromptTemplate(promptRecord.user_prompt_template, {
    topic_category: topicCategory,
    history_days_limit: historyDaysLimit,
    history_count: cleanPubs.length,
    history_titles: historyTitles,
    upstream_context: String(options?.upstreamContext || '').replace(/\s+/g, ' ').trim().slice(0, 160),
    infopovod_block: topicInfoVars.infopovod_block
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
  return text.replace(/\\([_*\\[\]()~`>#+\-=|{}.!\\])/g, '$1');
}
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
    hardCeiling?: number;
    hasMediaCaption?: boolean;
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
  const isCompactMediaCaption =
    extraParams?.hasMediaCaption !== undefined
      ? Boolean(extraParams.hasMediaCaption)
      : maxCharsVal <= 1024;
  let minCharsVal =
    extraParams?.minChars !== undefined && extraParams?.minChars !== null && Number(extraParams.minChars) > 0
      ? Math.min(maxCharsVal, Math.max(100, Number(extraParams.minChars)))
      : Math.round(maxCharsVal * 0.8);
  if (!(extraParams?.minChars && Number(extraParams.minChars) > 0)) {
    if (maxCharsVal <= 500) minCharsVal = Math.max(180, Math.round(maxCharsVal * 0.55));
    else if (maxCharsVal <= 1024) minCharsVal = Math.max(350, Math.min(600, Math.round(maxCharsVal * 0.6)));
    else if (maxCharsVal <= 2000) minCharsVal = Math.min(maxCharsVal, Math.max(600, Math.round(maxCharsVal * 0.78)));
    else if (maxCharsVal <= 2500) minCharsVal = Math.min(maxCharsVal, Math.max(1000, Math.round(maxCharsVal * 0.78)));
    else if (maxCharsVal <= 4096) minCharsVal = Math.min(maxCharsVal, Math.max(1600, Math.round(maxCharsVal * 0.78)));
    else minCharsVal = Math.min(maxCharsVal, Math.max(2000, Math.round(maxCharsVal * 0.78)));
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
  minCharsVal = Math.min(maxCharsVal, Math.max(100, minCharsVal));

  const currentTextVal = extraParams?.currentText?.trim() || '';
  const rawStyleParam = String(extraParams?.postStyle || '').trim();
  const isNoneStyle = !rawStyleParam || rawStyleParam.toLowerCase() === 'не выбрано';
  const styleVal = isNoneStyle
    ? 'Не выбрано (свободный формат)'
    : rawStyleParam;
  const styleDescVal = isNoneStyle
    ? String(extraParams?.styleDesc || '').trim()
    : String(extraParams?.styleDesc || '').trim() || 'Экспертный и увлекательный стиль';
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

  const prokhorInfoVars = await getPromptInfopovodVars(extraParams?.userId, 'text');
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
    image_prompt_max_chars: imagePromptMaxChars,
    infopovod_block: prokhorInfoVars.infopovod_block,
    native_ad_rule: prokhorInfoVars.native_ad_rule
  });
  const fallbackExtras = [
    prokhorInfoVars.infopovod_block && !promptRecord.user_prompt_template.includes('infopovod_block')
      ? prokhorInfoVars.infopovod_block
      : '',
    prokhorInfoVars.native_ad_rule && !promptRecord.user_prompt_template.includes('native_ad_rule')
      ? prokhorInfoVars.native_ad_rule
      : ''
  ]
    .filter(Boolean)
    .join('\n\n');
  const promptTemplate = [
    combineSystemAndUserPrompt(promptRecord.system_prompt, renderedUserPrompt),
    fallbackExtras
  ]
    .filter(Boolean)
    .join('\n\n');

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

      // Upper-bound platform ceiling & fixed-footer integrity guard (soft maxChars is handled semantically by AI)
      if (!extraParams?.deferBudgetGuard) {
        const telegramHardLimit = extraParams?.hardCeiling
          ? Math.max(200, Number(extraParams.hardCeiling))
          : isRichFormat
          ? 32000
          : isCompactMediaCaption
          ? 1024
          : 4096;

        const expectedFooter = !isRichFormat
          ? extractExpectedFooterFromExample(String(extraParams?.beautyVars?.exampleSection || ''))
          : '';

        parsedContent = await condenseTextSemanticallyIfOverLimit({
          text: parsedContent,
          format: isRichFormat ? 'rich' : 'v2',
          targetMaxChars: maxCharsVal,
          hardLimit: telegramHardLimit,
          expectedFooter,
          extraNotes: extraParams?.beautyVars?.extraWishes,
          invokeAi: (condensePrompt) =>
            callProTalkBotApi(condensePrompt, protalkBotId, protalkBotToken, userChatId, {
              signal: extraParams?.signal
            }),
          normalizeOutput: (rawStr) =>
            sanitizeSlopCliches(normalizeCandidateContent(rawStr, resolvedParsedTitle)),
          signal: extraParams?.signal
        });

        parsedContent = enforceTelegramHardCeiling({
          text: parsedContent,
          format: isRichFormat ? 'rich' : 'v2',
          hardLimit: telegramHardLimit,
          expectedFooter
        });
      }

      // Clean and cap image prompt according to downstream model capacity (up to 5000 for 791 GPT / 818 Muse / 826 Flux, ~450-500 otherwise)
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
  fromDedupCache?: boolean;
}> {
  const {
    prompt, aspectRatio = '16:9', outputFormat = 'png', userId = '16926299042',
    model = 'flux', skipGallerySave = false, skipHiddenRule = false, hostProtocol, signal
  } = options;

  throwIfAborted(signal);
  const { formatImageLogChatId, persistGeneratedImageToGallery } = await import('./image-gen/persistGeneratedImageToGallery');
  const settings = DB.getSettings();
  const protalkBotId = settings?.protalkBotId?.trim() || process.env.PROTALK_BOT_ID || '66275';
  const protalkBotToken = settings?.protalkBotToken?.trim() || process.env.PROTALK_BOT_TOKEN || 'GaycdyJeSzd3Jja0E2S9jVTQiekUVkrE';
  const effectiveLogChatId = formatImageLogChatId(621, userId);
  const effectiveLogUrl = options.logUrl || settings?.moderationLogUrl || 'https://docs.google.com/spreadsheets/d/1C04sirbTrOfW4aj70PLM4xzSri1UYPDlH7NKH8Z2_9A/edit?usp=sharing';

  const mod621 = await moderateImagePromptWith763({ prompt: String(prompt || '').trim(), userId, context: 'func_621' });
  if (!mod621.ok) {
    throw new ProTalkBotError(mod621.reason || 'Промпт изображения отклонен модератором (Функция 763). Иирки не списаны.', 'MODERATION_763_VIOLATION');
  }

  const { buildResilientNoRetryMessage, getImageGenModelProfile, isFastImageFetchError, shouldNoRetrySlowError } = await import('./image-gen/shared/imageGenProfiles');
  const profile621 = getImageGenModelProfile('func_621');
  console.log(`[ProTalk Function 621] Running image generation for prompt: "${prompt.slice(0, 60)}..." (model: ${model}, chat_id: ${effectiveLogChatId})`);
  const base621Prompt = (prompt || '').replace(/[\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, profile621.maxPromptChars) || 'A beautiful futuristic concept art, high detailed 8k';
  const hiddenRule621 = 'Избегать текста и избегать инфографики.';
  const outbound621Prompt = skipHiddenRule || base621Prompt.toLowerCase().includes('избегать текста и избегать инфографики')
    ? base621Prompt
    : `${base621Prompt.replace(/[.!?\s]+$/, '')}. Обязательное правило: ${hiddenRule621}`;
  const dedupKey621 = buildAiDedupSignature({ fn: 'fn_621', userId, prompt: outbound621Prompt, extra: { aspectRatio, outputFormat, model } });
  const { value: result621, fromDedupCache } = await runWithAiHourlyDedup({
    dedupKey: dedupKey621,
    signal,
    executor: async () => {
      try {
        const payload = {
          function_id: 621, functions_base_id: "appkq3HrzrxYxoAV8", bot_id: Number(protalkBotId) || 66275, bot_token: protalkBotToken,
          arguments: { prompt: outbound621Prompt, aspect_ratio: aspectRatio, output_format: outputFormat, log_url: effectiveLogUrl, log_chat_id: effectiveLogChatId }
        };
        let resData: any = null;
        for (let attempt = 1; attempt <= profile621.maxAttempts; attempt++) {
          throwIfAborted(signal);
          const attemptStartedAt = Date.now();
          const { signal: reqSignal, cleanup } = composeAbortSignal(profile621.timeoutMs, signal);
          try {
            const res = await fetch('https://api.pro-talk.ru/api/v1.0/run_function', {
              method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal: reqSignal
            });
            const elapsedMs = Date.now() - attemptStartedAt;
            if (res.ok) {
              resData = await res.json();
              const fnErr = extractProTalkFunctionError(resData);
              if (fnErr) {
                if (shouldNoRetrySlowError(0, fnErr, elapsedMs, profile621)) {
                  throw new ProTalkBotError(buildResilientNoRetryMessage(profile621, fnErr, elapsedMs), 'GATEWAY_504_NO_RETRY');
                }
                if ((isFastImageFetchError(fnErr) || /502|503|rate limit/i.test(fnErr)) && attempt < profile621.maxAttempts) {
                  await sleepWithSignal(profile621.fastTransientRetryDelayMs, signal);
                  continue;
                }
                throw new ProTalkBotError(`${profile621.label} вернула ошибку: ${fnErr}`, fnErr);
              }
              break;
            }
            const errText = await res.text().catch(() => '');
            const aiErr = isAiErrorResponse(errText);
            if (shouldNoRetrySlowError(res.status, errText, elapsedMs, profile621)) {
              throw new ProTalkBotError(buildResilientNoRetryMessage(profile621, `HTTP ${res.status}`, elapsedMs), 'GATEWAY_504_NO_RETRY');
            }
            if ((res.status === 429 || res.status === 500 || res.status === 502 || res.status === 503) && attempt < profile621.maxAttempts) {
              await sleepWithSignal(profile621.fastTransientRetryDelayMs, signal);
              continue;
            }
            if (aiErr) throw new ProTalkBotError(`${profile621.label} вернула ошибку: HTTP ${res.status} (${aiErr})`, aiErr);
            throw new ProTalkBotError(`${profile621.label} вернула статус ${res.status}`, errText.slice(0, 200));
          } catch (innerErr: any) {
            const elapsedMs = Date.now() - attemptStartedAt;
            if (isScenarioAbortedError(innerErr) || signal?.aborted) { throwIfAborted(signal); throw innerErr; }
            if (innerErr?.rawError === 'GATEWAY_504_NO_RETRY') throw innerErr;
            const errMsg = String(innerErr?.message || '');
            if (innerErr?.name === 'TimeoutError' || innerErr?.name === 'AbortError' || shouldNoRetrySlowError(0, errMsg, elapsedMs, profile621)) {
              throw new ProTalkBotError(buildResilientNoRetryMessage(profile621, errMsg || 'timeout', elapsedMs), 'GATEWAY_504_NO_RETRY');
            }
            if (!isProTalkBotError(innerErr) && /econnreset|fetch failed|network|socket/i.test(errMsg) && attempt < profile621.maxAttempts) {
              await sleepWithSignal(profile621.fastTransientRetryDelayMs, signal);
              continue;
            }
            throw innerErr;
          } finally { cleanup(); }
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
            if (!saved.isPermanent) {
              console.warn('[protalk:621] Generated image not persisted to permanent TGF:', finalPublicUrl.slice(0, 140));
            }
          }

          return {
            imageUrl: finalPublicUrl,
            originalUrl: finalPublicUrl,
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
  });

  return fromDedupCache ? { ...result621, fromDedupCache: true } : result621;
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

  const [neuroplanDbPrompt, neuroInfoVars] = await Promise.all([
    getRequiredScenarioPrompt('neuroplan', 'plan_15_days'),
    getPromptInfopovodVars(userId, 'text')
  ]);
  const renderedNeuroplanUser = renderPromptTemplate(neuroplanDbPrompt.user_prompt_template, {
    idea: idea.trim(),
    style_section: styleSection,
    history_section: historySection.trim(),
    infopovod_block: neuroInfoVars.infopovod_block,
    native_ad_rule: neuroInfoVars.native_ad_rule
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
    const timeStr = pickRandomMorningTimeMsk();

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

export {
  generateImagePromptFromPost,
  generatePollinationsImage,
  generateFluxImage
} from './protalk/protalkLegacyImages';

export {
  DEFAULT_COMMENT_MODERATION_INSTRUCTION,
  DEFAULT_REVIEW_MODERATION_INSTRUCTION,
  runProTalkModeratorForMessage,
  runProTalkModeratorForComment,
  runProTalkModeratorForReview,
  moderateSelectionTextWith763,
  moderateImagePromptWith763
} from './protalk/protalkModeration';
