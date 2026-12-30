import { BRAND_ASSETS } from '../../constants/proTalkStorage';

export const IISMM_TEST_LOGO_URL = BRAND_ASSETS.logo;

export type OnboardingNetworkTrack = 'telegram' | 'vk' | 'ok' | 'dzen' | 'telegraph' | 'livejournal' | 'bastyon' | 'boosty' | 'multi';

export interface OnboardingTrackOption {
  id: OnboardingNetworkTrack;
  shortLabel: string;
  title: string;
  description: string;
  badge: string;
}

export const ONBOARDING_TRACK_OPTIONS: OnboardingTrackOption[] = [
  {
    id: 'telegram',
    shortLabel: 'Telegram',
    title: 'Только Telegram',
    description: 'Бот, канал v2/Rich, проверка в личку и автосценарии.',
    badge: 'TG'
  },
  {
    id: 'vk',
    shortLabel: 'ВКонтакте',
    title: 'Только ВКонтакте',
    description: 'Личная стена и сообщества, фото/карусели, видео и Истории по выбору.',
    badge: 'ВК'
  },
  {
    id: 'ok',
    shortLabel: 'Одноклассники',
    title: 'Только Одноклассники',
    description: 'Личная стена и группы OK.ru, альбомы до 10 фото, видео и Моменты по выбору.',
    badge: 'OK.ru'
  },
  {
    id: 'dzen',
    shortLabel: 'Дзен',
    title: 'Только Дзен',
    description: 'Личные RSS 2.0-ленты с обложками или связка с @zen_sync_bot.',
    badge: 'ДЗЕН'
  },
  {
    id: 'telegraph',
    shortLabel: 'Telegraph',
    title: 'Только Telegraph',
    description: 'Создание аккаунта telegra.ph в 1 клик и публикация лонгридов с фото.',
    badge: 'TPH'
  },
  {
    id: 'livejournal',
    shortLabel: 'LiveJournal',
    title: 'Только LiveJournal (ЖЖ)',
    description: 'Личный блог и сообщества ЖЖ, <lj-cut>, теги и настройки приватности.',
    badge: 'ЖЖ'
  },
  {
    id: 'bastyon',
    shortLabel: 'Bastyon',
    title: 'Только Bastyon',
    description: 'Pocketnet/Bastyon без приватных ключей: конвертер правил, теги ≤5, фото ≤10 и Webhook-мост.',
    badge: 'BST'
  },
  {
    id: 'boosty',
    shortLabel: 'Boosty',
    title: 'Только Boosty',
    description: 'Кросспостинг из Telegram и других соцсетей: тизер, уровни доступа, теги ≤10 и Webhook-мост.',
    badge: 'BSTY'
  },
  {
    id: 'multi',
    shortLabel: 'Все сразу',
    title: 'Несколько соцсетей сразу',
    description: 'Единый поток: TG → ВК + OK.ru + Дзен + Telegraph + ЖЖ + Bastyon + Boosty и обратный мониторинг.',
    badge: 'ВСЕ'
  }
];

export const ONBOARDING_VK_OK_POST_TEMPLATES: OnboardingPostStarterTemplate[] = [
  {
    id: 'vk_ok_welcome_plain',
    format: 'v2',
    label: 'Живое знакомство (без Telegram-тегов, для ВК и OK.ru)',
    badge: 'Чистый текст · ВК / OK',
    title: 'Привет! Рассказываю, о чём эта страница',
    attachmentType: 'photo',
    attachmentUrl: IISMM_TEST_LOGO_URL,
    content: [
      'Всем привет! Проверяю публикацию через новый удобный кабинет — теперь всё выходит аккуратно и с живой картинкой.',
      'Здесь я буду делиться короткими историями из практики, полезными находками и реальными советами без воды.',
      'Напишите в комментариях, какая тема для вас сейчас самая важная — разберу её в следующем посте!'
    ].join('\n\n')
  },
  {
    id: 'vk_ok_checklist_plain',
    format: 'v2',
    label: 'Личный чек-лист из 3 шагов (для ВК и OK.ru)',
    badge: 'Полезный пост · ВК / OK',
    title: '3 привычки, которые помогают вести блог спокойно',
    attachmentType: 'photo',
    attachmentUrl: IISMM_TEST_LOGO_URL,
    content: [
      'Раньше каждый пост отнимал целый вечер. Вот три простые вещи, которые всё изменили:',
      '1. Записываю короткие мысли сразу в заметки.\n2. Пишу простым языком — как рассказываю друзьям.\n3. Настраиваю выход по расписанию заранее.',
      'Сохраняйте себе, если тоже хотите публиковать регулярно и без спешки!'
    ].join('\n\n')
  }
];

export interface OnboardingInlineButtonItem {
  id: string;
  text: string;
  type: 'url';
  url: string;
  style?: 'default' | 'primary' | 'brand' | 'orange';
}

export interface OnboardingStateRecord {
  userId: string;
  currentStep: number;
  step1Done: boolean;
  step2Done: boolean;
  step3Done: boolean;
  step4Done: boolean;
  tourCompleted: boolean;
  dismissed: boolean;
  selectedChannelId: string;
  createdPostId: string;
  createdScenarioId: string;
  updatedAt: string;
}

export interface OnboardingAccountInfo {
  userId: string;
  hasEmail: boolean;
  hasTelegram: boolean;
  email: string;
  telegramId?: number;
  username: string;
  balance: number;
  tariff: string;
  startEmailGranted: boolean;
  startTmaGranted: boolean;
  channelsCount: number;
  postsCount: number;
  scenariosCount: number;
}

export interface OnboardingPostStarterTemplate {
  id: string;
  format: 'v2' | 'rich';
  label: string;
  badge: string;
  title: string;
  content: string;
  attachmentType?: 'photo' | 'none';
  attachmentUrl?: string;
  inlineButtons?: OnboardingInlineButtonItem[][];
}

export const STEP2_CHANNEL_LOGO_TEST_TEMPLATES: OnboardingPostStarterTemplate[] = [
  {
    id: 'step2_logo_v2',
    format: 'v2',
    label: 'Проверочный пост от лица автора (формат Telegram v2)',
    badge: 'Живой тест с обложкой · v2',
    title: 'Проверка связи: запускаю свой обновлённый канал',
    attachmentType: 'photo',
    attachmentUrl: IISMM_TEST_LOGO_URL,
    content: [
      '<b>Всем привет! Только что подключил канал и проверяю, как всё смотрится в ленте.</b>',
      'Я решил не мучить вас сухими тестами, а сразу проверить живой формат: аккуратную картинку сверху, лёгкие абзацы и удобную кнопку снизу.',
      '• Короткие живые заметки из моего опыта вместо скучных пересказов\n• Реальные истории, ошибки и удачные находки без пластика\n• Возможность сразу написать мне или перейти по кнопке ниже',
      '<blockquote>Если картинка загрузилась чётко, а кнопка снизу открывается — значит, канал полностью готов к работе!</blockquote>'
    ].join('\n\n'),
    inlineButtons: [
      [
        {
          id: 'btn_step2_v2_bot',
          text: '✨ Открыть бота платформы',
          type: 'url',
          url: 'https://t.me/IIrkiBot',
          style: 'primary'
        }
      ]
    ]
  },
  {
    id: 'step2_logo_rich',
    format: 'rich',
    label: 'Проверочная мини-история с логотипом (формат Rich)',
    badge: 'Живой тест · Rich',
    title: 'Как я настроил канал за пару минут и что проверил в первом посте',
    attachmentType: 'none',
    attachmentUrl: '',
    content: [
      '# Как я проверил журнальную вёрстку Rich перед первым выпуском',
      `![Обложка с фирменным знаком](${IISMM_TEST_LOGO_URL})`,
      'Мне важно, чтобы длинные истории было приятно читать с телефона — без слипшихся простыней текста и лишнего шума.',
      '## Что сразу видно в этом тестовом посте',
      '- Картинка встраивается прямо по ходу рассказа, а не только в шапке',
      '- Заголовки, списки и цитаты аккуратно дышат благодаря пустым строкам',
      '- Под статьёй спокойно работают интерактивные кнопки для читателей',
      '---',
      '> Если этот тест уже дошёл до канала или в личные сообщения, можно смело включать автосценарии и писать посты в своё удовольствие.'
    ].join('\n\n'),
    inlineButtons: [
      [
        {
          id: 'btn_step2_rich_bot',
          text: '🚀 Перейти в Telegram-бота',
          type: 'url',
          url: 'https://t.me/IIrkiBot',
          style: 'brand'
        }
      ]
    ]
  }
];

export const ONBOARDING_POST_TEMPLATES: OnboardingPostStarterTemplate[] = [
  {
    id: 'welcome_expert_v2',
    format: 'v2',
    label: 'Знакомство с каналом: честный пост от первого лица (v2)',
    badge: 'Живое знакомство · v2',
    title: 'О чём этот канал и почему я решил вести его именно так',
    attachmentType: 'photo',
    attachmentUrl: IISMM_TEST_LOGO_URL,
    content: [
      '<b>Привет! Рад, что заглянули ко мне на канал.</b>',
      'Я устал от однотипных постов, которые будто под копирку пишут роботы, поэтому здесь буду делиться только тем, что проверял лично.',
      '• Реальные случаи из работы и жизни — и удачные, и те, где пришлось выкручиваться\n• Наблюдения, о которых не пишут в скучных учебниках\n• Находки, советы после проб и ошибок и живые обсуждения с вами',
      '<blockquote>Напишите в комментариях или в личку, какая тема вам сейчас ближе всего — разберём в следующих постах!</blockquote>'
    ].join('\n\n'),
    inlineButtons: [
      [
        {
          id: 'tpl_v2_1',
          text: '💬 Написать вопрос в бота',
          type: 'url',
          url: 'https://t.me/IIrkiBot',
          style: 'primary'
        }
      ]
    ]
  },
  {
    id: 'checklist_value_v2',
    format: 'v2',
    label: 'Как я перестал тратить вечера на посты: 3 привычки (v2)',
    badge: 'Личный опыт · v2',
    title: 'Как я сам перестал выгорать от ведения канала — 3 мои привычки',
    attachmentType: 'photo',
    attachmentUrl: IISMM_TEST_LOGO_URL,
    content: [
      '<b>Раньше каждый пост выжимал из меня полвечера, пока я не поменял подход.</b>',
      'Вот что реально помогло мне не бросить канал через две недели:',
      '1. <b>Записываю живые ситуации сразу в заметки</b> — спор с клиентом, смешная оговорка или неожиданная мелочь уже готовы к выпуску.',
      '2. <b>Не пытаюсь казаться энциклопедией</b> — честно пишу, как делал сам и где споткнулся.',
      '3. <b>Собираю расписание заранее</b> — чтобы канал выходил ровно, даже когда неделя горит.',
      'Сохраняйте, если тоже хочется вести блог легко и без чувства вины!'
    ].join('\n\n'),
    inlineButtons: [
      [
        {
          id: 'tpl_v2_check_1',
          text: '✨ Запустить помощника',
          type: 'url',
          url: 'https://t.me/IIrkiBot',
          style: 'primary'
        },
        {
          id: 'tpl_v2_check_2',
          text: '📱 Открыть мини-приложение',
          type: 'url',
          url: 'https://t.me/IIrkiBot/app',
          style: 'default'
        }
      ]
    ]
  },
  {
    id: 'editorial_rich_article',
    format: 'rich',
    label: 'Как я это делал и какие советы вынес (журнальный Rich)',
    badge: 'История из практики · Rich',
    title: 'Как я наводил порядок в своём блоге и что сработало на самом деле',
    attachmentType: 'none',
    attachmentUrl: '',
    content: [
      '# Как я выстроил живой канал вместо сухой витрины',
      `![Иллюстрация к личному разбору](${IISMM_TEST_LOGO_URL})`,
      'Долгое время я писал слишком правильно и осторожно — и видел, как читатели молча пролистывают такие посты.',
      '## Что я поменял на собственном опыте',
      '- Убрал канцелярит и начал рассказывать истории так, как пересказываю их друзьям за кофе',
      '- Оставил короткие абзацы и воздух между блоками, чтобы глаза не уставали с экрана телефона',
      '- Настроил спокойный ритм публикаций заранее, не пытаясь выжать текст в полночь',
      '---',
      '> Главный вывод после десятков попыток: людям нужен живой человек по ту сторону экрана, а не идеальный справочник.'
    ].join('\n\n'),
    inlineButtons: [
      [
        {
          id: 'tpl_rich_1',
          text: '🚀 Попробовать в Telegram',
          type: 'url',
          url: 'https://t.me/IIrkiBot',
          style: 'brand'
        }
      ]
    ]
  },
  {
    id: 'brand_showcase_rich',
    format: 'rich',
    label: 'Личный чек-лист запуска за один вечер (формат Rich)',
    badge: 'Чек-лист практика · Rich',
    title: 'Мой вечерний план запуска: что я проверяю перед стартом',
    attachmentType: 'none',
    attachmentUrl: '',
    content: [
      '# Что я проверяю перед запуском новой рубрики',
      `![Фирменная обложка в формате Rich](${IISMM_TEST_LOGO_URL})`,
      'В формате Rich удобно собрать в одной публикации и живой текст, и наглядные кадры, и короткую памятку для себя.',
      '### Мой личный чек-лист перед выпуском',
      '- [x] Выбрал живой тон от первого лица без заумных штампов',
      '- [x] Проверил тестовую картинку и читаемость с телефона',
      '- [ ] Запустил первый автосценарий с удобным расписанием',
      '> Нажмите кнопку отправки теста ниже, чтобы сразу увидеть готовый пост в Telegram и в окне предпросмотра.'
    ].join('\n\n'),
    inlineButtons: [
      [
        {
          id: 'tpl_rich_guide_1',
          text: '✨ Открыть @IIrkiBot',
          type: 'url',
          url: 'https://t.me/IIrkiBot',
          style: 'primary'
        }
      ]
    ]
  }
];

export interface OnboardingTariffCard {
  name: string;
  priceLabel: string;
  iirkiPerMonth: string;
  highlight: string;
  features: string[];
}

export const ONBOARDING_TARIFF_CARDS: OnboardingTariffCard[] = [
  {
    name: 'Старт',
    priceLabel: 'Бесплатно',
    iirkiPerMonth: '300 Иирок при старте',
    highlight: 'Чтобы спокойно попробовать конструктор и выпустить первые посты',
    features: [
      'До +600 стартовых Иирок (300 за почту и 300 за Telegram)',
      'Редактор постов v2 и Rich с живым предпросмотром',
      'Создание картинок нейросетью (829 🍌🍌🍌, 787 Free, 621 Grok, 826 Flux, 818 Muse и 791 GPT)',
      'Живая генерация и оформление текста в сценариях по 1 Иирке'
    ]
  },
  {
    name: 'Разгон',
    priceLabel: 'Для регулярных каналов',
    iirkiPerMonth: 'Ежемесячное начисление Иирок',
    highlight: 'Когда хочется вести авторский канал стабильно и без рутины',
    features: [
      'Регулярный запас Иирок каждый месяц на тексты и обложки',
      'Автоматические сценарии по расписанию и Нейроплан на 15 дней',
      'Живые стили от первого лица под голос вашего канала',
      'Кросспостинг и собственная медиа-галерея'
    ]
  },
  {
    name: 'Отрыв',
    priceLabel: 'Для команды и сетки',
    iirkiPerMonth: 'Большой запас Иирок в месяц',
    highlight: 'Для авторов с несколькими каналами, продюсеров и редакций',
    features: [
      'Совместный доступ к каналам для вашей команды',
      'Параллельные сценарии с сериями картинок и кнопками',
      'Приоритетный запуск отложенных выходов без задержек',
      'Расширенная аналитика и партнёрские инструменты'
    ]
  },
  {
    name: 'Космос',
    priceLabel: 'Для крупных проектов',
    iirkiPerMonth: 'Максимальный пакет Иирок',
    highlight: 'Для медиа-команд, агентств и плотной сетки каналов',
    features: [
      'Крупные лимиты на каналы, участников и сценарии',
      'Серийная генерация комиксов, каруселей и инфографики (829 🍌🍌🍌, 826 Flux, 818 Muse и 791 GPT)',
      'Собственные публичные стили, шаблоны и приоритетная поддержка',
      'Удобное управление всеми проектами в одном кабинете'
    ]
  }
];
