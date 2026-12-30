export type InfopovodRecurrence = 'yearly' | 'once' | 'weekly' | 'monthly' | 'daily';

export interface InfopovodItem {
  id: string;
  userId: string;
  title: string;
  description: string;
  /**
   * - yearly: 'MM-DD' (no year — repeats every year)
   * - once: 'YYYY-MM-DD'
   * - monthly: day number '1'..'31'
   * - weekly / daily: '' (not used)
   */
  startDate: string;
  /**
   * - yearly: 'MM-DD' (may wrap across New Year, e.g. 12-25 -> 01-08)
   * - once: 'YYYY-MM-DD'
   * - monthly: day number '1'..'31'
   * - weekly / daily: '' (not used)
   */
  endDate: string;
  recurrence: InfopovodRecurrence;
  /** Comma-separated JS weekdays for weekly recurrence: 0=Вс, 1=Пн, 2=Вт, 3=Ср, 4=Чт, 5=Пт, 6=Сб */
  recurrenceDays: string;
  enabled: boolean;
  isDefault: boolean;
  sortOrder: number;
  updatedAt: string;
}

export interface InfopovodSeedDef {
  slug: string;
  title: string;
  description: string;
  recurrence: InfopovodRecurrence;
  startDate: string;
  endDate: string;
  recurrenceDays?: string;
}

/**
 * Default Russian holidays (yearly, WITHOUT year!) plus example recurring infopovods
 * (Friday, Monday, Weekend, Start/End of month). All seeded disabled by default.
 */
export const RUSSIAN_HOLIDAYS_SEED: InfopovodSeedDef[] = [
  {
    slug: 'new_year_holidays',
    title: 'Новый год и новогодние каникулы',
    description:
      'Тёплая праздничная атмосфера начала года, подведение итогов, планы и цели, уютный семейный отдых, подарки и лёгкие вовлекающие темы.',
    recurrence: 'yearly',
    startDate: '01-01',
    endDate: '01-08'
  },
  {
    slug: 'orthodox_christmas',
    title: 'Рождество Христово',
    description:
      'Светлый семейный праздник, добро, уют, забота о близких, традиции, спокойный и душевный тон без агрессивных продаж.',
    recurrence: 'yearly',
    startDate: '01-06',
    endDate: '01-07'
  },
  {
    slug: 'old_new_year',
    title: 'Старый Новый год',
    description:
      'Лёгкий ностальгический повод ещё раз загадать желание, красиво закрыть праздничную тему и плавно войти в рабочий ритм года.',
    recurrence: 'yearly',
    startDate: '01-13',
    endDate: '01-14'
  },
  {
    slug: 'students_day',
    title: 'День студента (Татьянин день)',
    description:
      'Тема учёбы, развития, новых навыков, курсов, молодости, энергии и полезных лайфхаков для саморазвития.',
    recurrence: 'yearly',
    startDate: '01-25',
    endDate: '01-25'
  },
  {
    slug: 'valentines_day',
    title: 'День всех влюблённых',
    description:
      'Любовь, забота, приятные знаки внимания, идеи подарков, романтическая и эстетичная подача, истории о людях и вдохновении.',
    recurrence: 'yearly',
    startDate: '02-13',
    endDate: '02-14'
  },
  {
    slug: 'defender_day',
    title: 'День защитника Отечества (23 февраля)',
    description:
      'Уважение, надёжность, сила характера, поддержка близких, идеи подарков для мужчин, тёплые поздравления и сдержанно-праздничный стиль.',
    recurrence: 'yearly',
    startDate: '02-20',
    endDate: '02-23'
  },
  {
    slug: 'maslenitsa',
    title: 'Масленичная неделя',
    description:
      'Тёплые проводы зимы, традиции, блины, солнечное весеннее настроение, семейные встречи и уютный народный колорит.',
    recurrence: 'yearly',
    startDate: '02-24',
    endDate: '03-02'
  },
  {
    slug: 'womens_day',
    title: 'Международный женский день (8 марта)',
    description:
      'Весна, цветы, благодарность, вдохновение, забота о себе, идеи подарков, эстетика лёгкости, красоты и тёплых поздравлений.',
    recurrence: 'yearly',
    startDate: '03-05',
    endDate: '03-08'
  },
  {
    slug: 'cosmonautics_day',
    title: 'День космонавтики (12 апреля)',
    description:
      'Тема открытий, смелых идей, технологий, будущего, масштабирования и космических амбиций.',
    recurrence: 'yearly',
    startDate: '04-12',
    endDate: '04-12'
  },
  {
    slug: 'spring_labor_day',
    title: 'Праздник Весны и Труда (1 мая)',
    description:
      'Весеннее обновление, баланс работы и отдыха, майские выходные, прогулки на природе, перезагрузка и лёгкое праздничное настроение.',
    recurrence: 'yearly',
    startDate: '05-01',
    endDate: '05-03'
  },
  {
    slug: 'victory_day',
    title: 'День Победы (9 мая)',
    description:
      'День памяти, благодарности, уважения к истории и семейных ценностей. Строго корректный, торжественный и тёплый тон без неуместного юмора.',
    recurrence: 'yearly',
    startDate: '05-08',
    endDate: '05-09'
  },
  {
    slug: 'russia_day',
    title: 'День России (12 июня)',
    description:
      'Летние выходные, путешествия по стране, локальная культура, гордость за достижения, позитивная и объединяющая подача.',
    recurrence: 'yearly',
    startDate: '06-11',
    endDate: '06-12'
  },
  {
    slug: 'family_day',
    title: 'День семьи, любви и верности (8 июля)',
    description:
      'Семейные традиции, поддержка близких, тёплые истории, забота, доверие, символика ромашки и летнего солнца.',
    recurrence: 'yearly',
    startDate: '07-08',
    endDate: '07-08'
  },
  {
    slug: 'knowledge_day',
    title: 'День знаний (1 сентября)',
    description:
      'Старт нового учебного и делового сезона, обучение, свежие цели, системность, чек-листы, осеннее вдохновение.',
    recurrence: 'yearly',
    startDate: '08-30',
    endDate: '09-02'
  },
  {
    slug: 'unity_day',
    title: 'День народного единства (4 ноября)',
    description:
      'Единство, сотрудничество, сила сообщества, поддержка друг друга, тёплая осенняя атмосфера длинных выходных.',
    recurrence: 'yearly',
    startDate: '11-02',
    endDate: '11-04'
  },
  {
    slug: 'black_friday',
    title: 'Чёрная пятница и сезон акций',
    description:
      'Выгодные предложения, честные скидки, ограниченное время, подборки лучшего и акцент на реальную пользу для читателя.',
    recurrence: 'yearly',
    startDate: '11-24',
    endDate: '11-30'
  },
  {
    slug: 'pre_new_year_season',
    title: 'Предновогодний сезон и итоги года',
    description:
      'Подготовка к празднику, чек-листы закрытия задач, благодарность аудитории, подарки, мечты и планы на следующий год, уютная зимняя магия.',
    recurrence: 'yearly',
    startDate: '12-15',
    endDate: '12-31'
  },
  // Example recurring infopovods (weekly / monthly)
  {
    slug: 'recurring_friday',
    title: 'Пятница — конец рабочей недели',
    description:
      'Лёгкое пятничное настроение, выдох после недели, полезные подборки, идеи для отдыха, кино, встреч и планов на выходные.',
    recurrence: 'weekly',
    startDate: '',
    endDate: '',
    recurrenceDays: '5'
  },
  {
    slug: 'recurring_monday',
    title: 'Понедельник — старт недели',
    description:
      'Собранный и бодрый старт рабочей недели, фокус на главном, планирование задач, чек-листы и вдохновляющий настрой без давления.',
    recurrence: 'weekly',
    startDate: '',
    endDate: '',
    recurrenceDays: '1'
  },
  {
    slug: 'recurring_weekend',
    title: 'Выходные дни (отдых и перезагрузка)',
    description:
      'Спокойная атмосфера субботы и воскресенья, неспешное чтение, личные истории, уютные образы, прогулки и забота о ресурсе.',
    recurrence: 'weekly',
    startDate: '',
    endDate: '',
    recurrenceDays: '6,0'
  },
  {
    slug: 'recurring_month_start',
    title: 'Начало месяца — цели и планы',
    description:
      'Свежий старт месяца: ориентиры, привычки, планирование бюджета, проектов и контент-плана.',
    recurrence: 'monthly',
    startDate: '1',
    endDate: '3'
  },
  {
    slug: 'recurring_month_end',
    title: 'Конец месяца — итоги и выводы',
    description:
      'Подведение итогов месяца, разбор побед и уроков, полезные сводки и подготовка к новому периоду.',
    recurrence: 'monthly',
    startDate: '28',
    endDate: '31'
  }
];

export function buildSeededRussianHolidaysForUser(
  userId: string,
  referenceDate: Date = new Date()
): InfopovodItem[] {
  const nowIso = referenceDate.toISOString();

  return RUSSIAN_HOLIDAYS_SEED.map((seed, index) => ({
    id: `infopovod_default_${userId}_${seed.slug}`,
    userId,
    title: seed.title,
    description: seed.description,
    startDate: seed.startDate,
    endDate: seed.endDate,
    recurrence: seed.recurrence,
    recurrenceDays: seed.recurrenceDays || '',
    enabled: false,
    isDefault: true,
    sortOrder: index + 1,
    updatedAt: nowIso
  }));
}
