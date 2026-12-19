import type { PgCloudDatabase as Database } from '../pg/cache/pgMemAdapter';

export interface CascadeAcademyMatch {
  primarySectionSlug: string;
  primarySectionTitle: string;
  secondarySectionSlug?: string;
  hintedArticleIds: string[];
  matchedTopicLabels: string[];
}

interface SectionCascadeRule {
  slug: string;
  title: string;
  pathPrefixes: string[];
  keywords: RegExp[];
  weight: number;
}

const SECTION_CASCADE_RULES: SectionCascadeRule[] = [
  {
    slug: 'crossposting-parser',
    title: 'Кросспостинг, Парсер и Внешние RSS',
    pathPrefixes: ['/crosspost'],
    keywords: [
      /(парсер|@iismm|@iismmai|парсинг|донор|канал.?донор)/i,
      /(кросспост|слот|очередь канала|временн.*слот|авто.?очеред)/i,
      /(готовы[ех]?\s+rss|внешн.*rss|каталог rss|виджет на сайт|публичн.*rss|rss.?лента сайта)/i,
      /(дзен|@zen_sync_bot|синхробот|сетка|setka|кросспостинг)/i,
      /(keep_original|replace_with_generated|remove_original|двусторон.*привязк|правил.*рерайт)/i
    ],
    weight: 4
  },
  {
    slug: 'automation-scenarios',
    title: 'Сценарии автоматизации',
    pathPrefixes: ['/scenarios'],
    keywords: [
      /(сценари|цепочк|автопостинг|воркфлоу|триггер|конвейер|карта блоков)/i,
      /(rss.?триггер|выбор.*нейросет.*rss|2 иирк|за сколько дней|последних?\s*7\s*дн|1.?7\s*дн|критери.*отбор|дедупликац|поллер)/i,
      /(каскадн.*карусел|прошл.*кадр|прошл.*сгенерирован|референс.*прошл|сохранять персонаж|анекдот)/i,
      /(красив.*пост|beautypost|мульти.?расписан|часов.*пояс|таймерн.*пауз|ручн.*пауз|кнопк.*остановить|возврат иирок)/i,
      /(помощник иирк|собрать сценарий голосом|откат верси|подробн.*лог)/i
    ],
    weight: 4
  },
  {
    slug: 'posts-v2-rich',
    title: 'Черновики постов v2 и Rich',
    pathPrefixes: ['/posts', '/neuroplan'],
    keywords: [
      /(редактор пост|черновик|markdown.?v2|формат v2|формат rich|rich.?формат)/i,
      /(встроенн.*кнопк|<tg-button|tg-button-row|инлайн.?кнопк|спойлер|якор|сноск|таблиц|latex|формул)/i,
      /(нейроплан|15 пост|контент.?план на 15|взять стиль)/i,
      /(генератор картин|829|818|791|826|621|787|muse|nano banana|grok|flux|gpt image|цензур.*запас|16 референс|конструктор карусел)/i,
      /(тест в личку|бот.?отправ|предпросмотр|перенести в текст)/i
    ],
    weight: 3
  },
  {
    slug: 'profile-channels-teams',
    title: 'Профиль, каналы и Команды',
    pathPrefixes: ['/profile', '/channels', '/teams', '/brand', '/api-keys', '/roundtable', '/enterprise'],
    keywords: [
      /(профиль|аватар|привязка telegram|telegram id|\+300 иирк|три кошельк|сгораем|вечны|вводный тур)/i,
      /(подключ.*канал|@iirkibot|админ.*бот|подпись канал|авторская подпись)/i,
      /(команд|соавтор|роль в команд|пригласител.*ссылк|мультиплеер)/i,
      /(брендбук|brandbook|водян.*знак|логотип на фото|фирмен.*стил)/i,
      /(api.?ключ|mcp.?сервер|кругл.*стол|ии.?маркетолог|enterprise|энтерпрайз|выделен.*сервер)/i
    ],
    weight: 3
  },
  {
    slug: 'tariffs-partner',
    title: 'Тарифы и Партнерка',
    pathPrefixes: ['/tarif', '/prices', '/partner'],
    keywords: [
      /(тариф|старт|разгон|отрыв|космос|иирк|пополн|робокасс|автопродлен)/i,
      /(стоимост.*генерац|сколько стоит|курс.*иирк|очередь списания|транзакц)/i,
      /(партнер|реферал|10%|процент|пригласител|промо.?пост в 1 клик|вывод.*рубл)/i
    ],
    weight: 3
  },
  {
    slug: 'social-chats',
    title: 'Соцсеть и Чаты',
    pathPrefixes: ['/social', '/chat', '/blog'],
    keywords: [
      /(соцсет|авторская лент|подписк.*автор|лент.*блог|взять стиль|лайк|комментар)/i,
      /(чат|сообщен|переписк|голосовое сообщен|группов.*чат|личн.*чат|закреп.*сообщен)/i
    ],
    weight: 3
  },
  {
    slug: 'calendar-history-gallery',
    title: 'Календарь, История и Галерея',
    pathPrefixes: ['/calendar', '/gallery'],
    keywords: [
      /(календар|контент.?план по дням|история публикац|экспорт.*csv|импорт.*таблиц|сетка месяц)/i,
      /(галере|облачн.*хранилищ|папки галереи|медиа.?прокси|пост в один клик)/i
    ],
    weight: 3
  },
  {
    slug: 'folders-selections',
    title: 'Настройка Папок и Подборок',
    pathPrefixes: ['/folders'],
    keywords: [
      /(папки взаимн|общая папка|addlist|взаимный пиар|биржа пиара|сводн.*ссылк)/i,
      /(подборк.*канал|карточк.*участник|автопроверка размещен|@iirkibot.*папк)/i
    ],
    weight: 3
  }
];

interface SubArticleHintRule {
  articleId: string;
  sectionSlug: string;
  pattern: RegExp;
}

const ARTICLE_HINT_RULES: SubArticleHintRule[] = [
  {
    articleId: 'acad_crosspost_1',
    sectionSlug: 'crossposting-parser',
    pattern: /(парсер|@iismm|@iismmai|донор|правил.*рерайт|двусторон.*привязк|keep_original|replace_with_generated|remove_original)/i
  },
  {
    articleId: 'acad_crosspost_2',
    sectionSlug: 'crossposting-parser',
    pattern: /(слот|очередь канала|готовы[ех]?\s+rss|10 готовых|виджет на сайт|публичн.*rss|дзен|@zen_sync_bot|сетка)/i
  },
  {
    articleId: 'acad_scenarios_1',
    sectionSlug: 'automation-scenarios',
    pattern: /(карта блоков|список блоков|таймерн.*пауз|мульти.?расписан|остановить|возврат иирок|лог.*выполнен|тест.*реальн.*времен)/i
  },
  {
    articleId: 'acad_scenarios_2',
    sectionSlug: 'automation-scenarios',
    pattern: /(rss|лент.*новост|1.?7\s*дн|последних?\s*7\s*дн|2 иирк|отбор.*нейросет|критери.*отбор|дедупликац|поллер)/i
  },
  {
    articleId: 'acad_scenarios_3',
    sectionSlug: 'automation-scenarios',
    pattern: /(каскадн|карусел|прошл.*кадр|прошл.*картинк|референс|красив.*пост|beautypost|рерайт|персонаж.*одежд)/i
  },
  {
    articleId: 'acad_scenarios_4',
    sectionSlug: 'automation-scenarios',
    pattern: /(помощник иирк|собрать.*голосом|иирка.*сценари|откат верси)/i
  },
  {
    articleId: 'acad_profile_1',
    sectionSlug: 'profile-channels-teams',
    pattern: /(профиль|telegram id|\+300|три баланс|сгораем|вечн|вводный тур|привязк.*телеграм|парол)/i
  },
  {
    articleId: 'acad_profile_2',
    sectionSlug: 'profile-channels-teams',
    pattern: /(подключ.*канал|@iirkibot|администратор|подпись|команд|соавтор|пригласител)/i
  },
  {
    articleId: 'acad_profile_3',
    sectionSlug: 'profile-channels-teams',
    pattern: /(брендбук|водян.*знак|api.?ключ|mcp|кругл.*стол|ии.?маркетолог|enterprise|энтерпрайз)/i
  },
  {
    articleId: 'acad_posts_1',
    sectionSlug: 'posts-v2-rich',
    pattern: /(v2|markdownv2|rich|встроенн.*кнопк|<tg-button|спойлер|таблиц|latex|якор|лимит.*символ)/i
  },
  {
    articleId: 'acad_posts_2',
    sectionSlug: 'posts-v2-rich',
    pattern: /(нейроплан|15 пост|генератор картин|829|818|791|826|621|787|цензур|карусел|тест в личку|взять стиль)/i
  },
  {
    articleId: 'acad_tariffs_1',
    sectionSlug: 'tariffs-partner',
    pattern: /(тариф|старт|разгон|отрыв|космос|иирк|робокасс|стоимост|автопродлен)/i
  },
  {
    articleId: 'acad_tariffs_2',
    sectionSlug: 'tariffs-partner',
    pattern: /(партнер|реферал|10%|промо.?пост|зарабатыва|вывод)/i
  },
  {
    articleId: 'acad_social_1',
    sectionSlug: 'social-chats',
    pattern: /(лент|подписк|соцсет|блог|лайк|комментар|взять стиль)/i
  },
  {
    articleId: 'acad_social_2',
    sectionSlug: 'social-chats',
    pattern: /(чат|голосово|переписк|групп.*чат)/i
  },
  {
    articleId: 'acad_calendar_1',
    sectionSlug: 'calendar-history-gallery',
    pattern: /(календар|истори|csv|контент.?план)/i
  },
  {
    articleId: 'acad_calendar_2',
    sectionSlug: 'calendar-history-gallery',
    pattern: /(галере|папки.*файл|медиа.?прокси|пост в 1 клик)/i
  },
  {
    articleId: 'acad_folders_1',
    sectionSlug: 'folders-selections',
    pattern: /(папк|addlist|взаимн.*пиар)/i
  },
  {
    articleId: 'acad_folders_2',
    sectionSlug: 'folders-selections',
    pattern: /(подборк|карточк|аватар.*канал)/i
  }
];

function extractSearchStems(text: string): string[] {
  const cleaned = String(text || '')
    .toLowerCase()
    .replace(/[^а-яёa-z0-9@_-]/gi, ' ');
  const stopWords = new Set([
    'как', 'что', 'где', 'когда', 'почему', 'зачем', 'какой', 'какая', 'какие',
    'можно', 'нужно', 'мне', 'мой', 'моя', 'мои', 'вас', 'ваш', 'это', 'для',
    'при', 'или', 'про', 'подскажите', 'расскажи', 'помоги', 'есть', 'тут', 'здесь',
    'через', 'после', 'чтобы', 'если', 'было', 'будет', 'этого', 'своего'
  ]);
  return Array.from(
    new Set(
      cleaned
        .split(/\s+/)
        .map((w) => w.trim())
        .filter((w) => w.length >= 3 && !stopWords.has(w))
        .map((w) => (w.length > 5 && !w.startsWith('@') ? w.slice(0, Math.max(4, w.length - 2)) : w))
    )
  ).slice(0, 16);
}

function stripMarkdownImagesAndHtml(raw: string): string {
  return String(raw || '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractFocusedContentSlice(content: string, stems: string[], maxLen: number): string {
  const clean = stripMarkdownImagesAndHtml(content);
  if (clean.length <= maxLen) return clean;

  // Always preserve the intro overview (~1200 chars), then append highest-matching segments
  const introLen = Math.min(1200, Math.floor(maxLen * 0.35));
  const intro = clean.slice(0, introLen);
  const rest = clean.slice(introLen);
  const chunkSize = 700;
  const chunks: Array<{ idx: number; text: string; score: number }> = [];

  for (let i = 0; i < rest.length; i += chunkSize) {
    const piece = rest.slice(i, i + chunkSize);
    const low = piece.toLowerCase();
    let score = 0;
    for (const st of stems) {
      if (low.includes(st)) score += 3;
    }
    chunks.push({ idx: i, text: piece, score });
  }

  chunks.sort((a, b) => b.score - a.score || a.idx - b.idx);
  const remainingBudget = maxLen - intro.length - 20;
  const picked: Array<{ idx: number; text: string }> = [];
  let used = 0;

  for (const ch of chunks) {
    if (used + ch.text.length > remainingBudget) break;
    picked.push({ idx: ch.idx, text: ch.text });
    used += ch.text.length;
  }

  picked.sort((a, b) => a.idx - b.idx);
  return `${intro}\n...\n${picked.map((p) => p.text).join(' ... ')}`.slice(0, maxLen);
}

/**
 * Level 1 Cascade: Classifies user question & current route into the exact Academy section
 * (among all 8 sections) and identifies candidate sub-articles before reading PostgreSQL.
 */
export function classifyAcademyArticleTypeCascade(
  questionText: string,
  currentPath: string = '/',
  recentContext: string = ''
): CascadeAcademyMatch {
  const pathLow = String(currentPath || '/').toLowerCase();
  const combinedQuestion = `${questionText} ${recentContext ? recentContext.slice(0, 300) : ''}`.trim();

  const sectionScores = SECTION_CASCADE_RULES.map((rule) => {
    let score = 0;
    for (const pref of rule.pathPrefixes) {
      if (pathLow.includes(pref)) {
        score += 6;
      }
    }
    for (const rx of rule.keywords) {
      if (rx.test(questionText)) {
        score += 8 * (rule.weight / 3);
      } else if (rx.test(combinedQuestion)) {
        score += 3;
      }
    }
    return { rule, score };
  });

  sectionScores.sort((a, b) => b.score - a.score);

  const hintedArticleIds: string[] = [];
  const matchedTopicLabels: string[] = [];

  for (const hint of ARTICLE_HINT_RULES) {
    if (hint.pattern.test(questionText)) {
      hintedArticleIds.push(hint.articleId);
      const secMatch = SECTION_CASCADE_RULES.find((s) => s.slug === hint.sectionSlug);
      if (secMatch && !matchedTopicLabels.includes(secMatch.title)) {
        matchedTopicLabels.push(secMatch.title);
      }
      const targetSecScore = sectionScores.find((s) => s.rule.slug === hint.sectionSlug);
      if (targetSecScore) {
        targetSecScore.score += 10;
      }
    }
  }

  sectionScores.sort((a, b) => b.score - a.score);

  const primary = sectionScores[0]?.rule || SECTION_CASCADE_RULES[0];
  const secondary =
    sectionScores[1] && sectionScores[1].score > 0 ? sectionScores[1].rule : undefined;

  return {
    primarySectionSlug: primary.slug,
    primarySectionTitle: primary.title,
    secondarySectionSlug: secondary?.slug,
    hintedArticleIds: Array.from(new Set(hintedArticleIds)),
    matchedTopicLabels
  };
}

/**
 * Level 2 Cascade: Queries published `academy_articles` rows from PostgreSQL, applies
 * section-level & article-level cascading scores, and extracts rich non-truncated context.
 */
export function queryAcademyRowsCascaded(
  db: Database,
  questionText: string,
  currentPath: string,
  recentContext: string = ''
): { count: number; text: string; cascadeMatch: CascadeAcademyMatch } {
  const cascadeMatch = classifyAcademyArticleTypeCascade(questionText, currentPath, recentContext);

  try {
    const stems = extractSearchStems(`${questionText} ${currentPath}`);
    const stmt = db.prepare(
      `SELECT * FROM academy_articles WHERE is_published != 0 ORDER BY sort_order ASC, created_at ASC`
    );

    const allArticles: Array<Record<string, string>> = [];
    while (stmt.step()) {
      const r = stmt.getAsObject() as Record<string, any>;
      allArticles.push({
        id: String(r.id || ''),
        sectionSlug: String(r.section_slug || ''),
        sectionTitle: String(r.section_title || ''),
        title: String(r.title || ''),
        summary: String(r.summary || ''),
        content: String(r.content || '')
      });
    }
    stmt.free();

    if (allArticles.length === 0) {
      return {
        count: 0,
        text: 'Таблица academy_articles пуста.',
        cascadeMatch
      };
    }

    const scored = allArticles.map((art) => {
      let score = 0;

      // Cascade Level 1 bonuses
      if (art.sectionSlug === cascadeMatch.primarySectionSlug) score += 16;
      else if (cascadeMatch.secondarySectionSlug && art.sectionSlug === cascadeMatch.secondarySectionSlug) {
        score += 8;
      }

      // Cascade Level 2 direct article hint bonus
      if (cascadeMatch.hintedArticleIds.includes(art.id)) {
        score += 22;
      }

      const titleLow = `${art.sectionTitle} ${art.title} ${art.summary}`.toLowerCase();
      const bodyLow = stripMarkdownImagesAndHtml(art.content).toLowerCase();

      for (const st of stems) {
        if (titleLow.includes(st)) score += 6;
        if (bodyLow.includes(st)) score += 2.5;
      }

      return { art, score };
    });

    scored.sort((a, b) => b.score - a.score);
    const top = scored.slice(0, 3).map((s) => s.art);

    const header = [
      `[Каскадная классификация раздела Академии]:`,
      `  • Определенный тип статьи (section_slug): "${cascadeMatch.primarySectionSlug}" (${cascadeMatch.primarySectionTitle})`,
      `  • Ссылка на раздел для пользователя: /academy/${cascadeMatch.primarySectionSlug}`,
      cascadeMatch.hintedArticleIds.length > 0
        ? `  • Целевые статьи по вопросу: ${cascadeMatch.hintedArticleIds.join(', ')}`
        : ''
    ]
      .filter(Boolean)
      .join('\n');

    const lines = top.map((a, idx) => {
      const charBudget = idx === 0 ? 4300 : 1800;
      const excerpt = extractFocusedContentSlice(a.content, stems, charBudget);
      return [
        `Строка #${idx + 1} [таблица: academy_articles, id="${a.id}", section_slug="${a.sectionSlug}"]:`,
        `  • колонка section_title: "${a.sectionTitle}"`,
        `  • колонка title: "${a.title}"`,
        `  • колонка summary: "${a.summary}"`,
        `  • колонка content: "${excerpt}"`
      ].join('\n');
    });

    return {
      count: top.length,
      text: `${header}\n\n${lines.join('\n\n')}`,
      cascadeMatch
    };
  } catch (err: any) {
    return {
      count: 0,
      text: `Ошибка чтения academy_articles: ${err?.message || err}`,
      cascadeMatch
    };
  }
}
