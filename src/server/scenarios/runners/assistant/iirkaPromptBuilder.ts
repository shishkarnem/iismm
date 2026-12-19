import { Scenario, Channel } from '../../../../types';
import {
  combineSystemAndUserPrompt,
  getRequiredScenarioPrompt,
  renderPromptTemplate
} from '../../prompts/scenarioPromptsRepo';

export interface IirkaStepDiff {
  nodeId: string;
  nodeType: string;
  title: string;
  subtitle: string;
  status: 'added' | 'modified' | 'unchanged' | 'removed';
  cost: number;
  note?: string;
}

export interface IirkaAssistantRequest {
  mode: 'create' | 'edit';
  taskText: string;
  preferredFormat?: 'auto' | 'v2' | 'rich';
  targetChannels?: string[];
  existingScenario?: Scenario | null;
  refinementHistory?: Array<{ role: 'user' | 'assistant'; text: string }>;
  autoSave?: boolean;
  userId?: string;
}

export const IIRKA_ASSISTANT_ACTION_COST = 5;

export interface IirkaAssistantResponse {
  success: boolean;
  mode: 'create' | 'edit';
  savedToDb: boolean;
  chargedCost: number;
  newBalance?: number;
  assistantSummary: string;
  highlights: string[];
  estimatedRunCost: number;
  scenario: Scenario;
  stepDiffs: IirkaStepDiff[];
}

export function cleanNoCapsText(input: string): string {
  return String(input || '');
}

const NODES_CATALOG_DOC = `   [Стартовые триггеры (nodes[0] — первый блок можно свободно заменять между 4 типами без потери связей, или начинать пустой сценарий с любого из них)]:
   - "trigger_schedule": запуск по расписанию (по умолчанию случайное утреннее время Мск 06:00–12:00). config: { cronInterval: "daily" | "weekly" | "1h" | "2h" | "4h" | "6h" | "12h", cronTime: "08:30", cronDays: [1,2,3,4,5,6,7], sleepMode: false, sleepStartTime: "23:00", sleepEndTime: "08:00" }
   - "trigger_manual": ручной запуск по кнопке. config: {}
   - "trigger_telegram_webhook": реальное время / парсинг одного или нескольких Telegram-каналов через бота-парсера @iismmAI (бесплатно, 0 Иирок). Сохраняет исходник в историю (при рерайте в Rss и посты идёт только результат рерайта). Добавьте @iismmAI админом в каналы-источники. config: { sourceParserChannels: ["@source_channel"], sourceParserChannel: "@source_channel", filterMinLength: 0, filterKeywords: "", filterStopWords: "", filterMediaOnly: false, saveParsedToPosts: true }
    - "trigger_rss_feed": внешняя Rss / Atom-лента новостей, блогов и медиа (бесплатно, 0 Иирок, или +2 Иирки если включён rssAiSelectBest для нейро-отбора лучшей новости под канал). Извлекает полный необрезанный текст статьи, форматирует и передает дальше. В каталоге 10 готовых лент (lenta.ru, habr.com, ria.ru, rbc.ru, nplus1.ru, tass.ru, anekdot.ru и др.). config: { rssUrls: ["https://lenta.ru/rss/news/science"], rssTriggerMode: "on_update" | "schedule", rssCheckIntervalMinutes: 5, rssCronDays: [1,2,3,4,5,6,7], rssCronTimes: ["09:00"], rssItemsCount: 1, rssDigestCombine: false, rssAiSelectBest: false | true, rssAiTopic: "", rssAiCriteria: "", rssAiCandidatesLimit: 12, rssOutputFormat: "auto" | "v2" | "rich", rssDedupScope: "per_scenario" | "per_user" | "none", rssMaxAgeHours: 24, rssIncludeKeywords: "", rssExcludeKeywords: "", rssReuploadMedia: true, rssFields: { title: true, description: true, pubDate: false, link: false, media: true, authorCategory: false } }
   - "ai_rewrite": живой рерайт полученного полного текста из парсера, Rss или прошлого шага по промпту (2 Иирки) или с применением стиля (3 Иирки). Учитывает формат rich/v2, цитаты и весь объем исходного поста. config: { rewriteInstructions: "Перепиши живым языком автора, сохрани факты", useScenarioStyle: true, rewriteStyleId: "none", rewriteStyleTitle: "", handoffMode: "full" }
   - "ai_generate_topic_fast": быстрая тема за 1 Иирку. config: { topicCategory: "Рубрика", topicAngle: "guide" | "case_study" | "news" | "mistakes" | "qa" | "tips", targetAudience: "", topicKeywords: "" }
   - "ai_generate_topic": тема с анализом архива за 30 дней (10 Иирок). config: { topicCategory: "Рубрика", historyDaysLimit: 30, excludeHistory: true }
   - "ai_generate_text": генератор текста поста (1 Иирка за генерацию; в формате "v2" если настроено красивое оформление или шаблон — в том же блоке идёт ожидаемый 2-й шаг ИИ-оформления и правки длины за +1 Иирку = 2 Иирки; без отдельного блока format_beauty_post!). config: { postStyleId: "none" | "expert" | "storytelling" | "business" | "provocative" | "educational" | "minimalist" | "selling" | "humor", postStyle: "🧠 Экспертный и аналитический", styleDesc: "Живой экспертный стиль", messageFormat: "v2" | "rich", minChars: 800, maxChars: 2500 (или 900 если есть медиа в v2; или 6000..12000 для rich), userPrompt: "Подробная инструкция для текста с {{topic}}", richIncludeHeadings: true, richIncludeLists: true, richIncludeQuotes: true, v2BeautyEnabled: true | false, includeTopicHeading: true, headingDecor: "sparkle" | "pin" | "editorial" | "clean", topicHeadingTemplate: "{{topic}}", v2LayoutPreset: "none" | "magazine_v2" | "expert_cards_v2" | "concise_digest_v2" | "story_emotion_v2", v2UseBoldAccents: true, v2UseItalicLead: true, v2UseMonospace: true, v2UseBlockquote: true, v2UseEmojiBullets: true, formatExampleV2: "", customFormatNotes: "" }
   - "ai_generate_image_prompt": генератор визуального промпта картинки (1 Иирка). config: { promptVisualStyle: "Современная редакционная иллюстрация, мягкий свет", promptSourceMode: "previous_step" | "each_rich_part", handoffMode: "summary" | "parts_stream" }
   - "ai_generate_image": генерация иллюстрации для формата v2 (для Rich-статей с Rss или главами используй связку rich_split_parts -> rich_part_image -> rich_assemble_post!). Каждый промпт перед запуском проходит модерацию 763 и проверку цензуры (при отказе 0 Иирок не списываются). config: { functionMode: "func_829" (829 🍌🍌🍌 Nano Banana 3 по умолчанию, 8 Иирок, строго 1к, русский текст, до 14 референсов) | "func_787" (787 Free, 0 Иирок) | "func_621" (621 Grok, 5 Иирок) | "func_826" (826 Flux, 7 Иирок) | "func_818" (818 Muse, 9 Иирок) | "func_791" (791 GPT, 15 Иирок), ai_model: "nano-banana-3", resolution: "1K", background: "opaque", censorshipFallbackMode: "stop_free" | "retry_safe_787" | "continue_without_image", promptMode: "auto_context", styleHint: "Чистый современный визуал", imagePrompt: "", filesUrl: "", debug: false, imageCount: 1, mediaType: "photo" | "album", aspectRatio: "auto" }
   - "rich_split_parts" (только rich): обязательное разделение текста на главы перед генерацией картинок к Rich-статье. config: { partsCount: 2, splitMode: "ai_semantic" | "headings_paragraphs", keepPartHeadings: true, handoffMode: "parts_stream" }
   - "rich_part_image" (только rich): одиночная картинка к частям Rich (по умолчанию 829 🍌🍌🍌, автоматически заменяет старую обложку Rss). config: { applyToParts: "all" | "selected", selectedPartNumbers: [1,2], partVisualPosition: "after_heading", functionMode: "func_829" | "func_826" | "func_818" | "func_791" | "func_621" | "func_787", aspectRatio: "auto", background: "opaque", censorshipFallbackMode: "stop_free" | "retry_safe_787" | "continue_without_image", styleHint: "Иллюстрация по смыслу главы" }
   - "rich_part_slideshow" (только rich): слайдер к частям (по умолчанию 829 🍌🍌🍌). config: { applyToParts: "selected" | "all", selectedPartNumbers: [1], slidesPerPart: 3, partVisualPosition: "after_text", functionMode: "func_829" | "func_826" | "func_818" | "func_791" | "func_621" | "func_787", aspectRatio: "auto", background: "opaque" }
   - "rich_part_collage" (только rich): коллаж к частям (по умолчанию 829 🍌🍌🍌). config: { applyToParts: "selected" | "all", selectedPartNumbers: [2], slidesPerPart: 3, partVisualPosition: "after_text", functionMode: "func_829" | "func_826" | "func_818" | "func_791" | "func_621" | "func_787", aspectRatio: "1:1", background: "opaque" }
   - "rich_assemble_post" (только rich): обязательная сборка частей и иллюстраций в единый Rich-пост перед красивым оформлением. config: { includeMainTitle: true, partSeparator: "line", appendSignatureInAssemble: false }
   - "v2_media_attachment" (только v2): вложение медиа. config: { v2AttachmentKind: "photo" | "album" | "video" | "video_note" | "audio" | "voice" | "document", protectContent: false, captionText: "" }
   - "format_beauty_post" (ТОЛЬКО rich): красивое оформление длинной Rich-статьи по стилям конструктора и правилам Rich (1 Иирка в режиме "ai_stylist" или 0 Иирок в режиме "smart_rules"). Для v2 НЕ добавляй этот блок — оформление v2 настраивается прямо в "ai_generate_text"! Ставится ПОСЛЕ "rich_assemble_post". config: { formattingEngine: "ai_stylist" | "smart_rules", includeTopicHeading: true, headingDecor: "sparkle" | "pin" | "editorial" | "clean", topicHeadingTemplate: "{{topic}}", postStyleId: "none" | "expert", postStyle: "🧠 Экспертный и аналитический", maxCharsRich: 8000 (до 32000), richLayoutPreset: "none" | "editorial_longread" | "step_by_step_guide" | "analytical_review" | "visual_story_rich", richUseSubheadings: true, richUseBoldItalic: true, richUseBlockquote: true, richUseChecklist: true, richUseDividers: true }
   - "format_inline_buttons": инлайн-кнопки под постом (запрещено добавлять в формате v2, если используется медиа-альбом из 2+ фото или v2_media_attachment с v2AttachmentKind="album" — Telegram Bot API не поддерживает кнопки у медиагрупп). config: { buttonsMode: "ai_from_post" | "manual", aiButtonsCount: 2, aiButtonsPerRow: 1, defaultButtonUrl: "https://t.me/IIrkiBot", aiButtonsTone: "Полезный вовлекающий призыв", inlineButtons: [[{"text": "Читать подробнее", "url": "https://t.me/IIrkiBot", "style": "primary"}]] }
   - "format_signature": шаблон и подпись. config: { signature: "Подписывайтесь на канал" }
   - "logic_filter": условие если / иначе (ветки "yes" и "no" в edges). config: { conditionLogic: "all" | "any", conditionRules: [{"id": "rule_1", "field": "has_media" | "has_text" | "text_length_gte" | "contains_keyword" | "not_contains_keyword" | "day_of_week_in" | "rich_parts_gte", "value": "true"}] }
   - "logic_delay": задержка в минутах. config: { delayMinutes: 15 }
   - "publish_post": финальный блок системной сборки (медиа, проверка лимитов v2, подпись, инлайн-кнопки), сохранения и публикации (обязателен в конце цепочки). Поддерживает раздельный выбор КУДА публиковать (channels Telegram с расписанием, publishToSocialFeed, publishToDraft, publishToRss, publishToAdminDm) и КОГДА (publishTimingMode: "immediate" | "channel_queue" | "draft_only" | "delay_after_start" | "same_day_time" | "offset_days_time"). config: { channels: ["@SAV_AI"], channelId: "@SAV_AI", destinationsVersion: 2, publishToSocialFeed: true, publishToDraft: true, publishToRss: true, publishToAdminDm: false, publishTimingMode: "immediate", delayHours: 2, delayMinutesAfterStart: 0, publishTimeOfDay: "14:00", offsetDays: 1, sameDayFallback: "plus_15m" }
   - "notify_author": личное уведомление автору в Telegram. config: {}

   [КРИТИЧЕСКИЕ ПРАВИЛА ПОСЛЕДОВАТЕЛЬНОСТИ И ПАРАЛЛЕЛЬНОСТИ]:
   1. ПОСЛЕДОВАТЕЛЬНО ОБЯЗАТЕЛЬНО:
      - trigger_* -> ai_rewrite / ai_generate_text (контент создаётся до визуала и разбивки).
      - В формате Rich с иллюстрациями (включая Rss + Rich + фото): СТРОГО последовательно ai_rewrite/ai_generate_text -> rich_split_parts -> rich_part_image (или rich_part_slideshow/collage) -> rich_assemble_post -> format_beauty_post -> publish_post. НИКОГДА не используй голый ai_generate_image вместо rich_split_parts + rich_part_image + rich_assemble_post в формате Rich!
      - ai_generate_image_prompt -> ai_generate_image строго последовательно.
      - format_beauty_post / format_signature -> publish_post -> notify_author строго последовательно в конце.
   2. ГДЕ МОЖНО И ПОЛЕЗНО ПАРАЛЛЕЛЬНО:
      - После rich_split_parts можно запустить 2–3 параллельные ветки (например rich_part_image для part [1] и rich_part_slideshow/image для part [2]) с последующим сведением всех веток в rich_assemble_post.
      - В формате v2 после ai_generate_topic* или trigger_schedule можно пустить 2 параллельные ветки: ai_generate_text и ai_generate_image_prompt -> ai_generate_image, сведя обе в publish_post.
      - ЗАПРЕЩЕНО пускать ai_generate_image параллельно с ai_rewrite прямо от trigger_rss_feed или trigger_telegram_webhook — в Rss и парсере картинки должны строиться после рерайта, чтобы не смешиваться со старой обложкой и видеть новый текст.`;

const OUTPUT_SCHEMA_DOC = `Верни строго валидный json-объект без пояснений вокруг и без markdown-оберток по следующей структуре:
{
  "assistantSummary": "Дружелюбный отчет от первого лица женского рода (Иирка собрала / обновила...), 1-3 предложения",
  "highlights": [
    "Короткий пункт 1 о том, что настроено",
    "Короткий пункт 2 о расписании, формате или каналах"
  ],
  "scenario": {
    "name": "Название сценария",
    "description": "Краткое описание задачи сценария",
    "category": "Рубрика контента",
    "messageFormat": "v2",
    "targetChannels": ["@SAV_AI"],
    "nodes": [
      {
        "id": "node_1",
        "type": "trigger_schedule",
        "title": "Запуск по расписанию",
        "config": {
          "cronInterval": "daily",
          "cronTime": "08:30",
          "cronDays": [1, 2, 3, 4, 5, 6, 7]
        }
      }
    ],
    "edges": [
      {
        "id": "edge_1",
        "sourceNodeId": "node_1",
        "targetNodeId": "node_2",
        "branch": "default"
      }
    ]
  }
}
Обязательно соедини каждый блок цепочки в массиве "edges" (ни один блок после триггера не должен оставаться без входящей связи).`;

export async function buildIirkaPrompt(params: {
  mode: 'create' | 'edit';
  taskText: string;
  preferredFormat: 'auto' | 'v2' | 'rich';
  selectedChannels: string[];
  availableChannels: Channel[];
  existingScenario?: Scenario | null;
  existingNames: string[];
  refinementHistory?: Array<{ role: 'user' | 'assistant'; text: string }>;
}): Promise<string> {
  const {
    mode,
    taskText,
    preferredFormat,
    selectedChannels,
    availableChannels,
    existingScenario,
    existingNames,
    refinementHistory
  } = params;

  const promptRecord = await getRequiredScenarioPrompt('scenario_architect', mode);

  const channelsCatalog =
    availableChannels.length > 0
      ? availableChannels
          .map((ch: any) => {
            const id = ch.channel_id || ch.username || ch.id;
            const title = ch.title || ch.name || id;
            return `- "${title}" -> идентификатор канала: "${id}"`;
          })
          .join('\n')
      : `- Основной канал по умолчанию -> "@SAV_AI"`;

  const historyBlock =
    Array.isArray(refinementHistory) && refinementHistory.length > 0
      ? `\nПредыдущие реплики диалога доработки:\n${refinementHistory
          .slice(-6)
          .map((m) => `${m.role === 'user' ? 'Пользователь' : 'Иирка'}: ${m.text}`)
          .join('\n')}\n`
      : '';

  const existingBlock =
    mode === 'edit' && existingScenario
      ? `\nТекущий редактируемый сценарий (сохраняй id неизмененных блоков, меняй, добавляй или удаляй только то, о чем просит пользователь):
${JSON.stringify(
  {
    id: existingScenario.id,
    name: existingScenario.name,
    description: existingScenario.description,
    category: existingScenario.category,
    messageFormat: existingScenario.messageFormat,
    targetChannels: existingScenario.targetChannels,
    nodes: (existingScenario.nodes || []).map((n) => ({
      id: n.id,
      type: n.type,
      title: n.title,
      config: n.config
    })),
    edges: existingScenario.edges || []
  },
  null,
  2
)}\n`
      : '';

  const takenNamesNote =
    existingNames.length > 0
      ? `Уже занятые названия сценариев (при создании выбери другое уникальное имя): ${existingNames
          .slice(0, 25)
          .join(', ')}.`
      : '';

  const renderedUserPrompt = renderPromptTemplate(promptRecord.user_prompt_template, {
    preferred_format: preferredFormat,
    nodes_catalog: NODES_CATALOG_DOC,
    channels_catalog: channelsCatalog,
    selected_channels: JSON.stringify(selectedChannels),
    taken_names_note: takenNamesNote,
    existing_block: existingBlock,
    history_block: historyBlock,
    task_text: taskText,
    output_schema: OUTPUT_SCHEMA_DOC
  });

  return combineSystemAndUserPrompt(promptRecord.system_prompt, renderedUserPrompt);
}
