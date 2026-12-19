import { Channel, DayRequest, InlineButton, InlineButtonRow, PostTemplate, User } from '../../../types';
import { hasTitleOrHeadingInBody } from '../../../utils/formatting/postTitleAndTagHelpers';

export const AI_IMAGE_MODELS = [
  {
    id: 'protalk-829',
    name: '829 🍌🍌🍌',
    provider: 'Функция 829 (Nano Banana 3 · 1к · jpg)',
    desc: 'Основная модель: чёткий русский текст и заголовки без капслока, плотный фон jpg и до 14 референсов',
    cost: 8
  },
  {
    id: 'protalk-787',
    name: '787 Free',
    provider: 'Функция 787 Free',
    desc: 'Базовая быстрая бесплатная нейромодель для иллюстраций и обложек постов',
    cost: 0
  },
  {
    id: 'protalk-621',
    name: '621 Grok',
    provider: 'Функция 621 Grok',
    desc: 'Детализированные иллюстрации и художественные сцены',
    cost: 12
  },
  {
    id: 'protalk-826',
    name: '826 Flux',
    provider: 'Функция 826 Flux (1к · low · png)',
    desc: 'Картинки с небольшим количеством текста и точным соответствием промпту на русском, до 10 референсов',
    cost: 7
  },
  {
    id: 'protalk-818',
    name: '818 Muse',
    provider: 'Функция 818 Muse',
    desc: 'Комиксы, надписи на русском, правки до 10 фото, WebP ~2.5 Мп',
    cost: 9
  },
  {
    id: 'protalk-791',
    name: '791 GPT',
    provider: 'Функция 791 GPT',
    desc: 'Инфографика, баблы, надписи на кириллице в любом объеме и до 16 референсов',
    cost: 15
  }
];

export interface PostTelegramEditorProps {
  currentUser?: User | null;
  isTelegramPremium?: boolean;
  telegramId?: number | null;
  dayRequests: DayRequest[];
  templates?: PostTemplate[];
  channels?: Channel[];
  selectedPostId?: string | null;
  initialDayRequestId?: string | null;
  initialNeuroPlanData?: {
    id?: string;
    topic: string;
    title: string;
    prompt: string;
    dayIndex?: number;
    time?: string;
    channels?: string[];
    messageFormat?: 'rich' | 'markdown_v2' | 'v2';
    postStyle?: string;
  } | null;
  initialTakeStyleData?: {
    styleId?: string;
    styleTitle?: string;
    styleCategory?: string;
    stylePrompt?: string;
    structureId?: string;
    scenarioId?: string;
    imageStyleId?: string;
    messageFormat?: 'v2' | 'rich';
    category?: string;
    sourcePostId?: string;
    sourceTitle?: string;
  } | null;
  onClearInitialNeuroPlanData?: () => void;
  onSaveDayRequest: (req: Partial<DayRequest> & { id?: string; styleMeta?: any }) => Promise<any>;
  onDeleteDayRequest?: (id: string) => Promise<void>;
  onPublishToTelegram: (
    title: string,
    text: string,
    postId: string,
    extra?: {
      messageFormat?: 'markdown_v2' | 'v2' | 'html' | 'rich';
      uppercaseHeader?: boolean;
      signature?: string;
      linkPreviewEnabled?: boolean;
      includeTitleInPost?: boolean;
      attachmentType?: 'none' | 'photo' | 'album' | 'video' | 'video_note' | 'audio' | 'voice' | 'document';
      attachmentUrl?: string;
      attachmentUrls?: string[];
      audioFormat?: 'audio' | 'voice';
      inlineButtons?: InlineButton[][] | InlineButtonRow[];
      channels?: string[];
      publishToSocialFeed?: boolean;
      styleMeta?: any;
      [key: string]: any;
    }
  ) => Promise<void>;
  onSaveTemplate?: (template: {
    type: 'header' | 'postText' | 'signature' | 'full';
    name: string;
    category?: string;
    content: string;
  }) => Promise<void>;
  onBalanceRefresh?: () => Promise<void>;
  onBackToPosts?: () => void;
  onNavigate?: (tab: string) => void;
}

export type PromptEditorProps = PostTelegramEditorProps;

export interface ExtractedUrlInfo {
  url: string;
  domain: string;
  title: string;
  description: string;
  siteName: string;
}

export function extractFirstUrl(text: string): ExtractedUrlInfo | null {
  if (!text) return null;

  // Strip collage/slideshow blocks, HTML images, and Markdown images so media URLs never trigger a web link preview
  const stripped = text
    .replace(/<(?:tg-)?(?:collage|slideshow|carousel)\b[^>]*>[\s\S]*?<\/(?:tg-)?(?:collage|slideshow|carousel)>/gi, ' ')
    .replace(/<\/?(?:tg-)?(?:collage|slideshow|carousel)\b[^>]*>/gi, ' ')
    .replace(/<img\b[^>]*>/gi, ' ')
    .replace(/!\[[^\]]*\]\([^)]+\)/g, ' ');

  const mdMatch = stripped.match(/(?<!!)\[([^\]]+)\]\((https?:\/\/[^\s)]+|tg:\/\/[^\s)]+)\)/);
  const rawMatch = stripped.match(/(https?:\/\/[^\s)\]<>"']+)/);

  const rawUrl = mdMatch ? mdMatch[2] : rawMatch ? rawMatch[1] : null;
  if (!rawUrl || rawUrl.startsWith('tg://')) return null;

  const lowerUrl = rawUrl.toLowerCase();
  if (
    /\.(jpg|jpeg|png|webp|gif|svg|bmp|avif|mp4|webm|mov|mp3|ogg|wav|m4a|pdf|zip)(\?.*)?$/.test(lowerUrl) ||
    lowerUrl.includes('images.unsplash.com/') ||
    lowerUrl.includes('file.pro-talk.ru/tgf/')
  ) {
    return null;
  }

  try {
    const parsed = new URL(rawUrl);
    const domain = parsed.hostname.replace(/^www\./, '');

    if (domain === 't.me' || domain === 'telegram.me') {
      const pathParts = parsed.pathname.split('/').filter(Boolean);
      const handle = pathParts[0] || 'channel';
      return {
        url: rawUrl,
        domain: 'Telegram',
        siteName: 'Telegram',
        title: handle.startsWith('+') ? 'Приватное приглашение в Telegram' : `@${handle} — Канал / Бот в Telegram`,
        description: mdMatch?.[1]
          ? `Перейти к «${mdMatch[1]}» напрямую в мессенджере Telegram.`
          : 'Откройте канал, публикацию или мини-приложение в официальном клиенте Telegram.'
      };
    }

    if (domain.includes('youtube.com') || domain.includes('youtu.be')) {
      return {
        url: rawUrl,
        domain: 'YouTube',
        siteName: 'YouTube',
        title: mdMatch?.[1] || 'Видеоролик на YouTube',
        description: 'Смотрите видео в высоком качестве со встроенным плеером прямо в ленте Telegram.'
      };
    }

    return {
      url: rawUrl,
      domain,
      siteName: domain,
      title: mdMatch?.[1] || `Страница на сайте ${domain}`,
      description: `Автоматическая карточка предпросмотра веб-страницы (${rawUrl.slice(0, 55)}${rawUrl.length > 55 ? '…' : ''})`
    };
  } catch {
    return null;
  }
}

export function escapeMarkdownV2(text: string): string {
  return text.replace(/([_*[\]()~`>#+\-=|{}.!\\])/g, '\\$1');
}

export function extractHeadingsFromPost(text: string): { title: string; slug: string; level: number }[] {
  const results: { title: string; slug: string; level: number }[] = [];
  const lines = text.split('\n');
  for (const line of lines) {
    const hMatch = line.match(/^(#{1,4})\s+(.+)$/);
    if (hMatch) {
      const rawTitle = hMatch[2].replace(/[*_~`[\]()]/g, '').trim();
      const slug = rawTitle
        .toLowerCase()
        .replace(/[^\w\u0400-\u04FF\s-]/g, '')
        .trim()
        .replace(/\s+/g, '-');
      if (rawTitle && slug) {
        results.push({ title: rawTitle, slug, level: hMatch[1].length });
      }
    }
    const anchorMatches = Array.from(line.matchAll(/<a\s+name="([^"]+)"\s*><\/a>/gi));
    for (const m of anchorMatches) {
      if (m[1] && !results.some((r) => r.slug === m[1])) {
        results.push({ title: `Якорь #${m[1]}`, slug: m[1], level: 0 });
      }
    }
  }
  return results;
}

export function ensureTitleHeadingInPostText(
  text: string,
  title?: string,
  messageFormat?: 'v2' | 'markdown_v2' | 'rich' | 'html'
): string {
  const rawText = String(text || '');
  if (!rawText.trim()) return rawText;
  const cleanTitle = String(title || '')
    .trim()
    .replace(/^#+\s*/, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (
    !cleanTitle ||
    /^новый\s+пост(?:\s+без\s+названия)?(?:\s*\(\d+\))?$/i.test(cleanTitle) ||
    /^черновик\s+поста$/i.test(cleanTitle) ||
    /^новая\s+публикация$/i.test(cleanTitle) ||
    /^автопубликация$/i.test(cleanTitle) ||
    /^публикация(?:\s+из\s+(?:бд|базы\s+данных))?$/i.test(cleanTitle) ||
    /^пост(?:\s+из\s+сценария)?$/i.test(cleanTitle) ||
    /^тестовое\s+сообщение$/i.test(cleanTitle) ||
    /^без\s+названия$/i.test(cleanTitle)
  ) {
    return rawText;
  }

  if (hasTitleOrHeadingInBody(rawText, cleanTitle)) {
    return rawText;
  }

  const isV2 = messageFormat === 'v2' || messageFormat === 'markdown_v2' || messageFormat === 'html';
  const lines = rawText.replace(/\r\n/g, '\n').split('\n');
  const firstIdx = lines.findIndex((l) => l.trim().length > 0);
  if (firstIdx === -1) return rawText;

  const firstLine = lines[firstIdx].trim();
  if (/^#{1,4}\s+/.test(firstLine)) {
    return rawText;
  }
  if (isV2 && (/^<(?:b|strong)>/i.test(firstLine) || /^\*[^*\n]{2,}\*/.test(firstLine))) {
    return rawText;
  }

  const stripDecor = (s: string) =>
    s
      .replace(/<\/?(?:b|strong|i|em|u|s)>/gi, '')
      .replace(/[*_~`]/g, '')
      .replace(/\\([_*[\]()~`>#+\-=|{}.!\\])/g, '$1')
      .replace(/^[\p{Emoji_Presentation}\p{Extended_Pictographic}\s]+/gu, '')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();

  if (stripDecor(firstLine) === stripDecor(cleanTitle)) {
    lines[firstIdx] = isV2 ? `<b>${cleanTitle}</b>` : `# ${cleanTitle}`;
    return lines.join('\n');
  }

  return isV2 ? `<b>${cleanTitle}</b>\n${rawText.trimStart()}` : `# ${cleanTitle}\n\n${rawText.trimStart()}`;
}

export const DEFAULT_MARKDOWN_V2_TEMPLATE = `<b>Вчера чуть не удалил рабочую таблицу за 5 минут до звонка</b>

<i>Бывает такое чувство, когда палец уже нажал кнопку, а в голове мелькает «подожди, это же не тестовая вкладка»?</i>

Сидел вечером с остывшим кофе, параллельно отвечал в чате и решил почистить старые черновики. Щёлкнул подтверждение и только потом увидел, что удаляю живые данные за две недели.

Выручила одна занудная привычка, над которой сам раньше смеялся — всегда сохранять быструю копию перед любой чисткой. На восстановление ушло <code>4 минуты</code>, а на то, чтобы выдохнуть — полвечера.

<blockquote>Самые полезные рабочие правила рождаются не из книжек, а ровно в ту секунду, когда один раз по-крупному обожжёшься.</blockquote>`;

export interface BuiltinTemplateItem {
  id: string;
  title: string;
  subtitle?: string;
  badge?: string;
  format: 'rich' | 'markdown_v2';
  category: string;
  postTitle: string;
  content: string;
}

export const BUILTIN_DRAFTS: BuiltinTemplateItem[] = [
  {
    id: 'tpl_v2_showcase',
    title: 'Случай из жизни от первого лица (Пост v2)',
    format: 'markdown_v2',
    category: 'Случай из жизни',
    postTitle: 'Случай из жизни, из которого родился честный вывод',
    content: DEFAULT_MARKDOWN_V2_TEMPLATE
  },
  {
    id: 'tpl_v2_how_i_did',
    title: 'Как я это делал и советы после опыта (Пост v2)',
    format: 'markdown_v2',
    category: 'Личный опыт',
    postTitle: 'Как я сам пробовал это настроить и 4 вывода после практики',
    content: `<b>Как я сам наводил порядок в контенте и 4 честных вывода после первых шишек</b>

<i>Здесь не будет сухих шагов из учебника — только то, на чём я потерял пару недель и что в итоге сработало.</i>

1️⃣ <b>Выбросил сложную таблицу на 30 рубрик:</b> оставил три живые темы — случаи из практики, разборы ошибок и короткие находки.
2️⃣ <b>Перестал писать «для широкой аудитории»:</b> когда обращаешься к одному конкретному знакомому, сразу уходит картонная важность.
3️⃣ <b>Собираю черновики на ходу:</b> поймал смешную фразу в диалоге — сразу закинул две строчки в заметки, вечером собрал за <code>15 минут</code>.
4️⃣ <b>Режу длинные вступления вдвое:</b> как только убрал разгоны про «современный мир», дочитывания выросли примерно на <code>35%</code>.

<blockquote>Главный урок простой: регулярность держится не на силе воли, а на том, чтобы вам самим было живо рассказывать свои истории.</blockquote>`
  },
  {
    id: 'tpl_rich_article',
    title: 'История с главами и выноской «как на деле» (Rich)',
    format: 'rich',
    category: 'История Rich',
    postTitle: 'Как одна привычка поменяла весь мой рабочий график',
    content: `# Как я перестал пытаться успеть всё за один день и стало только лучше

*Обещал себе красивый порядок с понедельника, пока на четвёртой неделе не понял, что сам нарисовал себе невыполнимый план.*

---

## Где я сам себя перехитрил на старте

Казалось, если расписать каждый час и не оставлять пауз, успеешь вдвое больше. На практике к обеду уже копилась усталость, а к вечеру оставалось только чувство вины за три нетронутые строки.

<aside>Когда план ломается третий день подряд — чаще всего проблема не в лени, а в том, что список изначально придуман для робота, а не для живого человека.</aside>

## Что реально сработало вместо гонки

| Подход | Сколько задач в день | Что осталось к вечеру |
| :--- | :--- | :--- |
| Старый жёсткий список | \`12 дел\` | Усталость и 4 хвоста |
| Спокойный фокус | \`3 главных дела\` | Силы на жизнь и порядок в голове |

<details>
<summary>Маленькая проверка перед закрытием ноутбука</summary>
Запишите на лист ровно одну вещь, с которой спокойно начнёте завтрашнее утро — голова сразу перестаёт крутить дела ночью.
</details>

> Хороший ритм — это не спринт до выгорания, а темп, в котором хочется просыпаться завтра.`
  },
  {
    id: 'tpl_v2_find_review',
    title: 'Зацени, что нашла — честная находка с минусом (Пост v2)',
    format: 'markdown_v2',
    category: 'Находка',
    postTitle: 'Зацени, что я откопала на этой неделе',
    content: `<b>Зацени, что я вчера откопала, пока пыталась побороть ступор перед пустым листом</b>

<i>Иногда самое рабочее решение вообще не стоит ни копейки и выглядит максимально просто.</i>

Когда за столом слова не идут вообще, я надеваю наушники, иду пешком за кофе и наговариваю мысль на обычный диктофон, будто записываю голосовое подруге.

За десять минут прогулки получается готовый живой черновик со всеми паузами и человеческой интонацией, которую перед монитором из себя не выжмешь.

Единственный честный минус: <i>пару раз ловила удивлённые взгляды прохожих на светофоре, когда увлечённо доказывала что-то сама себе в воздух.</i>

<blockquote>Проверено на себе: если текст застревает на первой строке — просто выйдите пройтись на десять минут и расскажите мысль вслух.</blockquote>`
  },
  {
    id: 'tpl_rich_finds_digest',
    title: 'Подборка моих находок и факапов недели (Rich)',
    format: 'rich',
    category: 'Подборка',
    postTitle: 'Три живые находки и один честный промах за эту неделю',
    content: `# Три живые находки и один промах, о которых хочется рассказать своим

*Собрала в одном месте короткие заметки с этой недели — без рекламного глянца и скучных итогов.*

---

## 1. Правило 10 минут на сложную задачу

Если дело пугает объёмом и откладывается третью неделю, ставлю таймер на \`10 минут\` и делаю только первый маленький шаг без обязательства закончить сегодня.

## 2. Отдельная папка для смешных диалогов

Любую удачную реплику из переписки или кофейни сразу сохраняю в закрытый канал-черновик — через неделю оттуда рождаются лучшие посты.

## 3. Где сама ошиблась в среду

[ ] Проверила пост только на большом мониторе
[x] Теперь всегда открываю черновик на телефоне перед публикацией

> Делитесь своими открытиями недели — самые живые штуки всегда приходят из обычных будней.`
  }
];
