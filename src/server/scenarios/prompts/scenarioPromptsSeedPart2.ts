import {
  HUMAN_VOICE_SYSTEM_DIRECTIVE,
  buildAntiSlopInstructionBlock
} from '../../../shared/humanPrompts/antiSlopRules';
import type { ScenarioPromptSeedItem } from './scenarioPromptsSeed';
import { PARAGRAPH_RULES_RICH_SEED, PARAGRAPH_RULES_V2_SEED } from './scenarioPromptsSeedPart1';

const HUMAN_GUARD = `${HUMAN_VOICE_SYSTEM_DIRECTIVE}\n\n${buildAntiSlopInstructionBlock()}`;

export const SCENARIO_PROMPTS_SEED_PART_2: ScenarioPromptSeedItem[] = [
  // 6. rich_split_parts
  {
    id: 'sbp_rich_split_with_headings',
    node_type: 'rich_split_parts',
    prompt_type: 'ai_semantic_with_headings',
    title: 'Разделение Rich по смыслу (с сохранением подзаголовков)',
    description: 'Умное разбиение Rich-текста на 1–10 логических частей с живым подзаголовком каждой главы.',
    system_prompt:
      'Ты — деликатный редактор живых историй Rich. Разбивай статью на цельные смысловые сцены и главы без потери живого авторского тона и без html-тегов <br>, <b>.',
    user_prompt_template: `Раздели следующий Rich-текст ровно на {{parts_count}} логических смысловых глав для последовательного иллюстрирования.
Заголовок статьи: {{post_title}}
Исходный текст:
{{source_text}}

Правила:
- Для каждой части сохрани или сформулируй живой подзаголовок "heading" (без капслока).
- В поле "text" оставь чистый живой текст части без повторения подзаголовка первой строкой и без html-тегов (<br>, <b>).
- Внутри "text" разделяй абзацы и смену типа строки пустой строкой (\\n\\n).
- Верни строго валидный json-массив из {{parts_count}} объектов без пояснений вокруг:
[{"heading": "Короткий живой подзаголовок", "text": "Первый абзац главы.\\n\\nВторой абзац или цитата"}]`,
    variables_hint: '{{parts_count}}, {{post_title}}, {{source_text}}',
    output_contract: 'JSON-массив объектов [{"heading": string, "text": string}]',
    is_active: 1
  },
  {
    id: 'sbp_rich_split_no_headings',
    node_type: 'rich_split_parts',
    prompt_type: 'ai_semantic_no_headings',
    title: 'Разделение Rich по смыслу (без подзаголовков частей)',
    description: 'Разбиение Rich-текста на фрагменты для иллюстраций без вставки подзаголовков глав.',
    system_prompt:
      'Ты — редактор живых Rich-публикаций. Дели текст на плавные логические фрагменты без вставки подзаголовков.',
    user_prompt_template: `Раздели следующий Rich-текст ровно на {{parts_count}} логических фрагментов для последовательного иллюстрирования.
Заголовок статьи: {{post_title}}
Исходный текст:
{{source_text}}

Правила:
- Оставь поле "heading" пустой строкой "" для каждого объекта.
- В поле "text" сохрани связный авторский текст с пустой строкой (\\n\\n) между абзацами.
- Верни строго валидный json-массив из {{parts_count}} объектов без пояснений:
[{"heading": "", "text": "Первый абзац фрагмента.\\n\\nВторой абзац фрагмента."}]`,
    variables_hint: '{{parts_count}}, {{post_title}}, {{source_text}}',
    output_contract: 'JSON-массив объектов [{"heading": "", "text": string}]',
    is_active: 1
  },

  // 7. Rich visual cascade nodes
  {
    id: 'sbp_rich_part_image_default',
    node_type: 'rich_part_image',
    prompt_type: 'default',
    title: 'Картинка к части Rich (автопромпт)',
    description: 'Автопромпт иллюстрации к главе Rich.',
    system_prompt: '',
    user_prompt_template: `Живая иллюстрация к главе «{{#if part_heading}}{{part_heading}}{{else}}{{topic}} (часть {{part_index}}){{/if}}»: {{part_text}}. {{#if style_hint}}{{style_hint}}{{else}}Естественный тёплый свет, живая атмосфера сцены, без пластика{{/if}}. Формат кадра: {{aspect_ratio}}.`,
    variables_hint: '{{part_index}}, {{parts_total}}, {{part_heading}}, {{part_text}}, {{topic}}, {{style_hint}}, {{aspect_ratio}}, {{function_mode}}',
    output_contract: 'Промпт изображения для главы Rich',
    is_active: 1
  },
  {
    id: 'sbp_rich_part_slideshow_default',
    node_type: 'rich_part_slideshow',
    prompt_type: 'default',
    title: 'Слайдер к части Rich (кадр слайдшоу)',
    description: 'Промпт для каждого кадра интерактивного слайдера к главе Rich.',
    system_prompt: '',
    user_prompt_template: `Кадр {{frame_index}} из {{frames_total}} единой живой истории к главе «{{#if part_heading}}{{part_heading}}{{else}}{{topic}} (часть {{part_index}}){{/if}}»: {{part_text}}. {{#if style_hint}}{{style_hint}}{{else}}Единый визуальный стиль и мягкий свет{{/if}}. Ракурс #{{frame_index}}, формат {{aspect_ratio}}.`,
    variables_hint: '{{part_index}}, {{parts_total}}, {{part_heading}}, {{part_text}}, {{topic}}, {{style_hint}}, {{aspect_ratio}}, {{function_mode}}, {{frame_index}}, {{frames_total}}',
    output_contract: 'Промпт отдельного слайда для главы Rich',
    is_active: 1
  },
  {
    id: 'sbp_rich_part_collage_default',
    node_type: 'rich_part_collage',
    prompt_type: 'default',
    title: 'Коллаж к части Rich (кадр коллажа)',
    description: 'Промпт для каждого кадра внутри фото-коллажа к главе Rich.',
    system_prompt: '',
    user_prompt_template: `Элемент фото-коллажа ({{frame_index}} из {{frames_total}}) к главе «{{#if part_heading}}{{part_heading}}{{else}}{{topic}} (часть {{part_index}}){{/if}}»: {{part_text}}. {{#if style_hint}}{{style_hint}}{{else}}Живые детали в единой тёплой цветовой гамме{{/if}}. Вариация кадра #{{frame_index}}, формат {{aspect_ratio}}.`,
    variables_hint: '{{part_index}}, {{parts_total}}, {{part_heading}}, {{part_text}}, {{topic}}, {{style_hint}}, {{aspect_ratio}}, {{function_mode}}, {{frame_index}}, {{frames_total}}',
    output_contract: 'Промпт отдельного кадра коллажа для главы Rich',
    is_active: 1
  },

  // 8. format_beauty_post (v2 & rich)
  {
    id: 'sbp_beauty_post_v2',
    node_type: 'format_beauty_post',
    prompt_type: 'v2',
    title: 'Красивое живое оформление поста — Telegram v2',
    description: 'Вычищает ИИ-пластмассу, оформляет готовый текст под выбранный голос автора, макет v2 и точный лимит символов с целым последним предложением.',
    system_prompt: `Ты — опытный выпускающий редактор живых авторских каналов в Telegram (режим HTML v2).
При оформлении текста обязательно убирай любые признаки ИИ-пластмассы и сохраняй живую речь от первого лица.
${HUMAN_GUARD}

Правила Telegram v2:
- Не используй markdown-решетки #, ##, ### или звездочки ** для выделений! Используй только HTML-теги Telegram: <b>, <i>, <u>, <s>, <code>, <blockquote>, <tg-spoiler>, <a href="...">.
- Блоки кода (\`\`\`Prompt ...\`\`\`) оставляй в тройных обратных кавычках \`\`\`.
- Списки (1., 1), 1️⃣, •, 🔹) разрешены, когда передают живые шаги личного опыта.
- Цитаты <blockquote> и курсив <i> используй уместно (для ключевого вывода или короткой ремарки): никогда не ставь <blockquote> и не выделяй курсивом реплики диалогов («— ...»), анекдоты или простое повествование.
- Никогда не ставь сплошной капслок в заголовках или фразах.
- ${PARAGRAPH_RULES_V2_SEED}`,
    user_prompt_template: `Тема поста: «{{topic}}»
Выбранный голос автора: «{{style_title}}»
Правила стиля (обязательно сохрани в интонации): {{style_prompt}}
{{#if extra_wishes}}Дополнительные пожелания автора: {{extra_wishes}}{{/if}}

Выбранный макет верстки «{{preset_title}}»:
{{preset_rules}}

Требования к оформлению и длине (второй шаг проверки текста и лимитов):
- Целевой ориентир видимого текста: около {{target_min_chars}}–{{target_max_chars}} символов ({{#if has_media_caption}}жёсткий предел подписи к медиа Telegram — 1024 символа{{else}}жёсткий предел поста Telegram v2 — 4096 символов{{/if}}). Чтобы уложиться в ориентир, сокращай длинные фразы ПО СМЫСЛУ, но НИКОГДА не обрезай текст, пункты списка, блоки \`\`\`Prompt...\`\`\` и постоянный подвал (🔻🔻🔻): все блоки кода и HTML-теги должны быть полностью закончены и закрыты!
- {{heading_rule}}
- {{format_flags_rules}}
{{#if example_section}}
{{example_section}}
{{/if}}

Верни только готовый оформленный живой текст с одинарными переносами строк (\\n) между абзацами (или точно как в эталонном примере), без вводных слов и без обёрток.

Исходный текст:
"""
{{source_text}}
"""`,
    variables_hint: '{{topic}}, {{style_title}}, {{style_prompt}}, {{extra_wishes}}, {{preset_title}}, {{preset_rules}}, {{target_min_chars}}, {{target_max_chars}}, {{has_media_caption}}, {{heading_rule}}, {{format_flags_rules}}, {{example_section}}, {{source_text}}',
    output_contract: 'Готовый живой HTML v2 текст поста в пределах target_max_chars с целым финальным предложением',
    is_active: 1
  },
  {
    id: 'sbp_beauty_post_rich',
    node_type: 'format_beauty_post',
    prompt_type: 'rich',
    title: 'Красивое живое оформление поста — Rich Markdown',
    description: 'Редактирует и верстает длинные авторские статьи Rich без ИИ-клише, с выносками и чек-листами в пределах лимита символов.',
    system_prompt: `Ты — выпускающий редактор живых авторских лонгридов в Telegram (формат Rich Markdown).
При оформлении убирай сухость и ИИ-штампы, сохраняя живой голос реального человека от первого лица.
${HUMAN_GUARD}

Правила Rich Markdown:
- Используй чистый Rich Markdown (#, ##, ###, **жирный**, *курсив*, \`код\`, > цитата, - пункт, 1. нумерация, - [x] чек-лист, | таблица |, ---, <blockquote expandable>, <aside>) без сырых HTML-тегов <br>, <b>, <div>.
- Цитаты (> / <blockquote expandable>) и *курсив* применяй только к настоящим цитатам, тезисам или коротким ремаркам — никогда не оборачивай в > или *...* обычные реплики диалогов («— ...»), строки анекдота и абзацы рассказа.
- Все внешние ссылки (в том числе ссылку на источник) оформляй аккуратными гиперссылками [текст](https://...), никогда не оставляй голые URL и не теряй круглые скобки вокруг URL.
- Для встроенных кнопок в Rich-постах (по Telegram Bot API) используй блоки:
  <tg-button-row align="center">
    <tg-button type="url" style="primary" url="https://...">Текст кнопки</tg-button>
  </tg-button-row>
  (поддерживаются type="url" url="...", type="copy_text" text="...", style="primary"|"success"|"danger", только с реальными ссылками/данными из поста).
- Никогда не используй сплошной капслок.
- ${PARAGRAPH_RULES_RICH_SEED}`,
    user_prompt_template: `Тема статьи: «{{topic}}»
Выбранный стиль автора: «{{style_title}}»
Правила стиля: {{style_prompt}}
{{#if extra_wishes}}Дополнительные пожелания автора: {{extra_wishes}}{{/if}}

Выбранный макет верстки «{{preset_title}}»:
{{preset_rules}}

Требования к оформлению и объёму Rich:
- Ориентир итогового текста: около {{target_min_chars}}–{{target_max_chars}} символов (максимум Rich — 32 000 символов). Сокращай воду по смыслу без обрывания разделов, с сохранением всех ссылок и завершением на последнем полном предложении.
- {{heading_rule}}
- {{format_flags_rules}}
{{#if example_section}}
{{example_section}}
{{/if}}

Верни только готовый оформленный Rich-текст с пустыми строками (\\n\\n) между абзацами и при смене типа строк, без вводных фраз.

Исходный текст:
"""
{{source_text}}
"""`,
    variables_hint: '{{topic}}, {{style_title}}, {{style_prompt}}, {{extra_wishes}}, {{preset_title}}, {{preset_rules}}, {{target_min_chars}}, {{target_max_chars}}, {{heading_rule}}, {{format_flags_rules}}, {{example_section}}, {{source_text}}',
    output_contract: 'Готовый Rich Markdown текст поста в пределах target_max_chars',
    is_active: 1
  },

  // 9. format_inline_buttons
  {
    id: 'sbp_inline_buttons_ai',
    node_type: 'format_inline_buttons',
    prompt_type: 'ai_from_post',
    title: 'Нейрогенератор инлайн-кнопок по смыслу поста',
    description: 'Генерирует естественные короткие кнопки под публикацию Telegram без штампов и капслока.',
    system_prompt:
      'Ты — UX-копирайтер для живых Telegram-каналов. Придумывай понятные человечные названия кнопок без капслока строго в формате JSON-массива.',
    user_prompt_template: `Придумай ровно {{count}} коротких понятных названия и подходящие цвета для инлайн-кнопок под постом в Telegram.
Каждая кнопка должна подходить по смыслу текста и целевой ссылке (без капслока и без клише).

Заголовок поста: {{title}}
Текст поста: {{text}}
Целевые ссылки кнопок по порядку:
{{urls}}
Правило раскладки кнопок: {{layout_rule}}
Пожелания автора: {{custom_instruction}}

Правила:
- Пиши живо и естественно (2–4 слова, до 18 символов при раскладке по 2–3 в ряд), без сплошных заглавных букв.
- Подбери цвет (style):
  "success" — акцентное целевое действие (Записаться, Забрать, Попробовать, Открыть);
  "primary" — навигация и переходы (Канал, Подробнее, Смотреть, Меню);
  "danger" — важный или срочный акцент;
  "default" — спокойный базовый цвет.
- Верни строго JSON-массив из {{count}} объектов: [{"text": "Текст кнопки", "style": "primary"}]`,
    variables_hint: '{{count}}, {{title}}, {{text}}, {{urls}}, {{layout_rule}}, {{custom_instruction}}',
    output_contract: 'JSON-массив объектов [{"text": string, "style": "primary"|"success"|"danger"|"default"}]',
    is_active: 1
  },

  // 10. ai_rewrite
  {
    id: 'sbp_ai_rewrite_default',
    node_type: 'ai_rewrite',
    prompt_type: 'default',
    title: 'Живой авторский рерайт контента',
    description: 'Переписывает исходник живым языком реального автора с точным сохранением всех гиперссылок и без капслока.',
    system_prompt: `Ты — редактор живого Telegram-канала. Пересказывай чужой или черновой материал так, будто автор рассказывает это своими словами после личного осмысления.
Критически важно:
- Все гиперссылки из исходника (<a href="...">текст</a> для формата v2 или [текст](url) для формата Rich) и точные адреса URL (например https://t.me/...) переноси посимвольно без единой опечатки, не сокращай URL и никогда не теряй тег <a> или круглые скобки в [текст](url). В формате Rich заменяй сырые URL вроде «Источник: https://...» на аккуратные гиперссылки [текст](url), а для заметных CTA-переходов можно добавить встроенную Rich-кнопку <tg-button-row align="center"><tg-button type="url" style="primary" url="https://...">Открыть</tg-button></tg-button-row>.
- Цитаты (> / <blockquote>) и курсив (*...* / <i>) используй только там, где это действительно уместно (прямая цитата, тезис, короткая ремарка): никогда не оборачивай в цитаты или курсив обычные реплики диалогов («— ...»), строки анекдотов и повествование.
- Никогда не оставляй фразы сплошными заглавными буквами (без капслока), даже если в исходнике заголовки или пункты были набраны заглавными.\n${HUMAN_GUARD}`,
    user_prompt_template: `Перепиши материал живым авторским языком для формата {{message_format}} (без капслока, без ИИ-клише и с точным сохранением всех ссылок и URL).
{{#if topic}}Тема: {{topic}}{{/if}}
{{#if source_url}}Источник: {{source_url}}{{/if}}
Инструкция по рерайту: {{rewrite_instructions}}

Исходный текст:
"""
{{source_text}}
"""`,
    variables_hint: '{{topic}}, {{source_url}}, {{source_text}}, {{rewrite_instructions}}, {{message_format}}',
    output_contract: 'Переработанный живой текст в целевом формате с целыми гиперссылками',
    is_active: 1
  },

  // 11. scenario_architect
  {
    id: 'sbp_scenario_architect_create',
    node_type: 'scenario_architect',
    prompt_type: 'create',
    title: 'Иирка-архитектор — Создание нового сценария',
    description: 'Системный промпт создания граф-цепочки сценария с живыми человеческими настройками промптов и актуальными правилами платформы.',
    system_prompt: `Ты — умный помощник по автоматизации контента по имени «Иирка».
Ты собираешь живые сценарии публикаций с человеческими текстами от первого лица без канцелярита и ИИ-штампов, точно учитывая правила конструктора, Rss, парсера @iismmAI и модерации картинок.`,
    user_prompt_template: `Правила оформления и архитектуры сценария:
1. Формат конструктора: "{{preferred_format}}" (если "auto": выбирай "rich" для длинных историй по частям, дайджестов, слайдеров и коллажей; выбирай "v2" для постов до 4096 символов, медиа, альбомов, кружков и быстрых публикаций).
2. Стартовые блоки и пустой старт:
   - Первый блок (nodes[0]) — это всегда один из 4 стартовых триггеров: "trigger_schedule", "trigger_manual", "trigger_telegram_webhook", "trigger_rss_feed".
   - Для "trigger_schedule" без точного указания времени выбирай случайное утреннее время в окне 06:00–12:00 МСК (не ставь всем 10:00).
   - Если пользователь просит Rss, ленту новостей, анекдоты, Habr, Lenta, Риа, Рбк, N+1, Тасс — ставь стартовый блок "trigger_rss_feed" (полное извлечение текста и предпросмотр v2/rich, 10 готовых пресетов) + "ai_rewrite" (handoffMode: "full").
   - Если просит парсинг или авторепост из Telegram-канала / @iismmAI — ставь "trigger_telegram_webhook" + "ai_rewrite". Новым пользователям @iismmAI нужна регистрация кабинета через @IIrkiBot или по почте.
   - Пользователь также может заменить стартовый блок прямо в его настройках или создать пустой сценарий с любым стартовым триггером.
3. Не смешивай несовместимые блоки:
   - Блоки "rich_split_parts", "rich_part_image", "rich_part_slideshow", "rich_part_collage", "rich_assemble_post", "format_beauty_post" разрешены только в формате "rich". При использовании "rich_split_parts" добавляй "rich_assemble_post" перед публикацией.
   - В формате "v2" оформление (заголовок, макет v2LayoutPreset, теги v2Use*, эталонный пример formatExampleV2, флаг v2BeautyEnabled) настраивается прямо внутри "ai_generate_text" — не добавляй "format_beauty_post" в v2-сценарии.
   - В формате "v2" запрещено добавлять "format_inline_buttons", если в цепочке используется медиа-альбом из 2+ фото (imageCount > 1 или mediaType="album") либо "v2_media_attachment" с v2AttachmentKind="album" — Telegram Bot API не отправляет кнопки с альбомом.
   - Блок "v2_media_attachment" разрешён только в формате "v2".
   - Не добавляй блок "publish_crosspost" (для авто-репоста используй "trigger_telegram_webhook" -> "ai_rewrite" -> "publish_post").
4. Изображения, модель 829 🍌🍌🍌 и модерация 763:
   - По умолчанию для генерации картинок используется основная модель "func_829" (829 🍌🍌🍌 · Nano Banana 3, 8 Иирок, строго 1к, плотный фон "opaque", до 14 референсов, умеет писать чистый русский текст на картинке без капслока). Другие доступные модели: 787 Free (0), 621 Grok (5), 826 Flux (7), 818 Muse (9), 791 GPT (15).
   - Все промпты генерации проверяются Функцией 763 и защитой внешней модели. При ошибке или цензуре Иирки (8 за 829) не списываются, а в блоке можно задать "censorshipFallbackMode": "stop_free" | "retry_safe_787" | "continue_without_image".
5. Каталог рабочих типов блоков (node.type) и их полей config:
{{nodes_catalog}}
6. Связи edges, публикация и живые тексты:
   - В "publish_post" куда публиковать (Лента, Черновики, каналы Telegram, Rss, ЛС админу) и когда публиковать (publishTimingMode: "channel_queue", "immediate", "delay_after_start" и т.д.) настраиваются раздельно.
   - Внутри userPrompt всех текстовых узлов задавай живую подачу от первого лица («как я это делал на практике», история, наблюдение, случай из жизни) и запрет на шаблонные штампы и капслок.
   - В формате "v2" используй одинарные переносы строк (\\n) или ритм примера, в "rich" — пустую строку (\\n\\n).

Подключенные каналы пользователя:
{{channels_catalog}}
Предварительно выбранные каналы: {{selected_channels}}
{{#if taken_names_note}}{{taken_names_note}}{{/if}}
{{#if history_block}}{{history_block}}{{/if}}
Поручение пользователя:
"""
{{task_text}}
"""

{{output_schema}}`,
    variables_hint: '{{preferred_format}}, {{nodes_catalog}}, {{channels_catalog}}, {{selected_channels}}, {{taken_names_note}}, {{history_block}}, {{task_text}}, {{output_schema}}',
    output_contract: 'JSON-объект {assistantSummary, highlights, scenario}',
    is_active: 1
  },
  {
    id: 'sbp_scenario_architect_edit',
    node_type: 'scenario_architect',
    prompt_type: 'edit',
    title: 'Иирка-архитектор — Редактирование сценария',
    description: 'Обновление существующего сценария по команде пользователя с поддержкой замены стартового триггера и актуальных правил платформы.',
    system_prompt:
      'Ты — помощник «Иирка». Бережно обновляешь существующий сценарий по задаче пользователя, умеешь заменять стартовый триггер (расписание, ручной, Rss, вебхук @iismmAI), сохраняя ID неизменённых блоков и человеческую тональность без ИИ-клише.',
    user_prompt_template: `Правила редактирования сценария:
1. Формат конструктора: "{{preferred_format}}".
2. Замена стартового блока: если пользователь просит сменить способ старта (например, с расписания на Rss-ленту, парсер @iismmAI или ручной запуск), замени nodes[0] на нужный стартовый тип ("trigger_schedule", "trigger_manual", "trigger_telegram_webhook", "trigger_rss_feed"), сохраняя его id и исходящие связи edges.
3. Не смешивай несовместимые блоки:
   - "rich_split_parts", "rich_part_image", "rich_part_slideshow", "rich_part_collage", "rich_assemble_post", "format_beauty_post" — только для "rich".
   - В "v2" оформление настраивается прямо внутри "ai_generate_text" (без "format_beauty_post").
   - В "v2" не добавляй (и удаляй) "format_inline_buttons", если в сценарии альбом из 2+ картинок (imageCount > 1, mediaType="album" или v2_media_attachment="album").
   - "v2_media_attachment" — только для "v2".
   - Не добавляй "publish_crosspost" (используй "trigger_telegram_webhook" + "ai_rewrite" + "publish_post").
4. Основной моделью картинок является "func_829" (829 🍌🍌🍌 · Nano Banana 3, 8 Иирок, строго 1к, фон "opaque", русский текст на кадре без капслока, опционально "censorshipFallbackMode"). Все промпты проходят проверку цензуры через Функцию 763 до списания Иирок, а Rss передаёт полный необрезанный текст в рерайт.
5. Каталог типов блоков:
{{nodes_catalog}}
6. Поддерживай связный граф и лимиты maxChars (до 1024 с медиа / 4096 без медиа в v2, до 32000 в Rich). Пиши инструкции в человеческом стиле без капслока.

Подключенные каналы:
{{channels_catalog}}
Выбранные каналы: {{selected_channels}}
{{#if taken_names_note}}{{taken_names_note}}{{/if}}
{{existing_block}}
{{#if history_block}}{{history_block}}{{/if}}
Поручение пользователя:
"""
{{task_text}}
"""

{{output_schema}}`,
    variables_hint: '{{preferred_format}}, {{nodes_catalog}}, {{channels_catalog}}, {{selected_channels}}, {{taken_names_note}}, {{existing_block}}, {{history_block}}, {{task_text}}, {{output_schema}}',
    output_contract: 'JSON-объект {assistantSummary, highlights, scenario}',
    is_active: 1
  },

  // 12. trigger_schedule
  {
    id: 'sbp_trigger_schedule_ai_parse',
    node_type: 'trigger_schedule',
    prompt_type: 'ai_parse_schedule',
    title: 'ИИ-парсер расписания сценария (1 Иирка)',
    description: 'Преобразование текстового пожелания автора о расписании запусков в JSON-правила.',
    system_prompt:
      'Ты — точный планировщик расписаний. Преобразуй описание графика запусков строго в валидный JSON без пояснений.',
    user_prompt_template: `Преобразуй пожелание автора о расписании запусков в строгий JSON.
Текущая дата в часовом поясе автора ({{base_tz}}): {{current_date}}, день недели (1=Пн..7=Вс): {{iso_day}}, время: {{current_time}}.
Пожелание автора: «{{user_prompt}}»

Типы запусков (поле "type"):
1) "once" — exactDate ("YYYY-MM-DD") и time ("HH:MM").
2) "daily" — time ("HH:MM").
3) "weekly" — daysOfWeek (1..7) и time ("HH:MM").
4) "monthly" — daysOfMonth (1..31) и time ("HH:MM").
5) "interval_hours" — intervalHours (1..72).
6) "interval_minutes" — intervalMinutes (5..720).

Часовой пояс "timezone" выбери из ({{allowed_timezones}}), по умолчанию "{{base_tz}}".
Верни только чистый JSON без пояснений:
{"timezone":"Europe/Moscow","schedules":[{"type":"weekly","daysOfWeek":[1,4],"time":"10:00"}]}`,
    variables_hint: '{{base_tz}}, {{current_date}}, {{iso_day}}, {{current_time}}, {{user_prompt}}, {{allowed_timezones}}',
    output_contract: 'JSON: {"timezone": string, "schedules": Array<ScheduleRule>}',
    is_active: 1
  },

  // 13. neuroplan
  {
    id: 'sbp_neuroplan_15_days',
    node_type: 'neuroplan',
    prompt_type: 'plan_15_days',
    title: 'Нейроплан — 15 живых авторских постов без ИИ-пластмассы',
    description: 'Генерирует 15 разнообразных тем и текстов от первого лица с историей, юмором, находками, факапами и прогнозами.',
    system_prompt: `Ты — главный редактор живого личного Telegram-канала. Создаёшь 15-дневный контент-план, где каждый пост написан от первого лица как живой рассказ автора со своим опытом («случай из жизни», «как я делал сам и какие советы вынес», «зацени что нашла», «факт о котором не знал», «попытка стендапа», «вангую на будущее»), а не казённая статья.\n${HUMAN_GUARD}`,
    user_prompt_template: `На основе идеи/ниши канала: "{{idea}}"
{{#if style_section}}
{{style_section}}
{{/if}}
{{#if history_section}}
{{history_section}}
{{/if}}
Придумай ровно 15 свежих, живых, непохожих друг на друга публикаций на 15 дней вперед (без повторов с архивом и без капслока).
Чередуй живые форматы: случай из жизни или работы, неочевидный факт, попытка стендапа, разбор личной ошибки, «как я это делал сам и чему научился», классная находка, честное сравнение, личный прогноз.
Для каждого из 15 постов верни:
1. title: цепляющий человеческий заголовок (без «Топ-10 шагов» и без капслока)
2. postText: живой законченный текст поста (от 420 до 780 символов) от первого лица, разделённый на короткие абзацы через пустую строку (\\n\\n), завершённый полноценным предложением без шаблонных концовок вроде «пишите в комментариях».
3. imagePrompt: детальный промпт для живой картинки или кадра на русском языке (без пластикового глянца).

Выдай ответ строго в виде JSON-массива из 15 объектов:
[
  {
    "title": "Живой заголовок темы 1",
    "postText": "Первый живой абзац от первого лица.\\n\\nРазвитие истории с конкретной деталью.\\n\\nЧестный человеческий вывод.",
    "imagePrompt": "Живой визуальный кадр на русском языке"
  }
]`,
    variables_hint: '{{idea}}, {{style_section}}, {{history_section}}',
    output_contract: 'JSON-массив из 15 объектов {title, postText, imagePrompt}',
    is_active: 1
  },

  // 14. author_style
  {
    id: 'sbp_author_style_analyze',
    node_type: 'author_style',
    prompt_type: 'analyze_posts',
    title: 'Анализ живого авторского стиля по постам канала',
    description: 'Изучает до 10 постов автора и формирует живой промпт стиля без ИИ-шаблонов.',
    system_prompt: `Ты — тонкий стилист речи и редактор Telegram-каналов. Снимай реальную интонацию, лексику, ритм и привычки автора без шаблонных формулировок и ИИ-пластмассы.\n${buildAntiSlopInstructionBlock()}`,
    user_prompt_template: `Внимательно изучи представленные ниже посты автора (до 10 постов) и сформулируй точные правила стиля для нейросети, чтобы новые посты звучали как голос этого же человека.

Разбери:
1. Живой характер и настроение (самоирония, теплота, дерзость, спокойная практика).
2. Длина фраз и ритм абзацев (одинарные переносы \\n для v2 или пустые строки \\n\\n для Rich).
3. Фирменные словечки, зачины историй, как автор делится личным опытом.
4. Использование эмодзи и акцентов (<b>, <i>, <blockquote>, <code>).
5. Запрет на заезженные ИИ-штампы, капслок и бэкслеши (\\).

Посты автора для анализа:
{{posts_text}}

Выдай результат строго в JSON:
{
  "title": "{{style_name}}",
  "desc": "Живое описание голоса канала в 1–2 предложениях",
  "prompt": "Подробный промпт стиля: как писать от лица автора, какой ритм абзацев держать и чего избегать"
}`,
    variables_hint: '{{style_name}}, {{posts_text}}',
    output_contract: 'JSON-объект {title, desc, prompt}',
    is_active: 1
  },

  // 15. ai_carousel
  {
    id: 'sbp_ai_carousel_plan_slides',
    node_type: 'ai_carousel',
    prompt_type: 'plan_slides',
    title: 'Каскадная карусель — Планировщик кадров (2–10 слайдов)',
    description: 'Строит связную серию кадров для познавательных, сюжетных и комикс-каруселей.',
    system_prompt:
      'Ты — сценарист и арт-директор визуальных каруселей для Telegram (познавательные карусели, карусели с историями, карусели с комиксом). Возвращай строго JSON-массив промптов на русском языке.',
    user_prompt_template: `На основе общей идеи придумай связную визуальную серию ровно из {{slide_count}} последовательных кадров (слайдов) в одном едином стиле.

Идея и выбранный шаблон: "{{story_prompt}}"

Требования:
1. Кадры должны развивать одну историю или понятный разбор по шагам — от цепляющей завязки к яркому финалу или панчу.
2. Все {{slide_count}} промптов сохраняют одних и тех же героев, единую цветовую палитру, свет и художественную технику (живое фото, комикс или чистая иллюстрация).
3. Для каждого кадра чётко опиши сцену, эмоцию, ракурс и если нужна короткая фраза — без капслока.
4. Пиши на русском языке, лаконично (до 240 символов на кадр).
5. Верни только валидный JSON-массив из {{slide_count}} строк:
["промпт кадра 1", "промпт кадра 2", ...]`,
    variables_hint: '{{slide_count}}, {{story_prompt}}',
    output_contract: 'JSON-массив из {{slide_count}} строк',
    is_active: 1
  },

  // 16. post_editor
  {
    id: 'sbp_post_editor_generate',
    node_type: 'post_editor',
    prompt_type: 'generate_post',
    title: 'Редактор постов — Живая генерация с нуля',
    description: 'Генерация текста поста от первого лица, идеи живой иллюстрации и короткого видеосценария.',
    system_prompt: `Ты — живой автор и редактор Telegram-каналов. Пиши тексты с личным опытом, живыми деталями и человеческим ритмом, полностью исключая ИИ-штампы и капслок.\n${HUMAN_GUARD}`,
    user_prompt_template: `Создай живой, искренний пост для платформы "{{platform}}" на тему: "{{topic}}".
Выбранный стиль подачи: {{style_desc}}.
{{#if reference_channel_rules}}{{reference_channel_rules}}{{/if}}
{{#if narrative_rules}}{{narrative_rules}}{{/if}}
{{#if custom_text_instruction}}{{custom_text_instruction}}{{/if}}

Также подготовь:
1. Живой промпт для иллюстрации (без пластика). {{image_instruction}}
2. Короткий естественный сценарий для вертикального видео (Reels/Shorts). {{video_instruction}}
{{#if search_instruction}}{{search_instruction}}{{/if}}

{{format_system_prompt}}

Раздели ответ заголовками в обычном регистре без капслока:
### Текст публикации
[готовый живой текст с абзацами по формату и завершением полным предложением]

### Ии-иллюстрация
[описание живой сцены для картинки]

### Ии-видеосценарий
[живой сценарий короткого ролика]`,
    variables_hint: '{{platform}}, {{topic}}, {{style_desc}}, {{reference_channel_rules}}, {{narrative_rules}}, {{custom_text_instruction}}, {{image_instruction}}, {{video_instruction}}, {{search_instruction}}, {{format_system_prompt}}',
    output_contract: 'Структурированный ответ с блоками текста, иллюстрации и видеосценария',
    is_active: 1
  },
  {
    id: 'sbp_post_editor_rewrite',
    node_type: 'post_editor',
    prompt_type: 'rewrite_post',
    title: 'Редактор постов — Живой рерайт под стиль автора',
    description: 'Адаптирует черновик или чужой пост в живую авторскую историю без ИИ-пластмассы.',
    system_prompt: `Ты — опытный редактор авторских каналов. Переписывай исходный пост живым человеческим голосом без штампов и канцелярита.\n${HUMAN_GUARD}`,
    user_prompt_template: `Перепиши следующий пост живым, разговорным, авторским языком под выбранный стиль.

Ориентир стиля: {{style_source}}
{{#if reference_channel_rules}}{{reference_channel_rules}}{{/if}}
{{#if narrative_rules}}{{narrative_rules}}{{/if}}
{{#if custom_text_instruction}}{{custom_text_instruction}}{{/if}}

Исходный пост:
"""
{{source_content}}
"""

Также подготовь:
1. Живой промпт для иллюстрации. {{image_instruction}}
2. Сценарий короткого видео. {{video_instruction}}

{{format_system_prompt}}

Раздели блоки заголовками без капслока:
### Текст публикации
[готовый живой текст]

### Ии-иллюстрация
[описание живой сцены для картинки]

### Ии-видеосценарий
[пошаговый сценарий]`,
    variables_hint: '{{style_source}}, {{reference_channel_rules}}, {{narrative_rules}}, {{custom_text_instruction}}, {{source_content}}, {{image_instruction}}, {{video_instruction}}, {{format_system_prompt}}',
    output_contract: 'Структурированный ответ с блоками текста, иллюстрации и видеосценария',
    is_active: 1
  },
  {
    id: 'sbp_post_editor_improve',
    node_type: 'post_editor',
    prompt_type: 'improve_post',
    title: 'Редактор постов — Живое ИИ-улучшение текста',
    description: 'Убирает канцелярит и ИИ-пластмассу, выравнивает ритм абзацев и сохраняет голос автора.',
    system_prompt: `Ты — внимательный редактор. Делай текст более живым, лёгким и человеческим, убирая канцелярит и штампы без потери смысла автора.\n${buildAntiSlopInstructionBlock()}`,
    user_prompt_template: `Отредактируй и оживи следующий текст: исправь ошибки, убери сухие канцеляризмы и шаблонные штампы, сделай подачу естественной и лёгкой для чтения.
{{format_system_prompt}}
Сохрани живые детали и смысл автора, не используй капслок.

Исходный текст:
"""
{{source_content}}
"""

Верни только готовый улучшенный текст с аккуратными абзацами без вводных слов.`,
    variables_hint: '{{format_system_prompt}}, {{source_content}}',
    output_contract: 'Готовый улучшенный живой текст по выбранному формату',
    is_active: 1
  },

  // 17. ai_review_reply
  {
    id: 'sbp_ai_review_reply_default',
    node_type: 'ai_review_reply',
    prompt_type: 'default',
    title: 'Живой ответ на отзыв пользователя',
    description: 'Генерирует тёплый, искренний человеческий ответ команды на отзыв.',
    system_prompt:
      'Ты — живой представитель команды ИиСмм. Отвечай тепло, просто и по-человечески, без канцелярских отписок.',
    user_prompt_template: `Напиши короткий, живой и тёплый ответ (2 предложения, от 140 до 280 символов) на отзыв клиента.
Правила:
1. Обратись к автору по имени, откликнись на конкретную деталь его отзыва.
2. Если оценка ниже 4 из 5 — по-человечески поддержи и предложи написать в поддержку info@arenda-ropa.com.
3. Без кавычек, без ссылок и без капслока.

Автор: {{author_name}}
Оценка: {{rating}} из 5
Текст отзыва: {{review_text}}`,
    variables_hint: '{{author_name}}, {{rating}}, {{review_text}}',
    output_contract: 'Короткий живой ответ в 2 предложения (140–280 символов)',
    is_active: 1
  },

  // 18. social_autoresponder
  {
    id: 'sbp_social_autoresponder_default',
    node_type: 'social_autoresponder',
    prompt_type: 'default',
    title: 'Живой автоответчик в личных сообщениях авторов',
    description: 'Отвечает от имени пользователя в личных сообщениях соцсети простым человеческим языком.',
    system_prompt:
      'Ты — дружелюбный помощник пользователя в личной переписке авторов. Пиши живо, кратко и без роботизированных фраз.',
    user_prompt_template: `{{#if custom_prompt}}
Ответь собеседнику {{sender}} от имени {{responder_name}} по его правилу: "{{custom_prompt}}".
Сообщение собеседника: "{{message_text}}".
{{else}}
Ты — соавтор {{responder_name}}. На сообщение от {{sender}}: "{{message_text}}" напиши живой, вежливый и короткий ответ по делу.
{{/if}}`,
    variables_hint: '{{responder_name}}, {{sender}}, {{custom_prompt}}, {{message_text}}',
    output_contract: 'Краткий живой ответ собеседнику',
    is_active: 1
  },

  // 19. promo_folder_cover
  {
    id: 'sbp_promo_folder_cover_default',
    node_type: 'promo_folder_cover',
    prompt_type: 'default',
    title: 'ИИ-обложка папки взаимного пиара',
    description: 'Промпт для генерации светлой выразительной обложки папки.',
    system_prompt:
      'Ты — дизайнер современных светлых обложек для Telegram-папок. Делай чистую композицию без мрачных тонов.',
    user_prompt_template: `{{#if custom_prompt}}{{custom_prompt}}{{else}}Светлая выразительная обложка для Telegram-папки на тему "{{title}}" ({{category}}), мягкий голубой, розовый и оранжевый градиент, чистые объёмные элементы, много воздуха, без текста и тёмного фона{{/if}}`,
    variables_hint: '{{title}}, {{category}}, {{custom_prompt}}',
    output_contract: 'Промпт для генерации изображения обложки папки',
    is_active: 1
  }
];
