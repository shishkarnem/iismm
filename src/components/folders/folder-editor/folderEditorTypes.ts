import { InlineButton } from '../../../types';

export const TIMEZONE_OPTIONS = [
  { value: 'Europe/Moscow', label: 'UTC+3 (Москва, Санкт-Петербург) - по умолчанию' },
  { value: 'Europe/Kaliningrad', label: 'UTC+2 (Калининград)' },
  { value: 'Europe/Samara', label: 'UTC+4 (Самара)' },
  { value: 'Asia/Yekaterinburg', label: 'UTC+5 (Екатеринбург)' },
  { value: 'Asia/Omsk', label: 'UTC+6 (Омск)' },
  { value: 'Asia/Novosibirsk', label: 'UTC+7 (Новосибирск, Красноярск)' },
  { value: 'Asia/Irkutsk', label: 'UTC+8 (Иркутск)' },
  { value: 'Asia/Yakutsk', label: 'UTC+9 (Якутск)' },
  { value: 'Asia/Vladivostok', label: 'UTC+10 (Владивосток)' },
  { value: 'UTC', label: 'UTC+0 (Гринвич / UTC)' },
  { value: 'Europe/Berlin', label: 'UTC+1 (Берлин, Париж)' }
];

export const REMINDER_OPTIONS = [
  { value: 15, label: 'За 15 минут до публикации' },
  { value: 30, label: 'За 30 минут до публикации' },
  { value: 60, label: 'За 1 час до публикации (рекомендуется)' },
  { value: 120, label: 'За 2 часа до публикации' },
  { value: 180, label: 'За 3 часа до публикации' },
  { value: 360, label: 'За 6 часов до публикации' },
  { value: 720, label: 'За 12 часов до публикации' },
  { value: 1440, label: 'За 24 часа до публикации' }
];

export const BOT_CHECK_OPTIONS = [
  { value: 15, label: 'За 15 минут до старта' },
  { value: 30, label: 'За 30 минут до старта' },
  { value: 60, label: 'За 1 час до старта (рекомендуется)' },
  { value: 120, label: 'За 2 часа до старта' },
  { value: 180, label: 'За 3 часа до старта' }
];

export const QUICK_RULES_TEMPLATES = [
  '48 часов в ленте, 3 часа в топе',
  'Без удаления 72 часа',
  'Взаимная подписка всех каналов',
  'Закреп на 24 часа в канале',
  'Не перекрывать другими постами 2 часа'
];

export function embedImageInRichText(currentText: string, imgUrl: string): string {
  if (!imgUrl || !imgUrl.trim()) return currentText;
  const cleanUrl = imgUrl.trim();
  if (currentText.includes(cleanUrl)) return currentText;
  if (/^https?:\/\//i.test(cleanUrl) && !cleanUrl.includes('localhost') && !cleanUrl.includes('127.0.0.1')) {
    return currentText.trim() ? `![](${cleanUrl})\n\n${currentText.trim()}` : `![](${cleanUrl})`;
  }
  return currentText;
}

export function removeImageFromText(currentText: string, imgUrlToRemove?: string): string {
  if (!currentText) return '';
  if (imgUrlToRemove && imgUrlToRemove.trim()) {
    const escaped = imgUrlToRemove.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return currentText
      .replace(new RegExp(`!\\[[^\\]]*\\]\\(${escaped}\\)\\n?`, 'g'), '')
      .replace(new RegExp(`\\[[\\u200B\\s]*\\]\\(${escaped}\\)\\n?`, 'g'), '')
      .trim();
  }
  return currentText;
}

export function normalizeToRows(raw: any): InlineButton[][] {
  if (!raw || !Array.isArray(raw)) return [];
  if (raw.length === 0) return [];
  if (Array.isArray(raw[0])) {
    return raw as InlineButton[][];
  }
  return [raw as InlineButton[]];
}
