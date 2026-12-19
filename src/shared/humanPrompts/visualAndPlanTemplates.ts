import type { GenerationTemplateItem } from './postAndStructureTemplates';
import { VISUAL_AND_PLAN_EXAMPLES } from './postStyles/visualAndPlanExamples';

function attachExamples(list: GenerationTemplateItem[]): GenerationTemplateItem[] {
  return list.map((item) => ({
    ...item,
    exampleText: item.exampleText || VISUAL_AND_PLAN_EXAMPLES[item.id] || undefined
  }));
}

const RAW_HUMAN_IMAGE_STYLES: GenerationTemplateItem[] = [
  {
    id: 'img_meme_funny',
    category: 'image_style',
    title: 'Мем или смешное фото',
    description: 'Живая комичная ситуация с абсурдным бытовым или рабочим выражением эмоций, готовая под мем.',
    prompt:
      'Смешной жизненный кадр на обычный телефон без глянца: нелепая бытовая или рабочая ситуация, выразительная мимика, смешная деталь на заднем плане, естественное освещение комнаты или офиса, ощущается как реальный вирусный мем из ленты.',
    configJson: { functionMode: 'func_829', aspectRatio: '1:1' },
    isPublic: true,
    isSystem: true,
    sortOrder: 1,
    exampleText:
      'Живой мемный кадр: сонный человек с тремя кружками кофе пытается набрать текст на ноутбуке, на который уютно улёгся довольный рыжий кот, естественный тёплый свет квартиры.'
  },
  {
    id: 'img_beautiful_mesmerizing',
    category: 'image_style',
    title: 'Что-то красивое и завораживающее',
    description: 'Эстетичный кадр, от которого невозможно отвести взгляд: глубина света, воздух и магия момента.',
    prompt:
      'Завораживающая атмосферная фотография с кинематографичным светом: мягкие блики солнца сквозь туман или стекло, глубокие природные оттенки, тонкие детали текстур, лёгкое ощущение спокойствия и красоты момента без искусственного глянца.',
    configJson: { functionMode: 'func_829', aspectRatio: '16:9' },
    isPublic: true,
    isSystem: true,
    sortOrder: 2,
    exampleText:
      'Утренний золотой свет пробивается сквозь лёгкий туман над тихим зеркальным озером, тёплые блики на воде и мягкая глубина кадра.'
  },
  {
    id: 'img_cute_gentle',
    category: 'image_style',
    title: 'Что-то милое и нежное',
    description: 'Тёплая уютная сцена, вызывающая улыбку: пушистые детали, мягкий пастельный свет и доброта.',
    prompt:
      'Очень тёплая, нежная и уютная живая сцена в мягких пастельных оттенках: утренний солнечный зайчик, милый зверёк или тёплая домашняя деталь (кружка какао, мягкий плед, цветы), естественная глубина резкости, без пластиковой обработки.',
    configJson: { functionMode: 'func_829', aspectRatio: '1:1' },
    isPublic: true,
    isSystem: true,
    sortOrder: 3,
    exampleText:
      'Маленький пушистый щенок сладко дремлет на мягком вязаном пледе в луче тёплого утреннего солнца рядом с керамической кружкой.'
  },
  {
    id: 'img_scary_strange',
    category: 'image_style',
    title: 'Что-то пугающее и странное',
    description: 'Мистическая, тревожная и затягивающая сцена в духе странной истории или городской легенды.',
    prompt:
      'Странная, слегка пугающая и интригующая сцена как кадр из мистической истории: тусклый свет одинокого фонаря в тумане, необычная тревожная деталь в привычном месте, ощущение недосказанности и загадки, натуральные тени без перерисованного хоррора.',
    configJson: { functionMode: 'func_829', aspectRatio: '16:9' },
    isPublic: true,
    isSystem: true,
    sortOrder: 4,
    exampleText:
      'Пустая ночная платформа маленькой станции в густом тумане, один мигающий холодный фонарь и странные следы на мокром асфальте, уходящие в темноту.'
  },
  {
    id: 'img_phone_candid',
    category: 'image_style',
    title: 'Живое фото на телефон (без глянца)',
    description: 'Максимально правдоподобный кадр «снято с руки» для искренних личных постов.',
    prompt:
      'Живая естественная фотография будто снята на обычный смартфон: слегка неидеальная композиция, реальный беспорядок или детали жизни на столе, мягкий дневной свет из окна, никакой студийной стерильности.',
    configJson: { functionMode: 'func_829', aspectRatio: '4:5' },
    isPublic: true,
    isSystem: true,
    sortOrder: 5
  },
  {
    id: 'img_cover_bold_cyrillic',
    category: 'image_style',
    title: 'Обложка с русским заголовком (829 🍌🍌🍌)',
    description: 'Контрастная обложка 829 🍌🍌🍌 (1к, плотный jpg) с чёткой читаемой кириллицей без капслока и чистой композицией.',
    prompt:
      'Чистая выразительная обложка для Telegram с крупным читаемым русским заголовком без капслока в верхней части, свободным пространством вокруг текста, мягким объёмным светом и ярким смысловым объектом в нижней зоне.',
    configJson: { functionMode: 'func_829', aspectRatio: '16:9' },
    isPublic: true,
    isSystem: true,
    sortOrder: 6
  },
  {
    id: 'img_comic_panel',
    category: 'image_style',
    title: 'Комикс-вебтун (несколько экранов на 1 картинке)',
    description: 'Вертикальный комикс 9:16 с 3–4 экранами друг под другом как современный вебтун: диалоги, эмоции и панчлайн.',
    prompt:
      'Вертикальный современный комикс в формате вебтуна (3–4 чётко разделённых экрана сверху вниз на одной вытянутой картинке 9:16): единый харизматичный герой, выразительная живая мимика, короткие понятные реплики на русском в облачках речи, нарастание комичной или жизненной ситуации к смешному панчлайну в нижнем кадре.',
    configJson: { functionMode: 'func_791', aspectRatio: '9:16' },
    isPublic: true,
    isSystem: true,
    sortOrder: 7
  },
  {
    id: 'img_cozy_morning',
    category: 'image_style',
    title: 'Уютный лайфстайл и кофе',
    description: 'Тёплое домашнее утро, заметки, свет из окна и спокойное настроение.',
    prompt:
      'Тёплый утренний кадр у окна: чашка свежего кофе с лёгким паром, открытый блокнот, мягкие солнечные тени на деревянном столе, живая атмосфера спокойного начала дня.',
    configJson: { functionMode: 'func_829', aspectRatio: '16:9' },
    isPublic: true,
    isSystem: true,
    sortOrder: 8
  },
  {
    id: 'img_retro_film_90s',
    category: 'image_style',
    title: 'Тёплая плёнка 90-х / 2000-х',
    description: 'Ностальгический кадр с зерном плёнки, мягкой вспышкой и живыми воспоминаниями.',
    prompt:
      'Реалистичное фото на 35-мм плёнку с лёгким мягким зерном, тёплыми натуральными оттенками и атмосферой старого семейного альбома или поездки, живые искренние детали.',
    configJson: { functionMode: 'func_829', aspectRatio: '3:2' },
    isPublic: true,
    isSystem: true,
    sortOrder: 9
  },
  {
    id: 'img_street_story',
    category: 'image_style',
    title: 'Городской стрит-кадр с историей',
    description: 'Случайный момент на улице большого города: свет витрин, люди, движение.',
    prompt:
      'Атмосферная уличная фотография живого города: тёплый свет витрин или вечернего неба, отражения в лужах, силуэты прохожих в движении, ощущение реальной жизни.',
    configJson: { functionMode: 'func_829', aspectRatio: '16:9' },
    isPublic: true,
    isSystem: true,
    sortOrder: 10
  },
  {
    id: 'img_absurd_everyday',
    category: 'image_style',
    title: 'Абсурдная бытовая сцена',
    description: 'Неожиданное смешное столкновение обычных вещей, которое хочется рассмотреть.',
    prompt:
      'Реалистичная фотография неожиданной комичной сцены в обычной квартире или офисе: привычные предметы в абсурдной ситуации, естественный свет, высокая детализация, смотрится смешно с первого взгляда.',
    configJson: { functionMode: 'func_829', aspectRatio: '1:1' },
    isPublic: true,
    isSystem: true,
    sortOrder: 11
  },
  {
    id: 'img_finds_flatlay',
    category: 'image_style',
    title: 'Эстетика находки («Зацени, что нашла»)',
    description: 'Красивая предметная раскладка или фото в руках с живым естественным фоном.',
    prompt:
      'Живой предметный кадр как в личной подборке «зацени что нашла»: главный предмет крупно в руках или на красивой фактурной поверхности, мягкий дневной свет, приятные детали вокруг.',
    configJson: { functionMode: 'func_829', aspectRatio: '4:5' },
    isPublic: true,
    isSystem: true,
    sortOrder: 12
  },
  {
    id: 'img_infographic_clear',
    category: 'image_style',
    title: 'Понятная инфографика без перегруза (791 GPT)',
    description: 'Наглядная схема с читаемой кириллицей, стрелками и крупными цифрами для Rich и гайдов.',
    prompt:
      'Аккуратная понятная схема-инфографика на светлом воздушном фоне: 3–4 крупных блока с читаемым русским текстом, простые иконки, чёткие стрелки связей, много воздуха и никакого мелкого визуального шума.',
    configJson: { functionMode: 'func_791', aspectRatio: 'auto' },
    isPublic: true,
    isSystem: true,
    sortOrder: 13
  },
  {
    id: 'img_hand_sketch',
    category: 'image_style',
    title: 'Живой скетч от руки на бумаге',
    description: 'Душевный набросок маркерами или карандашом в блокноте, как личная пометка.',
    prompt:
      'Тёплый рисунок от руки цветными маркерами и тонким линером на слегка фактурной бумаге блокнота, живая неидеальная линия, понятный сюжет и лёгкие пометки.',
    configJson: { functionMode: 'func_829', aspectRatio: '1:1' },
    isPublic: true,
    isSystem: true,
    sortOrder: 14
  },
  {
    id: 'img_night_neon_city',
    category: 'image_style',
    title: 'Ночной город и размышления',
    description: 'Мокрый асфальт, огни вечернего окна или дороги, настроение «вангую / мысли в ночи».',
    prompt:
      'Спокойная ночная сцена за окном машины или квартиры: тёплые огни далёких окон, мягкий дождь на стекле, глубокие контрасты без кислотного пересвета, атмосфера ночных мыслей.',
    configJson: { functionMode: 'func_829', aspectRatio: '16:9' },
    isPublic: true,
    isSystem: true,
    sortOrder: 15
  },
  {
    id: 'img_macro_magic',
    category: 'image_style',
    title: 'Крупный макро-мир деталей',
    description: 'Капля росы, фактура ткани, кристаллы или живая природа в невероятном приближении.',
    prompt:
      'Потрясающий макро-кадр природной детали в естественном свете: микро-капли, тончайшие волокна, мягкое размытие фона и эффект присутствия внутри маленького мира.',
    configJson: { functionMode: 'func_829', aspectRatio: '1:1' },
    isPublic: true,
    isSystem: true,
    sortOrder: 16
  },
  {
    id: 'img_cinema_frame',
    category: 'image_style',
    title: 'Кинокадр из авторского фильма',
    description: 'Драматичная мизансцена с историей, эмоцией героя и глубоким светом.',
    prompt:
      'Широкий атмосферный кадр будто из современного авторского кино: человек в естественной эмоциональной паузе, глубокая перспектива помещения или улицы, тёпло-холодный баланс света.',
    configJson: { functionMode: 'func_829', aspectRatio: '16:9' },
    isPublic: true,
    isSystem: true,
    sortOrder: 17
  },
  {
    id: 'img_metaphor_minimal',
    category: 'image_style',
    title: 'Минималистичная метафора одной мысли',
    description: 'Один сильный смысловой объект на чистом фоне — моментально цепляет взгляд в ленте.',
    prompt:
      'Лаконичная визуальная метафора: один неожиданный предмет в центре чистой спокойной композиции, мягкая тень, выразительная идея с первого взгляда без лишних деталей.',
    configJson: { functionMode: 'func_829', aspectRatio: '1:1' },
    isPublic: true,
    isSystem: true,
    sortOrder: 18
  },
  {
    id: 'img_warm_friends',
    category: 'image_style',
    title: 'Дружеская встреча / тёплый круг',
    description: 'Живые улыбки, разговор за столом или на прогулке, ощущение близости.',
    prompt:
      'Искренний живой кадр встречи друзей за уютным столом или на вечерней прогулке: естественный смех, тёплый свет гирлянд или лампы, непостановочные живые позы.',
    configJson: { functionMode: 'func_829', aspectRatio: '16:9' },
    isPublic: true,
    isSystem: true,
    sortOrder: 19
  },
  {
    id: 'img_dreamy_surreal',
    category: 'image_style',
    title: 'Мечтательный сюрреализм',
    description: 'Красивый фантазийный образ для постов про будущее, сны и смелые идеи.',
    prompt:
      'Элегантный сюрреалистичный образ в реалистичных текстурах: неожиданное сказочное сочетание привычных вещей, светлый воздух, мягкий золотистый свет и ощущение сбывшейся фантазии.',
    configJson: { functionMode: 'func_829', aspectRatio: '1:1' },
    isPublic: true,
    isSystem: true,
    sortOrder: 20
  },
  {
    id: 'img_dramatic_scale',
    category: 'image_style',
    title: 'Масштаб природы и человека',
    description: 'Маленький силуэт на фоне огромных гор, океана или неба — мощный визуальный акцент.',
    prompt:
      'Грандиозный пейзаж с маленькой фигурой путешественника на фоне огромных скал, волн или бесконечного неба: чувство простора, тишины и переосмысления.',
    configJson: { functionMode: 'func_829', aspectRatio: '16:9' },
    isPublic: true,
    isSystem: true,
    sortOrder: 21
  },
  {
    id: 'img_flux_quick_clean',
    category: 'image_style',
    title: 'Быстрая чистая сцена (787 Free)',
    description: 'Чёткий лёгкий визуал без текста под моментальную бесплатную генерацию.',
    prompt:
      'Чистая выразительная иллюстрация с главным объектом в центре, гармоничным мягким фоном и тёплым светом, без текста и мелких деталей.',
    configJson: { functionMode: 'func_787', aspectRatio: '1:1' },
    isPublic: true,
    isSystem: true,
    sortOrder: 22
  },
  {
    id: 'img_muse_comic_text',
    category: 'image_style',
    title: 'Комикс и работа с текстом (Muse 818)',
    description: 'Детализированный комикс на 3 экрана или постер с точными русскими фразами и до 10 референсов (~2.5 Мп).',
    prompt:
      'Современный выразительный комикс из нескольких экранов или детальная открытка с чёткими баблами речи на русском языке (без капслока): живые эмоции героев, продуманный задний план, аккуратная верстка текста внутри кадра.',
    configJson: { functionMode: 'func_818', aspectRatio: '9:16' },
    isPublic: true,
    isSystem: true,
    sortOrder: 23
  },
  {
    id: 'img_muse_photo_edit',
    category: 'image_style',
    title: 'Редактирование и сборка по фото (Muse 818)',
    description: 'Бережно переносит героев, товары или стиль с 1–10 референсов в новую детальную сцену.',
    prompt:
      'Бережно используй переданные фото-референсы: сохрани узнаваемые черты персонажей и предметов, перенеси их в живую новую сцену с мягким объёмным светом, глубокими деталями (~2.5 Мп) и естественными текстурами.',
    configJson: { functionMode: 'func_818', aspectRatio: 'auto' },
    isPublic: true,
    isSystem: true,
    sortOrder: 24
  }
];

const RAW_HUMAN_CAROUSEL_TEMPLATES: GenerationTemplateItem[] = [
  {
    id: 'car_educational',
    category: 'carousel_template',
    title: 'Познавательные карусели (вертикальные и квадратные)',
    description: 'Удобные вертикальные или квадратные карточки-слайды с фактами, разбором темы и сильным финалом.',
    prompt:
      'Познавательная вертикальная серия слайдов 4:5 в живом авторском ключе «как это устроено на самом деле»: 1-й кадр — цепляющий вопрос или необычный факт с крупным акцентом, средние кадры — наглядное раскрытие по одной мысли на карточку, последний кадр — неожиданный вывод для сохранения.',
    configJson: { slideCount: 4, functionMode: 'func_791', aspectRatio: '4:5' },
    isPublic: true,
    isSystem: true,
    sortOrder: 1,
    exampleText:
      'Слайд 1: Интригующий заголовок и главный образ явления\nСлайд 2: Простая бытовая аналогия, как это работает\nСлайд 3: Неочевидная деталь, которую почти никто не замечает\nСлайд 4: Короткий вывод, который хочется сохранить себе'
  },
  {
    id: 'car_storytelling',
    category: 'carousel_template',
    title: 'Карусели с историями (вертикальная 9:16)',
    description: 'Живая вертикальная история по кадрам с единым героем: завязка, поворотный момент и личная развязка.',
    prompt:
      'Связная жизненная история от первого лица в вертикальных слайдах 9:16 с одним и тем же героем и атмосферой: кадр 1 — начало обычного дня и странная деталь, кадры 2–3 — развитие ситуации и неожиданный поворот, финал — честный человеческий вывод.',
    configJson: { slideCount: 4, functionMode: 'func_791', aspectRatio: '9:16' },
    isPublic: true,
    isSystem: true,
    sortOrder: 2,
    exampleText:
      'Слайд 1: Завязка — обычный вечер, когда всё началось\nСлайд 2: Первая тревожная или смешная деталь\nСлайд 3: Неожиданный поворот сюжета\nСлайд 4: Развязка и тёплое послевкусие'
  },
  {
    id: 'car_comic_strip',
    category: 'carousel_template',
    title: 'Карусели с комиксом (вебтун / по кадрам)',
    description: 'Смешной мини-комикс в единой рисовке (вертикальные кадры или слайды с несколькими экранами и панчлайном).',
    prompt:
      'Смешная или жизненная серия в стиле современного вертикального комикса-вебтуна 4:5 или 9:16 с одними и теми же узнаваемыми героями на всех кадрах: яркие эмоции, бытовые ситуации из работы или отношений, короткие русские реплики и смешной панчлайн в финальном кадре.',
    configJson: { slideCount: 3, functionMode: 'func_791', aspectRatio: '4:5' },
    isPublic: true,
    isSystem: true,
    sortOrder: 3,
    exampleText:
      'Кадр 1: Уверенное обещание «сейчас быстро за 5 минут сделаю»\nКадр 2: Первая мелкая проблема спустя два часа\nКадр 3: Смешной финал с довольным котом на клавиатуре'
  },
  {
    id: 'car_how_i_did_it',
    category: 'carousel_template',
    title: 'Как я это делал: путь по шагам',
    description: 'Личная практика шаг за шагом: от первых ошибок до работающего результата.',
    prompt:
      'Серия слайдов от первого лица «Как я это делал на самом деле»: от стартового хаоса и первой шишки к переломному решению и готовому результату, в едином тёплом живом стиле.',
    configJson: { slideCount: 5, functionMode: 'func_791', aspectRatio: '1:1' },
    isPublic: true,
    isSystem: true,
    sortOrder: 4
  },
  {
    id: 'car_expectation_reality',
    category: 'carousel_template',
    title: 'Ожидание vs Реальность по слайдам',
    description: 'Контрастные пары слайдов с доброй самоиронией и жизненной правдой.',
    prompt:
      'Контрастная серия «Что я себе представлял» против «Как вышло в жизни» с одними и теми же героями и локацией, с юмором и выразительными эмоциями.',
    configJson: { slideCount: 4, functionMode: 'func_791', aspectRatio: '1:1' },
    isPublic: true,
    isSystem: true,
    sortOrder: 5
  },
  {
    id: 'car_7_facts',
    category: 'carousel_template',
    title: 'Факты, о которых я не знал',
    description: 'Динамичная серия с удивительными открытиями из разных сфер жизни.',
    prompt:
      'Серия карточек с удивительными, но понятными жизненными фактами: яркий предмет или явление на чистом фоне, крупный образ на каждом слайде в единой палитре.',
    configJson: { slideCount: 5, functionMode: 'func_791', aspectRatio: '1:1' },
    isPublic: true,
    isSystem: true,
    sortOrder: 6
  },
  {
    id: 'car_finds_haul',
    category: 'carousel_template',
    title: 'Зацени, что нашла (обзор находок)',
    description: 'Серия кадров с крутыми вещами, местами или идеями с крупными планами.',
    prompt:
      'Эстетичная серия «Зацени, что нашла»: обложка-анонс, затем каждая находка крупным планом с живыми деталями и финальный общий кадр всей подборки.',
    configJson: { slideCount: 5, functionMode: 'func_791', aspectRatio: '4:5' },
    isPublic: true,
    isSystem: true,
    sortOrder: 7
  },
  {
    id: 'car_my_mistakes',
    category: 'carousel_template',
    title: 'Ошибки, на которых я обжёгся',
    description: 'Разбор граблей из личного опыта: смешно, честно и полезно.',
    prompt:
      'Живая серия «Так лучше не делать»: наглядные сценки промахов в едином стиле, с эмоциональной реакцией персонажа и подсказкой, как сделать нормально.',
    configJson: { slideCount: 4, functionMode: 'func_791', aspectRatio: '1:1' },
    isPublic: true,
    isSystem: true,
    sortOrder: 8
  },
  {
    id: 'car_before_after',
    category: 'carousel_template',
    title: 'Трансформация: Было / Процесс / Стало',
    description: 'Наглядное изменение проекта, пространства, стиля или навыка.',
    prompt:
      'Серия трансформации в одном ракурсе и освещении: стартовое состояние, середина с беспорядком процесса и впечатляющий готовый итог.',
    configJson: { slideCount: 4, functionMode: 'func_791', aspectRatio: '1:1' },
    isPublic: true,
    isSystem: true,
    sortOrder: 9
  },
  {
    id: 'car_chat_dialogue',
    category: 'carousel_template',
    title: 'Переписка и диалог в карточках',
    description: 'Узнаваемые жизненные переписки и реакции героев в виде карточек.',
    prompt:
      'Серия карточек-сцен с живым диалогом двух персонажей, где каждая реплика меняет выражение лица и атмосферу кадра до смешной развязки.',
    configJson: { slideCount: 4, functionMode: 'func_829', aspectRatio: '1:1' },
    isPublic: true,
    isSystem: true,
    sortOrder: 10
  },
  {
    id: 'car_memes_series',
    category: 'carousel_template',
    title: 'Серия мемов про нашу рутину',
    description: 'Подборка жизненных состояний от понедельника до пятницы или по ходу задачи.',
    prompt:
      'Комичная фотосерия одного харизматичного героя или кота в 5 разных стадиях одного рабочего дня: от утреннего энтузиазма до вечернего дзена.',
    configJson: { slideCount: 5, functionMode: 'func_791', aspectRatio: '1:1' },
    isPublic: true,
    isSystem: true,
    sortOrder: 11
  },
  {
    id: 'car_scary_mystery',
    category: 'carousel_template',
    title: 'Странная история с загадкой',
    description: 'Атмосферная мистическая серия, где каждый слайд добавляет жутковатую деталь.',
    prompt:
      'Затягивающая атмосферная серия в единой туманно-таинственной гамме: постепенное приближение к странной детали и неожиданный финал.',
    configJson: { slideCount: 5, functionMode: 'func_791', aspectRatio: '4:5' },
    isPublic: true,
    isSystem: true,
    sortOrder: 12
  },
  {
    id: 'car_girls_advice',
    category: 'carousel_template',
    title: 'Девочки, ловите подборку советов',
    description: 'Тёплые, красивые карточки с заботливыми лайфхаками на каждый день.',
    prompt:
      'Нежная уютная серия карточек в единых пастельных оттенках: понятный жизненный совет на каждом слайде, тёплая атмосфера заботы.',
    configJson: { slideCount: 4, functionMode: 'func_829', aspectRatio: '4:5' },
    isPublic: true,
    isSystem: true,
    sortOrder: 13
  },
  {
    id: 'car_predict_future',
    category: 'carousel_template',
    title: 'Вангую: как изменится жизнь через год',
    description: 'Визуальный прогноз привычек, технологий и работы в понятных образах.',
    prompt:
      'Серия визуальных сравнений «Сегодня» и «Совсем скоро» в единой стильной художественной подаче, без сухого футуризма.',
    configJson: { slideCount: 4, functionMode: 'func_791', aspectRatio: '1:1' },
    isPublic: true,
    isSystem: true,
    sortOrder: 14
  },
  {
    id: 'car_character_types',
    category: 'carousel_template',
    title: 'Узнаваемые типажи людей в жизни',
    description: 'Смешные и точные портреты разных характеров в чатах, офисе или семье.',
    prompt:
      'Серия ярких портретов разных жизненных типажей в едином иллюстративном стиле, с говорящими деталями окружения и мимики.',
    configJson: { slideCount: 5, functionMode: 'func_791', aspectRatio: '1:1' },
    isPublic: true,
    isSystem: true,
    sortOrder: 15
  },
  {
    id: 'car_myths_vs_truth',
    category: 'carousel_template',
    title: 'Мифы, в которые мы все верили',
    description: 'Разрушение популярных заблуждений простыми и наглядными картинками.',
    prompt:
      'Чёткая серия «Как принято думать» vs «Как работает в жизни» в едином визуальном стиле и палитре.',
    configJson: { slideCount: 4, functionMode: 'func_829', aspectRatio: '1:1' },
    isPublic: true,
    isSystem: true,
    sortOrder: 16
  },
  {
    id: 'car_one_day_vlog',
    category: 'carousel_template',
    title: 'Один мой день от утра до ночи',
    description: 'Тёплый визуальный дневник в естественных живых кадрах.',
    prompt:
      'Фотодневник одного дня с плавной сменой освещения от раннего утра к тёплому закату и ночной лампе, один герой и уютные детали.',
    configJson: { slideCount: 5, functionMode: 'func_791', aspectRatio: '4:5' },
    isPublic: true,
    isSystem: true,
    sortOrder: 17
  },
  {
    id: 'car_riddle_answer',
    category: 'carousel_template',
    title: 'Мини-загадка с разгадкой на последнем слайде',
    description: 'Вовлекающая серия-игра для комментариев и охватов.',
    prompt:
      'Визуальная загадка: кадр 1 — необычная деталь крупно, кадры 2–3 — подсказки под другим углом, финальный кадр — полная сцена с ответом.',
    configJson: { slideCount: 4, functionMode: 'func_791', aspectRatio: '1:1' },
    isPublic: true,
    isSystem: true,
    sortOrder: 18
  },
  {
    id: 'car_standup_sketches',
    category: 'carousel_template',
    title: 'Стендап-наблюдения в картинках',
    description: 'Смешные мелочи жизни, мимо которых все проходят, но каждый узнаёт.',
    prompt:
      'Серия ироничных зарисовок о смешных нелепостях быта и привычек, единая тёплая палитра и яркие детали.',
    configJson: { slideCount: 4, functionMode: 'func_791', aspectRatio: '1:1' },
    isPublic: true,
    isSystem: true,
    sortOrder: 19
  },
  {
    id: 'car_cheat_sheet',
    category: 'carousel_template',
    title: 'Шпаргалка, которую точно сохранят',
    description: 'Практичная памятка без лишней теории с крупной кириллицей.',
    prompt:
      'Чистая визуальная шпаргалка на светлом фоне: каждый слайд — одна ясная подсказка с читаемым русским текстом и простой иллюстрацией.',
    configJson: { slideCount: 4, functionMode: 'func_829', aspectRatio: '4:5' },
    isPublic: true,
    isSystem: true,
    sortOrder: 20
  },
  {
    id: 'car_muse_comic_dialogue',
    category: 'carousel_template',
    title: 'Сюжетный комикс и диалоги (Muse 818)',
    description: 'Серия кадров или карусель от Muse 818 с чёткими русскими репликами и единым героем с референсов.',
    prompt:
      'Детализированная серия слайдов 4:5 в едином стиле Muse 818: перенеси одного героя с референса через 4 связанные сцены с баблами диалогов на русском языке, выразительной мимикой и яркой развязкой.',
    configJson: { slideCount: 4, functionMode: 'func_818', aspectRatio: '4:5' },
    isPublic: true,
    isSystem: true,
    sortOrder: 21
  }
];

const RAW_HUMAN_ALBUM_TEMPLATES: GenerationTemplateItem[] = [
  {
    id: 'alb_beautiful_gallery',
    category: 'album_template',
    title: 'Подборка красивого и завораживающего',
    description: 'Альбом из 4 атмосферных кадров с единым светом и настроением момента.',
    prompt:
      'Серия из нескольких завораживающих эстетичных кадров в одной цветовой гамме: общий панорамный вид, мягкий крупный план света и текстур, живая деталь природы или города, спокойный финальный кадр.',
    configJson: { imageCount: 4, mediaType: 'album', aspectRatio: '1:1' },
    isPublic: true,
    isSystem: true,
    sortOrder: 1
  },
  {
    id: 'alb_cute_moments',
    category: 'album_template',
    title: 'Милые и нежные моменты серией',
    description: 'Тёплый фотоальбом пушистых и уютных деталей для хорошего настроения.',
    prompt:
      'Нежная фотосерия из милых, тёплых моментов в мягком утреннем свете: разные ракурсы одного трогательного сюжета, живые детали и уют.',
    configJson: { imageCount: 3, mediaType: 'album', aspectRatio: '1:1' },
    isPublic: true,
    isSystem: true,
    sortOrder: 2
  },
  {
    id: 'alb_strange_spooky',
    category: 'album_template',
    title: 'Странные и пугающие находки',
    description: 'Мистический фотосет для историй, загадок и городских легенд.',
    prompt:
      'Серия странных, загадочных и слегка жутковатых кадров в тумане и сумерках: пустая дорога, необычная деталь в тени, тревожный ракурс.',
    configJson: { imageCount: 3, mediaType: 'album', aspectRatio: '16:9' },
    isPublic: true,
    isSystem: true,
    sortOrder: 3
  },
  {
    id: 'alb_finds_review',
    category: 'album_template',
    title: 'Зацени, что нашла (разные ракурсы)',
    description: 'Живая серия фото одной находки: общий вид, детали в руках и применение.',
    prompt:
      'Реалистичная фотосерия как для подруг: общий план находки, крупный план фактуры и деталей в руках, результат использования вживую.',
    configJson: { imageCount: 3, mediaType: 'album', aspectRatio: '4:5' },
    isPublic: true,
    isSystem: true,
    sortOrder: 4
  },
  {
    id: 'alb_memes_reactions',
    category: 'album_template',
    title: 'Мемы и смешные реакции серией',
    description: 'Набор комичных выражений лиц или смешных бытовых ситуаций в одном посте.',
    prompt:
      'Серия комичных жизненных кадров с нарастанием нелепости ситуации и яркой смешной мимикой.',
    configJson: { imageCount: 4, mediaType: 'album', aspectRatio: '1:1' },
    isPublic: true,
    isSystem: true,
    sortOrder: 5
  },
  {
    id: 'alb_before_process_after',
    category: 'album_template',
    title: 'Было / В процессе / Получилось',
    description: 'Честная тройка кадров о том, как всё выглядело на самом деле в процессе работы.',
    prompt:
      'Три реальных кадра одной истории: бардак на старте, живой рабочий процесс руками и аккуратный итог.',
    configJson: { imageCount: 3, mediaType: 'album', aspectRatio: '16:9' },
    isPublic: true,
    isSystem: true,
    sortOrder: 6
  },
  {
    id: 'alb_photo_walk',
    category: 'album_template',
    title: 'Фотопрогулка по настроению',
    description: 'Живые уличные кадры с одной прогулки в единой плёночной гамме.',
    prompt:
      'Уличная фотопрогулка на плёнку: архитектура, случайная светлая витрина, отражение и тихая улочка.',
    configJson: { imageCount: 4, mediaType: 'album', aspectRatio: '3:2' },
    isPublic: true,
    isSystem: true,
    sortOrder: 7
  },
  {
    id: 'alb_workspace_life',
    category: 'album_template',
    title: 'Живое рабочее место без постановки',
    description: 'Реальные детали рабочего дня: кофе, заметки, экран и вид из окна.',
    prompt:
      'Серия естественных фото рабочего места автора: чашка кофе, блокнот с пометками от руки, свет из окна.',
    configJson: { imageCount: 3, mediaType: 'album', aspectRatio: '16:9' },
    isPublic: true,
    isSystem: true,
    sortOrder: 8
  },
  {
    id: 'alb_morning_day_evening',
    category: 'album_template',
    title: 'Утро / День / Вечер',
    description: 'Смена света и ритма дня в трёх гармоничных кадрах.',
    prompt:
      'Три атмосферных кадра одного дня: мягкий рассвет, яркий полдень в движении, тёплый уютный вечер.',
    configJson: { imageCount: 3, mediaType: 'album', aspectRatio: '1:1' },
    isPublic: true,
    isSystem: true,
    sortOrder: 9
  },
  {
    id: 'alb_details_and_wide',
    category: 'album_template',
    title: 'Общий план + крупные детали',
    description: 'Классическая журнальная связка для Rich-коллажей и альбомов v2.',
    prompt:
      'Один широкий атмосферный кадр и три детальных крупных плана мелких элементов той же сцены.',
    configJson: { imageCount: 4, mediaType: 'collage', aspectRatio: '1:1' },
    isPublic: true,
    isSystem: true,
    sortOrder: 10
  },
  {
    id: 'alb_rich_slider_story',
    category: 'album_template',
    title: 'Слайдер-история для статьи Rich',
    description: 'Плавная серия из 4 сцен для интерактивного слайдшоу внутри длинного поста.',
    prompt:
      'Последовательные иллюстрации сцен рассказа в едином художественном стиле для плавного перелистывания.',
    configJson: { imageCount: 4, mediaType: 'slideshow', aspectRatio: '16:9' },
    isPublic: true,
    isSystem: true,
    sortOrder: 11
  },
  {
    id: 'alb_gift_ideas',
    category: 'album_template',
    title: 'Подборка идей и подарков',
    description: 'Уютная визуальная витрина вещей, которые действительно радуют.',
    prompt:
      'Серия тёплых предметных фотографий красивых идей подарков в естественном домашнем освещении.',
    configJson: { imageCount: 4, mediaType: 'album', aspectRatio: '1:1' },
    isPublic: true,
    isSystem: true,
    sortOrder: 12
  },
  {
    id: 'alb_travel_archive',
    category: 'album_template',
    title: 'Заметки из поездки (живой архив)',
    description: 'Дорога, местная еда, неожиданный переулок и закат без открыточного лоска.',
    prompt:
      'Живые кадры из путешествия: билет и кофе в дороге, тихий дворик, необычная местная деталь, вечернее небо.',
    configJson: { imageCount: 4, mediaType: 'album', aspectRatio: '4:5' },
    isPublic: true,
    isSystem: true,
    sortOrder: 13
  },
  {
    id: 'alb_test_drive',
    category: 'album_template',
    title: 'Честный тест-драйв в кадрах',
    description: 'Проверка продукта или места в реальных условиях с разных сторон.',
    prompt:
      'Документальная фотосерия реального теста: упаковка или вход, процесс использования, мелкий нюанс крупно, итог.',
    configJson: { imageCount: 4, mediaType: 'album', aspectRatio: '1:1' },
    isPublic: true,
    isSystem: true,
    sortOrder: 14
  },
  {
    id: 'alb_season_mood',
    category: 'album_template',
    title: 'Настроение сезона в красках',
    description: 'Атмосферный мудборд из 4 кадров: свет, природа, детали и текстуры.',
    prompt:
      'Гармоничный визуальный мудборд текущего сезона в мягких природных оттенках и тёплом свете.',
    configJson: { imageCount: 4, mediaType: 'collage', aspectRatio: '1:1' },
    isPublic: true,
    isSystem: true,
    sortOrder: 15
  },
  {
    id: 'alb_behind_scenes',
    category: 'album_template',
    title: 'Закулисье: как это снимается и делается',
    description: 'Живой бэкстейдж без фильтров для доверия аудитории.',
    prompt:
      'Кадры закулисья: подготовка, смешной рабочий момент, настройка деталей, финальный результат.',
    configJson: { imageCount: 3, mediaType: 'album', aspectRatio: '16:9' },
    isPublic: true,
    isSystem: true,
    sortOrder: 16
  },
  {
    id: 'alb_unusual_angles',
    category: 'album_template',
    title: 'Неочевидные ракурсы привычного',
    description: 'Знакомые предметы и места под необычным углом зрения.',
    prompt:
      'Серия фотографий обычных вещей под неожиданным углом, макро и игрой света и теней.',
    configJson: { imageCount: 3, mediaType: 'album', aspectRatio: '1:1' },
    isPublic: true,
    isSystem: true,
    sortOrder: 17
  },
  {
    id: 'alb_comic_4frames',
    category: 'album_template',
    title: 'Комикс из 4 квадратов в альбом',
    description: 'Короткая 4-кадровая история, которую удобно листать прямо в альбоме Telegram.',
    prompt:
      'Четыре последовательных кадра единого комикса с одним персонажем, завязкой, конфликтом и смешной развязкой.',
    configJson: { imageCount: 4, mediaType: 'album', aspectRatio: '1:1' },
    isPublic: true,
    isSystem: true,
    sortOrder: 18
  },
  {
    id: 'alb_event_report',
    category: 'album_template',
    title: 'Живой репортаж с места событий',
    description: 'Атмосфера встречи, эмоции людей и главные моменты в 4 кадрах.',
    prompt:
      'Репортажная фотосерия: общий зал или улица, живое общение, яркая деталь, финальный кадр эмоций.',
    configJson: { imageCount: 4, mediaType: 'album', aspectRatio: '16:9' },
    isPublic: true,
    isSystem: true,
    sortOrder: 19
  },
  {
    id: 'alb_mini_exhibition',
    category: 'album_template',
    title: 'Мини-выставка арта по одной теме',
    description: 'Четыре художественные вариации одной эмоции или образа.',
    prompt:
      'Четыре выразительные художественные работы в единой палитре, раскрывающие одну тему с разных граней.',
    configJson: { imageCount: 4, mediaType: 'collage', aspectRatio: '1:1' },
    isPublic: true,
    isSystem: true,
    sortOrder: 20
  },
  {
    id: 'alb_muse_10_batch',
    category: 'album_template',
    title: 'Детальный альбом до 10 кадров (Muse 818)',
    description: 'Серия кадров высокого качества (~2.5 Мп) для альбома или карусели с поддержкой текста и до 10 референсов.',
    prompt:
      'Связная серия из нескольких высокодетализированных кадров в стиле Muse 818: единый герой или продукт, чистые композиции, чёткие короткие акценты на русском языке без капслока.',
    configJson: { imageCount: 4, mediaType: 'album', functionMode: 'func_818', aspectRatio: '4:5' },
    isPublic: true,
    isSystem: true,
    sortOrder: 21
  }
];

const RAW_HUMAN_NEUROPLAN_TEMPLATES: GenerationTemplateItem[] = [
  {
    id: 'np_personal_mix',
    category: 'neuroplan_template',
    title: 'Живой микс автора (истории + находки + стендап)',
    description: 'Чередует случаи из жизни, удивительные факты, личные ошибки, прогнозы и советы без сухости.',
    prompt:
      'Сделай разнообразный живой 15-дневный план от первого лица: чередуй рубрики «Случай из жизни или на работе», «Факт, о котором не знал», «Как я это делал и советы после опыта», «Попытка стендапа», «Разбор факапа» и «Вангую на будущее». Никаких шаблонных списков и ИИ-пластмассы.',
    isPublic: true,
    isSystem: true,
    sortOrder: 1
  },
  {
    id: 'np_girls_blog',
    category: 'neuroplan_template',
    title: 'Женский блог «Подружкам по секрету»',
    description: 'Признания, тёплые советы, классные находки «зацени что нашла» и добрая ирония.',
    prompt:
      'Составь 15 живых душевных постов в женской доверительной подаче: чередуй «Зацени, что нашла», «Признания подружкам», «Девочки, ловите совет», «Не каждый мужик поймет» и тёплые истории из жизни.',
    isPublic: true,
    isSystem: true,
    sortOrder: 2
  },
  {
    id: 'np_expert_no_bore',
    category: 'neuroplan_template',
    title: 'Практик без духоты (как я делал сам)',
    description: 'Реальные кейсы, факапы, честные сравнения и ответы на вопросы подписчиков.',
    prompt:
      'План для эксперта, который не любит заумные лекции: каждая тема — это личный тест, разбор реальной ошибки, честное сравнение без рекламы, ответ на живой вопрос или путь «как я это делал сам».',
    isPublic: true,
    isSystem: true,
    sortOrder: 3
  },
  {
    id: 'np_story_humor',
    category: 'neuroplan_template',
    title: 'Сторителлинг, стендап и мемы',
    description: 'Лёгкий вовлекающий контент на каждый день с юмором и узнаваемыми диалогами.',
    prompt:
      'Сделай 15 лёгких, смешных и цепляющих тем: подслушанные диалоги, попытки стендапа про работу и быт, ожидание и реальность, идеи для мемов и каруселей с комиксом.',
    isPublic: true,
    isSystem: true,
    sortOrder: 4
  },
  {
    id: 'np_mystery_wow',
    category: 'neuroplan_template',
    title: 'Неочевидные факты, странности и прогнозы',
    description: 'Темы, от которых невозможно пролистать дальше: загадки, факты и «вангую».',
    prompt:
      'План с максимальной интригой: «Факт, о котором не знал», «Что-то пугающее и странное», «Проверка мифа на себе», «Вангую на будущее» и разгадки привычных вещей.',
    isPublic: true,
    isSystem: true,
    sortOrder: 5
  },
  {
    id: 'np_carousels_visual',
    category: 'neuroplan_template',
    title: 'Упор на карусели и визуальные подборки',
    description: '15 тем, идеально заточенных под познавательные, сюжетные и комикс-карусели.',
    prompt:
      'Подбери 15 тем специально под серии слайдов и альбомы: познавательные карусели, карусели с историями, карусели с комиксом, подборки красивых и милых кадров, «зацени что нашла».',
    isPublic: true,
    isSystem: true,
    sortOrder: 6
  },
  {
    id: 'np_diary_business',
    category: 'neuroplan_template',
    title: 'Честный дневник предпринимателя / фрилансера',
    description: 'Закулисье проектов, факапы с клиентами, цифры и решения без успешного успеха.',
    prompt:
      'План как искренний рабочий дневник: как принимал сложные решения, сколько реально потратил, где ошибся, смешные диалоги с заказчиками и наблюдения за рынком.',
    isPublic: true,
    isSystem: true,
    sortOrder: 7
  },
  {
    id: 'np_aesthetic_lifestyle',
    category: 'neuroplan_template',
    title: 'Эстетика, уют и красивые наблюдения',
    description: 'Спокойный вдохновляющий ритм: утренние мысли, красивые детали, находки и тёплые истории.',
    prompt:
      'Спокойный душевный план на 15 дней: утренние размышления, красивые и завораживающие моменты, милые мелочи, истории одной вещи и уютные советы.',
    isPublic: true,
    isSystem: true,
    sortOrder: 8
  },
  {
    id: 'np_bold_opinions',
    category: 'neuroplan_template',
    title: 'Дискуссии, непопулярные мнения и разборы',
    description: 'Темы, которые хочется обсуждать в комментариях без токсичности.',
    prompt:
      'Сделай 15 живых спорных и честных тем: непопулярные мнения из практики, разнос интернет-мифов, «вангую на год вперед», ожидание и реальность.',
    isPublic: true,
    isSystem: true,
    sortOrder: 9
  },
  {
    id: 'np_first_steps',
    category: 'neuroplan_template',
    title: 'Знакомство с новым каналом (первые 15 постов)',
    description: 'Идеальный старт, чтобы новые читатели сразу влюбились в автора и поняли канал.',
    prompt:
      'Построй первые 15 постов для нового или перезапущенного канала: кто я без пафоса, письмо себе в прошлое, мои главные ошибки, любимые находки, ответы на первые вопросы.',
    isPublic: true,
    isSystem: true,
    sortOrder: 10
  }
];

export const HUMAN_IMAGE_STYLES = attachExamples(RAW_HUMAN_IMAGE_STYLES);
export const HUMAN_CAROUSEL_TEMPLATES = attachExamples(RAW_HUMAN_CAROUSEL_TEMPLATES);
export const HUMAN_ALBUM_TEMPLATES = attachExamples(RAW_HUMAN_ALBUM_TEMPLATES);
export const HUMAN_NEUROPLAN_TEMPLATES = attachExamples(RAW_HUMAN_NEUROPLAN_TEMPLATES);
