import {
  RICH_LAYOUT_PRESETS_HUMAN,
  V2_LAYOUT_PRESETS_HUMAN,
  type HumanBeautyLayoutPreset
} from './humanPrompts/postAndStructureTemplates';

export type BeautyLayoutPreset = HumanBeautyLayoutPreset;

export interface FontTagReference {
  syntax: string;
  label: string;
  sample: string;
  purpose: string;
}

export const HEADING_DECOR_OPTIONS = [
  {
    value: 'sparkle',
    label: '✨ Акцент со звездочкой перед темой',
    hint: 'Жирный заголовок со сгенерированной темой и деликатным акцентом'
  },
  {
    value: 'pin',
    label: '📌 Навигационный маркер перед темой',
    hint: 'Подходит для личных разборов, памяток и подборок находок'
  },
  {
    value: 'editorial',
    label: 'Журнальная шапка с линией под заголовком',
    hint: 'Выделяет тему поста сверху тонким визуальным разделителем'
  },
  {
    value: 'clean',
    label: 'Чистый жирный заголовок без значков',
    hint: 'Лаконичная и естественная подача темы'
  }
];

export const V2_LAYOUT_PRESETS: BeautyLayoutPreset[] = V2_LAYOUT_PRESETS_HUMAN;

export const RICH_LAYOUT_PRESETS: BeautyLayoutPreset[] = RICH_LAYOUT_PRESETS_HUMAN;

export const V2_FONT_GUIDE: FontTagReference[] = [
  { syntax: '<b>Текст</b>', label: 'Полужирный шрифт', sample: 'Главный тезис и заголовок темы', purpose: 'Заголовок и ключевые смыслы (вместо #)' },
  { syntax: '<i>Текст</i>', label: 'Курсивное начертание', sample: 'Мягкая подводка и авторский тон', purpose: 'Лид-абзац, нюансы и живая интонация' },
  { syntax: '<code>Текст</code>', label: 'Моноширинный шрифт', sample: '920 симв. · +38% охват', purpose: 'Цифры, метрики, команды, названия' },
  { syntax: '<u>Текст</u>', label: 'Подчеркнутый шрифт', sample: 'Важная деталь условия', purpose: 'Точечный фокус внимания' },
  { syntax: '<blockquote>...</blockquote>', label: 'Блок цитаты Telegram', sample: 'Живая мысль или вывод автора', purpose: 'Выделение главной идеи рамкой' },
  { syntax: '<tg-spoiler>...</tg-spoiler>', label: 'Скрытый спойлер', sample: 'Нажмите, чтобы открыть вывод', purpose: 'Интрига и вовлечение читателя' }
];

export const RICH_FONT_GUIDE: FontTagReference[] = [
  { syntax: '# Тема статьи', label: 'Заголовок первого уровня', sample: 'Крупный заголовок со сгенерированной темой', purpose: 'Главная шапка Rich-публикации' },
  { syntax: '## Название главы', label: 'Подзаголовок раздела', sample: 'Логическая глава материала', purpose: 'Навигация по длинной статье' },
  { syntax: '**Текст** и *текст*', label: 'Жирный и курсив', sample: 'Смысловой акцент и интонация', purpose: 'Ритм чтения внутри абзацев' },
  { syntax: '`метрика`', label: 'Моноширинный акцент', sample: '15 минут · 3 шага', purpose: 'Точные данные и параметры' },
  { syntax: '- [x] Пункт', label: 'Список чекбоксов', sample: 'Готовый шаг проверки', purpose: 'Наглядные чек-листы в Rich' },
  { syntax: '| Колонка | Значение |', label: 'Таблица показателей', sample: 'Сравнение подходов по строкам', purpose: 'Структурное сравнение в Rich' }
];

export function hasConfiguredV2BeautyStep(config?: Record<string, any> | null): boolean {
  if (!config || typeof config !== 'object') return false;
  if (config.v2BeautyEnabled === false) return false;
  if (config.v2BeautyEnabled === true) return true;
  const preset = String(config.v2LayoutPreset || '').trim();
  if (preset && preset !== 'none') return true;
  const example = String(config.formatExampleV2 || config.formatExample || '').trim();
  if (example.length > 0) return true;
  const notes = String(config.customFormatNotes || '').trim();
  if (notes.length > 0) return true;
  return false;
}

export function resolveBeautyLayoutPreset(
  format: 'v2' | 'rich',
  presetId?: string
): BeautyLayoutPreset {
  if (format === 'rich') {
    if (presetId === 'none') return RICH_LAYOUT_PRESETS[0];
    return (
      RICH_LAYOUT_PRESETS.find((p) => p.id === presetId) ||
      RICH_LAYOUT_PRESETS.find((p) => p.id === 'editorial_longread') ||
      RICH_LAYOUT_PRESETS[1] ||
      RICH_LAYOUT_PRESETS[0]
    );
  }
  if (!presetId || presetId === 'none') return V2_LAYOUT_PRESETS[0];
  return (
    V2_LAYOUT_PRESETS.find((p) => p.id === presetId) ||
    V2_LAYOUT_PRESETS[0]
  );
}

export interface BeautyPostLivePreviewData {
  formatLabel: string;
  presetTitle: string;
  headingLine: string;
  showEditorialRule: boolean;
  leadLine: string;
  bodyBullets: Array<{ prefix: string; boldPart: string; restPart: string; codeChip?: string }>;
  quoteText?: string;
  spoilerText?: string;
  checklistItems?: Array<{ checked: boolean; text: string }>;
  tableRows?: Array<[string, string]>;
  rawSample: string;
}

export function buildBeautyPostLivePreview(
  config: Record<string, any>,
  format: 'v2' | 'rich',
  sampleTopic: string,
  styleTitle: string
): BeautyPostLivePreviewData {
  const cleanTopic = (sampleTopic || 'Как я перестал тратить по 5 часов в неделю на пустые черновики').trim();
  const template = String(config?.topicHeadingTemplate || '{{topic}}').trim() || '{{topic}}';
  const filledTopic = template
    .replace(/\{\{\s*topic\s*\}\}/gi, cleanTopic)
    .replace(/\{\{\s*title\s*\}\}/gi, cleanTopic);

  const includeHeading = config?.includeTopicHeading !== false;
  const decor = String(config?.headingDecor || 'sparkle');
  const prefix = decor === 'sparkle' ? '✨ ' : decor === 'pin' ? '📌 ' : '';
  const headingLine = includeHeading ? `${prefix}${filledTopic}` : '';
  const showEditorialRule = includeHeading && decor === 'editorial';

  if (format === 'v2') {
    const presetId = String(config?.v2LayoutPreset || 'none');
    const preset = resolveBeautyLayoutPreset('v2', presetId);
    const useItalic = config?.v2UseItalicLead !== false;
    const useCode = config?.v2UseMonospace !== false;
    const useQuote = config?.v2UseBlockquote !== false;
    const useSpoiler = Boolean(config?.v2UseSpoiler || presetId === 'concise_digest_v2' || presetId === 'fact_shock_v2');
    const useEmoji = config?.v2UseEmojiBullets !== false;

    const rawLines: string[] = [];
    if (includeHeading) {
      rawLines.push(`<b>${prefix}${filledTopic}</b>`);
      if (showEditorialRule) rawLines.push('⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯');
    }
    if (useItalic) {
      rawLines.push(`<i>Личный разбор в подаче «${styleTitle}» — делюсь тем, что реально сработало у меня.</i>`);
    }
    rawLines.push(
      `${useEmoji ? '🔹 ' : '• '}<b>Что я поменял первым:</b> перестал писать с пустого экрана и сохранил себе ${
        useCode ? '<code>3.5 часа</code>' : '3.5 часа'
      } на неделе.`
    );
    rawLines.push(
      `${useEmoji ? '🔹 ' : '• '}<b>Живой голос вместо шаблонов:</b> когда рассказываешь о реальном опыте, люди отвечают сразу.`
    );
    if (useQuote) {
      rawLines.push('<blockquote>Самый сильный пост — тот, который звучит как искренний разговор со знакомым.</blockquote>');
    }
    if (useSpoiler) {
      rawLines.push('Мой личный приём: <tg-spoiler>начинай с одной конкретной сцены из сегодняшнего дня</tg-spoiler>');
    }

    return {
      formatLabel: 'Разметка Telegram v2 (HTML-теги)',
      presetTitle: preset.title,
      headingLine,
      showEditorialRule,
      leadLine: useItalic
        ? `Личный разбор в подаче «${styleTitle}» — делюсь тем, что реально сработало у меня.`
        : '',
      bodyBullets: [
        {
          prefix: useEmoji ? '🔹' : '•',
          boldPart: 'Что я поменял первым:',
          restPart: 'перестал писать с пустого экрана и сохранил себе',
          codeChip: useCode ? '3.5 часа' : undefined
        },
        {
          prefix: useEmoji ? '🔹' : '•',
          boldPart: 'Живой голос вместо шаблонов:',
          restPart: 'когда рассказываешь о реальном опыте, люди отвечают сразу.'
        }
      ],
      quoteText: useQuote
        ? 'Самый сильный пост — тот, который звучит как искренний разговор со знакомым.'
        : undefined,
      spoilerText: useSpoiler
        ? 'начинай с одной конкретной сцены из сегодняшнего дня'
        : undefined,
      rawSample: rawLines.join('\n')
    };
  }

  const presetId = String(config?.richLayoutPreset || 'editorial_longread');
  const preset = resolveBeautyLayoutPreset('rich', presetId);
  const useQuote = config?.richUseBlockquote !== false;
  const useChecklist = config?.richUseChecklist !== false;
  const useTable = Boolean(config?.richUseTable || presetId === 'analytical_review' || presetId === 'forecast_essay_rich');
  const useDividers = config?.richUseDividers !== false;

  const rawRich: string[] = [];
  if (includeHeading) {
    rawRich.push(`# ${prefix}${filledTopic}`);
  }
  rawRich.push(`*Живой рассказ от первого лица в стиле «${styleTitle}» с разбивкой по главам Rich.*`);
  if (useDividers) rawRich.push('---');
  rawRich.push('## Как я проверял это на практике');
  rawRich.push('После трёх недель тестов дочитывания длинных историй у меня выросли на `42%`.');
  if (useChecklist) {
    rawRich.push('- [x] Выбрал живую историю из практики\n- [x] Убрал сухие канцеляризмы\n- [ ] Запланировал выпуск на утро');
  }
  if (useQuote) {
    rawRich.push('> Читабельная история и честный опыт всегда сильнее любого пересказа учебника.');
  }

  return {
    formatLabel: 'Формат статьи Rich (главы, чек-листы, таблицы)',
    presetTitle: preset.title,
    headingLine,
    showEditorialRule,
    leadLine: `Живой рассказ от первого лица в стиле «${styleTitle}» с наглядной структурой разделов.`,
    bodyBullets: [
      {
        prefix: '##',
        boldPart: 'Как я проверял это на практике',
        restPart: 'После трёх недель тестов дочитывания длинных историй выросли на',
        codeChip: '42%'
      }
    ],
    checklistItems: useChecklist
      ? [
          { checked: true, text: 'Выбрал живую историю из практики' },
          { checked: true, text: 'Убрал сухие канцеляризмы и штампы' },
          { checked: false, text: 'Запланировал выпуск на утро' }
        ]
      : undefined,
    tableRows: useTable
      ? [
          ['Подход', 'Реакция читателей'],
          ['Живой личный рассказ', 'Комментарии и пересылки'],
          ['Сухой пересказ фактов', 'Пролистывание в ленте']
        ]
      : undefined,
    quoteText: useQuote
      ? 'Читабельная история и честный опыт всегда сильнее любого пересказа учебника.'
      : undefined,
    rawSample: rawRich.join('\n\n')
  };
}
