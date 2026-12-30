import type { InfopovodItem, InfopovodRecurrence } from './russianHolidaysSeed';

const MONTHS_GENITIVE_RU = [
  'января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
  'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'
];

const WEEKDAY_SHORT_RU: Record<number, string> = {
  1: 'Пн',
  2: 'Вт',
  3: 'Ср',
  4: 'Чт',
  5: 'Пт',
  6: 'Сб',
  0: 'Вс'
};

export const WEEKDAY_ORDER_MON_FIRST = [1, 2, 3, 4, 5, 6, 0];

/**
 * Rule text inserted into prompts when the user enables the
 * "Native advertising (Telegram RF Jan 1 rule)" checkbox.
 */
export const NATIVE_AD_NO_CTA_RULE_TEXT = [
  'ОГРАНИЧЕНИЕ ПО РЕКЛАМЕ В TELEGRAM В РФ (С 1 ЯНВАРЯ):',
  'Явная реклама запрещена — подавай любые упоминания сервисов, каналов, продуктов и ссылок исключительно нативно, органично и от лица живого опыта.',
  'СТРОГО БЕЗ прямых призывов к действию (нельзя писать «переходи», «подпишись», «купи», «закажи», «жми», «узнай», «регистрируйся», «кликай», «ставь лайк», «забирай») и БЕЗ повелительного наклонения глаголов.',
  'Вместо приказов используй нейтральное повествование и спокойное описание (например: «подробный разбор вышел здесь», «всю подборку можно найти по ссылке», «удобный инструмент, который сэкономил время», «детали собраны на странице»).',
  'Это правило обязательно соблюдается как в основном тексте поста, так и в подписях к ссылкам, гиперссылкам и текстам кнопок.'
].join(' ');

export function buildNativeAdRuleSuffix(enabled: boolean): string {
  return enabled ? NATIVE_AD_NO_CTA_RULE_TEXT : '';
}

export function getTodayDateIsoMsk(reference: Date = new Date()): string {
  const mskMs = reference.getTime() + 3 * 60 * 60 * 1000;
  return new Date(mskMs).toISOString().slice(0, 10);
}

export function isValidIsoDate(val: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(val || '').trim());
}

export function isValidMonthDay(val: string): boolean {
  return /^\d{2}-\d{2}$/.test(String(val || '').trim());
}

/** Normalizes either 'YYYY-MM-DD' or 'MM-DD' into 'MM-DD' (for yearly events without year). */
export function toMonthDay(val: string): string {
  const clean = String(val || '').trim();
  if (isValidMonthDay(clean)) return clean;
  if (isValidIsoDate(clean)) return clean.slice(5, 10);
  return '';
}

/** Parses 'MM-DD' or 'YYYY-MM-DD' into "25 декабря" (NO year). */
export function formatMonthDayRu(raw: string): string {
  const md = toMonthDay(raw);
  if (!md) return raw;
  const [mStr, dStr] = md.split('-');
  const mIdx = Number(mStr) - 1;
  const day = Number(dStr);
  if (!Number.isFinite(day) || mIdx < 0 || mIdx > 11) return md;
  return `${day} ${MONTHS_GENITIVE_RU[mIdx]}`;
}

export function formatInfopovodDateRu(dateIso: string): string {
  const clean = String(dateIso || '').trim().slice(0, 10);
  if (isValidMonthDay(clean)) return formatMonthDayRu(clean);
  const parts = clean.split('-');
  if (parts.length !== 3) return clean;
  return `${parts[2]}.${parts[1]}.${parts[0]}`;
}

export function parseRecurrenceDays(raw: string): number[] {
  return Array.from(
    new Set(
      String(raw || '')
        .split(/[,\s]+/)
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isInteger(n) && n >= 0 && n <= 6)
    )
  ).sort((a, b) => WEEKDAY_ORDER_MON_FIRST.indexOf(a) - WEEKDAY_ORDER_MON_FIRST.indexOf(b));
}

export function formatRecurrenceBadgeRu(recurrence: InfopovodRecurrence): string {
  switch (recurrence) {
    case 'yearly':
      return 'Ежегодно';
    case 'weekly':
      return 'Еженедельно';
    case 'monthly':
      return 'Ежемесячно';
    case 'daily':
      return 'Ежедневно';
    default:
      return 'Единоразово';
  }
}

export function formatInfopovodPeriodLabel(item: Pick<InfopovodItem, 'recurrence' | 'startDate' | 'endDate' | 'recurrenceDays'>): string {
  const rec: InfopovodRecurrence = item.recurrence || 'once';
  if (rec === 'daily') return 'Каждый день';
  if (rec === 'weekly') {
    const days = parseRecurrenceDays(item.recurrenceDays);
    if (days.length === 0) return 'Еженедельно (дни не выбраны)';
    return `Каждую неделю: ${days.map((d) => WEEKDAY_SHORT_RU[d]).join(', ')}`;
  }
  if (rec === 'monthly') {
    const s = Math.max(1, Math.min(31, Number(item.startDate || 1)));
    const e = Math.max(1, Math.min(31, Number(item.endDate || s)));
    return s === e
      ? `Каждый месяц: ${s} числа`
      : `Каждый месяц: с ${s} по ${e} число`;
  }
  if (rec === 'yearly') {
    const sMd = toMonthDay(item.startDate);
    const eMd = toMonthDay(item.endDate) || sMd;
    if (!sMd) return 'Ежегодно';
    return sMd === eMd
      ? `${formatMonthDayRu(sMd)} (каждый год)`
      : `с ${formatMonthDayRu(sMd)} по ${formatMonthDayRu(eMd)} (каждый год)`;
  }
  // once
  if (item.startDate && item.endDate) {
    return item.startDate === item.endDate
      ? formatInfopovodDateRu(item.startDate)
      : `с ${formatInfopovodDateRu(item.startDate)} по ${formatInfopovodDateRu(item.endDate)}`;
  }
  return formatInfopovodDateRu(item.startDate || item.endDate || '');
}

export function formatInfopovodEndBadge(item: Pick<InfopovodItem, 'recurrence' | 'startDate' | 'endDate' | 'recurrenceDays'>): string {
  const rec: InfopovodRecurrence = item.recurrence || 'once';
  if (rec === 'daily') return 'ежедневно';
  if (rec === 'weekly') {
    const days = parseRecurrenceDays(item.recurrenceDays);
    return days.length > 0 ? days.map((d) => WEEKDAY_SHORT_RU[d]).join(', ') : 'еженедельно';
  }
  if (rec === 'monthly') {
    const e = Math.max(1, Math.min(31, Number(item.endDate || item.startDate || 1)));
    return `до ${e} числа`;
  }
  if (rec === 'yearly') {
    const eMd = toMonthDay(item.endDate) || toMonthDay(item.startDate);
    return eMd ? `до ${formatMonthDayRu(eMd)}` : 'ежегодно';
  }
  return item.endDate ? `до ${formatInfopovodDateRu(item.endDate)}` : '';
}

/**
 * Checks whether an infopovod matches a given calendar date (`YYYY-MM-DD`).
 * Ignores `enabled` when `options.ignoreEnabled === true` (useful for calendar preview).
 */
export function doesInfopovodMatchDate(
  item: InfopovodItem,
  dateIso: string,
  options?: { ignoreEnabled?: boolean }
): boolean {
  if (!item) return false;
  if (!options?.ignoreEnabled && !item.enabled) return false;
  const target = isValidIsoDate(dateIso) ? dateIso.trim() : getTodayDateIsoMsk();
  const rec: InfopovodRecurrence = item.recurrence || 'once';

  if (rec === 'daily') return true;

  if (rec === 'weekly') {
    const [y, m, d] = target.split('-').map(Number);
    const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    const days = parseRecurrenceDays(item.recurrenceDays);
    return days.includes(weekday);
  }

  if (rec === 'monthly') {
    const dayOfMonth = Number(target.slice(8, 10));
    const s = Math.max(1, Math.min(31, Number(item.startDate || 1)));
    const e = Math.max(1, Math.min(31, Number(item.endDate || s)));
    if (s <= e) return dayOfMonth >= s && dayOfMonth <= e;
    // Wrapping across month end (e.g. 28 -> 3)
    return dayOfMonth >= s || dayOfMonth <= e;
  }

  if (rec === 'yearly') {
    const targetMd = target.slice(5, 10);
    const sMd = toMonthDay(item.startDate);
    const eMd = toMonthDay(item.endDate) || sMd;
    if (!sMd) return false;
    if (sMd <= eMd) return targetMd >= sMd && targetMd <= eMd;
    // Wrapping across New Year (e.g. 12-25 -> 01-08)
    return targetMd >= sMd || targetMd <= eMd;
  }

  // once
  const start = String(item.startDate || '').trim().slice(0, 10);
  const end = String(item.endDate || start).trim().slice(0, 10);
  if (!isValidIsoDate(start) || !isValidIsoDate(end)) return false;
  return start <= target && target <= end;
}

/**
 * Returns enabled infopovods matching `dateIso`, sorted cleanly.
 */
export function getActiveInfopovods(
  items: InfopovodItem[],
  dateIso: string = getTodayDateIsoMsk(),
  options?: { ignoreEnabled?: boolean }
): InfopovodItem[] {
  if (!Array.isArray(items) || items.length === 0) return [];
  const target = isValidIsoDate(dateIso) ? dateIso.trim() : getTodayDateIsoMsk();

  return items
    .filter((item) => doesInfopovodMatchDate(item, target, options))
    .sort((a, b) => {
      if (a.enabled !== b.enabled) return a.enabled ? -1 : 1;
      const orderCmp = (a.sortOrder || 0) - (b.sortOrder || 0);
      if (orderCmp !== 0) return orderCmp;
      return a.title.localeCompare(b.title, 'ru');
    });
}

/**
 * Builds the prompt instruction block injected into ALL text and image generation prompts
 * when one or more infopovods are active on the current date.
 */
export function buildInfopovodPromptSuffix(
  activeItems: InfopovodItem[],
  target: 'text' | 'image'
): string {
  if (!Array.isArray(activeItems) || activeItems.length === 0) return '';

  const lines = activeItems.map((item, idx) => {
    const period = formatInfopovodPeriodLabel(item);
    const desc = String(item.description || '').trim();
    return `${idx + 1}. «${item.title.trim()}» (${period})${desc ? ` — ${desc}` : ''}`;
  });

  if (target === 'image') {
    return [
      '',
      'АКТУАЛЬНЫЙ ИНФОПОВОД (ОБЯЗАТЕЛЬНО УЧИТЫВАТЬ В ВИЗУАЛЕ):',
      ...lines,
      'Органично вплети атмосферу, настроение, сезонные акценты, цветовую палитру и уместные символические детали этого инфоповода (или всех перечисленных пересекающихся инфоповодов) в композицию, фон, освещение и детали изображения, сохраняя главную тему публикации.',
      ''
    ].join('\n');
  }

  return [
    '',
    'АКТУАЛЬНЫЙ ИНФОПОВОД (ОБЯЗАТЕЛЬНО УЧИТЫВАТЬ В ТЕКСТЕ):',
    ...lines,
    'Естественно и уместно учти этот инфоповод (или все перечисленные пересекающиеся инфоповоды) в подаче, тоне, образах и акцентах текста публикации, сохраняя основную тему и пользу поста. Вплетай контекст инфоповода живо и органично.',
    ''
  ].join('\n');
}
