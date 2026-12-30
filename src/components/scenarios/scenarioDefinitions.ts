import {
  Clock, Play, Sparkles, Zap, FileText, Wand2, RefreshCw, Scissors,
  Image as ImageIcon, Images, LayoutGrid, Combine, Paperclip, Sliders,
  Edit3, GitBranch, Send, Calendar, MessageSquare, Share2, Rss
} from 'lucide-react';
import { Scenario, WorkflowNode, WorkflowEdge, WorkflowNodeType } from '../../types';
import {
  isScenarioImageNodeType, isScenarioRichVisualNodeType,
  computeScenarioImageCost, buildScenarioImageSubtitle, ScenarioImageCosts
} from './ScenarioImageNodeConfig';
import {
  decomposeDelayHoursAndMinutes, formatDelayDurationSummary, resolvePublishDestinationsState
} from '../../utils/schedule/publishDestinations';
import { buildTriggerScheduleSubtitle } from './schedule/scheduleTypes';
import { formatIirkyCount } from '../../shared/pricingConfig';
import { hasConfiguredV2BeautyStep } from '../../shared/beautyPostPresets';
import { isV2AlbumScenario } from '../../utils/telegram/v2AlbumButtonsGuard';
import { extractSourceChannelsFromConfig, formatSourceChannelsDisplay } from '../../utils/telegram/sourceChannelsHelper';

export { getScenarioStoredFormat } from '../../utils/formatting/scenarioFormatMode';
export { runScenarioNodeStreamClient } from './parser/scenarioStreamClient';
export { SCENARIO_STARTER_TEMPLATES, createDefaultWorkflow, type ScenarioStarterTemplate } from './views/scenarioTemplates';
import { analyzeScenarioWorkflow } from '../../shared/scenarios/validation';

export const CANVAS_CARD_WIDTH = 270;
export const CANVAS_CARD_HEIGHT = 142;

export interface NodeTypeDefinition {
  type: WorkflowNodeType;
  category: 'trigger' | 'ai' | 'format' | 'logic' | 'delivery';
  categoryTitle: string;
  title: string;
  description: string;
  cost: number;
  supportedFormats?: Array<'v2' | 'rich'>;
  isUnderDevelopment?: boolean;
  isLegacyHidden?: boolean;
  icon: any;
  defaultConfig: Record<string, any>;
}

export const NODE_DEFINITIONS: NodeTypeDefinition[] = [
  {
    type: 'trigger_schedule',
    category: 'trigger',
    categoryTitle: 'Триггеры запуска',
    title: 'Запуск по расписанию',
    description: 'Автоматический старт сценария по расписанию, дням недели или интервалу с синхронизацией в крон',
    cost: 0,
    supportedFormats: ['v2', 'rich'],
    icon: Clock,
    defaultConfig: {
      cronInterval: 'daily',
      cronTime: '10:00',
      cronDays: [1, 2, 3, 4, 5, 6, 7],
      sleepMode: false,
      sleepStartTime: '23:00',
      sleepEndTime: '08:00'
    }
  },
  {
    type: 'trigger_telegram_webhook',
    category: 'trigger',
    categoryTitle: 'Триггеры запуска',
    title: 'Парсер Telegram-канала (вебхук)',
    description: 'Запуск сценария в реальном времени при новом посте в Telegram-канале через бота @iismmAI с защитой от дублей (0 Иирок)',
    cost: 0,
    supportedFormats: ['v2', 'rich'],
    icon: RefreshCw,
    defaultConfig: {
      sourceParserChannel: '',
      sourceParserChannels: [],
      parserMode: 'channel_post',
      outputFormatMode: 'auto',
      saveParsedToPosts: true,
      filterMinLength: 0,
      filterKeywords: '',
      filterStopWords: '',
      filterMediaOnly: false
    }
  },
  {
    type: 'trigger_rss_feed',
    category: 'trigger',
    categoryTitle: 'Триггеры запуска',
    title: 'Внешняя Rss-лента (триггер)',
    description:
      'Бесплатный триггер (0 Иирок): собирает свежие новости, статьи и анекдоты из одной или нескольких Rss / Atom-лент по обновлению (раз в 5 мин.) или по расписанию.',
    cost: 0,
    supportedFormats: ['v2', 'rich'],
    icon: Rss,
    defaultConfig: {
      rssUrls: ['https://lenta.ru/rss/news/russia'],
      rssTriggerMode: 'on_update',
      rssCheckIntervalMinutes: 5,
      rssCronDays: [1, 2, 3, 4, 5, 6, 7],
      rssCronTimes: ['09:00'],
      rssItemsCount: 1,
      rssDigestCombine: false,
      rssDedupScope: 'per_scenario',
      rssMaxAgeHours: 72,
      rssIncludeKeywords: '',
      rssExcludeKeywords: '',
      rssReuploadMedia: true,
      rssOutputFormat: 'auto',
      rssFields: {
        title: true, description: true, pubDate: false, link: false, media: true, authorCategory: false
      }
    }
  },
  {
    type: 'trigger_manual',
    category: 'trigger',
    categoryTitle: 'Триггеры запуска',
    title: 'Ручной запуск',
    description: 'Запуск цепочки сценария вручную по кнопке в один клик',
    cost: 0,
    supportedFormats: ['v2', 'rich'],
    icon: Play,
    defaultConfig: {}
  },
  {
    type: 'ai_generate_topic_fast',
    category: 'ai',
    categoryTitle: 'Нейрогенерация контента',
    title: 'Быстрая тема / идея',
    description: 'Мгновенная генерация свежей темы и угла подачи без анализа архива за 30 дней (1 Иирка)',
    cost: 1,
    supportedFormats: ['v2', 'rich'],
    icon: Zap,
    defaultConfig: {
      topicCategory: 'Технологии и нейросети',
      topicSeed: '',
      topicAngle: 'Практическая польза и живой интерес аудитории',
      inputScope: 'upstream',
      handoffMode: 'full'
    }
  },
  {
    type: 'ai_generate_topic',
    category: 'ai',
    categoryTitle: 'Нейрогенерация контента',
    title: 'Тема с анализом истории (30 дней)',
    description: 'Создает уникальную тему с проверкой архива публикаций за 30 дней без дубликатов (10 Иирок)',
    cost: 10,
    supportedFormats: ['v2', 'rich'],
    icon: Sparkles,
    defaultConfig: {
      topicCategory: 'Технологии и нейросети',
      historyDaysLimit: 30,
      excludeHistory: true,
      inputScope: 'upstream',
      handoffMode: 'full'
    }
  },
  {
    type: 'ai_generate_text',
    category: 'ai',
    categoryTitle: 'Нейрогенерация контента',
    title: 'Генератор текста поста',
    description:
      'В формате v2: 1-й шаг — генерация текста (1 Иирка); если настроено красивое оформление или шаблон (необязательно), блок дожидается 2-го шага ИИ для верстки и правки длины (+1 Иирка, итого 2 Иирки). В Rich — 1 Иирка.',
    cost: 1,
    supportedFormats: ['v2', 'rich'],
    icon: FileText,
    defaultConfig: {
      postStyleId: 'none',
      postStyle: 'Не выбрано',
      styleDesc: '',
      messageFormat: 'v2',
      minChars: 800,
      maxChars: 2500,
      v2BeautyEnabled: false,
      includeTopicHeading: true,
      headingDecor: 'sparkle',
      topicHeadingTemplate: '{{topic}}',
      v2LayoutPreset: 'none',
      v2UseBoldAccents: true,
      v2UseItalicLead: true,
      v2UseMonospace: true,
      v2UseBlockquote: true,
      v2UseEmojiBullets: true,
      userPrompt: 'Напиши ценный структурированный пост с аргументами и абзацами',
      inputScope: 'upstream',
      handoffMode: 'full'
    }
  },
  {
    type: 'ai_generate_image_prompt',
    category: 'ai',
    categoryTitle: 'Нейрогенерация контента',
    title: 'Генератор промпта картинки',
    description: 'Создает детальный визуальный промпт на основании прошлого шага, цепочки шагов или каждой части Rich (1 Иирка)',
    cost: 1,
    supportedFormats: ['v2', 'rich'],
    icon: Wand2,
    defaultConfig: {
      promptVisualStyle: 'Фотореализм, чистая композиция, выразительный мягкий свет',
      promptExtraNotes: '',
      inputScope: 'upstream',
      handoffMode: 'summary'
    }
  },
  {
    type: 'ai_generate_image',
    category: 'ai',
    categoryTitle: 'Нейрогенерация контента',
    title: 'Генерация картинки',
    description: 'Единый блок генерации иллюстраций с выбором функции (829 🍌🍌🍌 / 826 Flux / 818 Muse / 791 GPT / 621 Grok / 787 Free), альбомами, слайдерами и защитой от цензуры',
    cost: 8,
    supportedFormats: ['v2', 'rich'],
    icon: Sparkles,
    defaultConfig: {
      functionMode: 'func_829',
      ai_model: 'nano-banana-3',
      resolution: '1K',
      promptMode: 'auto_context',
      styleHint: 'Современный чистый визуал, мягкий свет, высокое качество',
      imagePrompt: '',
      imageCount: 1,
      mediaType: 'photo',
      aspectRatio: 'auto',
      size: '1024x1024',
      quality: 'auto',
      output_format: 'jpg',
      response_format: 'url',
      background: 'opaque',
      censorshipFallbackMode: 'stop_free',
      mode: 'sync',
      debug: false,
      referenceUrl: '',
      inputScope: 'upstream',
      handoffMode: 'summary'
    }
  },
  {
    type: 'ai_rewrite',
    category: 'ai',
    categoryTitle: 'Нейрогенерация контента',
    title: 'Рерайт и уникализация',
    description: 'Рерайт входящего текста из парсера или прошлого шага: по промпту — 2 Иирки, со стилем сценария — 3 Иирки (можно включать/отключать)',
    cost: 2,
    supportedFormats: ['v2', 'rich'],
    icon: RefreshCw,
    defaultConfig: {
      rewriteInstructions: 'Перепиши пост живым авторским языком для Telegram, сохранив суть и разбив на понятные абзацы',
      useScenarioStyle: true,
      rewriteStyleId: 'none',
      rewriteStyleTitle: 'Не выбрано',
      messageFormat: 'auto'
    }
  },
  {
    type: 'rich_split_parts',
    category: 'format',
    categoryTitle: 'Конструктор частей Rich',
    title: 'Разделение Rich по смыслу (1–10 частей)',
    description: 'Делит Rich-текст по смыслу на 1–10 логических частей и передает каждую часть дальше для промптов и визуала',
    cost: 1,
    supportedFormats: ['rich'],
    icon: Scissors,
    defaultConfig: {
      partsCount: 3,
      splitMode: 'ai_semantic',
      keepPartHeadings: true,
      inputScope: 'upstream',
      handoffMode: 'parts_stream'
    }
  },
  {
    type: 'rich_part_image',
    category: 'format',
    categoryTitle: 'Конструктор частей Rich',
    title: 'Картинка к частям Rich',
    description: 'Генерирует одиночную иллюстрацию к каждой смысловой части (или выбранным частям) Rich-сообщения',
    cost: 8,
    supportedFormats: ['rich'],
    icon: ImageIcon,
    defaultConfig: {
      applyToParts: 'all',
      selectedPartNumbers: [1, 2, 3],
      partVisualPosition: 'after_heading',
      functionMode: 'func_829',
      ai_model: 'nano-banana-3',
      resolution: '1K',
      background: 'opaque',
      censorshipFallbackMode: 'stop_free',
      imageCount: 1,
      mediaType: 'photo',
      aspectRatio: 'auto',
      size: '1024x1024',
      quality: 'auto',
      output_format: 'jpg',
      styleHint: 'Чистая редакционная иллюстрация по смыслу раздела'
    }
  },
  {
    type: 'rich_part_slideshow',
    category: 'format',
    categoryTitle: 'Конструктор частей Rich',
    title: 'Слайдер к частям Rich',
    description: 'Создает интерактивный слайдер из 2–10 картинок для выбранных или всех частей Rich-статьи',
    cost: 24,
    supportedFormats: ['rich'],
    icon: Images,
    defaultConfig: {
      applyToParts: 'selected',
      selectedPartNumbers: [1],
      slidesPerPart: 3,
      partVisualPosition: 'after_text',
      functionMode: 'func_829',
      ai_model: 'nano-banana-3',
      resolution: '1K',
      background: 'opaque',
      censorshipFallbackMode: 'stop_free',
      imageCount: 3,
      mediaType: 'slideshow',
      aspectRatio: 'auto',
      size: '1024x1024',
      quality: 'auto',
      output_format: 'jpg',
      styleHint: 'Серия связанных кадров для слайдера раздела'
    }
  },
  {
    type: 'rich_part_collage',
    category: 'format',
    categoryTitle: 'Конструктор частей Rich',
    title: 'Коллаж к частям Rich',
    description: 'Создает фото-коллаж из 2–10 кадров для выбранных или всех смысловых частей Rich-статьи',
    cost: 24,
    supportedFormats: ['rich'],
    icon: LayoutGrid,
    defaultConfig: {
      applyToParts: 'selected',
      selectedPartNumbers: [2],
      slidesPerPart: 3,
      partVisualPosition: 'after_text',
      functionMode: 'func_829',
      ai_model: 'nano-banana-3',
      resolution: '1K',
      background: 'opaque',
      censorshipFallbackMode: 'stop_free',
      imageCount: 3,
      mediaType: 'collage',
      aspectRatio: '1:1',
      size: '1024x1024',
      quality: 'auto',
      output_format: 'jpg',
      styleHint: 'Гармоничный визуальный сет для коллажа'
    }
  },
  {
    type: 'rich_assemble_post',
    category: 'format',
    categoryTitle: 'Конструктор частей Rich',
    title: 'Сборка частей в единый Rich-пост',
    description: 'Соединяет заголовок, все смысловые части 1–10 с картинками, слайдерами и коллажами в готовое Rich-сообщение',
    cost: 0,
    supportedFormats: ['rich'],
    icon: Combine,
    defaultConfig: {
      includeMainTitle: true,
      partSeparator: 'line',
      appendSignatureInAssemble: false,
      signature: ''
    }
  },
  {
    type: 'v2_media_attachment',
    category: 'format',
    categoryTitle: 'Оформление и сборка',
    title: 'Медиа-вложение v2 (7 типов)',
    description: 'Вставка медиа для формата v2: фото, альбом, видео, кружок, аудио, голосовое сообщение или файлы',
    cost: 0,
    supportedFormats: ['v2'],
    icon: Paperclip,
    defaultConfig: {
      v2AttachmentKind: 'photo',
      mediaType: 'photo',
      attachmentUrls: [],
      imageUrls: [],
      audioTitle: '',
      audioPerformer: '',
      protectContent: false
    }
  },
  {
    type: 'format_beauty_post',
    category: 'format',
    categoryTitle: 'Оформление и сборка',
    title: 'Красивое оформление поста (Rich)',
    description: 'Для формата Rich: заголовок со сгенерированной темой, стили из конструктора и канала, правила и шрифты Rich (1 Иирка). В v2 оформление встроено в генератор текста.',
    cost: 1,
    supportedFormats: ['rich'],
    icon: Wand2,
    defaultConfig: {
      formattingEngine: 'ai_stylist',
      includeTopicHeading: true,
      headingDecor: 'sparkle',
      topicHeadingTemplate: '{{topic}}',
      postStyleId: 'none',
      postStyle: 'Не выбрано',
      maxCharsV2: 2500,
      maxCharsRich: 8000,
      v2LayoutPreset: 'none',
      richLayoutPreset: 'none',
      v2UseBoldAccents: true,
      v2UseItalicLead: true,
      v2UseMonospace: true,
      v2UseBlockquote: true,
      v2UseEmojiBullets: true,
      richUseSubheadings: true,
      richUseBoldItalic: true,
      richUseBlockquote: true,
      richUseChecklist: true,
      richUseDividers: true
    }
  },
  {
    type: 'format_inline_buttons',
    category: 'format',
    categoryTitle: 'Оформление и сборка',
    title: 'Инлайн-кнопки',
    description: 'Ручная настройка рядов кнопок или автогенерация кнопок нейросетью по тексту поста за 1 Иирку',
    cost: 0,
    supportedFormats: ['v2', 'rich'],
    icon: Sliders,
    defaultConfig: {
      buttonsMode: 'manual',
      aiButtonsCount: 2,
      aiButtonsPerRow: 1,
      defaultButtonUrl: 'https://t.me/IIrkiBot',
      aiButtonsTone: 'Лаконичный призыв к действию по теме поста',
      inlineButtons: [[{ text: 'Читать продолжение', url: 'https://t.me/IIrkiBot', style: 'primary' }]]
    }
  },
  {
    type: 'format_signature',
    category: 'format',
    categoryTitle: 'Оформление и сборка',
    title: 'Шаблон и подпись',
    description: 'Автоматическая вставка авторской подписи, хэштегов канала и постоянных ссылок',
    cost: 0,
    supportedFormats: ['v2', 'rich'],
    icon: Edit3,
    defaultConfig: {
      signature: 'Подписывайтесь на канал: @SAV_AI\n#новости #нейросети #контент'
    }
  },
  {
    type: 'logic_filter',
    category: 'logic',
    categoryTitle: 'Логика и ветвление',
    title: 'Условие (если / иначе)',
    description: 'Проверка правил (медиа, длина, ключевые слова, день недели) с разветвлением на ветки «Да» и «Нет»',
    cost: 0,
    supportedFormats: ['v2', 'rich'],
    icon: GitBranch,
    defaultConfig: {
      conditionLogic: 'all',
      conditionRules: [{ id: 'rule_1', field: 'has_media', value: 'true' }],
      filterCondition: 'has_image'
    }
  },
  {
    type: 'logic_delay',
    category: 'logic',
    categoryTitle: 'Логика и ветвление',
    title: 'Задержка по времени',
    description: 'Дополнительная пауза в минутах перед переходом к следующему шагу цепочки',
    cost: 0,
    supportedFormats: ['v2', 'rich'],
    icon: Clock,
    defaultConfig: {
      delayMinutes: 15
    }
  },
  {
    type: 'publish_post',
    category: 'delivery',
    categoryTitle: 'Публикация и доставка',
    title: 'Публикация (черновик и Telegram)',
    description: 'Системно собирает медиа из предыдущих шагов, проверяет лимиты длины (1 024 с медиа / 4 096 без медиа), склеивает подпись и инлайн-кнопки в единый пост, сохраняет в черновики и публикует',
    cost: 0,
    supportedFormats: ['v2', 'rich'],
    icon: Send,
    defaultConfig: {
      channelId: '',
      channels: [],
      destinationsVersion: 2,
      publishTimingMode: 'delay_after_start',
      delayDays: 0,
      delayHours: 2,
      delayMinutesAfterStart: 0,
      publishTimeOfDay: '14:00',
      offsetDays: 1,
      sameDayFallback: 'plus_15m',
      publishToSocialFeed: true,
      publishToDraft: true,
      publishToRss: true,
      publishToAdminDm: false
    }
  },
  {
    type: 'notify_author',
    category: 'delivery',
    categoryTitle: 'Публикация и доставка',
    title: 'Уведомление автору',
    description: 'Личное сообщение в Telegram автору с отчетом о генерации, черновике и времени выхода поста',
    cost: 0,
    supportedFormats: ['v2', 'rich'],
    icon: MessageSquare,
    defaultConfig: {}
  },
  {
    type: 'publish_crosspost',
    category: 'delivery',
    categoryTitle: 'Публикация и доставка',
    title: 'Кросспостинг (Сетка и др.)',
    description: 'Синхронная публикация поста в дополнительные соцсети (для ВК и Одноклассников используйте отдельные блоки)',
    cost: 0,
    supportedFormats: ['v2', 'rich'],
    isUnderDevelopment: true,
    icon: Share2,
    defaultConfig: {}
  },
  {
    type: 'trigger_vk_community',
    category: 'trigger',
    categoryTitle: 'Триггеры запуска',
    title: 'Парсер сообщества ВК',
    description:
      'Чистый кросспостинг из ВКонтакте без рерайта (0 ИИрок) или рерайт в Telegram V2 / Rich (2 ИИрки) с переделкой картинок по референсу',
    cost: 0,
    supportedFormats: ['v2', 'rich'],
    icon: RefreshCw,
    defaultConfig: {
      vkSourceCommunity: '',
      vkEnableRewrite: false,
      vkTargetFormat: 'v2',
      vkEnableImageRestyle: false,
      vkRefImageModel: 'func_829',
      vkRefStyleHint: ''
    }
  },
  {
    type: 'action_publish_vk',
    category: 'delivery',
    categoryTitle: 'Публикация и доставка',
    title: 'Публикация во ВКонтакте',
    description:
      'Отправка в личную страницу и сообщества (карусель/сетка, первые 10 вложений, видео до 1 ГБ, авто VK Видео / Клипы с конвертацией 1:1 в 9:16)',
    cost: 0,
    supportedFormats: ['v2', 'rich'],
    icon: Send,
    defaultConfig: {
      vkPrimaryAttachmentsMode: 'carousel',
      vkVideoKindMode: 'auto',
      vkAutoConvertSquare: true,
      vkSharedVideoTitle: '',
      vkSharedVideoDescription: ''
    }
  },
  {
    type: 'trigger_ok_group',
    category: 'trigger',
    categoryTitle: 'Триггеры запуска',
    title: 'Парсер группы Одноклассников',
    description:
      'Обратный триггер: отслеживает новые публикации в выбранной группе OK.ru и передаёт их дальше в Telegram или ВКонтакте',
    cost: 0,
    supportedFormats: ['v2', 'rich'],
    icon: RefreshCw,
    defaultConfig: {
      okSourceGroupId: '',
      okSourceTargetId: '',
      okPollIntervalMinutes: 10
    }
  },
  {
    type: 'action_publish_ok',
    category: 'delivery',
    categoryTitle: 'Публикация и доставка',
    title: 'Публикация в Одноклассники',
    description:
      'Публикация в личный профиль и несколько групп OK.ru (альбомы до 10 фото, видео, ссылки и авто-очередь по лимитам)',
    cost: 0,
    supportedFormats: ['v2', 'rich'],
    icon: Send,
    defaultConfig: {
      okTargetIds: [],
      okTitle: '',
      okLinkUrl: ''
    }
  },
  {
    type: 'action_publish_dzen',
    category: 'delivery',
    categoryTitle: 'Публикация и доставка',
    title: 'Публикация в Дзен',
    description:
      'Добавляет готовый материал с обложкой и чистым HTML в личную RSS 2.0-ленту выбранных каналов Дзена (с защитой от дублей)',
    cost: 0,
    supportedFormats: ['v2', 'rich'],
    icon: Send,
    defaultConfig: {
      dzenChannelIds: [],
      dzenTitle: '',
      dzenCategory: '',
      dzenCoverUrl: '',
      dzenAdult: false
    }
  },
  {
    type: 'action_publish_telegraph',
    category: 'delivery',
    categoryTitle: 'Публикация и доставка',
    title: 'Публикация в Telegraph',
    description:
      'Создаёт статью на telegra.ph с автоконвертацией Markdown/HTML, фото, видео и защитой от дублей (лимит 64 КБ)',
    cost: 0,
    supportedFormats: ['v2', 'rich'],
    icon: Send,
    defaultConfig: {
      telegraphAccountIds: [],
      telegraphTitle: '',
      telegraphAuthorName: '',
      telegraphCoverUrl: '',
      telegraphIncludeSource: false
    }
  },
  {
    type: 'action_publish_livejournal',
    category: 'delivery',
    categoryTitle: 'Публикация и доставка',
    title: 'Публикация в LiveJournal (ЖЖ)',
    description:
      'Публикует запись в личный журнал или сообщество ЖЖ с поддержкой <lj-cut>, тегов, приватности, таблиц и защиты от дублей',
    cost: 0,
    supportedFormats: ['v2', 'rich'],
    icon: Send,
    defaultConfig: {
      ljAccountIds: [],
      ljJournal: '',
      ljSubject: '',
      ljTags: '',
      ljSecurity: '',
      ljCutText: '',
      ljCoverUrl: '',
      ljNoComments: false,
      ljIncludeSource: false
    }
  },
  {
    type: 'action_publish_bastyon',
    category: 'delivery',
    categoryTitle: 'Публикация и доставка',
    title: 'Публикация в Bastyon (Pocketnet)',
    description:
      'Конвертирует пост под правила Bastyon (Markdown, заголовок ≤ 140, до 5 тегов, до 10 фото). Работает без ключей или публикует через Webhook-мост',
    cost: 0,
    supportedFormats: ['v2', 'rich'],
    icon: Send,
    defaultConfig: {
      bastyonAccountIds: [],
      bastyonCaption: '',
      bastyonTags: '',
      bastyonLang: '',
      bastyonCoverUrl: '',
      bastyonVideoUrl: '',
      bastyonIncludeSource: false
    }
  },
  {
    type: 'action_publish_boosty',
    category: 'delivery',
    categoryTitle: 'Публикация и доставка',
    title: 'Публикация в Boosty',
    description:
      'Конвертирует посты из Telegram, ВК, ОК, Дзена и RSS под правила Boosty (заголовок ≤180, тизер, уровни доступа, до 10 тегов, до 20 фото). Работает без паролей или через Webhook-мост',
    cost: 0,
    supportedFormats: ['v2', 'rich'],
    icon: Send,
    defaultConfig: {
      boostyAccountIds: [],
      boostyTitle: '',
      boostyTags: '',
      boostyAccessLevel: 'public',
      boostyPriceRub: 0,
      boostyCoverUrl: '',
      boostyVideoUrl: '',
      boostyIncludeSource: false,
      boostyDisableComments: false
    }
  },
  /* Legacy hidden definitions for backward compatibility */
  { type: 'format_media', category: 'format', categoryTitle: 'Оформление и сборка', title: 'Медиа-вложения', description: 'Настройка вложений публикации', cost: 0, isLegacyHidden: true, icon: Paperclip, defaultConfig: { mediaType: 'photo', imageUrls: [] } },
  { type: 'publish_telegram', category: 'delivery', categoryTitle: 'Публикация и доставка', title: 'Публикация в Telegram', description: 'Отправка готового поста в каналы Telegram', cost: 0, isLegacyHidden: true, icon: Send, defaultConfig: { channelId: '@SAV_AI', channels: ['@SAV_AI'] } },
  { type: 'save_draft', category: 'delivery', categoryTitle: 'Публикация и доставка', title: 'Сохранение в черновики', description: 'Сохранение поста в черновики редактора', cost: 0, isLegacyHidden: true, icon: Calendar, defaultConfig: { channelId: '@SAV_AI' } }
];

export function resolveNodeDef(type: string): NodeTypeDefinition | undefined {
  const exact = NODE_DEFINITIONS.find((d) => d.type === type);
  if (exact) return exact;
  if (isScenarioImageNodeType(type)) {
    return NODE_DEFINITIONS.find((d) => d.type === 'ai_generate_image');
  }
  return undefined;
}

export function getScenarioActiveFormat(scen?: Scenario | null): 'v2' | 'rich' {
  if (scen?.messageFormat === 'rich') return 'rich';
  if (scen?.messageFormat === 'v2') {
    const hasRichOnly = scen?.nodes?.some((n) =>
      ['rich_split_parts', 'rich_part_image', 'rich_part_slideshow', 'rich_part_collage', 'rich_assemble_post'].includes(
        n.type
      )
    );
    if (hasRichOnly) return 'rich';
    const textFmt = scen?.nodes?.find((n) => n.type === 'ai_generate_text')?.config?.messageFormat;
    if (textFmt === 'rich') return 'rich';
    return 'v2';
  }
  const textFmt = scen?.nodes?.find((n) => n.type === 'ai_generate_text')?.config?.messageFormat;
  if (textFmt === 'rich') return 'rich';
  return 'v2';
}

export function estimateRichTargetPartsCount(
  node: WorkflowNode,
  scen?: Scenario | null
): number {
  const splitNode = scen?.nodes?.find((n) => n.type === 'rich_split_parts' && n.enabled !== false);
  const totalParts = Math.min(10, Math.max(1, Number(splitNode?.config?.partsCount || 3)));
  if (node.config?.applyToParts === 'selected' && Array.isArray(node.config?.selectedPartNumbers)) {
    const valid = node.config.selectedPartNumbers.filter((num: number) => num >= 1 && num <= totalParts);
    return Math.max(1, valid.length);
  }
  return totalParts;
}

export function getDynamicNodeCost(
  node: WorkflowNode,
  costs: ScenarioImageCosts,
  scen?: Scenario | null
): number {
  if (node.isUnderDevelopment) return 0;
  const sAi = costs.pricingConfig?.scenarioAi;
  const tAi = costs.pricingConfig?.textAi;
  const hasActiveAiRewriteOrText = Boolean(
    scen?.nodes?.some((n) => n.enabled !== false && (n.type === 'ai_rewrite' || n.type === 'ai_generate_text'))
  );
  if (node.type === 'trigger_telegram_webhook') {
    const mode = node.config?.outputFormatMode;
    return (mode === 'v2' || mode === 'rich') && !hasActiveAiRewriteOrText ? (sAi?.formatConvertAi ?? 1) : 0;
  }
  if (node.type === 'ai_rewrite') {
    const baseRewrite = sAi?.aiRewritePrompt ?? 2;
    const styleExtra = sAi?.aiRewriteStyleExtra ?? 1;
    const ownStyleId = String(node.config?.rewriteStyleId || node.config?.postStyleId || '').trim();
    const hasOwnStyle = Boolean(ownStyleId && ownStyleId !== 'none');
    const hasSiblingStyle = Array.isArray(scen?.nodes)
      ? scen!.nodes.some((n) => {
          if (n.id === node.id || n.enabled === false) return false;
          const c = n.config || {};
          const sid = String(c.postStyleId || c.styleId || c.rewriteStyleId || '').trim();
          const stitle = String(c.postStyle || c.styleTitle || '').trim();
          return (
            (Boolean(sid) && sid !== 'none') ||
            (Boolean(stitle) && stitle !== 'Не выбрано') ||
            Boolean(c.styleDesc || c.stylePromptOverride)
          );
        })
      : false;
    const hasAnyStyle = hasOwnStyle || hasSiblingStyle;
    const useStyle = hasAnyStyle && node.config?.useScenarioStyle !== false;
    return useStyle ? baseRewrite + styleExtra : baseRewrite;
  }
  if (node.type === 'trigger_rss_feed') {
    const aiBest = (node.config?.rssAiSelectBest ?? node.config?.aiSelectBest) ? (sAi?.rssAiSelectBest ?? 2) : 0;
    const rssFmt = node.config?.rssOutputFormat ?? node.config?.outputFormatMode;
    const forcedRich = rssFmt === 'rich' && !hasActiveAiRewriteOrText ? (sAi?.formatConvertAi ?? 1) : 0;
    return aiBest + forcedRich;
  }
  if (node.type === 'ai_generate_topic') return sAi?.topicArchive ?? 10;
  if (node.type === 'ai_generate_topic_fast') return sAi?.topicFast ?? 1;
  if (node.type === 'ai_generate_text') {
    const activeFmt = scen
      ? getScenarioActiveFormat(scen)
      : node.config?.messageFormat === 'rich'
      ? 'rich'
      : 'v2';
    if (activeFmt === 'rich') return sAi?.textGeneration ?? 1;
    return hasConfiguredV2BeautyStep(node.config)
      ? (sAi?.textGenerationV2 ?? 2)
      : (sAi?.textGeneration ?? 1);
  }
  if (node.type === 'ai_generate_image_prompt') {
    const unit = sAi?.imagePromptPerItem ?? 1;
    const splitNode = scen?.nodes?.find((n) => n.type === 'rich_split_parts' && n.enabled !== false);
    if (splitNode && node.config?.promptSourceMode !== 'whole_post') {
      return unit * Math.min(10, Math.max(1, Number(splitNode.config?.partsCount || 1)));
    }
    return unit;
  }
  if (node.type === 'rich_split_parts') {
    return node.config?.splitMode === 'headings_paragraphs' ? 0 : (sAi?.richSplitAi ?? 1);
  }
  if (isScenarioRichVisualNodeType(node.type)) {
    return computeScenarioImageCost(node, costs) * estimateRichTargetPartsCount(node, scen);
  }
  if (node.type === 'format_beauty_post') {
    const isV2 = (scen && getScenarioActiveFormat(scen) === 'v2') || node.config?.messageFormat === 'v2';
    if (isV2 || node.config?.formattingEngine === 'smart_rules') return 0;
    return tAi?.beautyPostAi ?? 1;
  }
  if (node.type === 'format_inline_buttons') {
    return node.config?.buttonsMode === 'ai_from_post' ? (tAi?.inlineButtons ?? 1) : 0;
  }
  if (isScenarioImageNodeType(node.type)) {
    return computeScenarioImageCost(node, costs);
  }
  return node.cost || 0;
}

const V2_KIND_LABELS: Record<string, string> = {
  photo: 'Одиночное фото',
  album: 'Альбом (до 10 фото)',
  video: 'Видеофайл',
  video_note: 'Видео-кружок',
  audio: 'Аудиозапись',
  voice: 'Голосовое сообщение',
  document: 'Файлы и документы'
};

export function scenarioHasV2MediaInChain(scen?: Scenario | null): boolean {
  if (!scen || getScenarioActiveFormat(scen) !== 'v2' || !Array.isArray(scen.nodes)) return false;
  return scen.nodes.some((n) => {
    if (n.enabled === false) return false;
    if (isScenarioImageNodeType(n.type)) return true;
    if (n.type === 'v2_media_attachment' || n.type === 'format_media') {
      const kind = String(n.config?.v2AttachmentKind || n.config?.mediaType || 'photo');
      return kind !== 'none' && kind !== 'video_note';
    }
    return false;
  });
}

export function buildBasicNodeSubtitle(
  node: WorkflowNode,
  scen?: Scenario | null,
  costs?: ScenarioImageCosts
): string {
  const fmt = getScenarioActiveFormat(scen);
  const sAi = costs?.pricingConfig?.scenarioAi;
  const tAi = costs?.pricingConfig?.textAi;
  if (isScenarioImageNodeType(node.type) || isScenarioRichVisualNodeType(node.type)) {
    return buildScenarioImageSubtitle(node, fmt);
  }
  if (node.type === 'trigger_schedule') {
    return buildTriggerScheduleSubtitle(node.config);
  }
  if (node.type === 'ai_generate_topic_fast') {
    return node.config?.topicCategory || `Быстрая идея • ${formatIirkyCount(sAi?.topicFast ?? 1)}`;
  }
  if (node.type === 'ai_generate_topic') {
    return `Анализ архива 30 дней • ${formatIirkyCount(sAi?.topicArchive ?? 10)}`;
  }
  if (node.type === 'ai_generate_text') {
    const hasMedia = scenarioHasV2MediaInChain(scen);
    const rawMax = Number(node.config?.maxChars || (fmt === 'rich' ? 8000 : hasMedia ? 900 : 2500));
    const maxCh = fmt === 'v2' && hasMedia ? Math.min(1024, rawMax) : rawMax;
    if (fmt === 'rich') return `Rich • до ${maxCh} симв.`;
    if (!hasConfiguredV2BeautyStep(node.config)) {
      return `Только текст v2 (1 шаг) • до ${maxCh} симв.`;
    }
    return node.config?.formatExampleV2
      ? `Текст + оформление v2 по шаблону (2 шага) • до ${maxCh} симв.`
      : `Текст + ИИ-оформление v2 (2 шага) • до ${maxCh} симв.`;
  }
  if (node.type === 'ai_generate_image_prompt') {
    const prLbl = formatIirkyCount(sAi?.imagePromptPerItem ?? 1);
    return node.config?.inputScope === 'full_chain' ? `По всей цепочке • ${prLbl}` : `По прошлому шагу • ${prLbl}`;
  }
  if (node.type === 'trigger_telegram_webhook') {
    const chList = extractSourceChannelsFromConfig(node.config);
    const fmtMode = node.config?.outputFormatMode;
    const fmtTag = fmtMode === 'rich' ? ' • Rich' : fmtMode === 'v2' ? ' • v2' : ' • Авто';
    return chList.length > 0
      ? `Вебхук @iismmAI${fmtTag} • ${formatSourceChannelsDisplay(chList)}`
      : `Вебхук @iismmAI${fmtTag} • укажите канал-источник`;
  }
  if (node.type === 'trigger_rss_feed') {
    const urls = Array.isArray(node.config?.rssUrls) ? node.config.rssUrls.filter(Boolean) : [];
    const modeLbl = node.config?.rssTriggerMode === 'schedule' ? 'По расписанию' : 'Каждые 5 мин.';
    const aiOn = Boolean(node.config?.rssAiSelectBest ?? node.config?.aiSelectBest);
    const rssFmt = node.config?.rssOutputFormat ?? node.config?.outputFormatMode;
    const fmtTag = rssFmt === 'rich' ? ' · Rich' : rssFmt === 'v2' ? ' · v2' : '';
    const tail = aiOn ? `Нейро-отбор (${formatIirkyCount(sAi?.rssAiSelectBest ?? 2)})` : `${Number(node.config?.rssItemsCount || 1)} шт.`;
    return urls.length > 0 ? `Rss (${urls.length} ист.) • ${modeLbl} · ${tail}${fmtTag}` : 'Rss-лента • добавьте ссылку';
  }
  if (node.type === 'ai_rewrite') {
    const dynCost = getDynamicNodeCost(node, costs || ({} as any), scen);
    const rwFmt = node.config?.messageFormat;
    const fmtTag = rwFmt === 'rich' ? 'Rich · ' : rwFmt === 'v2' ? 'v2 · ' : '';
    return dynCost >= 3 ? `${fmtTag}Рерайт + стиль • 3 Иирки` : `${fmtTag}Рерайт по промпту • 2 Иирки`;
  }
  if (node.type === 'rich_split_parts') {
    const cnt = Math.min(10, Math.max(1, Number(node.config?.partsCount || 3)));
    const modeLbl = node.config?.splitMode === 'headings_paragraphs' ? 'По структуре' : 'По смыслу';
    return `${modeLbl} • ${cnt} ч.`;
  }
  if (node.type === 'rich_assemble_post') {
    return 'Единый Rich-пост из частей';
  }
  if (node.type === 'v2_media_attachment') {
    const kind = node.config?.v2AttachmentKind || node.config?.mediaType || 'photo';
    const urlsCount = Array.isArray(node.config?.attachmentUrls)
      ? node.config.attachmentUrls.filter(Boolean).length
      : Array.isArray(node.config?.imageUrls)
      ? node.config.imageUrls.filter(Boolean).length
      : 0;
    return `${V2_KIND_LABELS[kind] || 'Фото'}${urlsCount > 0 ? ` • ${urlsCount} шт.` : ''}`;
  }
  if (node.type === 'format_beauty_post') {
    if (fmt === 'v2') {
      return 'Системная проверка v2 • 0 Иирок';
    }
    const rawLimit = Number(
      node.config?.maxCharsRich ?? node.config?.maxChars ?? 8000
    );
    const eng = node.config?.formattingEngine === 'smart_rules'
      ? 'Правила • 0 Иирок'
      : `Нейростиль • ${formatIirkyCount(tAi?.beautyPostAi ?? 1)}`;
    return `Rich • до ${rawLimit} симв. • ${eng}`;
  }
  if (node.type === 'format_inline_buttons') {
    return node.config?.buttonsMode === 'ai_from_post'
      ? `Нейрогенерация (${node.config?.aiButtonsCount || 2} шт.) • ${formatIirkyCount(tAi?.inlineButtons ?? 1)}`
      : 'Кнопки под постом';
  }
  if (node.type === 'logic_filter') {
    const rulesCount = Array.isArray(node.config?.conditionRules)
      ? node.config.conditionRules.length
      : 1;
    return `Ветки Да / Нет • правил: ${rulesCount}`;
  }
  if (node.type === 'logic_delay') {
    const totalM = Math.max(1, Number(node.config?.delayMinutes || 15));
    const h = Math.floor(totalM / 60);
    const m = totalM % 60;
    return h > 0 ? `Пауза ${h} ч. ${m} мин.` : `Пауза ${m} мин.`;
  }
  if (node.type === 'publish_post') {
    const dState = resolvePublishDestinationsState(node.config);
    const countDests =
      dState.telegramChannels.length +
      (dState.publishToSocialFeed ? 1 : 0) +
      (dState.publishToRss ? 1 : 0) +
      (dState.publishToAdminDm ? 1 : 0) +
      (dState.publishToDraft ? 1 : 0);
    const mode = node.config?.publishTimingMode || 'immediate';
    const { delayDays, delayHours, delayMinutes } = decomposeDelayHoursAndMinutes(node.config);
    const modeText =
      dState.isDraftOnly || mode === 'draft_only'
        ? 'Только в черновик'
        : mode === 'channel_queue'
        ? 'Очередь канала (слоты)'
        : mode === 'delay_after_start'
        ? `Через ${formatDelayDurationSummary(delayDays, delayHours, delayMinutes)}`
        : mode === 'same_day_time'
        ? `В ${node.config?.publishTimeOfDay || '14:00'} того же дня`
        : mode === 'offset_days_time'
        ? `+${node.config?.offsetDays || 1} дн. в ${node.config?.publishTimeOfDay || '12:00'}`
        : 'Сразу после генерации';
    return `${countDests} напр. • ${modeText}`;
  }
  if (node.type === 'publish_telegram') {
    return node.config?.channelId || 'Telegram';
  }
  const def = resolveNodeDef(node.type);
  return def?.categoryTitle || 'Шаг сценария';
}

export function calculateTotalCost(scen: Scenario | null, costs: ScenarioImageCosts): number {
  if (!scen || !Array.isArray(scen.nodes)) return 0;
  return scen.nodes.reduce((acc, node) => {
    if (node.enabled !== false && !node.isUnderDevelopment) {
      return acc + getDynamicNodeCost(node, costs, scen);
    }
    return acc;
  }, 0);
}

export function computeChainToTarget(
  nodes: WorkflowNode[],
  edges: WorkflowEdge[],
  targetNodeId: string
): WorkflowNode[] {
  if (!Array.isArray(nodes) || nodes.length === 0) return [];
  const targetIdx = nodes.findIndex((n) => n.id === targetNodeId);
  if (targetIdx === -1) return [];
  const targetNode = nodes[targetIdx];

  const validEdges = Array.isArray(edges) ? edges : [];
  const hasIncoming = validEdges.some((e) => e.targetNodeId === targetNodeId);
  if (!hasIncoming) {
    return nodes
      .slice(0, targetIdx + 1)
      .filter((n) => n.id === targetNodeId || (n.enabled !== false && !n.isUnderDevelopment));
  }

  const visited = new Set<string>([targetNodeId]);
  const queue: string[] = [targetNodeId];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    validEdges
      .filter((e) => e.targetNodeId === cur)
      .forEach((e) => {
        if (e.sourceNodeId && !visited.has(e.sourceNodeId)) {
          const src = nodes.find((n) => n.id === e.sourceNodeId);
          if (src && src.enabled !== false && !src.isUnderDevelopment) {
            visited.add(e.sourceNodeId);
            queue.push(e.sourceNodeId);
          }
        }
      });
  }

  const subNodes = nodes.filter((n) => visited.has(n.id));
  const subEdges = validEdges.filter(
    (e) => visited.has(e.sourceNodeId) && visited.has(e.targetNodeId)
  );
  const inDegree = new Map<string, number>();
  subNodes.forEach((n) => inDegree.set(n.id, 0));
  subEdges.forEach((e) => {
    inDegree.set(e.targetNodeId, (inDegree.get(e.targetNodeId) || 0) + 1);
  });

  const ordered: WorkflowNode[] = [];
  const ready = subNodes
    .filter((n) => (inDegree.get(n.id) || 0) === 0)
    .sort((a, b) => (a.y ?? 0) - (b.y ?? 0));

  while (ready.length > 0) {
    const cur = ready.shift()!;
    if (cur.id !== targetNodeId) ordered.push(cur);
    subEdges
      .filter((e) => e.sourceNodeId === cur.id)
      .forEach((e) => {
        const nextDeg = (inDegree.get(e.targetNodeId) || 1) - 1;
        inDegree.set(e.targetNodeId, nextDeg);
        if (nextDeg === 0) {
          const nextNode = subNodes.find((n) => n.id === e.targetNodeId);
          if (nextNode) {
            ready.push(nextNode);
            ready.sort((a, b) => (a.y ?? 0) - (b.y ?? 0));
          }
        }
      });
  }

  subNodes.forEach((n) => {
    if (n.id !== targetNodeId && !ordered.some((o) => o.id === n.id)) {
      ordered.push(n);
    }
  });
  ordered.push(targetNode);
  return ordered;
}

export function generateUniqueScenarioName(existingScenarios: Scenario[], baseName = 'Новый сценарий'): string {
  const taken = new Set(
    (existingScenarios || []).map((s) => String(s.name || '').trim().toLowerCase())
  );
  if (!taken.has(baseName.trim().toLowerCase())) {
    return baseName;
  }
  let counter = 2;
  while (taken.has(`${baseName} ${counter}`.trim().toLowerCase())) {
    counter += 1;
  }
  return `${baseName} ${counter}`;
}

export function validateScenarioWorkflow(scen?: Scenario | null): string[] {
  const report = analyzeScenarioWorkflow(scen);
  return report.issues
    .filter((issue) => issue.severity !== 'info')
    .map((issue) => `${issue.title}: ${issue.whatWillHappen} Как исправить: ${issue.howToFix}`);
}

