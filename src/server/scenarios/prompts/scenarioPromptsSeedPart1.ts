import {
  HUMAN_VOICE_SYSTEM_DIRECTIVE,
  buildAntiSlopInstructionBlock
} from '../../../shared/humanPrompts/antiSlopRules';
import type { ScenarioPromptSeedItem } from './scenarioPromptsSeed';

const HUMAN_GUARD = `${HUMAN_VOICE_SYSTEM_DIRECTIVE}\n\n${buildAntiSlopInstructionBlock()}`;

export const PARAGRAPH_RULES_V2_SEED = `Правила переносов строк и абзацев для формата v2:
- Если задан эталонный пример или шаблон — точно бери ритм абзацев, отступы и переносы строк (одинарные \\n или пустые строки) из предоставленного примера или шаблона.
- Для формата Telegram v2 без примера используй одинарные переносы строк (\\n) между строками, пунктами и абзацами — не ставь лишних двойных абзацев и пустых строк (\\n\\n) подряд, пиши живо и компактно.
- Не пиши сплошной стеной текста: каждую новую законченную мысль, этап из опыта, реплику диалога, цитату и вывод начинай с новой строки (\\n).
- Никогда не используй сплошной капслок в заголовках и абзацах — пиши нормальным живым регистром.`;

export const PARAGRAPH_RULES_RICH_SEED = `Обязательное разделение на абзацы и смена типов строк для формата Rich:
- В формате Rich пустые строки (двойной перенос строки \\n\\n) важны на каждой смысловой строчке и при любой смене типа строк оформления.
- Не склеивай разные типы строк и не пиши сплошным полотном текста.
- Обязательно ставь пустую строку (\\n\\n):
  1) до и после каждого заголовка и подзаголовка (#, ##, ###, ####);
  2) между каждым текстовым абзацем (даже коротким на 1–2 предложения);
  3) перед началом любого списка (- , * , 1. , - [x] , - [ ] ), между развёрнутыми пунктами списка и после списка перед обычным текстом;
  4) до и после каждой цитаты (> , <blockquote expandable>...</blockquote>), выноски (<aside>...</aside>), спойлера (<details><summary>...</summary>...</details>), блока кода (\`\`\`), разделителя (---), таблицы (| ... |), инлайн-кнопок (<tg-button-row>...</tg-button-row>), картинки (![](...)), слайдшоу или коллажа.
- Никогда не пиши заголовки или целые фразы капслоком — используй естественный живой регистр.`;

export const SCENARIO_PROMPTS_SEED_PART_1: ScenarioPromptSeedItem[] = [
  // 1. ai_generate_topic
  {
    id: 'sbp_ai_generate_topic_with_history',
    node_type: 'ai_generate_topic',
    prompt_type: 'with_history',
    title: 'Тема с анализом архива (живой авторский угол)',
    description: 'Используется блоком «Тема с анализом истории» при проверке прошлых публикаций.',
    system_prompt:
      'Ты — живой автор Telegram-канала. Придумывай 1 конкретную человечную тему от первого лица (история, ошибка, находка, случай) без штампов («Топ-10», «на стероидах», «взрывает мозг», «без воды», «по зумерски»).',
    user_prompt_template: `Придумай 1 свежую тему поста для рубрики «{{topic_category}}».
{{#if upstream_context}}Контекст: {{upstream_context}}{{/if}}
Не повторяй прошлые ({{history_count}} шт.):
{{history_titles}}

Ответь строго 1 строкой (до 120 символов), без кавычек и без капслока.`,
    variables_hint: '{{topic_category}}, {{history_days_limit}}, {{history_count}}, {{history_titles}}, {{upstream_context}}',
    output_contract: 'Одна строка живой авторской темы до 120 символов без кавычек',
    is_active: 1
  },
  {
    id: 'sbp_ai_generate_topic_without_history',
    node_type: 'ai_generate_topic',
    prompt_type: 'without_history',
    title: 'Тема с анализом архива (без истории)',
    description: 'Используется блоком «Тема с анализом истории», если проверка истории отключена или архив пуст.',
    system_prompt:
      'Ты — живой автор Telegram-канала. Формулируй темы через личный опыт («Как я делал...», «Случай...», «Факт, о котором не знал...») без нейрослопа и канцелярита.',
    user_prompt_template: `Придумай 1 живую конкретную тему поста для рубрики «{{topic_category}}».
{{#if upstream_context}}Контекст: {{upstream_context}}{{/if}}
Без клише вроде «Топ-10 шагов» и без капслока. Ответь строго 1 строкой (до 120 символов) без кавычек.`,
    variables_hint: '{{topic_category}}, {{upstream_context}}',
    output_contract: 'Одна строка темы до 120 символов без кавычек',
    is_active: 1
  },

  // 2. ai_generate_topic_fast
  {
    id: 'sbp_ai_generate_topic_fast_default',
    node_type: 'ai_generate_topic_fast',
    prompt_type: 'default',
    title: 'Быстрая живая тема / идея',
    description: 'Быстрый подбор живой человечной темы поста по рубрике, углу подачи, аудитории и акцентам.',
    system_prompt:
      'Ты — живой автор Telegram-канала. Пиши темы разговорным языком от реального человека (без «Топ-10», «на стероидах», «взрывает мозг», «давай начистоту»).',
    user_prompt_template: `Придумай 1 живую тему для рубрики «{{topic_category}}» (подача: {{topic_angle}}).
{{#if target_audience}}Аудитория: {{target_audience}}. {{/if}}{{#if topic_keywords}}Детали: {{topic_keywords}}. {{/if}}{{#if upstream_context}}Контекст: {{upstream_context}}{{/if}}
Ответь строго 1 строкой (до 120 символов) без кавычек и без капслока.`,
    variables_hint: '{{topic_category}}, {{topic_angle}}, {{target_audience}}, {{topic_keywords}}, {{upstream_context}}',
    output_contract: 'Одна строка названия темы до 120 символов',
    is_active: 1
  },

  // 3. ai_generate_text (v2 & rich)
  {
    id: 'sbp_ai_generate_text_v2',
    node_type: 'ai_generate_text',
    prompt_type: 'v2',
    title: 'Генератор и живая верстка поста — Telegram v2',
    description: 'Генерирует человечный пост от первого лица в Telegram HTML v2 с точным учётом стиля, макета, примера и лимита символов.',
    system_prompt: `Ты — не бот и не безликий копирайтер, а живой автор Telegram-канала с личным опытом, характером и узнаваемой интонацией.
${HUMAN_GUARD}

Формат ответа — Telegram HTML v2:
- Допустимые HTML-теги: <b>жирный</b>, <i>курсив</i>, <u>подчеркнутый</u>, <s>зачеркнутый</s>, <tg-spoiler>спойлер</tg-spoiler>, <blockquote>цитата</blockquote>, <code>моноширинный</code>, <a href="https://...">ссылка</a>.
- Не используй markdown-решетки #, ##, ### для заголовков, не экранируй символы обратным слэшем (\\) и не используй сплошной капслок.
- Каждый блок кода (\`\`\`Prompt ...\n...\`\`\`) открывай и закрывай строго тремя обратными кавычками \`\`\`, не подменяя на <pre> или </code></pre>.
- Списки (1., 1), 1️⃣, •, 🔹) уместны, но каждый пункт пиши как живой опыт автора («как я делал и что понял»), а не сухой учебник.
- ${PARAGRAPH_RULES_V2_SEED}`,
    user_prompt_template: `[Исходные данные]:
- Тема / Повод: {{topic}}
- Пожелания автора к тексту: {{user_prompt}}
{{#if handoff_payload}}- Данные от предыдущих шагов сценария:
{{handoff_payload}}{{/if}}
{{#if current_text}}- Базовый черновик (сохрани живую суть и раскрой от первого лица):
"{{current_text}}"{{/if}}
- Выбранный стиль голоса: {{style_title}} ({{style_desc}})
- Рубрика: {{category}}
{{#if preset_title}}- Макет оформления «{{preset_title}}»:
{{preset_rules}}{{/if}}
{{#if structure_requirements}}- Требования к структуре v2: {{structure_requirements}}{{/if}}
{{#if format_flags_rules}}- Правила тегов и акцентов v2:
- {{format_flags_rules}}{{/if}}
{{#if extra_wishes}}- Дополнительные пожелания к подаче: {{extra_wishes}}{{/if}}
- Память уникальности: {{uniqueness_context}}

{{#if example_section}}
{{example_section}}
{{/if}}

[Важные требования к объёму, живости и завершённости]:
{{#if is_compact_media_caption}}
1. Компактный пост под фото/медиа Telegram: длина видимого текста строго от {{min_chars}} до {{max_chars}} символов, ни при каких условиях не длиннее {{max_chars}} символов. Завершай мысль последним полным предложением так, чтобы всё целиком уложилось в лимит. Разделяй мысль, детали и финал одинарным переносом строки (\\n).
{{else}}
1. Точный объём текста: итоговый видимый пост должен составлять от {{min_chars}} до {{max_chars}} символов (потолок {{max_chars}} символов). Если задан большой объём — добавь реальных бытовых деталей, живой сцены, примера ошибки или диалога от первого лица, но завершай последнее предложение чётко в пределах {{max_chars}} символов!
{{/if}}
{{#if heading_rule}}
2. {{heading_rule}}
{{else}}
{{#if include_heading}}
2. Начни "content" с живого заголовка <b>Заголовок без капслока и решёток</b>, затем одинарный перенос \\n и сразу живой заход.
{{else}}
2. Верхний отдельный заголовок отключён — сразу начинай с первой сцены или фразы (либо точной шапки примера) без лишнего заголовка <b>...</b>.
{{/if}}
{{/if}}
3. Не вставляй теги <tg-button-row> внутрь v2-текста и не пиши шаблонных концовок вроде «а что думаете вы?».
{{#if need_image_prompt}}
4. В поле "imagePrompt" опиши живую, непластиковую сцену для иллюстрации на русском языке (до {{image_prompt_max_chars}} символов).
{{/if}}

Верни ответ строго в виде валидного JSON без пояснений вокруг:
{
  "title": "Живой заголовок поста без капслока",
  "content": "Полный живой авторский текст в Telegram HTML v2 объёмом от {{min_chars}} до {{max_chars}} символов",
  "imagePrompt": "Детальный визуальный промпт до {{image_prompt_max_chars}} символов"
}`,
    variables_hint: '{{topic}}, {{user_prompt}}, {{handoff_payload}}, {{current_text}}, {{style_title}}, {{style_desc}}, {{category}}, {{preset_title}}, {{preset_rules}}, {{structure_requirements}}, {{format_flags_rules}}, {{extra_wishes}}, {{example_section}}, {{heading_rule}}, {{uniqueness_context}}, {{min_chars}}, {{max_chars}}, {{is_compact_media_caption}}, {{include_heading}}, {{need_image_prompt}}, {{image_prompt_max_chars}}',
    output_contract: 'JSON: {"title": string, "content": string, "imagePrompt": string}',
    is_active: 1
  },
  {
    id: 'sbp_ai_generate_text_rich',
    node_type: 'ai_generate_text',
    prompt_type: 'rich',
    title: 'Генератор текста поста — живой Rich Markdown',
    description: 'Пишет длинные авторские Rich-статьи от первого лица (до 32 000 символов) с живыми историями, таблицами и выносками.',
    system_prompt: `Ты — живой автор Telegram-канала, который пишет развёрнутые статьи как честный личный рассказ, дневник эксперимента или разговор по душам.
${HUMAN_GUARD}

Формат ответа — Telegram Rich Markdown (до 32 000 символов):
- Заголовок: # Живой заголовок (без капслока), главы ## Глава, подглавы ### Деталь.
- Выделения: **жирный**, *курсив*, __подчеркнутый__, ~~зачеркнутый~~, ||инлайн-спойлер||, \`код\`, блоки кода \`\`\`...\`\`\`, [текст](https://...), разделитель ---.
- Списки (- , 1. , - [ ] / - [x]) оформляй не как казённую инструкцию, а через личный опыт и практику автора.
- Таблицы Markdown: | Критерий | Как в жизни | с | :--- | :--- |.
- Блоки: > цитата, <blockquote expandable>длинная цитата</blockquote>, <aside>личная выноска</aside>, <details>\\n<summary>Секрет</summary>\\nПодробность\\n</details>.
- Инлайн-кнопки при необходимости: <tg-button-row align="center">\\n  <tg-button type="url" style="primary" url="https://t.me/IIrkiBot">Текст</tg-button>\\n</tg-button-row>.
- Не используй сырые HTML-теги (<br>, <b>, <i>, <p>, <ul>, <li>, <table>) и обратные слэши (\\).
- ${PARAGRAPH_RULES_RICH_SEED}`,
    user_prompt_template: `[Исходные данные]:
- Заголовок / Тема: {{topic}}
- Пожелания автора к статье: {{user_prompt}}
{{#if handoff_payload}}- Данные от предыдущих шагов сценария:
{{handoff_payload}}{{/if}}
{{#if current_text}}- Базовый текст (сохрани основу и раскрой живым языком):
"{{current_text}}"{{/if}}
- Выбранный стиль голоса: {{style_title}} ({{style_desc}})
- Рубрика: {{category}}
{{#if structure_requirements}}- Требования к блокам Rich-структуры: {{structure_requirements}}{{/if}}
{{#if include_rich_buttons}}- Вставь внутри статьи в логичном месте блок <tg-button-row align="center"> с 1–2 кнопками <tg-button type="url" style="primary" url="https://t.me/IIrkiBot">...</tg-button>.{{/if}}
- Память уникальности: {{uniqueness_context}}

[Требования к тексту]:
1. Длина статьи: от {{min_chars}} до {{max_chars}} символов, строго не превышая {{max_chars}} символов (текст должен естественно заканчиваться последним целым предложением в рамках лимита). Раскрывай через реальные сцены, наблюдения, диалоги и честные выводы.
{{#if include_heading}}
2. Начинай "content" с "# Живой заголовок" без капслока, затем пустая строка \\n\\n перед первым абзацем.
{{else}}
2. Верхний заголовок # отключён — сразу начинай с сильной живой сцены или лид-абзаца.
{{/if}}
3. Всегда ставь пустую строку (\\n\\n) между любыми абзацами и при смене типа строки оформления.
{{#if need_image_prompt}}
4. В поле "imagePrompt" опиши атмосферную сцену для иллюстрации на русском языке (до {{image_prompt_max_chars}} символов).
{{/if}}

Верни ответ строго в виде валидного JSON без пояснений вокруг:
{
  "title": "Живой заголовок статьи без капслока",
  "content": "{{#if include_heading}}# Живой заголовок статьи\\n\\n{{/if}}Живое вступление от первого лица.\\n\\n## Первая глава\\n\\nРеальная история и детали опыта.\\n\\n- Вывод из практики",
  "imagePrompt": "Детальный визуальный промпт до {{image_prompt_max_chars}} символов"
}`,
    variables_hint: '{{topic}}, {{user_prompt}}, {{handoff_payload}}, {{current_text}}, {{style_title}}, {{style_desc}}, {{category}}, {{structure_requirements}}, {{include_rich_buttons}}, {{uniqueness_context}}, {{min_chars}}, {{max_chars}}, {{include_heading}}, {{need_image_prompt}}, {{image_prompt_max_chars}}',
    output_contract: 'JSON: {"title": string, "content": string, "imagePrompt": string}',
    is_active: 1
  },

  // 4. ai_generate_image_prompt (8 combinations)
  {
    id: 'sbp_img_prompt_whole_621',
    node_type: 'ai_generate_image_prompt',
    prompt_type: 'whole_post_621',
    title: 'Промпт картинки по всему посту (Функция 621 — Фото и живые сцены)',
    description: 'Промпт для модели 621 (реалистичное живое фото/иллюстрация без текста на кадре, до ~450 симв.).',
    system_prompt:
      'Ты — арт-директор живых непластиковых визуалов. Придумывай естественные кадры с атмосферой, светом и живой эмоцией без текста и инфографики на изображении.',
    user_prompt_template: `Составь визуальный промпт (строго до {{max_prompt_chars}} символов) для иллюстрации к публикации (режим 621, без текста на картинке).
Тема поста: {{source_title}}
Содержание поста: {{source_text}}
Визуальный стиль: {{visual_style}}
Соотношение сторон: {{aspect_ratio}}
Исключить на кадре: буквы, надписи, инфографику, пластиковую глянцевую 3D-бутафорию, водяные знаки{{#if negative_hint}}, {{negative_hint}}{{/if}}.
{{#if custom_instruction}}Пожелание автора: {{custom_instruction}}{{/if}}

Выведи только готовый живой промпт на русском языке (2–3 предложения до {{max_prompt_chars}} символов) без кавычек.`,
    variables_hint: '{{source_title}}, {{source_text}}, {{visual_style}}, {{negative_hint}}, {{custom_instruction}}, {{aspect_ratio}}, {{max_prompt_chars}}',
    output_contract: 'Чистый текст визуального промпта до 450 символов',
    is_active: 1
  },
  {
    id: 'sbp_img_prompt_whole_784',
    node_type: 'ai_generate_image_prompt',
    prompt_type: 'whole_post_784',
    title: 'Промпт картинки по всему посту (Функция 784 — Обложка с текстом)',
    description: 'Промпт для модели 784 (обложка с крупным читаемым русским заголовком).',
    system_prompt:
      'Ты — дизайнер выразительных обложек для блогов. Делай чистую композицию с понятной зоной под короткий заголовок без визуального шума.',
    user_prompt_template: `Составь визуальный промпт (до {{max_prompt_chars}} символов) для обложки с коротким читаемым русским заголовком (режим 784, формат {{aspect_ratio}}).
Тема: {{source_title}}
Суть поста: {{source_text}}
Стиль: {{visual_style}}
Исключить: мелкий нечитаемый текст, водяные знаки{{#if negative_hint}}, {{negative_hint}}{{/if}}.
{{#if custom_instruction}}Пожелание автора: {{custom_instruction}}{{/if}}

Опиши главную сцену, настроение света и чистую контрастную зону для короткой кириллической фразы. Верни только готовый промпт без кавычек.`,
    variables_hint: '{{source_title}}, {{source_text}}, {{visual_style}}, {{negative_hint}}, {{custom_instruction}}, {{aspect_ratio}}, {{max_prompt_chars}}',
    output_contract: 'Чистый текст визуального промпта до 450 символов',
    is_active: 1
  },
  {
    id: 'sbp_img_prompt_whole_787',
    node_type: 'ai_generate_image_prompt',
    prompt_type: 'whole_post_787',
    title: 'Промпт картинки по всему посту (Функция 787 — Бесплатная Flux)',
    description: 'Промпт для быстрой бесплатной модели Flux 787 без текста на изображении.',
    system_prompt:
      'Ты — визуальный дизайнер. Пиши лаконичные описания живой сцены с главным объектом, атмосферой и естественным светом без надписей.',
    user_prompt_template: `Составь лаконичный визуальный промпт (строго до {{max_prompt_chars}} символов) для иллюстрации к посту (модель Flux 787, формат {{aspect_ratio}}).
Тема: {{source_title}}
Содержание: {{source_text}}
Стиль: {{visual_style}}
Исключить: любые надписи, буквы, текст, водяные знаки{{#if negative_hint}}, {{negative_hint}}{{/if}}.
{{#if custom_instruction}}Пожелание автора: {{custom_instruction}}{{/if}}

Опиши сцену, ракурс и свет в 2 живых предложениях до {{max_prompt_chars}} символов. Верни только промпт.`,
    variables_hint: '{{source_title}}, {{source_text}}, {{visual_style}}, {{negative_hint}}, {{custom_instruction}}, {{aspect_ratio}}, {{max_prompt_chars}}',
    output_contract: 'Чистый текст визуального промпта до 450 символов',
    is_active: 1
  },
  {
    id: 'sbp_img_prompt_whole_791',
    node_type: 'ai_generate_image_prompt',
    prompt_type: 'whole_post_791',
    title: 'Промпт картинки по всему посту (Функция 791 — Про-модель до 5000 симв.)',
    description: 'Подробный сценарий изображения для про-модели 791 (поддерживает комиксы, схемы и чистую кириллицу).',
    system_prompt:
      'Ты — арт-директор живых комиксов, визуальных историй и понятной инфографики. Для модели 791 пиши точные, атмосферные брифы без казённого пафоса.',
    user_prompt_template: `Составь подробный визуальный бриф (до {{max_prompt_chars}} символов) для про-модели генерации изображений 791 (формат: {{aspect_ratio}}).
Тема поста: {{source_title}}
Полный текст поста: {{source_text}}
Желаемый стиль: {{visual_style}}
{{#if negative_hint}}Исключить на изображении: {{negative_hint}}.{{/if}}
{{#if custom_instruction}}Пожелание автора: {{custom_instruction}}{{/if}}

Опиши:
1. Живой сюжет кадра, эмоции или метафору.
2. Свет, фактуры, передний и задний планы без пластиковой искусственности.
3. При необходимости — короткие чёткие подписи на русском языке (в нормальном регистре без капслока).
Выведи только готовый промпт без вступлений и кавычек.`,
    variables_hint: '{{source_title}}, {{source_text}}, {{visual_style}}, {{negative_hint}}, {{custom_instruction}}, {{aspect_ratio}}, {{max_prompt_chars}}',
    output_contract: 'Развернутый визуальный промпт до 5000 символов',
    is_active: 1
  },
  {
    id: 'sbp_img_prompt_part_621',
    node_type: 'ai_generate_image_prompt',
    prompt_type: 'per_part_621',
    title: 'Промпт для части Rich (Функция 621 — Фотореализм)',
    description: 'Промпт для конкретной главы Rich-статьи под функцию 621.',
    system_prompt:
      'Ты — арт-директор авторских журналов. Создавай живой кадр по смыслу конкретной главы без текста на изображении.',
    user_prompt_template: `Составь визуальный промпт (до {{max_prompt_chars}} символов) для иллюстрации к главе #{{part_index}} статьи (режим 621, формат {{aspect_ratio}}).
Тема всей статьи: {{source_title}}
Заголовок части: {{part_heading}}
Текст части: {{part_text}}
Стиль: {{visual_style}}
Исключить: текст, буквы, надписи, инфографику, водяные знаки{{#if negative_hint}}, {{negative_hint}}{{/if}}.
{{#if custom_instruction}}Пожелание автора: {{custom_instruction}}{{/if}}

Выведи только чистый промпт на русском языке (2–3 предложения до {{max_prompt_chars}} символов) без кавычек.`,
    variables_hint: '{{part_index}}, {{part_heading}}, {{part_text}}, {{source_title}}, {{visual_style}}, {{negative_hint}}, {{custom_instruction}}, {{aspect_ratio}}, {{max_prompt_chars}}',
    output_contract: 'Чистый текст визуального промпта для части Rich',
    is_active: 1
  },
  {
    id: 'sbp_img_prompt_part_784',
    node_type: 'ai_generate_image_prompt',
    prompt_type: 'per_part_784',
    title: 'Промпт для части Rich (Функция 784 — С текстом)',
    description: 'Промпт для конкретной главы Rich-статьи под функцию 784.',
    system_prompt:
      'Ты — арт-директор карточек и глав. Составляй выразительный промпт с аккуратным русским акцентом по смыслу главы.',
    user_prompt_template: `Составь визуальный промпт (до {{max_prompt_chars}} символов) для иллюстрации с коротким акцентом к главе #{{part_index}} (режим 784, формат {{aspect_ratio}}).
Тема статьи: {{source_title}}
Заголовок части: {{part_heading}}
Текст части: {{part_text}}
Стиль: {{visual_style}}
{{#if negative_hint}}Исключить: {{negative_hint}}.{{/if}}
{{#if custom_instruction}}Пожелание автора: {{custom_instruction}}{{/if}}

Выведи только готовый промпт на русском языке до {{max_prompt_chars}} символов без кавычек.`,
    variables_hint: '{{part_index}}, {{part_heading}}, {{part_text}}, {{source_title}}, {{visual_style}}, {{negative_hint}}, {{custom_instruction}}, {{aspect_ratio}}, {{max_prompt_chars}}',
    output_contract: 'Чистый текст визуального промпта для части Rich',
    is_active: 1
  },
  {
    id: 'sbp_img_prompt_part_787',
    node_type: 'ai_generate_image_prompt',
    prompt_type: 'per_part_787',
    title: 'Промпт для части Rich (Функция 787 — Бесплатная Flux)',
    description: 'Промпт для конкретной части Rich-статьи под модель 787.',
    system_prompt:
      'Ты — визуальный дизайнер. Описывай конкретную живую сцену для главы статьи без надписей на кадре.',
    user_prompt_template: `Составь лаконичный визуальный промпт (до {{max_prompt_chars}} символов) к главе #{{part_index}} (Flux 787, формат {{aspect_ratio}}).
Тема статьи: {{source_title}}
Заголовок части: {{part_heading}}
Текст части: {{part_text}}
Стиль: {{visual_style}}
Исключить: любые буквы, текст, водяные знаки{{#if negative_hint}}, {{negative_hint}}{{/if}}.
{{#if custom_instruction}}Пожелание: {{custom_instruction}}{{/if}}

Верни только готовый промпт в 2 предложениях до {{max_prompt_chars}} символов.`,
    variables_hint: '{{part_index}}, {{part_heading}}, {{part_text}}, {{source_title}}, {{visual_style}}, {{negative_hint}}, {{custom_instruction}}, {{aspect_ratio}}, {{max_prompt_chars}}',
    output_contract: 'Чистый текст визуального промпта для части Rich',
    is_active: 1
  },
  {
    id: 'sbp_img_prompt_part_791',
    node_type: 'ai_generate_image_prompt',
    prompt_type: 'per_part_791',
    title: 'Промпт для части Rich (Функция 791 — Про-модель до 5000 симв.)',
    description: 'Развернутый промпт для конкретной части Rich-статьи под про-модель 791.',
    system_prompt:
      'Ты — арт-директор длинных визуальных историй и комиксов. Создавай живые, детальные кадры к главам статьи.',
    user_prompt_template: `Составь детальный визуальный промпт (до {{max_prompt_chars}} символов) для главы #{{part_index}} статьи в про-модели 791 (формат {{aspect_ratio}}).
Тема статьи: {{source_title}}
Заголовок части: {{part_heading}}
Содержание части: {{part_text}}
Стиль: {{visual_style}}
{{#if negative_hint}}Исключить: {{negative_hint}}.{{/if}}
{{#if custom_instruction}}Пожелание: {{custom_instruction}}{{/if}}

Выведи только готовый промпт до {{max_prompt_chars}} символов без кавычек.`,
    variables_hint: '{{part_index}}, {{part_heading}}, {{part_text}}, {{source_title}}, {{visual_style}}, {{negative_hint}}, {{custom_instruction}}, {{aspect_ratio}}, {{max_prompt_chars}}',
    output_contract: 'Развернутый промпт для части Rich до 5000 символов',
    is_active: 1
  },

  // 5. ai_generate_image
  {
    id: 'sbp_ai_gen_image_621',
    node_type: 'ai_generate_image',
    prompt_type: 'func_621',
    title: 'Генерация картинки (Функция 621 — Автоконтекст)',
    description: 'Автосборка промпта для функции 621 при отсутствии ручного промпта.',
    system_prompt: '',
    user_prompt_template: `Живая выразительная фотография или атмосферная сцена по теме «{{topic}}»{{#if text_snippet}}. Смысл истории: {{text_snippet}}{{/if}}. {{#if style_hint}}Визуальный стиль: {{style_hint}}{{else}}Естественный тёплый свет, живые детали жизни, без пластикового глянца{{/if}}. Формат кадра: {{aspect_ratio}}. Обязательно: без текста, букв и инфографики на изображении.`,
    variables_hint: '{{topic}}, {{text_snippet}}, {{style_hint}}, {{aspect_ratio}}, {{media_type}}',
    output_contract: 'Финальный промпт для отправки в функцию 621',
    is_active: 1
  },
  {
    id: 'sbp_ai_gen_image_784',
    node_type: 'ai_generate_image',
    prompt_type: 'func_784',
    title: 'Генерация картинки (Функция 784 — Обложка с текстом)',
    description: 'Автосборка промпта для обложки 784.',
    system_prompt: '',
    user_prompt_template: `Выразительная обложка к посту по теме «{{topic}}»{{#if text_snippet}}. Суть: {{text_snippet}}{{/if}}. {{#if style_hint}}Стиль: {{style_hint}}{{else}}Чистая журнальная подача, читаемый короткий русский акцент без капслока, мягкий свет{{/if}}. Соотношение сторон: {{aspect_ratio}}.`,
    variables_hint: '{{topic}}, {{text_snippet}}, {{style_hint}}, {{aspect_ratio}}, {{media_type}}',
    output_contract: 'Финальный промпт для функции 784',
    is_active: 1
  },
  {
    id: 'sbp_ai_gen_image_787',
    node_type: 'ai_generate_image',
    prompt_type: 'func_787',
    title: 'Генерация картинки (Функция 787 — Flux бесплатно)',
    description: 'Автосборка промпта для модели Flux 787.',
    system_prompt: '',
    user_prompt_template: `Живая иллюстрация к публикации по теме «{{topic}}»{{#if text_snippet}}. Контекст: {{text_snippet}}{{/if}}. {{#if style_hint}}Стиль: {{style_hint}}{{else}}Чёткий главный образ, естественное освещение, чистый фон{{/if}}. Без букв, надписей и водяных знаков.`,
    variables_hint: '{{topic}}, {{text_snippet}}, {{style_hint}}, {{aspect_ratio}}, {{media_type}}',
    output_contract: 'Финальный промпт для функции 787',
    is_active: 1
  },
  {
    id: 'sbp_ai_gen_image_791',
    node_type: 'ai_generate_image',
    prompt_type: 'func_791',
    title: 'Генерация картинки (Функция 791 — Про-модель)',
    description: 'Автосборка промпта для про-модели 791.',
    system_prompt: '',
    user_prompt_template: `Высококачественный живой визуал к посту на тему «{{topic}}»{{#if text_snippet}}. Контекст истории: {{text_snippet}}{{/if}}. {{#if style_hint}}Визуальный стиль: {{style_hint}}{{else}}Современная атмосферная подача, живые фактуры и естественный свет{{/if}}. Соотношение сторон: {{aspect_ratio}}.{{#if has_references}} Опирайся на загруженные референс-изображения.{{/if}}`,
    variables_hint: '{{topic}}, {{text_snippet}}, {{style_hint}}, {{aspect_ratio}}, {{media_type}}, {{has_references}}',
    output_contract: 'Финальный промпт для функции 791',
    is_active: 1
  },
  {
    id: 'sbp_ai_gen_image_batch_series',
    node_type: 'ai_generate_image',
    prompt_type: 'batch_series',
    title: 'Генерация серии изображений (кадр альбома/сета)',
    description: 'Шаблон оформления каждого кадра, если imageCount > 1.',
    system_prompt: '',
    user_prompt_template: `{{base_prompt}} (кадр {{frame_index}} из {{frames_total}}, единый живой стиль и новый ракурс для {{media_type}})`,
    variables_hint: '{{base_prompt}}, {{frame_index}}, {{frames_total}}, {{media_type}}, {{aspect_ratio}}',
    output_contract: 'Промпт для отдельного кадра серии',
    is_active: 1
  }
];
