import { WorkflowEdge, WorkflowNode } from '../types';

export interface RssPresetFeedItem {
  id: string;
  url: string;
  title: string;
  category: string;
  description: string;
  recommendedFormat: 'v2' | 'rich';
}

export type RssSourceMediaMode = 'keep_original' | 'replace_with_generated' | 'remove_original';
export type RssAiSelectMode = 'channel_match' | 'viral_hunter';

export interface RssTriggerNodeConfig {
  urls: string[];
  triggerMode: 'on_update' | 'schedule';
  checkIntervalMinutes?: number;
  itemsCount: number;
  digestCombine: boolean;
  dedupScope: 'per_scenario' | 'per_user' | 'none';
  maxAgeHours: number;
  maxAgeDays: number;
  includeKeywords?: string;
  excludeKeywords?: string;
  reuploadMediaToCloud?: boolean;
  sourceMediaMode: RssSourceMediaMode;
  fields: {
    title: boolean;
    description: boolean;
    pubDate: boolean;
    link: boolean;
    media: boolean;
    authorCategory: boolean;
  };
  customCronDays?: number[];
  customCronTimes?: string[];
  aiSelectBest?: boolean;
  aiSelectMode?: RssAiSelectMode;
  aiAllowOffTopic?: boolean;
  aiSelectChannelTopic?: string;
  aiSelectCriteria?: string;
  aiSelectCandidatesLimit?: number;
  outputFormatMode: 'auto' | 'v2' | 'rich';
}

export const RSS_PRESET_FEEDS: RssPresetFeedItem[] = [
  {
    id: 'anekdot_top',
    url: 'https://www.anekdot.ru/rss/export_top.xml',
    title: 'Топ лучших анекдотов (Anekdot.ru)',
    category: 'Юмор и развлечения',
    description: 'Свежие рейтинговые анекдоты и короткие смешные истории каждый день.',
    recommendedFormat: 'v2'
  },
  {
    id: 'anekdot_politics',
    url: 'https://www.anekdot.ru/rss/tag/7.xml',
    title: 'Политические шутки и сатира (Anekdot.ru)',
    category: 'Юмор и общество',
    description: 'Ироничные наблюдения, мемы и политический юмор по тегу.',
    recommendedFormat: 'v2'
  },
  {
    id: 'lenta_russia',
    url: 'https://lenta.ru/rss/news/russia',
    title: 'Новости России (Lenta.ru)',
    category: 'Новости',
    description: 'Оперативная лента новостей России с заголовками и иллюстрациями.',
    recommendedFormat: 'v2'
  },
  {
    id: 'lenta_science_future',
    url: 'https://lenta.ru/rss/news/science/future/',
    title: 'Наука и будущее (Lenta.ru)',
    category: 'Наука и технологии',
    description: 'Материалы про космос, нейросети, гаджеты и технологии будущего (обновляется редко).',
    recommendedFormat: 'rich'
  },
  {
    id: 'lenta_science',
    url: 'https://lenta.ru/rss/news/science',
    title: 'Наука и техника — все свежие за сутки (Lenta.ru)',
    category: 'Наука и технологии',
    description: 'Ежедневная лента науки, ИИ, космоса и технологий с десятками свежих новостей за 24 часа.',
    recommendedFormat: 'rich'
  },
  {
    id: 'habr_it',
    url: 'https://habr.com/ru/rss/articles/?fl=ru',
    title: 'ИТ-статьи и тренды (Habr)',
    category: 'Технологии',
    description: 'Авторские статьи разработчиков, разборы сервисов и аналитика ИТ-рынка.',
    recommendedFormat: 'rich'
  },
  {
    id: 'habr_ai',
    url: 'https://habr.com/ru/rss/hubs/artificial_intelligence/articles/?fl=ru',
    title: 'Искусственный интеллект (Habr)',
    category: 'Нейросети и ИИ',
    description: 'Новые модели, промпт-инжиниринг, автоматизация и кейсы внедрения ИИ.',
    recommendedFormat: 'rich'
  },
  {
    id: 'ria_news',
    url: 'https://ria.ru/export/rss2/archive/index.xml',
    title: 'Главные новости дня (Риа новости)',
    category: 'Новости',
    description: 'Ключевые события дня с обложками и кратким описанием.',
    recommendedFormat: 'v2'
  },
  {
    id: 'rbc_news',
    url: 'https://rssexport.rbc.ru/rbcnews/news/30/full.rss',
    title: 'Бизнес, финансы и рынки (Рбк)',
    category: 'Бизнес и экономика',
    description: 'Деловые новости, экономические обзоры и аналитика для бизнес-каналов.',
    recommendedFormat: 'rich'
  },
  {
    id: 'nplus1_science',
    url: 'https://nplus1.ru/rss',
    title: 'Научные открытия и исследования (N+1)',
    category: 'Наука',
    description: 'Качественные научпоп-новости: физика, биология, медицина и ИИ.',
    recommendedFormat: 'rich'
  },
  {
    id: 'tass_news',
    url: 'https://tass.ru/rss/v2.xml',
    title: 'Федеральная лента событий (Тасс)',
    category: 'Новости',
    description: 'Официальная новостная лента с проверенными фактами и фото.',
    recommendedFormat: 'v2'
  },
  // --- ТАКС | RSS Hunter (вирусные техно-истории, наука, ИИ, роботы, космос, курьёзы) ---
  {
    id: 'habr_news_ru',
    url: 'https://habr.com/ru/rss/news/?fl=ru',
    title: 'Новости технологий и ИТ (Habr)',
    category: 'RSS Hunter · RU техно',
    description: 'Свежие технологические новости на русском языке для быстрого поиска инфоповодов.',
    recommendedFormat: 'v2'
  },
  {
    id: 'hnrss_frontpage',
    url: 'https://hnrss.org/frontpage',
    title: 'Hacker News Frontpage (HNRSS)',
    category: 'RSS Hunter · Обсуждения HN',
    description: 'Главная лента Hacker News с реальными метриками Points и количеством комментариев.',
    recommendedFormat: 'v2'
  },
  {
    id: 'hnrss_newest_50',
    url: 'https://hnrss.org/newest?points=50',
    title: 'Hacker News от 50+ очков (HNRSS)',
    category: 'RSS Hunter · Обсуждения HN',
    description: 'Быстро растущие свежие обсуждения с реальной реакцией аудитории.',
    recommendedFormat: 'v2'
  },
  {
    id: 'techcrunch_ai',
    url: 'https://techcrunch.com/category/artificial-intelligence/feed/',
    title: 'TechCrunch — ИИ релизы и новости',
    category: 'RSS Hunter · ИИ релизы и демо',
    description: 'Громкие запуски, демо и скандалы индустрии искусственного интеллекта.',
    recommendedFormat: 'rich'
  },
  {
    id: 'openai_news',
    url: 'https://openai.com/news/rss.xml',
    title: 'OpenAI News (официальный RSS)',
    category: 'RSS Hunter · ИИ релизы и демо',
    description: 'Официальные анонсы моделей, исследований и демонстраций OpenAI.',
    recommendedFormat: 'rich'
  },
  {
    id: 'google_ai_blog',
    url: 'https://blog.google/technology/ai/rss/',
    title: 'Google AI Blog',
    category: 'RSS Hunter · ИИ релизы и демо',
    description: 'Новые ИИ-продукты, исследования и наглядные демонстрации Google.',
    recommendedFormat: 'rich'
  },
  {
    id: 'huggingface_blog',
    url: 'https://huggingface.co/blog/feed.xml',
    title: 'Hugging Face Blog',
    category: 'RSS Hunter · ИИ релизы и демо',
    description: 'Открытые модели, эксперименты, агенты и практические демо.',
    recommendedFormat: 'rich'
  },
  {
    id: 'ieee_robotics',
    url: 'https://spectrum.ieee.org/feeds/topic/robotics.rss',
    title: 'IEEE Spectrum — Робототехника',
    category: 'RSS Hunter · Роботы, DIY и игры',
    description: 'Гуманоиды, роботы, инженерия и реальные видео демонстрации.',
    recommendedFormat: 'rich'
  },
  {
    id: 'hackaday_feed',
    url: 'https://hackaday.com/feed/',
    title: 'Hackaday — Самоделки и железо',
    category: 'RSS Hunter · Роботы, DIY и игры',
    description: 'Нестандартные изобретения, реверс-инжиниринг и безумные DIY-проекты.',
    recommendedFormat: 'rich'
  },
  {
    id: 'pcgamer_all',
    url: 'https://www.pcgamer.com/feeds/all/',
    title: 'PC Gamer — Игры и моды',
    category: 'RSS Hunter · Роботы, DIY и игры',
    description: 'Вирусные игровые истории, эксперименты и неожиданные кейсы из игр.',
    recommendedFormat: 'v2'
  },
  {
    id: 'space_com',
    url: 'https://www.space.com/feeds/all',
    title: 'Space.com — Космос',
    category: 'RSS Hunter · Космос и открытия',
    description: 'Запуски, астрономические открытия и космические миссии.',
    recommendedFormat: 'rich'
  },
  {
    id: 'spacenews_feed',
    url: 'https://spacenews.com/feed/',
    title: 'SpaceNews',
    category: 'RSS Hunter · Космос и открытия',
    description: 'Новости орбитальных запусков, спутников и космических агентств.',
    recommendedFormat: 'v2'
  },
  {
    id: 'nasa_feed',
    url: 'https://www.nasa.gov/feed/',
    title: 'NASA — Официальная лента',
    category: 'RSS Hunter · Космос и открытия',
    description: 'Официальные снимки, миссии и научные события NASA.',
    recommendedFormat: 'rich'
  },
  {
    id: 'sciencealert_feed',
    url: 'https://www.sciencealert.com/feed',
    title: 'ScienceAlert — Открытия и наука',
    category: 'RSS Hunter · Космос и открытия',
    description: 'Яркие научные открытия и неожиданные исследования понятным языком.',
    recommendedFormat: 'rich'
  },
  {
    id: 'boingboing_feed',
    url: 'https://boingboing.net/feed',
    title: 'Boing Boing — Курьёзы и техно',
    category: 'RSS Hunter · Курьёзы и технологии',
    description: 'Нелепые, смешные и парадоксальные технологические истории.',
    recommendedFormat: 'v2'
  },
  {
    id: 'arstechnica_index',
    url: 'https://feeds.arstechnica.com/arstechnica/index',
    title: 'Ars Technica',
    category: 'RSS Hunter · Курьёзы и технологии',
    description: 'Глубокие техно-сюжеты, инциденты, наука и цифровая культура.',
    recommendedFormat: 'rich'
  },
  {
    id: 'theverge_all',
    url: 'https://www.theverge.com/rss/index.xml',
    title: 'The Verge',
    category: 'RSS Hunter · Курьёзы и технологии',
    description: 'Главные техно-инфоповоды, гаджеты, платформы и культура интернета.',
    recommendedFormat: 'v2'
  }
];

export interface RssHunterGroup {
  id: string;
  label: string;
  urls: string[];
}

export const RSS_HUNTER_GROUPS: RssHunterGroup[] = [
  {
    id: 'ru_tech',
    label: 'RU — технологии и наука',
    urls: [
      'https://habr.com/ru/rss/news/?fl=ru',
      'https://habr.com/ru/rss/hubs/artificial_intelligence/articles/?fl=ru',
      'https://nplus1.ru/rss'
    ]
  },
  {
    id: 'hn_discussions',
    label: 'Обсуждения — HN через HNRSS',
    urls: [
      'https://hnrss.org/frontpage',
      'https://hnrss.org/newest?points=50'
    ]
  },
  {
    id: 'ai_releases',
    label: 'ИИ — релизы и демо',
    urls: [
      'https://techcrunch.com/category/artificial-intelligence/feed/',
      'https://openai.com/news/rss.xml',
      'https://blog.google/technology/ai/rss/',
      'https://huggingface.co/blog/feed.xml'
    ]
  },
  {
    id: 'robots_diy_games',
    label: 'Роботы, самоделки, игры',
    urls: [
      'https://spectrum.ieee.org/feeds/topic/robotics.rss',
      'https://hackaday.com/feed/',
      'https://www.pcgamer.com/feeds/all/'
    ]
  },
  {
    id: 'space_discoveries',
    label: 'Космос и открытия',
    urls: [
      'https://www.space.com/feeds/all',
      'https://spacenews.com/feed/',
      'https://www.nasa.gov/feed/',
      'https://www.sciencealert.com/feed'
    ]
  },
  {
    id: 'curiosities_tech',
    label: 'Курьёзы и технологии',
    urls: [
      'https://boingboing.net/feed',
      'https://feeds.arstechnica.com/arstechnica/index',
      'https://www.theverge.com/rss/index.xml'
    ]
  }
];

export const RSS_HUNTER_PACK_URLS: string[] = Array.from(
  new Set(RSS_HUNTER_GROUPS.flatMap((g) => g.urls))
);

export const RSS_FINDING_INSTRUCTIONS: string[] = [
  'На большинстве новостных сайтов и блогов RSS находится по адресу вида site.ru/rss, site.ru/feed или site.ru/rss.xml — можно кликнуть иконку Rss в подвале сайта.',
  'У блогов и тематических разделов (Habr, Lenta, Рбк, Дзен, медиапорталы) часто есть отдельный Rss для каждой рубрики или тега.',
  'Вы можете добавить сразу несколько Rss-ссылок в один сценарий: триггер соберет свежие записи со всех источников и отфильтрует повторы.',
  'Совет: выберите формат Rss по обновлению (автопроверка каждые 5 минут) или строго по вашему расписанию, а слайдер количества (1–30) поможет делать как одиночные посты, так и утренние дайджесты в Rich.'
];

export function normalizeRssTriggerConfig(raw?: Record<string, any>): RssTriggerNodeConfig {
  const src = raw || {};
  const urlsFromArr = Array.isArray(src.rssUrls)
    ? src.rssUrls
    : Array.isArray(src.urls)
    ? src.urls
    : typeof src.rssUrl === 'string' && src.rssUrl.trim()
    ? [src.rssUrl.trim()]
    : [];

  const cleanUrls = Array.from(
    new Set(
      urlsFromArr
        .map((u: any) => String(u || '').trim())
        .filter((u: string) => /^https?:\/\//i.test(u))
    )
  );

  const rawCount = Number(src.rssItemsCount ?? src.itemsCount ?? 1);
  const itemsCount = Math.max(1, Math.min(30, Number.isFinite(rawCount) ? Math.round(rawCount) : 1));
  const explicitDaysRaw = src.rssMaxAgeDays ?? src.maxAgeDays;
  const rawMaxAgeHours = Number(src.rssMaxAgeHours ?? src.maxAgeHours ?? 168);
  const maxAgeDays =
    explicitDaysRaw !== undefined && explicitDaysRaw !== null && explicitDaysRaw !== ''
      ? Math.max(1, Math.min(7, Math.round(Number(explicitDaysRaw) || 7)))
      : !Number.isFinite(rawMaxAgeHours) || rawMaxAgeHours <= 0
      ? 7
      : Math.max(1, Math.min(7, Math.ceil(Math.min(168, rawMaxAgeHours) / 24)));
  const maxAgeHours =
    explicitDaysRaw !== undefined && explicitDaysRaw !== null && explicitDaysRaw !== ''
      ? maxAgeDays * 24
      : !Number.isFinite(rawMaxAgeHours) || rawMaxAgeHours <= 0
      ? 168
      : Math.max(24, Math.min(168, Math.round(rawMaxAgeHours)));

  const rawMediaMode = String(src.rssSourceMediaMode ?? src.sourceMediaMode ?? '')
    .trim()
    .toLowerCase();
  const sourceMediaMode: RssSourceMediaMode =
    rawMediaMode === 'replace_with_generated'
      ? 'replace_with_generated'
      : rawMediaMode === 'remove_original'
      ? 'remove_original'
      : 'keep_original';

  const fieldsRaw = src.rssFields || src.fields || {};
  return {
    urls: cleanUrls,
    triggerMode:
      (src.rssTriggerMode || src.triggerMode) === 'schedule' ? 'schedule' : 'on_update',
    checkIntervalMinutes: Math.max(5, Number(src.rssCheckIntervalMinutes ?? 5) || 5),
    itemsCount,
    digestCombine: Boolean(src.rssDigestCombine ?? src.digestCombine ?? false),
    dedupScope:
      (src.rssDedupScope || src.dedupScope) === 'per_user'
        ? 'per_user'
        : (src.rssDedupScope || src.dedupScope) === 'none'
        ? 'none'
        : 'per_scenario',
    maxAgeHours,
    maxAgeDays,
    includeKeywords: String(src.rssIncludeKeywords ?? src.includeKeywords ?? '').trim(),
    excludeKeywords: String(src.rssExcludeKeywords ?? src.excludeKeywords ?? '').trim(),
    reuploadMediaToCloud: (src.rssReuploadMedia ?? src.reuploadMediaToCloud) !== false,
    sourceMediaMode,
    fields: {
      title: fieldsRaw.title !== false,
      description: fieldsRaw.description !== false,
      pubDate: Boolean(fieldsRaw.pubDate),
      link: Boolean(fieldsRaw.link),
      media: sourceMediaMode === 'remove_original' ? false : fieldsRaw.media !== false,
      authorCategory: Boolean(fieldsRaw.authorCategory)
    },
    customCronDays: Array.isArray(src.rssCronDays)
      ? src.rssCronDays.map((d: any) => Number(d)).filter((d: number) => d >= 1 && d <= 7)
      : [1, 2, 3, 4, 5, 6, 7],
    customCronTimes: Array.isArray(src.rssCronTimes) && src.rssCronTimes.length > 0
      ? src.rssCronTimes.map((t: any) => String(t).trim()).filter(Boolean)
      : ['09:00'],
    aiSelectBest: Boolean(src.rssAiSelectBest ?? src.aiSelectBest ?? false),
    aiSelectMode:
      String(src.rssAiSelectMode ?? src.aiSelectMode ?? '').trim().toLowerCase() === 'viral_hunter'
        ? 'viral_hunter'
        : 'channel_match',
    aiAllowOffTopic: Boolean(src.rssAiAllowOffTopic ?? src.aiAllowOffTopic ?? false),
    aiSelectChannelTopic: String(src.rssAiTopic ?? src.aiSelectChannelTopic ?? '').trim(),
    aiSelectCriteria: String(src.rssAiCriteria ?? src.aiSelectCriteria ?? '').trim(),
    aiSelectCandidatesLimit: Math.max(
      3,
      Math.min(25, Math.round(Number(src.rssAiCandidatesLimit ?? src.aiSelectCandidatesLimit ?? 12) || 12))
    ),
    outputFormatMode: (() => {
      const rawFmt = String(src.rssOutputFormat ?? src.outputFormatMode ?? src.messageFormat ?? 'auto')
        .trim()
        .toLowerCase();
      return rawFmt === 'rich' ? 'rich' : rawFmt === 'v2' ? 'v2' : 'auto';
    })()
  };
}

export function buildRssStarterWorkflow(opts: {
  templateId?: string;
  format: 'v2' | 'rich' | 'auto';
  cfg?: Record<string, any>;
  targetChannels: string[];
  primaryCh: string;
  stylePromptText: string;
  styleLabel: string;
  matchedStyle?: { id: string; title: string; prompt?: string } | null;
}): {
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  schedule: string;
} {
  const cfg = opts.cfg || {};
  const resolvedLayoutFmt: 'v2' | 'rich' = opts.format === 'rich' ? 'rich' : 'v2';
  const rssUrls =
    Array.isArray(cfg.rssUrls) && cfg.rssUrls.length > 0
      ? cfg.rssUrls
      : ['https://lenta.ru/rss/news/russia'];
  const rssMode = cfg.rssTriggerMode === 'schedule' ? 'schedule' : 'on_update';
  const rssCronTimes =
    Array.isArray(cfg.rssCronTimes) && cfg.rssCronTimes.length > 0
      ? cfg.rssCronTimes
      : ['09:00'];
  const rssItemsCount = Math.max(1, Math.min(30, Number(cfg.rssItemsCount || 1)));
  const rssDigestCombine = Boolean(cfg.rssDigestCombine);
  const rssAiSelectBest = Boolean(cfg.rssAiSelectBest);
  const rssAiSelectMode: RssAiSelectMode =
    String(cfg.rssAiSelectMode ?? cfg.aiSelectMode ?? '').trim().toLowerCase() === 'viral_hunter'
      ? 'viral_hunter'
      : 'channel_match';
  const rssAiAllowOffTopic = Boolean(cfg.rssAiAllowOffTopic ?? cfg.aiAllowOffTopic);
  const rssMaxAgeDays =
    cfg.rssMaxAgeDays !== undefined
      ? Math.max(1, Math.min(7, Math.round(Number(cfg.rssMaxAgeDays) || 7)))
      : Math.max(
          1,
          Math.min(
            7,
            Math.ceil(
              Math.min(168, Number(cfg.rssMaxAgeHours ?? (opts.format === 'rich' ? 48 : 168)) || 168) / 24
            )
          )
        );
  const rssMaxAgeHours = rssMaxAgeDays * 24;
  const rssSourceMediaMode: RssSourceMediaMode =
    cfg.rssSourceMediaMode === 'replace_with_generated' || cfg.sourceMediaMode === 'replace_with_generated'
      ? 'replace_with_generated'
      : cfg.rssSourceMediaMode === 'remove_original' || cfg.sourceMediaMode === 'remove_original'
      ? 'remove_original'
      : 'keep_original';
  const includeIllustrations =
    Boolean(cfg.includeIllustrations) ||
    Boolean(cfg.rssWithIllustrations) ||
    (opts.format === 'rich' && Number(cfg.partsCount || 0) >= 2);
  const partsCount = Math.min(6, Math.max(2, Number(cfg.partsCount || 2)));
  const rawFnMode = String(cfg.functionMode || 'func_829');
  const fnMode: 'func_829' | 'func_787' | 'func_621' | 'func_826' | 'func_818' | 'func_791' =
    rawFnMode === 'func_829' ||
    rawFnMode === '829' ||
    rawFnMode === 'nano-banana-3'
      ? 'func_829'
      : rawFnMode === 'func_787' ||
        rawFnMode === 'func_621' ||
        rawFnMode === 'func_826' ||
        rawFnMode === 'func_818' ||
        rawFnMode === 'func_791'
      ? rawFnMode
      : 'func_829';
  const unitImgCost =
    fnMode === 'func_829'
      ? 8
      : fnMode === 'func_818'
      ? 9
      : fnMode === 'func_791'
      ? 15
      : fnMode === 'func_826'
      ? 7
      : fnMode === 'func_787'
      ? 0
      : 5;
  const fnShortLabel =
    fnMode === 'func_829'
      ? '829 🍌🍌🍌'
      : fnMode === 'func_818'
      ? '818 Muse'
      : fnMode === 'func_791'
      ? '791 GPT'
      : fnMode === 'func_826'
      ? '826 Flux'
      : fnMode === 'func_787'
      ? '787 Free'
      : '621 Grok';
  const imgExtra829 =
    fnMode === 'func_829'
      ? {
          ai_model: 'nano-banana-3',
          resolution: '1K',
          background:
            cfg.background === 'transparent'
              ? 'transparent'
              : cfg.background === 'auto'
              ? 'auto'
              : 'opaque',
          output_format: cfg.background === 'transparent' ? 'png' : 'jpg',
          censorshipFallbackMode: cfg.censorshipFallbackMode || 'stop_free'
        }
      : {};

  const nodes: WorkflowNode[] = [
    {
      id: 'node_trigger_rss',
      type: 'trigger_rss_feed',
      title: 'Внешняя Rss-лента (триггер)',
      subtitle: rssAiSelectBest
        ? `Rss (${rssUrls.length} ист.) • Нейро-отбор • 2 Иирки`
        : rssMode === 'schedule'
        ? `Rss (${rssUrls.length} ист.) • По расписанию`
        : `Rss (${rssUrls.length} ист.) • Автопроверка 5 мин.`,
      x: 320,
      y: 40,
      enabled: true,
      cost: rssAiSelectBest ? 2 : 0,
      config: {
        rssUrls,
        rssTriggerMode: rssMode,
        rssCheckIntervalMinutes: 5,
        rssCronDays: [1, 2, 3, 4, 5, 6, 7],
        rssCronTimes,
        rssItemsCount: rssAiSelectBest ? 1 : rssItemsCount,
        rssDigestCombine: rssAiSelectBest ? false : rssDigestCombine,
        rssAiSelectBest,
        rssAiSelectMode,
        rssAiAllowOffTopic,
        rssAiTopic: String(cfg.rssAiTopic || cfg.topicAngle || ''),
        rssAiCriteria: String(cfg.rssAiCriteria || ''),
        rssAiCandidatesLimit: Number(cfg.rssAiCandidatesLimit || 12),
        rssDedupScope: 'per_scenario',
        rssMaxAgeDays,
        rssMaxAgeHours,
        rssIncludeKeywords: '',
        rssExcludeKeywords: '',
        rssReuploadMedia: true,
        rssSourceMediaMode,
        rssOutputFormat:
          cfg.rssOutputFormat === 'rich' || cfg.rssOutputFormat === 'v2' || cfg.rssOutputFormat === 'auto'
            ? cfg.rssOutputFormat
            : opts.format,
        rssFields: {
          title: true,
          description: true,
          pubDate: resolvedLayoutFmt === 'rich',
          link: resolvedLayoutFmt === 'rich',
          media: rssSourceMediaMode !== 'remove_original',
          authorCategory: false
        }
      }
    },
    {
      id: 'node_rewrite',
      type: 'ai_rewrite',
      title: 'Рерайт материала из RSS',
      subtitle: opts.matchedStyle ? 'Рерайт + стиль • 3 Иирки' : 'Рерайт по промпту • 2 Иирки',
      x: 320,
      y: 230,
      enabled: true,
      cost: opts.matchedStyle ? 3 : 2,
      config: {
        rewriteInstructions: opts.stylePromptText,
        useScenarioStyle: Boolean(opts.matchedStyle),
        rewriteStyleId: opts.matchedStyle ? opts.matchedStyle.id : 'none',
        rewriteStyleTitle: opts.styleLabel,
        scenarioId: opts.templateId,
        messageFormat: opts.format
      }
    }
  ];

  const edges: WorkflowEdge[] = [
    { id: 'e1', sourceNodeId: 'node_trigger_rss', targetNodeId: 'node_rewrite', branch: 'default' }
  ];

  let lastNodeId = 'node_rewrite';
  let nextY = 420;
  let edgeIdx = 2;

  if (opts.format !== 'rich' && includeIllustrations) {
    nodes.push({
      id: 'node_image',
      type: 'ai_generate_image',
      title: 'Обложка с русским заголовком',
      subtitle: `${fnShortLabel} • ${String(cfg.aspectRatio || '16:9')} • 1 фото`,
      x: 320,
      y: nextY,
      enabled: true,
      cost: unitImgCost,
      config: {
        functionMode: fnMode,
        promptMode: 'auto_context',
        styleHint: String(
          cfg.visualStylePrompt ||
            'Выразительная обложка новости с коротким читаемым русским заголовком строго без капслока, плотный фон jpg без прозрачности'
        ),
        messageFormat: 'v2',
        imageCount: 1,
        mediaType: 'photo',
        aspectRatio: String(cfg.aspectRatio || '16:9'),
        useSourceImageReferences: cfg.useSourceImageReferences !== false,
        useAuthorAvatarAsReference: Boolean(cfg.useAuthorAvatarAsReference),
        ...imgExtra829
      }
    });
    edges.push({
      id: `e${edgeIdx++}`,
      sourceNodeId: lastNodeId,
      targetNodeId: 'node_image',
      branch: 'default'
    });
    lastNodeId = 'node_image';
    nextY += 185;
  }

  if (opts.format === 'rich') {
    if (includeIllustrations) {
      nodes.push({
        id: 'node_split',
        type: 'rich_split_parts',
        title: 'Разделение Rich по смыслу',
        subtitle: `${partsCount} ч. • Нейроразбивка • 1 Иирка`,
        x: 320,
        y: nextY,
        enabled: true,
        cost: 1,
        config: {
          partsCount,
          splitMode: 'ai_semantic',
          keepPartHeadings: true,
          handoffMode: 'parts_stream'
        }
      });
      edges.push({
        id: `e${edgeIdx++}`,
        sourceNodeId: lastNodeId,
        targetNodeId: 'node_split',
        branch: 'default'
      });
      lastNodeId = 'node_split';
      nextY += 185;

      nodes.push({
        id: 'node_part_image',
        type: 'rich_part_image',
        title: 'Картинка к части Rich',
        subtitle: `${fnShortLabel} • Для всех ${partsCount} частей • После заголовка`,
        x: 320,
        y: nextY,
        enabled: true,
        cost: unitImgCost * partsCount,
        config: {
          applyToParts: 'all',
          selectedPartNumbers: Array.from({ length: partsCount }, (_, idx) => idx + 1),
          partVisualPosition: 'after_heading',
          functionMode: fnMode,
          useSourceImageReferences: cfg.useSourceImageReferences !== false,
          useAuthorAvatarAsReference: Boolean(cfg.useAuthorAvatarAsReference),
          aspectRatio: String(cfg.aspectRatio || 'auto'),
          ...imgExtra829,
          styleHint: String(cfg.visualStylePrompt || '').trim()
        }
      });
      edges.push({
        id: `e${edgeIdx++}`,
        sourceNodeId: lastNodeId,
        targetNodeId: 'node_part_image',
        branch: 'default'
      });
      lastNodeId = 'node_part_image';
      nextY += 185;

      nodes.push({
        id: 'node_assemble',
        type: 'rich_assemble_post',
        title: 'Сборка частей в единый Rich-пост',
        subtitle: 'Сборка в Markdown',
        x: 320,
        y: nextY,
        enabled: true,
        cost: 0,
        config: {
          includeMainTitle: true,
          partSeparator: 'line',
          appendSignatureInAssemble: false
        }
      });
      edges.push({
        id: `e${edgeIdx++}`,
        sourceNodeId: lastNodeId,
        targetNodeId: 'node_assemble',
        branch: 'default'
      });
      lastNodeId = 'node_assemble';
      nextY += 185;
    }

    nodes.push({
      id: 'node_beauty',
      type: 'format_beauty_post',
      title: 'Красивое оформление Rich',
      subtitle: 'Rich • Заголовок темы • Нейростиль • 1 Иирка',
      x: 320,
      y: nextY,
      enabled: true,
      cost: 1,
      config: {
        formattingEngine: 'ai_stylist',
        includeTopicHeading: true,
        headingDecor: 'sparkle',
        topicHeadingTemplate: '{{topic}}',
        postStyleId: opts.matchedStyle ? opts.matchedStyle.id : 'expert',
        postStyle: opts.styleLabel,
        richLayoutPreset: String(cfg.richLayoutPreset || 'editorial_longread'),
        maxCharsRich: Number(cfg.maxChars || 5500),
        richUseSubheadings: true,
        richUseBoldItalic: true,
        richUseBlockquote: true,
        richUseChecklist: true,
        richUseDividers: true
      }
    });
    edges.push({
      id: `e${edgeIdx++}`,
      sourceNodeId: lastNodeId,
      targetNodeId: 'node_beauty',
      branch: 'default'
    });
    lastNodeId = 'node_beauty';
    nextY += 185;
  }

  nodes.push({
    id: 'node_publish',
    type: 'publish_post',
    title: 'Публикация (черновик и Telegram)',
    subtitle: `${opts.targetChannels.length} кан. • Очередь канала (слоты)`,
    x: 320,
    y: nextY,
    enabled: true,
    cost: 0,
    config: {
      channelId: opts.primaryCh,
      channels: opts.targetChannels,
      publishTimingMode: 'channel_queue',
      timezone: 'Europe/Moscow',
      publishToSocialFeed: true,
      publishToRss: true,
      ...(opts.matchedStyle ? { styleId: opts.matchedStyle.id, styleTitle: opts.styleLabel } : {}),
      ...(opts.templateId ? { scenarioId: opts.templateId } : {})
    }
  });

  edges.push({
    id: `e${edgeIdx}`,
    sourceNodeId: lastNodeId,
    targetNodeId: 'node_publish',
    branch: 'default'
  });

  const schedule =
    rssMode === 'schedule'
      ? `Rss по расписанию (${rssCronTimes[0] || '09:00'})`
      : 'Rss по обновлению (каждые 5 мин.)';

  return { nodes, edges, schedule };
}
