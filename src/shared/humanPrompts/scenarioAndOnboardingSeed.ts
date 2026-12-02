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
      visualStylePrompt: 'Живое естественное фото на телефон в тёплом свете без пластикового глянца',
      functionMode: 'func_621',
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
      visualStylePrompt: 'Рабочий стол автора, живой кадр с ноутбуком, заметками и утренним светом',
      functionMode: 'func_621',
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
      visualStylePrompt: 'Удивительная бытовая деталь крупным планом, мягкий кинематографичный свет',
      functionMode: 'func_621',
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
      functionMode: 'func_621',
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
      visualStylePrompt: 'Тёплое фото находки в руках на телефон, уютный дневной свет',
      functionMode: 'func_621',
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
      visualStylePrompt: 'Атмосферный современный кадр будущего в городе, закатный свет, эстетика',
      functionMode: 'func_621',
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
      visualStylePrompt: 'Минималистичная живая иллюстрация без текста',
      functionMode: 'func_621',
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
      visualStylePrompt: 'Что-то милое и нежное: тёплый плед, кружка какао, свет из окна',
      functionMode: 'func_621',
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
      visualStylePrompt: 'Контрастный кадр до и после на реальном рабочем столе',
      functionMode: 'func_784',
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
      visualStylePrompt: 'Два человека разговаривают за столиком в уютном кафе, тёплая атмосфера',
      functionMode: 'func_621',
      maxChars: 980
    },
    isPublic: true,
    isSystem: true,
    sortOrder: 10,
    exampleText:
      'Живая короткая пьеса-диалог на 4–6 реплик из жизни или рабочего чата с точным послевкусием автора и атмосферным фото.'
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
      visualStylePrompt: 'Атмосферные живые иллюстрации к главам истории, тёплый естественный свет',
      functionMode: 'func_621',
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
      visualStylePrompt: 'Завораживающая кинематографичная обложка по смыслу истории',
      functionMode: 'func_784',
      maxChars: 5500
    },
    isPublic: true,
    isSystem: true,
    sortOrder: 12,
    exampleText:
      'Длинный дневниковый лонгрид с параллельной генерацией выразительной обложки 784, выносками <aside> и кнопками в конце статьи.'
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
      visualStylePrompt: 'Живые документальные кадры эксперимента, дневной свет',
      functionMode: 'func_621',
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
      visualStylePrompt: 'Чистая наглядная иллюстрация выбора двух путей',
      functionMode: 'func_621',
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
      visualStylePrompt: 'Эстетичный коллаж тёплых повседневных деталей и находок',
      functionMode: 'func_621',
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
      visualStylePrompt: 'Атмосферный драматичный кадр переломного момента в тёплых тонах',
      functionMode: 'func_621',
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
      functionMode: 'func_621',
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
      visualStylePrompt: 'Что-то милое и уютное: утренний чай, цветы, мягкий солнечный свет',
      functionMode: 'func_621',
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
      visualStylePrompt: 'Что-то красивое и завораживающее: панорама рассвета над современным городом',
      functionMode: 'func_621',
      maxChars: 6000
    },
    isPublic: true,
    isSystem: true,
    sortOrder: 20,
    exampleText:
      'Большое авторское эссе-прогноз: живые сигналы в ленте, таблица «Уходит / Выстреливает» и личный план автора на год.'
  }
];
