/**
 * Code-level guard against AI bot greeting / onboarding / conversational filler replies
 * (e.g. "Привет! Я ИИSMM, SMMщик и креатор. Чем займёмся?") so they NEVER pass as post content,
 * trigger ProTalk /restart recovery on transport, or abort scenario cleanly with 0 Iirky charged.
 */

const BOT_NAME_OR_ROLE_RE =
  /(?:ииsmm|ии-?smm|iismm|smm-?щик|smmщик|креатор|прохор|иирка|ассистент|помощник|копирайтер|нейросеть)/i;

const BOT_CONVERSATIONAL_PROMPT_RE =
  /(?:чем\s+займ[её]мся|чем\s+(?:я\s+)?могу\s+(?:тебе\s+|вам\s+)?помочь|с\s+чего\s+начн[её]м|о\s+ч[её]м\s+(?:поговорим|напишем|рассказать|сделаем)|какую\s+задачу\s+(?:разбер[её]м|сделаем|решим)|пришли(?:те)?\s+(?:пост|текст|тему|ссылку|исходник)|скинь(?:те)?\s+(?:пост|текст|тему|исходник)|жду\s+(?:ваш\s+|твой\s+)?(?:текст|пост|тему|исходник|запрос)|готов\s+(?:приступить|помочь|к\s+работе)|подскажи(?:те)?,?\s+(?:какую|что|о\s+ч[её]м))/i;

const GREETING_OPENING_RE =
  /^\s*(?:[👋✨🤖🔥💬]*\s*)?(?:привет(?:ствую)?|здравствуй(?:те)?|добр(?:ое|ый)\s+(?:утро|день|вечер)|хай|хелло)[!.,\s]*/i;

export function stripHtmlAndMarkdownForGuard(raw: string): string {
  return String(raw || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]+\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[`*_~#>]/g, ' ')
    .replace(/[\u200B-\u200D\uFEFF\u00A0]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function detectAiBotGreetingOrFiller(
  rawText: unknown,
  opts?: { sourceLength?: number }
): string | null {
  if (typeof rawText !== 'string') return null;
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  const plain = stripHtmlAndMarkdownForGuard(trimmed);
  if (!plain) return null;

  // 1. Short conversational bot replies / self-introductions (typically <= 380 chars)
  if (plain.length <= 380) {
    const startsWithGreeting = GREETING_OPENING_RE.test(plain);
    const hasBotIdentity = /\bя\s*[—\-:,]?\s*/i.test(plain) && BOT_NAME_OR_ROLE_RE.test(plain);
    const hasBotCallToAction = BOT_CONVERSATIONAL_PROMPT_RE.test(plain);

    // Classic full pattern: "Привет! Я ИИSMM, SMMщик и креатор. Чем займёмся?"
    if (startsWithGreeting && (hasBotIdentity || hasBotCallToAction || plain.length <= 160 && /\?$/.test(plain))) {
      return `Обнаружено служебное приветствие нейросети вместо текста: «${plain.slice(0, 120)}»`;
    }

    // Even without explicit "Привет!", direct bot intro + question
    if (hasBotIdentity && hasBotCallToAction) {
      return `Обнаружена служебная реплика бота вместо контента: «${plain.slice(0, 120)}»`;
    }

    // Pure short prompt asking the user what to do (<= 220 chars)
    if (plain.length <= 220 && hasBotCallToAction && !/\n.*\n/.test(trimmed)) {
      return `Нейросеть задала встречный вопрос вместо создания поста: «${plain.slice(0, 120)}»`;
    }
  }

  // 2. Extreme truncation from a long source post where AI output is tiny conversational filler
  if (opts?.sourceLength && opts.sourceLength >= 400 && plain.length <= 140) {
    if (GREETING_OPENING_RE.test(plain) || BOT_CONVERSATIONAL_PROMPT_RE.test(plain) || BOT_NAME_OR_ROLE_RE.test(plain)) {
      return `Короткий нерелевантный ответ нейросети (${plain.length} симв.) при исходнике ${opts.sourceLength} симв.`;
    }
  }

  return null;
}
