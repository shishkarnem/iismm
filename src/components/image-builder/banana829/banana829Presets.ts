export interface Banana829QuickPreset {
  id: string;
  label: string;
  aspectRatio?: string;
  promptSnippet: string;
}

export const BANANA_829_QUICK_STYLE_PRESETS: Banana829QuickPreset[] = [
  {
    id: 'cover_ru_title',
    label: 'Обложка с русским заголовком',
    aspectRatio: '16:9',
    promptSnippet:
      'Выразительная обложка для Telegram с крупным читаемым заголовком на русском языке строго без капслока в верхней чистой зоне, мягкий объёмный свет и цепляющий главный образ в нижней части кадра, плотный цельный фон без прозрачности.'
  },
  {
    id: 'wide_banner_header',
    label: 'Широкий баннер-шапка',
    aspectRatio: '21:9',
    promptSnippet:
      'Широкий горизонтальный баннер-шапка для канала и статьи: сбалансированная композиция с акцентом на левой или центральной зоне, мягкая глубина кадра, лаконичная подпись на русском обычным шрифтом без капслока.'
  },
  {
    id: 'juicy_editorial',
    label: 'Сочный редакционный кадр',
    aspectRatio: '16:9',
    promptSnippet:
      'Живой современный редакционный фотокадр с кинематографичным дневным светом, натуральными фактурами, мягкой глубиной резкости и без пластикового глянца.'
  },
  {
    id: 'fact_quote_card',
    label: 'Карточка-факт с цитатой',
    aspectRatio: '4:5',
    promptSnippet:
      'Вертикальная карточка-факт 4:5: светлый чистый фон, чёткая аккуратная кириллица без капслока, крупный смысловой акцент и лёгкая визуальная иллюстрация рядом.'
  },
  {
    id: 'comic_scene_bubble',
    label: 'Комикс-сцена с репликой',
    aspectRatio: '9:16',
    promptSnippet:
      'Современная комикс-сцена с выразительными эмоциями героев, детальным фоном и чёткими облачками речи с короткими фразами на русском языке без капслока.'
  }
];

export const BANANA_829_BACKGROUND_OPTIONS: {
  value: 'opaque' | 'auto' | 'transparent';
  label: string;
  hint: string;
}[] = [
  {
    value: 'opaque',
    label: 'opaque · Плотный фон jpg для Telegram (рекомендуется)',
    hint: 'Готовая картинка без прозрачности — открывается красиво во всех клиентах Telegram'
  },
  {
    value: 'auto',
    label: 'auto · Автовыбор фона моделью',
    hint: 'Модель сама решает, нужен ли плотный или прозрачный фон по смыслу запроса'
  },
  {
    value: 'transparent',
    label: 'transparent · Прозрачный альфа-канал png',
    hint: 'Объект на прозрачном фоне для дизайна и наложения'
  }
];

export type CensorshipFallbackMode = 'stop_free' | 'retry_safe_787' | 'continue_without_image';

export const CENSORSHIP_FALLBACK_OPTIONS: {
  value: CensorshipFallbackMode;
  label: string;
  hint: string;
}[] = [
  {
    value: 'stop_free',
    label: 'Остановить шаг с ошибкой цензуры (0 Иирок)',
    hint: 'Честная остановка: Иирки не спишутся, в логах покажется точная причина отказа'
  },
  {
    value: 'retry_safe_787',
    label: 'Мягкий резерв: перерисовать через 787 Free (0 Иирок)',
    hint: 'Удобно для ночных автосценариев: при цензуре 829 автоматически подставит безопасный кадр 787'
  },
  {
    value: 'continue_without_image',
    label: 'Опубликовать текст без новой картинки (0 Иирок)',
    hint: 'Пост выйдет с текстом или оригинальным фото из источника, без списания за генерацию'
  }
];

export interface ImageModelTileCosts {
  cost829: number;
  cost787: number;
  cost621: number;
  cost826: number;
  cost818: number;
  cost791: number;
}

export function buildImageModelTiles(c: ImageModelTileCosts): Array<{
  id: 'func_829' | 'func_787' | 'func_621' | 'func_826' | 'func_818' | 'func_791';
  title: string;
  costLabel: string;
  desc: string;
  fullSpan: boolean;
}> {
  return [
    {
      id: 'func_829',
      title: '829 🍌🍌🍌',
      costLabel: `${c.cost829} Иирок`,
      desc: 'Основная модель Nano Banana 3 (строго 1к): чёткие русские тексты и заголовки без капслока, плотный фон jpg для Telegram и до 14 референсов',
      fullSpan: true
    },
    {
      id: 'func_787',
      title: '787 Free',
      costLabel: c.cost787 === 0 ? 'Бесплатно' : `${c.cost787} Иирок`,
      desc: 'Быстрая генерация чистого атмосферного визуала и иллюстраций без текста',
      fullSpan: false
    },
    {
      id: 'func_621',
      title: '621 Grok',
      costLabel: `${c.cost621} Иирок`,
      desc: 'Художественный кадр и иллюстрация с выбором пропорций',
      fullSpan: false
    },
    {
      id: 'func_826',
      title: '826 Flux',
      costLabel: `${c.cost826} Иирок`,
      desc: 'Точный визуал с небольшим текстом и до 10 референсов',
      fullSpan: false
    },
    {
      id: 'func_818',
      title: '818 Muse',
      costLabel: `${c.cost818} Иирок`,
      desc: 'Комиксы, надписи, редактирование до 10 фото, WebP ~2.5 Мп',
      fullSpan: false
    },
    {
      id: 'func_791',
      title: '791 GPT',
      costLabel: `${c.cost791} Иирок`,
      desc: 'Любые тексты, схемы, диалоги и до 16 референсов',
      fullSpan: true
    }
  ];
}

