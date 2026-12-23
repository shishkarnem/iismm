import type { GenerationTemplateItem } from './postAndStructureTemplates';

export const SCENARIO_HUMAN_TEMPLATES: GenerationTemplateItem[] = [
  // ===== 10 SCENARIO V2 TEMPLATES =====
  {
    id: 'v2_fast_autopost',
    category: 'scenario_v2',
    title: 'Случай из жизни от первого лица + живое фото',
    description:
      'Искренний рассказ о реальном рабочем или жизненном моменте от лица автора с живым фото и лёгким выводом.',
    prompt:
      'Пиши от первого лица как реальную историю из вчерашнего дня или рабочего опыта. Начни со сцены и мелкой детали, добавь эмоцию, без канцелярита и ИИ-штампов, и закончи простым человеческим наблюдением.',
    configJson: {
      format: 'v2',
      badge: 'Живой хит v2',
      topicAngle: 'Неожиданный случай из практики или дня, из которого получился честный вывод',
      postStyleId: 'life_incident',
      v2LayoutPreset: 'story_emotion_v2',
      imageStyleId: 'img_preset_photo_realistic',
      visualStylePrompt: 'Реалистичная живая фотография с естественным дневным светом, снято на 50mm f/1.8, без мультяшности и без глянца',
      functionMode: 'func_829',
      maxChars: 1000
    },
    isPublic: true,
    isSystem: true,
    sortOrder: 1,
    exampleText:
      'Сценарий запускается одной кнопкой: берёт свежую тему дня, пишет живой рассказ от первого лица с деталями («остывший кофе», «23:40 в чате»), прикладывает естественное фото и публикует готовый пост.'
  },
  {
    id: 'v2_how_i_did_tips',
    category: 'scenario_v2',
    title: 'Как я это делал + советы на своём опыте',
    description:
      'Вместо сухого «Топ-10 шагов»: личная история как пробовал сам, где обжёгся и 5-7 честных советов.',
    prompt:
      'Расскажи от первого лица, как ты сам тестировал подход или задачу: что пошло криво вначале, как выкрутился и какие живые советы оставил бы себе на старте. Никаких сухих учебников и общих слов.',
    configJson: {
      format: 'v2',
      badge: 'Личный опыт v2',
      topicAngle: 'Как я делал это сам с нуля и какие выводы вынес после промахов',
      postStyleId: 'how_i_did_it_tips',
      v2LayoutPreset: 'expert_cards_v2',
      imageStyleId: 'img_preset_minimal_modern',
      visualStylePrompt: 'Минималистичная современная фотография рабочего стола у окна, светлый воздух и мягкие утренние тени',
      functionMode: 'func_829',
      maxChars: 2200
    },
    isPublic: true,
    isSystem: true,
    sortOrder: 2,
    exampleText:
      'На выходе получается честная статья-разбор в стиле «Как я сам делал ... и 5 уроков после ошибок», с живыми цифрами и фотографией рабочего процесса.'
  },
  {
    id: 'v2_unknown_fact',
    category: 'scenario_v2',
    title: 'Факт, о котором не знал — удивился и проверил',
    description:
      'Короткий цепляющий пост про неочевидную вещь, от которой меняется привычный взгляд.',
    prompt:
      'Начни с живого признания, что сам до недавнего времени об этом не догадывался. Объясни простым человеческим языком на бытовом примере и добавь неожиданную деталь под спойлер.',
    configJson: {
      format: 'v2',
      badge: 'Вовлечение v2',
      topicAngle: 'Неочевидный факт или привычка, которую мы каждый день понимаем не так',
      postStyleId: 'unknown_fact',
      v2LayoutPreset: 'fact_shock_v2',
      imageStyleId: 'img_preset_cinematic',
      visualStylePrompt: 'Кинематографичный кадр на 35mm объектив, выразительный свет и глубокая перспектива',
      functionMode: 'func_829',
      maxChars: 1000
    },
    isPublic: true,
    isSystem: true,
    sortOrder: 3,
    exampleText:
      'Пост начинается с искреннего «я только недавно понял, почему...», просто объясняет механику на бытовом примере и прячет интересный бонус под спойлер.'
  },
  {
    id: 'v2_standup_humor',
    category: 'scenario_v2',
    title: 'Попытка стендапа + смешное фото-мем',
    description:
      'Лёгкий наблюдательный юмор про нелепые рабочие и бытовые ситуации с забавной картинкой.',
    prompt:
      'Короткий живой стендап: возьми узнаваемую смешную ситуацию из жизни, покажи абсурд короткими репликами и закрой ироничным панчлайном. Без пошлости и натянутого сленга.',
    configJson: {
      format: 'v2',
      badge: 'Юмор и мемы v2',
      topicAngle: 'Узнаваемая нелепая ситуация из созвонов, переписок или быта',
      postStyleId: 'standup_attempt',
      v2LayoutPreset: 'standup_monologue_v2',
      visualStylePrompt: 'Комичная жизненная сцена с яркой мимикой, живой мемный кадр',
      functionMode: 'func_829',
      maxChars: 950
    },
    isPublic: true,
    isSystem: true,
    sortOrder: 4,
    exampleText:
      'Короткий стендап-монолог про знакомую рабочую нелепость со смешным панчлайном в цитате и живой комичной картинкой-мемом.'
  },
  {
    id: 'v2_look_what_i_found',
    category: 'scenario_v2',
    title: 'Зацени, что нашла — живая находка дня',
    description:
      'Эмоциональный пост «как для подруги/своих» о классной вещи, фишке или месте с честным нюансом.',
    prompt:
      'Поделись находкой так, будто только что наткнулась на неё и сразу пишешь в чат своим: что именно зацепило, как попробовала сама и какой есть один честный мелкий минус.',
    configJson: {
      format: 'v2',
      badge: 'Находки v2',
      topicAngle: 'Удачная находка или лайфхак, который неожиданно облегчил жизнь',
      postStyleId: 'look_what_i_found',
      v2LayoutPreset: 'find_review_v2',
      imageStyleId: 'img_preset_studio_product',
      visualStylePrompt: 'Премиальная студийная предметная фотография, мягкие отражения и чистый фон',
      functionMode: 'func_829',
      maxChars: 1000
    },
    isPublic: true,
    isSystem: true,
    sortOrder: 5,
    exampleText:
      'Тёплый пост «Зацени, что откопала»: зачем искала, что реально понравилось в деле, один честный мелкий минус и тёплое фото.'
  },
  {
    id: 'v2_vanquyu_future',
    category: 'scenario_v2',
    title: 'Вангую на будущее — прогноз практика',
    description:
      'Смелый личный прогноз без заумных графиков: что исчезнет, а что станет нормой через год.',
    prompt:
      'Дай смелый прогноз от лица практика, который видит перемены в ленте каждый день. Назови 3 живых признака вокруг себя и расскажи, на что ставишь лично сам.',
    configJson: {
      format: 'v2',
      badge: 'Тренды v2',
      topicAngle: 'Что изменится в привычной работе и общении в ближайшие 12 месяцев',
      postStyleId: 'predict_future',
      v2LayoutPreset: 'forecast_v2',
      imageStyleId: 'img_preset_cyberpunk_neon',
      visualStylePrompt: 'Футуристичная вечерняя фотография с мягкими отражениями голубого, розового и персикового неона',
      functionMode: 'func_829',
      maxChars: 2000
    },
    isPublic: true,
    isSystem: true,
    sortOrder: 6,
    exampleText:
      'Уверенный авторский прогноз на 6–12 месяцев вперёд с тремя сигналами из реальности и личной ставкой автора без футуристичной воды.'
  },
  {
    id: 'v2_light_no_beauty',
    category: 'scenario_v2',
    title: 'Быстрая заметка в 1 шаг без глянца (экономичный v2)',
    description:
      '1 шаг генерации короткой живой мысли от автора + простая иллюстрация, идеально под регулярный ритм.',
    prompt:
      'Одна чёткая живая мысль от автора на каждый день: коротко, по-человечески, без лишнего пафоса и воды, сразу к делу.',
    configJson: {
      format: 'v2',
      badge: 'Быстро v2 (1 Иирка)',
      topicAngle: 'Короткая заметка о полезной мелочи или наблюдении дня',
      postStyleId: 'micro_observation',
      v2LayoutPreset: 'none',
      v2BeautyEnabled: false,
      imageStyleId: 'img_preset_3d_glass',
      visualStylePrompt: 'Эстетичный объёмный 3D-рендер с прозрачным матовым стеклом и мягким преломлением света',
      functionMode: 'func_829',
      maxChars: 900
    },
    isPublic: true,
    isSystem: true,
    sortOrder: 7,
    exampleText:
      'Быстрый экономичный сценарий: за 1 шаг пишет ёмкую заметку «Мысль по дороге» до 900 символов и добавляет лаконичную иллюстрацию.'
  },
  {
    id: 'v2_confessions_friends',
    category: 'scenario_v2',
    title: 'Признания подружкам и откровенный разговор',
    description:
      'Тёплый искренний пост про сомнения, усталость и право быть неидеальным человеком.',
    prompt:
      'Тёплый откровенный разговор со своими: признайся честно, где тяжело или не получается идеально, поддержи читателей и покажи живой выход без выгорания.',
    configJson: {
      format: 'v2',
      badge: 'Душевный v2',
      topicAngle: 'Честные мысли о балансе, сомнениях и принятии себя',
      postStyleId: 'confessions_friends',
      v2LayoutPreset: 'confession_v2',
      imageStyleId: 'img_preset_watercolor_art',
      visualStylePrompt: 'Живая акварельная живопись на фактурной бумаге, нежные пастельные переходы',
      functionMode: 'func_829',
      maxChars: 1000
    },
    isPublic: true,
    isSystem: true,
    sortOrder: 8,
    exampleText:
      'Откровенный поддерживающий пост «как на кухне с подругами» про усталость и право выдохнуть, дополненный нежной уютной картинкой.'
  },
  {
    id: 'v2_deep_history',
    category: 'scenario_v2',
    title: 'Серия без повторов за 30 дней + кнопки и опрос',
    description:
      'Анализ архива 30 дней -> живой разбор «ожидание vs реальность» + интерактивные кнопки под постом.',
    prompt:
      'Сделай свежий пост с проверкой прошлых публикаций за 30 дней. Построй его как честное сравнение ожиданий и реальности от первого лица с живыми цифрами и деталями.',
    configJson: {
      format: 'v2',
      badge: 'Уникальность 30 дн.',
      topicAngle: 'Ожидание и реальность в моих экспериментах за последний месяц',
      postStyleId: 'expectation_reality',
      v2LayoutPreset: 'expectation_reality_v2',
      imageStyleId: 'img_preset_editorial_magazine',
      visualStylePrompt: 'Журнальная редакционная фотография с продуманной композицией и мягким дневным светом',
      functionMode: 'func_829',
      maxChars: 2400
    },
    isPublic: true,
    isSystem: true,
    sortOrder: 9,
    exampleText:
      'Сверяет последние 30 дней постов канала чтобы не повторяться, строит живой разбор «Ожидание и реальность» и добавляет интерактивные кнопки.'
  },
  {
    id: 'v2_overheard_dialogue',
    category: 'scenario_v2',
    title: 'Подслушанный диалог + комментарий автора',
    description:
      'Короткая узнаваемая сценка по репликам из жизни и пара живых выводов в конце.',
    prompt:
      'Передай живой короткий диалог (3–5 реплик), в котором сразу узнаётся характер людей, а ниже добавь 2 коротких абзаца от себя: почему этот разговор запомнился.',
    configJson: {
      format: 'v2',
      badge: 'Сценка-диалог v2',
      topicAngle: 'Короткий диалог из жизни или работы, который сказал больше любой лекции',
      postStyleId: 'overheard_dialogue',
      v2LayoutPreset: 'dialogue_v2',
      imageStyleId: 'img_preset_retro_film',
      visualStylePrompt: 'Атмосферное ретро-фото на 35mm плёнку 90-х, мягкое зерно и тёплые оттенки',
      functionMode: 'func_829',
      maxChars: 980
    },
    isPublic: true,
    isSystem: true,
    sortOrder: 10,
    exampleText:
      'Живая короткая пьеса-диалог на 4–6 реплик из жизни или рабочего чата с точным послевкусием автора и атмосферным фото.'
  },
  {
    id: 'v2_parser_webhook_rewrite_queue',
    category: 'scenario_v2',
    title: 'Парсинг Telegram-канала → Рерайт → Очередь (v2)',
    description:
      'Мгновенный вебхук от @iismmAI (0 Иирок) + защита от дублей → авторский рерайт в вашем стиле (2–3 Иирки) → автослот очереди канала.',
    prompt:
      'Перепиши входящий пост из Telegram-канала живым авторским языком, сохранив смысл, факты и добавив свой вывод.',
    configJson: {
      format: 'v2',
      badge: 'Парсер + очередь v2',
      topicAngle: 'Парсинг канала-донора с авторским рерайтом и очередью',
      postStyleId: 'life_incident',
      v2LayoutPreset: 'magazine_v2',
      visualStylePrompt: 'Естественная иллюстрация по теме исходного поста',
      functionMode: 'func_829',
      maxChars: 1200
    },
    isPublic: true,
    isSystem: true,
    sortOrder: 10.5,
    exampleText:
      'Пост приходит по вебхуку от @iismmAI, сохраняется в черновики (без дублей), рерайтится (2–3 Иирки) и встает в ближайшее свободное окно очереди вашего канала.'
  },

  // ===== 10 SCENARIO RICH TEMPLATES =====
  {
    id: 'rich_parts_pipeline',
    category: 'scenario_rich',
    title: 'Как я делал сам: статья по частям + картинки в главах Rich',
    description:
      'Полный цикл Rich: живая история по шагам -> деление на 3 главы -> иллюстрация к каждой главе -> сборка и верстка.',
    prompt:
      'Напиши искреннюю подробную статью от первого лица: как ты сам делал задачу с нуля, какие шишки набил и какие советы дашь тем, кто идёт следом. Разбей на 3 логичные главы.',
    configJson: {
      format: 'rich',
      badge: 'Флагман Rich',
      topicAngle: 'Мой реальный путь с нуля: как я это делал и какие уроки вынес',
      postStyleId: 'how_i_did_it_tips',
      richLayoutPreset: 'step_by_step_guide',
      imageStyleId: 'img_preset_editorial_magazine',
      visualStylePrompt: 'Журнальная редакционная фотография к главам истории, естественный свет, без мультяшности',
      functionMode: 'func_829',
      maxChars: 6500
    },
    isPublic: true,
    isSystem: true,
    sortOrder: 11,
    exampleText:
      'Флагманский сценарий Rich: пишет глубокий рассказ от первого лица, делит на 3 смысловые главы, генерирует живые иллюстрации в каждую и собирает готовую статью.'
  },
  {
    id: 'rich_classic_longread',
    category: 'scenario_rich',
    title: 'Познавательная история-лонгрид + обложка и кнопки Rich',
    description:
      'Личное расследование или дневниковый рассказ Rich с параллельной обложкой, красивой версткой и кнопками.',
    prompt:
      'Расскажи глубокую, захватывающую историю от своего лица: с завязкой, неожиданным фактом и личными выводами в выносках. Пиши живо, будто делишься за чаем.',
    configJson: {
      format: 'rich',
      badge: 'Лонгрид Rich',
      topicAngle: 'Глубокий личный рассказ с неочевидными открытиями',
      postStyleId: 'unknown_fact',
      richLayoutPreset: 'editorial_longread',
      imageStyleId: 'img_preset_cinematic',
      visualStylePrompt: 'Кинематографичный кадр 35mm по смыслу истории, глубокая перспектива и плёночное зерно',
      functionMode: 'func_829',
      maxChars: 5500
    },
    isPublic: true,
    isSystem: true,
    sortOrder: 12,
    exampleText:
      'Длинный дневниковый лонгрид с параллельной генерацией выразительной обложки 829 🍌🍌🍌, выносками <aside> и кнопками в конце статьи.'
  },
  {
    id: 'rich_comic_chapters',
    category: 'scenario_rich',
    title: 'Комикс-история по сценам с картинками-комиксами Rich',
    description:
      'Юмористический или житейский рассказ из 3 сцен, к каждой главе рисуется единый кадр комикса.',
    prompt:
      'Напиши весёлую или поучительную житейскую историю в 3 коротких сценах с живыми диалогами и характером, чтобы к каждой сцене идеально ложился кадр комикса.',
    configJson: {
      format: 'rich',
      badge: 'Комикс Rich',
      topicAngle: 'Смешная история из жизни в трёх сценах для комикса',
      postStyleId: 'standup_attempt',
      richLayoutPreset: 'visual_story_rich',
      visualStylePrompt: 'Яркий современный комикс-стиль с чётким контуром и смешной мимикой',
      functionMode: 'func_791',
      maxChars: 4200
    },
    isPublic: true,
    isSystem: true,
    sortOrder: 13,
    exampleText:
      'Три живые смешные или бытовые сцены с диалогами, к каждой рисуется единый кадр комикса в современной рисовке.'
  },
  {
    id: 'rich_experiment_check',
    category: 'scenario_rich',
    title: 'Неочевидный факт: проверил на себе + слайдер кадров Rich',
    description:
      'Берёт удивительный факт, проверяет на собственном опыте и дополняет интерактивным слайдером.',
    prompt:
      'Возьми факт, о котором мало кто знает, и опиши в формате честной проверки на себе: что ожидал, как проверял неделю и что показала реальность.',
    configJson: {
      format: 'rich',
      badge: 'Проверка факта Rich',
      topicAngle: 'Неожиданный факт или миф, который я решил проверить на себе',
      postStyleId: 'unknown_fact',
      richLayoutPreset: 'investigation_fact_rich',
      imageStyleId: 'img_preset_photo_realistic',
      visualStylePrompt: 'Реалистичная документальная фотография эксперимента, естественный дневной свет',
      functionMode: 'func_829',
      maxChars: 4800
    },
    isPublic: true,
    isSystem: true,
    sortOrder: 14,
    exampleText:
      'Статья-расследование с раскрывающейся догадкой в <details>, отчётом о проверке факта руками и интерактивным слайдером фото.'
  },
  {
    id: 'rich_honest_comparison',
    category: 'scenario_rich',
    title: 'Честный баттл подходов из практики с таблицей Rich',
    description:
      'Сравнивает 2–3 реальных варианта из жизни с плюсами, минусами, таблицей и честным вердиктом.',
    prompt:
      'Сравни подходы так, будто сам потратил на них время и деньги: честно покажи, где каждый вариант бесит, а где спасает, сведи в понятную таблицу без воды.',
    configJson: {
      format: 'rich',
      badge: 'Сравнение Rich',
      topicAngle: 'Что выбрать на практике: честное сравнение по своему опыту',
      postStyleId: 'expectation_reality',
      richLayoutPreset: 'analytical_review',
      imageStyleId: 'img_preset_3d_glass',
      visualStylePrompt: 'Чистый объёмный 3D-рендер с прозрачным стеклом на светлом фоне',
      functionMode: 'func_829',
      maxChars: 5200
    },
    isPublic: true,
    isSystem: true,
    sortOrder: 15,
    exampleText:
      'Наглядное честное сравнение подходов с таблицей плюсов/минусов, личными выводами практика и иллюстрацией выбора.'
  },
  {
    id: 'rich_finds_catalog',
    category: 'scenario_rich',
    title: 'Каталог моих находок месяца + коллаж Rich',
    description:
      'Тёплая личная подборка классных штук, приёмов или мест в формате «зацени, что нашла».',
    prompt:
      'Собери тёплую подборку находок от первого лица: по каждой расскажи живую историю, как нашла, кому подойдёт и какой есть честный минус.',
    configJson: {
      format: 'rich',
      badge: 'Находки Rich',
      topicAngle: 'Мои лучшие находки за последнее время: честно рассказываю что зашло',
      postStyleId: 'look_what_i_found',
      richLayoutPreset: 'finds_guide_rich',
      imageStyleId: 'img_preset_studio_product',
      visualStylePrompt: 'Премиальная предметная фотография в светлой студии, мягкие тени',
      functionMode: 'func_829',
      maxChars: 4800
    },
    isPublic: true,
    isSystem: true,
    sortOrder: 16,
    exampleText:
      'Красивый личный выпуск с подборкой проверенных находок, честными выносками <aside> про плюсы-минусы и тёплым коллажем.'
  },
  {
    id: 'rich_fail_chronicle',
    category: 'scenario_rich',
    title: 'Хроника моего провала и как я выбрался Rich',
    description:
      'Откровенный разбор ошибки с выводами, которые реально берегут время и нервы.',
    prompt:
      'Честно разбери крупный промах или неудачное решение без прикрас: как всё начиналось, момент осознания провала, эмоции и конкретные шаги исправления.',
    configJson: {
      format: 'rich',
      badge: 'Честный кейс Rich',
      topicAngle: 'Как я ошибся и что из этого вынес на будущее',
      postStyleId: 'my_epic_fail',
      richLayoutPreset: 'fail_case_rich',
      imageStyleId: 'img_preset_retro_film',
      visualStylePrompt: 'Атмосферное ретро-фото на 35mm плёнку с мягким зерном и живой эмоцией',
      functionMode: 'func_829',
      maxChars: 5000
    },
    isPublic: true,
    isSystem: true,
    sortOrder: 17,
    exampleText:
      'Искренняя хроника факапа: почему казалось что всё под контролем, как всё рухнуло и чек-лист предохранителей в финале.'
  },
  {
    id: 'rich_weird_mystery',
    category: 'scenario_rich',
    title: 'Странная и затягивающая история на ночь Rich',
    description:
      'Мистический или загадочный рассказ с жутковатой атмосферой и спойлером развязки.',
    prompt:
      'Расскажи атмосферную странную историю или городскую легенду так, чтобы читалось на одном дыхании: наращивай интригу через детали и спрячь разгадку под спойлер.',
    configJson: {
      format: 'rich',
      badge: 'Мистика Rich',
      topicAngle: 'Странная история из жизни или старого города, от которой мурашки',
      postStyleId: 'life_incident',
      richLayoutPreset: 'visual_story_rich',
      visualStylePrompt: 'Что-то пугающее и странное: туман, одинокий фонарь, загадочная тень',
      functionMode: 'func_829',
      maxChars: 4500
    },
    isPublic: true,
    isSystem: true,
    sortOrder: 18,
    exampleText:
      'Затягивающая атмосферная история по коротким сценам с тревожными деталями, туманным артом и разгадкой под спойлером.'
  },
  {
    id: 'rich_girls_heart_to_heart',
    category: 'scenario_rich',
    title: 'Признания подружкам + честные ответы на личное Rich',
    description:
      'Тёплый душевный выпуск для лояльного комьюнити с открытым разговором и поддержкой.',
    prompt:
      'Напиши тёплую, поддерживающую и абсолютно честную публикацию для близкого круга читателей: без пафоса, про реальную жизнь и заботу о себе.',
    configJson: {
      format: 'rich',
      badge: 'По душам Rich',
      topicAngle: 'Признания без фильтров: о чём я долго молчала, и стало легче',
      postStyleId: 'confessions_friends',
      richLayoutPreset: 'girls_club_rich',
      imageStyleId: 'img_preset_luxury_architectural',
      visualStylePrompt: 'Светлая архитектурная фотография уютного интерьера с утренним солнцем',
      functionMode: 'func_829',
      maxChars: 4200
    },
    isPublic: true,
    isSystem: true,
    sortOrder: 19,
    exampleText:
      'Душевный выпуск по душам с личным признанием в раскрываемом блоке <details>, поддерживающими советами и нежной картинкой.'
  },
  {
    id: 'rich_forecast_essay',
    category: 'scenario_rich',
    title: 'Большое эссе «Вангую на год» с таблицей сдвигов Rich',
    description:
      'Большой авторский разбор грядущих перемен, таблица «устареет / выстрелит» и личный план.',
    prompt:
      'Напиши глубокое авторское эссе с прогнозом на ближайший год: покажи реальные сигналы, которые уже видны сейчас, и таблицу того, что теряет силу и что набирает вес.',
    configJson: {
      format: 'rich',
      badge: 'Прогноз года Rich',
      topicAngle: 'Вангую на ближайший год: что точно поменяется у нас на глазах',
      postStyleId: 'predict_future',
      richLayoutPreset: 'forecast_essay_rich',
      imageStyleId: 'img_preset_cyberpunk_neon',
      visualStylePrompt: 'Футуристичная вечерняя фотография современного города с мягким неоновым светом',
      functionMode: 'func_829',
      maxChars: 6000
    },
    isPublic: true,
    isSystem: true,
    sortOrder: 20,
    exampleText:
      'Большое авторское эссе-прогноз: живые сигналы в ленте, таблица «Уходит / Выстреливает» и личный план автора на год.'
  },
  {
    id: 'rich_parser_webhook_rewrite_queue',
    category: 'scenario_rich',
    title: 'Парсинг Telegram-канала → Рерайт → Очередь (Rich)',
    description:
      'Мгновенный вебхук от @iismmAI (0 Иирок) → глубокий рерайт в Rich-формате (2–3 Иирки) → публикация в ближайшее окно очереди канала.',
    prompt:
      'Преврати входящий пост из Telegram-канала в структурированную живую заметку формата Rich с подзаголовками и выводами.',
    configJson: {
      format: 'rich',
      badge: 'Парсер + очередь Rich',
      topicAngle: 'Парсинг источника в длинный Rich-пост через очередь канала',
      postStyleId: 'rich_diary_investigation',
      richLayoutPreset: 'editorial_longread',
      visualStylePrompt: 'Чистая редакционная иллюстрация по теме материала',
      functionMode: 'func_829',
      maxChars: 5500
    },
    isPublic: true,
    isSystem: true,
    sortOrder: 20.5,
    exampleText:
      'Слушает канал через @iismmAI (0 Иирок), сохраняет в общие посты без дублей, делает авторский рерайт в формате Rich и ставит в свободный слот канала.'
  },
  {
    id: 'v2_muse_comics_story',
    category: 'scenario_v2',
    title: 'Комикс или карточки с текстом — Muse 818 (v2)',
    description:
      'Живая короткая история + детальный комикс или обложка с чистым русским текстом от модели 818 Muse (9 Иирок, до 10 референсов).',
    prompt:
      'Напиши цепляющую короткую историю от первого лица, а для картинки сразу задай сценарий комикса или карточки с точными короткими репликами на русском языке.',
    configJson: {
      format: 'v2',
      badge: 'Muse 818 · 9 Иирок',
      topicAngle: 'Смешная или поучительная жизненная сценка, идеальная для комикса с репликами',
      postStyleId: 'standup_attempt',
      v2LayoutPreset: 'standup_monologue_v2',
      visualStylePrompt: 'Комикс с баблами фраз на русском языке, детальный фон, без капслока (Muse 818)',
      functionMode: 'func_818',
      aspectRatio: '9:16',
      maxChars: 920
    },
    isPublic: true,
    isSystem: true,
    sortOrder: 10.7,
    exampleText:
      'Создаёт пост формата v2 и рисует детализированный комикс или карточку с читаемым русским текстом через функцию 818 Muse (9 Иирок).'
  },
  {
    id: 'v2_muse_robot_recruiter_carousel',
    category: 'scenario_v2',
    title: 'Карусель 3 вебтуна с роботом-рекрутером — Muse 818 (v2)',
    description:
      'Запуск в 07:00 МСК → анекдот до 500 симв. без заголовка со ссылкой и кнопкой hr-rr.ru → альбом из 3 карточек 9:16 по 3 экрана с баблами (818 Muse, референс робота) → выход в 09:00 МСК.',
    prompt:
      'Напиши свежий короткий анекдот про собеседование с роботом-рекрутером без заголовка (до 480 символов, со ссылкой hr-rr.ru в конце), а к нему серию из 3 вертикальных вебтун-карточек 9:16 по 3 экрана с русскими баблами.',
    configJson: {
      format: 'v2',
      badge: 'Muse 818 · 3×9:16',
      topicAngle: 'Смешной анекдот про собеседование с роботом-рекрутером и неожиданным финалом',
      postStyleId: 'none',
      v2LayoutPreset: 'none',
      visualStylePrompt:
        'Вертикальная карточка 9:16, 3 вертикальных экрана-панели сверху вниз, реалистичный стиль вебтуна, баблы фраз на русском без капслока, робот с референса',
      functionMode: 'func_818',
      aspectRatio: '9:16',
      maxChars: 500
    },
    isPublic: true,
    isSystem: true,
    sortOrder: 10.8,
    exampleText:
      'Каждое утро в 07:00 МСК генерирует новый анекдот до 500 символов без заголовка со ссылкой hr-rr.ru, рисует альбом из 3 вертикальных вебтун-карт 9:16 через Muse 818 по референсу робота и планирует публикацию на 09:00 МСК.'
  },
  {
    id: 'rich_muse_illustrated_series',
    category: 'scenario_rich',
    title: 'Иллюстрированный разбор по главам — Muse 818 (Rich)',
    description:
      'Длинная статья Rich по главам с детализированными (~2.5 Мп) иллюстрациями и подписями от модели 818 Muse (9 Иирок/кадр).',
    prompt:
      'Напиши яркий авторский разбор из 3 глав с понятными жизненными примерами и диалогами, чтобы к каждой части модель Muse 818 нарисовала детальную иллюстрацию.',
    configJson: {
      format: 'rich',
      badge: 'Muse 818 Rich',
      topicAngle: 'История или наглядный разбор в трёх сценах с детальной графикой',
      postStyleId: 'how_i_did_it_tips',
      richLayoutPreset: 'visual_story_rich',
      visualStylePrompt: 'Детализированная иллюстрация Muse 818 с чёткой композицией и аккуратными русскими акцентами',
      functionMode: 'func_818',
      aspectRatio: '4:5',
      maxChars: 5200
    },
    isPublic: true,
    isSystem: true,
    sortOrder: 20.7,
    exampleText:
      'Пишет статью Rich, делит на 3 смысловые главы и иллюстрирует каждую детальными изображениями модели 818 Muse.'
  },
  {
    id: 'v2_rss_news_queue',
    category: 'scenario_v2',
    title: 'Внешняя Rss новостей (Lenta / Риа) → Рерайт → Очередь (v2)',
    description:
      'Бесплатный поллер каждые 5 минут собирает свежие новости из Rss с картинками, отсекает повторы в БД, делает рерайт и ставит в свободный слот канала.',
    prompt:
      'Перепиши свежую новость из Rss живым информативным языком для Telegram без канцелярита и с чётким главным выводом.',
    configJson: {
      format: 'v2',
      triggerMode: 'rss_feed',
      badge: 'RSS новости v2',
      topicAngle: 'Свежие новости из внешних Rss-источников',
      postStyleId: 'news',
      v2LayoutPreset: 'concise_digest_v2',
      functionMode: 'func_829',
      maxChars: 950,
      rssUrls: ['https://lenta.ru/rss/news/russia', 'https://ria.ru/export/rss2/archive/index.xml'],
      rssTriggerMode: 'on_update',
      rssItemsCount: 1,
      rssDigestCombine: false
    },
    isPublic: true,
    isSystem: true,
    sortOrder: 21,
    exampleText:
      'Проверяет Rss-ленты Lenta и Риа каждые 5 минут (0 Иирок), переносит обложки на облачный сервер и публикует переписанные новости через очередь канала.'
  },
  {
    id: 'v2_rss_banana829_cover_title',
    category: 'scenario_v2',
    title: 'Rss-обложка с русским заголовком на картинке (829 🍌🍌🍌)',
    description:
      'Берёт свежую новость из Rss с опорой на оригинальное фото (референс), переписывает пост и генерирует обложку 16:9 с точным русским заголовком без капслока через 829 🍌🍌🍌 (8 Иирок за вызов картинки, 1к, плотный jpg для Telegram).',
    prompt:
      'Перепиши новость из Rss коротко, живо и ясно для Telegram, а для обложки выдели лаконичный цепляющий русский заголовок из 3–6 слов без капслока.',
    configJson: {
      format: 'v2',
      triggerMode: 'rss_feed',
      includeIllustrations: true,
      useSourceImageReferences: true,
      badge: 'Rss обложка 829 · 8 Иирок',
      topicAngle: 'Свежие новости с готовой брендовой обложкой и русским заголовком',
      postStyleId: 'news',
      v2LayoutPreset: 'concise_digest_v2',
      visualStylePrompt:
        'Выразительная обложка новости 16:9 с крупным читаемым заголовком на русском языке строго без капслока, опора на референс из Rss, плотный фон jpg без прозрачности',
      functionMode: 'func_829',
      aspectRatio: '16:9',
      background: 'opaque',
      maxChars: 950,
      rssUrls: ['https://lenta.ru/rss/news/russia', 'https://ria.ru/export/rss2/archive/index.xml'],
      rssTriggerMode: 'on_update',
      rssItemsCount: 1,
      rssDigestCombine: false
    },
    isPublic: true,
    isSystem: true,
    sortOrder: 21.5,
    exampleText:
      'Каждый вызов генерации обложки 829 🍌🍌🍌 стоит 8 Иирок (разрешение 1к, плотный jpg): система берёт фото новости из Rss как референс и рисует готовую обложку с точным русским заголовком на картинке.'
  },
  {
    id: 'v2_rss_anekdot_rewrite',
    category: 'scenario_v2',
    title: 'Юмор из Rss (Anekdot.ru) → Авторский рерайт → Очередь (v2)',
    description:
      'Собирает лучшие рейтинговые анекдоты с Anekdot.ru без повторов, мягко освежает подачу и ставит пост в очередь вашего канала.',
    prompt:
      'Сохрани суть, смешную интонацию и панчлайн анекдота из Rss, подай живо и естественно для ленты Telegram.',
    configJson: {
      format: 'v2',
      triggerMode: 'rss_feed',
      badge: 'RSS юмор v2',
      topicAngle: 'Лучшие анекдоты и наблюдения дня',
      postStyleId: 'standup_attempt',
      v2LayoutPreset: 'standup_monologue_v2',
      functionMode: 'func_829',
      maxChars: 900,
      rssUrls: ['https://www.anekdot.ru/rss/export_top.xml'],
      rssTriggerMode: 'on_update',
      rssItemsCount: 1,
      rssDigestCombine: false
    },
    isPublic: true,
    isSystem: true,
    sortOrder: 22,
    exampleText:
      'Автоматически отслеживает топ Anekdot.ru, защищает от дублей, бережно освежает формулировки и распределяет шутки по слотам очереди.'
  },
  {
    id: 'rich_rss_science_digest',
    category: 'scenario_rich',
    title: 'Дайджест Rss статей (Habr ИИ + N+1) → Сводка Rich',
    description:
      'Утром в 09:00 МСК собирает до 3 свежих материалов из Rss Habr и N+1 в единый красивый дайджест формата Rich со ссылками и оформлением.',
    prompt:
      'Собери структурированный экспертный дайджест по подборке свежих материалов из Rss: выдели главное по каждому пункту и добавь короткий вывод автора.',
    configJson: {
      format: 'rich',
      triggerMode: 'rss_feed',
      badge: 'RSS дайджест Rich',
      topicAngle: 'Ежедневный дайджест ИИ, науки и технологий',
      postStyleId: 'expert',
      richLayoutPreset: 'editorial_longread',
      functionMode: 'func_829',
      maxChars: 5500,
      rssUrls: [
        'https://habr.com/ru/rss/hubs/artificial_intelligence/articles/?fl=ru',
        'https://nplus1.ru/rss'
      ],
      rssTriggerMode: 'schedule',
      rssCronTimes: ['09:00'],
      rssItemsCount: 3,
      rssDigestCombine: true
    },
    isPublic: true,
    isSystem: true,
    sortOrder: 23,
    exampleText:
      'Объединяет сразу до 3 свежих публикаций из Habr и N+1 в один структурированный Rich-выпуск по расписанию или обновлению.'
  },
  {
    id: 'rich_rss_ai_illustrated_article',
    category: 'scenario_rich',
    title: 'Rss новости + нейро-отбор + Rich-статья с 2 иллюстрациями по главам',
    description:
      'Отбирает нейросетью лучшую свежую новость за 24 ч., делает глубокий Rich-рерайт, делит на 2 главы, рисует иллюстрации для каждой части и собирает в единый оформленный Rich-пост.',
    prompt:
      'Перепиши отобранную новость в структурированную авторскую Rich-статью из 2–3 смысловых разделов с подзаголовками, практическими выводами и живыми акцентами.',
    configJson: {
      format: 'rich',
      triggerMode: 'rss_feed',
      includeIllustrations: true,
      partsCount: 2,
      badge: 'RSS Rich + 2 фото',
      topicAngle: 'ИИ, будущее, технологии и наука',
      postStyleId: 'expert',
      richLayoutPreset: 'visual_story_rich',
      imageStyleId: 'img_preset_editorial_magazine',
      visualStylePrompt: 'Журнальная редакционная фотография по смыслу главы, естественный свет, без текста и водяных знаков',
      functionMode: 'func_829',
      maxChars: 5500,
      rssUrls: [
        'https://lenta.ru/rss/news/science',
        'https://lenta.ru/rss/news/science/future/',
        'https://habr.com/ru/rss/hubs/artificial_intelligence/articles/?fl=ru',
        'https://nplus1.ru/rss'
      ],
      rssTriggerMode: 'on_update',
      rssAiSelectBest: true,
      rssMaxAgeHours: 24,
      rssOutputFormat: 'rich',
      rssItemsCount: 1,
      rssDigestCombine: false
    },
    isPublic: true,
    isSystem: true,
    sortOrder: 23.5,
    exampleText:
      'Правильная архитектура Rich + Rss + ИИ-картинки: Rss (нейро-отбор 24 ч.) → Рерайт → Разделение на главы → Картинка к части Rich → Сборка в Rich-пост → Красивое оформление → Публикация.'
  },
  {
    id: 'rich_rss_infopovod_24h',
    category: 'scenario_rich',
    title: 'Подбор инфоповода за последние сутки из RSS (2 Иирки) → Rich',
    description:
      'Нейросеть сканирует главные новостные RSS-ленты за последние 24 часа, выбирает самый острый инфоповод под вашу нишу (2 Иирки) и оформляет аналитический Rich-разбор.',
    prompt:
      'Возьми самый острый и обсуждаемый инфоповод за последние 24 часа из RSS-лент. Дай жёсткий, живой и предметный разбор: что произошло, почему это задевает людей, в чём скрытый конфликт и что будет дальше.',
    configJson: {
      format: 'rich',
      triggerMode: 'rss_feed',
      badge: 'Инфоповод 24 ч. · 2 Иирки',
      topicAngle: 'Главные новости и острые инфоповоды за последние 24 часа',
      postStyleId: 'rich_fact_check',
      richLayoutPreset: 'editorial_longread',
      imageStyleId: 'img_preset_photo_realistic',
      functionMode: 'func_829',
      maxChars: 5500,
      rssUrls: [
        'https://lenta.ru/rss/news/russia',
        'https://ria.ru/export/rss2/archive/index.xml',
        'https://rssexport.rbc.ru/rbcnews/news/30/full.rss',
        'https://tass.ru/rss/v2.xml'
      ],
      rssTriggerMode: 'on_update',
      rssAiSelectBest: true,
      rssAiAllowOffTopic: true,
      rssMaxAgeDays: 1,
      rssMaxAgeHours: 24,
      rssOutputFormat: 'rich',
      rssItemsCount: 1,
      rssDigestCombine: false
    },
    isPublic: true,
    isSystem: true,
    sortOrder: 24,
    exampleText:
      'Идеально для ежедневных разборов новостей: берёт свежие ленты за 24 ч., отбирает лучший повод за 2 Иирки и адаптирует под ваш канал даже если новость смежная.'
  },
  {
    id: 'rich_rss_podcast_interview_829',
    category: 'scenario_rich',
    title: 'Подкаст-интервью по инфоповоду (Rich 7000 симв., 3 фото 829: автор + журналист)',
    description:
      'Выбирает главный инфоповод за 24 ч. из RSS (2 Иирки), пишет провокационное студийное интервью на ~7000 символов в формате Rich и создаёт 3 реалистичных фото в func_829 с аватаром автора и журналистом в студии подкаста.',
    prompt:
      'По отобранному инфоповоду за последние 24 часа напиши развёрнутое скандальное и провокационное интервью в студии подкаста (~7000 символов, строго формат Rich с главами ##, <aside>, <details>, цитатой > и разделителями ---). Диалог между автором канала и въедливым журналистом: жёсткие вопросы, спор вокруг цифр и двойных стандартов, честные острые ответы автора без воды и без ИИ-штампов.',
    configJson: {
      format: 'rich',
      triggerMode: 'rss_feed',
      includeIllustrations: true,
      partsCount: 3,
      badge: 'Подкаст Rich · 3 фото 829',
      topicAngle: 'Острое подкаст-интервью по главному инфоповоду суток',
      postStyleId: 'rich_podcast_scandal_interview',
      richLayoutPreset: 'visual_story_rich',
      useSourceImageReferences: true,
      useAuthorAvatarAsReference: true,
      imageStyleId: 'img_preset_cinematic',
      visualStylePrompt:
        'Фотореалистичный кадр из современной студии видеоподкаста: два студийных микрофона Shure на пантографах, уютный тёплый и неоновый контровой свет, живые эмоции спора. В кадре главный герой (точное портретное сходство с аватаром автора из референсов) даёт острое интервью харизматичному журналисту-расследователю, обсуждая свежий инфоповод. Киношная глубина резкости 35mm, естественная кожа, без текста и водяных знаков.',
      functionMode: 'func_829',
      aspectRatio: '16:9',
      background: 'opaque',
      maxChars: 7000,
      rssUrls: [
        'https://lenta.ru/rss/news/russia',
        'https://ria.ru/export/rss2/archive/index.xml',
        'https://rssexport.rbc.ru/rbcnews/news/30/full.rss',
        'https://tass.ru/rss/v2.xml'
      ],
      rssTriggerMode: 'on_update',
      rssAiSelectBest: true,
      rssAiAllowOffTopic: true,
      rssMaxAgeDays: 1,
      rssMaxAgeHours: 24,
      rssOutputFormat: 'rich',
      rssItemsCount: 1,
      rssDigestCombine: false
    },
    isPublic: true,
    isSystem: true,
    sortOrder: 25,
    exampleText:
      'Цепочка: RSS инфоповод 24 ч. (2 Иирки) → Острое интервью Rich (~7000 симв.) → Разделение на 3 главы → 3 реалистичных фото в 829 (аватар автора + журналист в студии подкаста) → Сборка Rich → Красивое оформление → Публикация.'
  }
];
