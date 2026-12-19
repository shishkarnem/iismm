import { WorkflowEdge, WorkflowNode } from '../types';
import { pickRandomMorningTimeMsk } from '../utils/schedule/morningTimeRandomizer';
import { buildRssStarterWorkflow } from './rssFeedPresets';
import { repairScenarioGraphIfNeeded } from './scenarios/scenarioGraphLayoutRepair';

export const MUSE_818_ROBOT_RECRUITER_TEMPLATE_ID = 'v2_muse_robot_recruiter_carousel';
export const RESTREAMSAV_SCENARIO_ID = 'scen_restreamsav_muse_818_recruiter';
export const RESTREAMSAV_CHANNEL_HANDLE = '@restreamsav';

export const ROBOT_RECRUITER_REFERENCE_IMAGE_URL =
  'https://file.pro-talk.ru/tgf/GgMpJwQ9JCkYKglyGHQMDl9jOR0fECw0UQAkLQ9aaCo6WxJFCApbIgNIEA8ZEyJWNAssKy0_NkEKX2sSaGgKOgQ7EBwxMHUfERRuZVYBbwR-UgZhcTgEPCEzHg12LBofHwUTQxJgIBNEJgMNJhwOPF0uPT48DRs5Hkp0AHZRAWd8S3NObQ.png';

export function buildRobotRecruiterCarouselWorkflow(opts: {
  name?: string;
  category?: string;
  targetChannels: string[];
  triggerTime?: string;
  publishTime?: string;
  scenarioId?: string;
}): {
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  schedule: string;
  description: string;
} {
  const targetChs =
    Array.isArray(opts.targetChannels) && opts.targetChannels.length > 0
      ? opts.targetChannels
      : [RESTREAMSAV_CHANNEL_HANDLE];
  const primaryCh = targetChs[0] || RESTREAMSAV_CHANNEL_HANDLE;
  const triggerTime = opts.triggerTime || '07:00';
  const publishTime = opts.publishTime || '09:00';
  const cat =
    opts.category?.trim() || 'Юмор и анекдоты про собеседование с роботом-рекрутером';
  const scenarioTplId = opts.scenarioId || MUSE_818_ROBOT_RECRUITER_TEMPLATE_ID;

  const visualStyleText =
    'Вертикальный формат 9:16. Каждая карточка карусели разделена на 3 вертикальных экрана-панели сверху вниз (верхняя, средняя, нижняя) в реалистичном стиле вебтуна с чёткими баблами фраз персонажей на русском языке (строго без капслока). Главный герой — робот-рекрутер с прикреплённого референса.';

  const extraStoryboardPrompt = [
    'Сделай покадровое описание серии из 3 отдельных вертикальных карточек-вебтунов (9:16), в каждой из которых по 3 вертикальных экрана сверху вниз:',
    'Карточка 1 — завязка собеседования и первый вопрос робота кандидату; Карточка 2 — нелепый или абсурдный поворот в диалоге и реакция персонажей; Карточка 3 — неожиданный смешной финал и панчлайн.',
    'Передавай в баблах живые короткие фразы на русском языке без капслока, опираясь на текст анекдота из прошлого шага.',
    'Ориентир по атмосфере и подаче (не копируй дословно, придумывай под свежий анекдот): «Возьми этого робота из картинки и добавь его в комикс из трех экранов. Сюжет, будто робот собеседует человека и баблы фраз с текстом на русском, которые начинаются с «Каким роботом вы видите себя через 5 лет? И кто вас заменит? А кого вы сможете заменить?» и ему человек отвечает «Ты и так меня уже заменил, я лидер сопротивления» и на последнем экране вид постапокалиптического города».'
  ].join('\n');

  const textInstruction = [
    'Напиши один свежий короткий анекдот про собеседование с участием робота-рекрутера по теме «{{topic}}».',
    'Требования к формату v2:',
    '- Без заголовка сверху (сразу переходи к сценке или диалогу).',
    '- Объём строго от 280 до 480 символов (не превышай 500 символов с учётом ссылки).',
    '- Без шаблонных вступлений, без капслока и без хештегов.',
    '- Органично заверши пост аккуратной ссылкой <a href="https://hr-rr.ru/">hr-rr.ru</a> (одна живая фраза или подпись со ссылкой в самом низу).'
  ].join('\n');

  const nodes: WorkflowNode[] = [
    {
      id: 'node_trigger',
      type: 'trigger_schedule',
      title: 'Утренний запуск (07:00 МСК)',
      subtitle: `Ежедневно • ${triggerTime} (МСК)`,
      x: 320,
      y: 40,
      enabled: true,
      cost: 0,
      config: {
        cronInterval: 'daily',
        cronTime: triggerTime,
        cronDays: [1, 2, 3, 4, 5, 6, 7],
        timezone: 'Europe/Moscow',
        sleepMode: false,
        sleepStartTime: '23:00',
        sleepEndTime: '08:00'
      }
    },
    {
      id: 'node_topic_fast',
      type: 'ai_generate_topic_fast',
      title: 'Сюжет анекдота с роботом',
      subtitle: cat,
      x: 320,
      y: 215,
      enabled: true,
      cost: 1,
      config: {
        topicCategory: cat,
        topicAngle:
          'Смешной жизненный анекдот и короткий диалог на собеседовании с роботом-рекрутером и неожиданным панчлайном',
        inputScope: 'upstream',
        handoffMode: 'full'
      }
    },
    {
      id: 'node_text',
      type: 'ai_generate_text',
      title: 'Текст анекдота v2 (до 500 симв.)',
      subtitle: 'Без заголовка и стиля (v2) • до 500 симв.',
      x: 320,
      y: 390,
      enabled: true,
      cost: 1,
      config: {
        postStyleId: 'none',
        postStyle: 'Не выбрано',
        styleDesc: '',
        stylePromptOverride: '',
        scenarioId: scenarioTplId,
        messageFormat: 'v2',
        minChars: 260,
        maxChars: 500,
        includeTopicHeading: false,
        richIncludeHeadings: false,
        richIncludeLists: false,
        v2BeautyEnabled: false,
        v2LayoutPreset: 'none',
        linkPreviewEnabled: true,
        userPrompt: textInstruction,
        inputScope: 'upstream',
        handoffMode: 'full'
      }
    },
    {
      id: 'node_img_prompt',
      type: 'ai_generate_image_prompt',
      title: 'Сценарий вебтуна (3 карточки × 3 экрана)',
      subtitle: 'По анекдоту для 818 Muse • 1 Иирка',
      x: 475,
      y: 570,
      enabled: true,
      cost: 1,
      config: {
        promptVisualStyle: visualStyleText,
        promptExtraNotes: extraStoryboardPrompt,
        inputScope: 'upstream',
        handoffMode: 'full'
      }
    },
    {
      id: 'node_image',
      type: 'ai_generate_image',
      title: 'Карусель Muse 818 (3 фото 9:16)',
      subtitle: '818 Muse • Альбом • 3 фото (9:16)',
      x: 475,
      y: 750,
      enabled: true,
      cost: 27,
      config: {
        functionMode: 'func_818',
        ai_model: 'muse-image',
        promptMode: 'auto_context',
        styleHint: visualStyleText,
        messageFormat: 'v2',
        imageCount: 3,
        mediaType: 'album',
        aspectRatio: '9:16',
        images_urls: ROBOT_RECRUITER_REFERENCE_IMAGE_URL,
        referenceUrl: ROBOT_RECRUITER_REFERENCE_IMAGE_URL,
        inputScope: 'upstream',
        handoffMode: 'summary'
      }
    },
    {
      id: 'node_publish',
      type: 'publish_post',
      title: `Публикация в ${primaryCh} (${publishTime} МСК)`,
      subtitle: `${targetChs.length} кан. • В ${publishTime} того же дня`,
      x: 320,
      y: 930,
      enabled: true,
      cost: 0,
      config: {
        channelId: primaryCh,
        channels: targetChs,
        publishTimingMode: 'same_day_time',
        publishTimeOfDay: publishTime,
        sameDayFallback: 'plus_15m',
        timezone: 'Europe/Moscow',
        includeTitleInPost: false,
        publishToSocialFeed: true,
        scenarioId: scenarioTplId
      }
    }
  ];

  const edges: WorkflowEdge[] = [
    { id: 'e1', sourceNodeId: 'node_trigger', targetNodeId: 'node_topic_fast', branch: 'default' },
    { id: 'e2', sourceNodeId: 'node_topic_fast', targetNodeId: 'node_text', branch: 'default' },
    { id: 'e3', sourceNodeId: 'node_text', targetNodeId: 'node_img_prompt', branch: 'default' },
    { id: 'e4', sourceNodeId: 'node_img_prompt', targetNodeId: 'node_image', branch: 'default' },
    { id: 'e5', sourceNodeId: 'node_text', targetNodeId: 'node_publish', branch: 'default' },
    { id: 'e6', sourceNodeId: 'node_image', targetNodeId: 'node_publish', branch: 'default' }
  ];

  return {
    nodes,
    edges,
    schedule: `Ежедневно в ${triggerTime} (Europe/Moscow)`,
    description:
      'Утренний сценарий в 07:00 МСК генерирует анекдот о собеседовании с роботом-рекрутером (v2 до 500 симв. без заголовка со ссылкой hr-rr.ru), рисует альбом из 3 вертикальных вебтунов 9:16 по 3 экрана с баблами через 818 Muse и ставит публикацию на 09:00 МСК.'
  };
}

export interface DbScenarioTemplateInput {
  id: string;
  category?: string;
  title?: string;
  description?: string;
  prompt?: string;
  configJson?: Record<string, any>;
}

type ScenarioImgFn =
  | 'func_829'
  | 'func_787'
  | 'func_621'
  | 'func_826'
  | 'func_818'
  | 'func_791';
function normalizeScenarioFnMode(v: unknown): ScenarioImgFn {
  if (v === 'func_829' || v === '829' || v === 'banana' || v === 'nano-banana-3') return 'func_829';
  if (v === 'func_784') return 'func_826';
  if (
    v === 'func_787' ||
    v === 'func_621' ||
    v === 'func_826' ||
    v === 'func_818' ||
    v === 'func_791'
  ) {
    return v;
  }
  return 'func_829';
}

function getScenarioFnLabel(fn: ScenarioImgFn): string {
  switch (fn) {
    case 'func_829':
      return '829 🍌🍌🍌';
    case 'func_787':
      return '787 Free';
    case 'func_621':
      return '621 Grok';
    case 'func_826':
      return '826 Flux';
    case 'func_818':
      return '818 Muse';
    case 'func_791':
      return '791 GPT';
  }
}

function getScenarioFnUnitCost(fn: ScenarioImgFn): number {
  switch (fn) {
    case 'func_829':
      return 8;
    case 'func_787':
      return 0;
    case 'func_621':
      return 5;
    case 'func_826':
      return 7;
    case 'func_818':
      return 9;
    case 'func_791':
      return 15;
  }
}

function buildStarterImageNodeConfig(
  starterFnMode: ScenarioImgFn,
  starterVisualHint: string,
  messageFormat: 'rich' | 'v2',
  starterAspectRatio?: string
): Record<string, any> {
  return {
    functionMode: starterFnMode,
    ...(starterFnMode === 'func_829'
      ? {
          ai_model: 'nano-banana-3',
          resolution: '1K',
          background: 'opaque',
          output_format: 'jpg',
          censorshipFallbackMode: 'stop_free'
        }
      : {}),
    promptMode: 'auto_context',
    styleHint: starterVisualHint,
    messageFormat,
    imageCount: 1,
    mediaType: 'photo',
    aspectRatio:
      starterAspectRatio ||
      (starterFnMode === 'func_829' || starterFnMode === 'func_826' ? 'auto' : '16:9'),
    size: '1024x1024',
    quality: starterFnMode === 'func_826' ? 'low' : 'auto',
    output_format: starterFnMode === 'func_829' ? 'jpg' : 'png'
  };
}

export function buildScenarioWorkflowFromDbTemplate(opts: {
  name?: string;
  category?: string;
  targetChannels: string[];
  format?: 'v2' | 'rich';
  templateId?: string;
  dbTemplate?: DbScenarioTemplateInput | null;
  matchedStyle?: { id: string; title: string; prompt?: string } | null;
}): {
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  schedule: string;
  description: string;
  name: string;
  messageFormat: 'v2' | 'rich';
  templateId?: string;
} {
  const tpl = opts.dbTemplate || null;
  const cfg = (tpl?.configJson && typeof tpl.configJson === 'object' ? tpl.configJson : {}) as Record<string, any>;
  const effectiveTplId =
    opts.templateId && opts.templateId !== 'none'
      ? opts.templateId
      : tpl?.id && tpl.id !== 'none'
      ? tpl.id
      : undefined;
  const isExplicitNoneTemplate = !effectiveTplId;

  const format: 'v2' | 'rich' =
    opts.format ||
    (cfg.format === 'rich' || tpl?.category === 'scenario_rich' ? 'rich' : 'v2');

  const targetChs =
    Array.isArray(opts.targetChannels) && opts.targetChannels.length > 0
      ? opts.targetChannels
      : [];
  const primaryCh = targetChs[0] || '';
  const cat =
    opts.category?.trim() ||
    String(cfg.topicAngle || '').trim() ||
    'Личный опыт и наблюдения';
  const defaultCronTime = pickRandomMorningTimeMsk();

  if (effectiveTplId === MUSE_818_ROBOT_RECRUITER_TEMPLATE_ID) {
    const carouselBuilt = buildRobotRecruiterCarouselWorkflow({
      name: opts.name,
      category: cat,
      targetChannels: targetChs.length > 0 ? targetChs : [RESTREAMSAV_CHANNEL_HANDLE],
      triggerTime: '07:00',
      publishTime: '09:00',
      scenarioId: MUSE_818_ROBOT_RECRUITER_TEMPLATE_ID
    });
    return {
      nodes: carouselBuilt.nodes,
      edges: carouselBuilt.edges,
      schedule: carouselBuilt.schedule,
      description: tpl?.description || carouselBuilt.description,
      name: opts.name || tpl?.title || 'Карусель 3 вебтуна с роботом-рекрутером (Muse 818)',
      messageFormat: 'v2',
      templateId: MUSE_818_ROBOT_RECRUITER_TEMPLATE_ID
    };
  }

  const matchedStyle = opts.matchedStyle || null;
  const resolvedStyleId = matchedStyle ? matchedStyle.id : String(cfg.postStyleId || 'none') || 'none';
  const styleLabel = matchedStyle ? matchedStyle.title : 'Не выбрано';
  const stylePromptText =
    tpl?.prompt?.trim() ||
    'Напиши полезный живой пост понятным человеческим языком с фокусом на практическую ценность для читателя.';
  const topicAngleText =
    String(cfg.topicAngle || '').trim() ||
    tpl?.description?.trim() ||
    'Актуальная практическая тема по направлению канала';
  const defaultBotLink = primaryCh.startsWith('@')
    ? `https://t.me/${primaryCh.slice(1)}`
    : 'https://t.me/IIrkiBot';

  const starterVisualHint =
    String(cfg.visualStylePrompt || '').trim() ||
    'Живая естественная фотография в тёплом свете без пластикового глянца';
  const starterFnMode: ScenarioImgFn = normalizeScenarioFnMode(cfg.functionMode);
  const starterAspectRatio = typeof cfg.aspectRatio === 'string' && cfg.aspectRatio ? cfg.aspectRatio : undefined;
  const starterMaxChars = Number(cfg.maxChars || (format === 'rich' ? 5200 : 950));
  const starterLayoutPreset = String(
    format === 'rich' ? cfg.richLayoutPreset || 'none' : cfg.v2LayoutPreset ?? 'none'
  );

  let nodes: WorkflowNode[] = [];
  let edges: WorkflowEdge[] = [];
  let customRssSchedule: string | null = null;
  const isRssFeedTemplate =
    effectiveTplId === 'v2_rss_news_queue' ||
    effectiveTplId === 'v2_rss_anekdot_rewrite' ||
    effectiveTplId === 'v2_rss_banana829_cover_title' ||
    effectiveTplId === 'rich_rss_science_digest' ||
    cfg.triggerMode === 'rss_feed';
  const isParserWebhookTemplate =
    effectiveTplId === 'v2_parser_webhook_rewrite_queue' ||
    effectiveTplId === 'rich_parser_webhook_rewrite_queue' ||
    cfg.triggerMode === 'telegram_webhook';

  const isMultiPartRich =
    format === 'rich' &&
    (effectiveTplId === 'rich_parts_pipeline' ||
      effectiveTplId === 'rich_comic_chapters' ||
      effectiveTplId === 'rich_muse_illustrated_series' ||
      Boolean(cfg.multiPartRich));

  if (isRssFeedTemplate) {
    const rssBuilt = buildRssStarterWorkflow({
      templateId: effectiveTplId,
      format,
      cfg,
      targetChannels: targetChs,
      primaryCh,
      stylePromptText,
      styleLabel,
      matchedStyle
    });
    nodes = rssBuilt.nodes;
    edges = rssBuilt.edges;
    customRssSchedule = rssBuilt.schedule;
  } else if (isParserWebhookTemplate) {
    nodes = [
      {
        id: 'node_trigger_wh',
        type: 'trigger_telegram_webhook',
        title: 'Парсер Telegram-канала (вебхук)',
        subtitle: 'Вебхук @iismmAI • укажите канал-источник',
        x: 320,
        y: 40,
        enabled: true,
        cost: 0,
        config: {
          sourceParserChannel: '',
          sourceParserChannels: [],
          parserMode: 'channel_post',
          saveParsedToPosts: true,
          filterMinLength: 0,
          filterKeywords: '',
          filterStopWords: '',
          filterMediaOnly: false
        }
      },
      {
        id: 'node_rewrite',
        type: 'ai_rewrite',
        title: 'Рерайт и уникализация',
        subtitle: matchedStyle ? 'Рерайт + стиль • 3 Иирки' : 'Рерайт по промпту • 2 Иирки',
        x: 320,
        y: 230,
        enabled: true,
        cost: matchedStyle ? 3 : 2,
        config: {
          rewriteInstructions: stylePromptText,
          useScenarioStyle: Boolean(matchedStyle),
          rewriteStyleId: matchedStyle ? matchedStyle.id : 'none',
          rewriteStyleTitle: styleLabel,
          scenarioId: effectiveTplId,
          messageFormat: format
        }
      },
      {
        id: 'node_publish',
        type: 'publish_post',
        title: 'Публикация (черновик и Telegram)',
        subtitle: `${targetChs.length} кан. • Очередь канала (слоты)`,
        x: 320,
        y: 420,
        enabled: true,
        cost: 0,
        config: {
          channelId: primaryCh,
          channels: targetChs,
          publishTimingMode: 'channel_queue',
          timezone: 'Europe/Moscow',
          publishToSocialFeed: true,
          ...(matchedStyle ? { styleId: matchedStyle.id, styleTitle: styleLabel } : {}),
          ...(effectiveTplId ? { scenarioId: effectiveTplId } : {})
        }
      }
    ];
    edges = [
      { id: 'e1', sourceNodeId: 'node_trigger_wh', targetNodeId: 'node_rewrite', branch: 'default' },
      { id: 'e2', sourceNodeId: 'node_rewrite', targetNodeId: 'node_publish', branch: 'default' }
    ];
  } else if (isMultiPartRich) {
    const isComic = effectiveTplId === 'rich_comic_chapters';
    nodes = [
      {
        id: 'node_trigger',
        type: 'trigger_schedule',
        title: 'Запуск по расписанию',
        subtitle: `Ежедневно • ${defaultCronTime}`,
        x: 320,
        y: 35,
        enabled: true,
        cost: 0,
        config: { cronInterval: 'daily', cronTime: defaultCronTime, cronDays: [1, 2, 3, 4, 5, 6, 7] }
      },
      {
        id: 'node_topic_fast',
        type: 'ai_generate_topic_fast',
        title: 'Живая тема / случай',
        subtitle: cat,
        x: 320,
        y: 205,
        enabled: true,
        cost: 1,
        config: { topicCategory: cat, topicAngle: topicAngleText }
      },
      {
        id: 'node_rich_text',
        type: 'ai_generate_text',
        title: 'Генератор текста Rich',
        subtitle: `Rich • до ${starterMaxChars} симв.`,
        x: 320,
        y: 375,
        enabled: true,
        cost: 1,
        config: {
          postStyle: styleLabel,
          postStyleId: resolvedStyleId,
          styleDesc: matchedStyle?.prompt || '',
          ...(effectiveTplId ? { scenarioId: effectiveTplId } : {}),
          messageFormat: 'rich',
          maxChars: starterMaxChars,
          userPrompt: `${stylePromptText}\n\nТема: «{{topic}}». Расскажи от первого лица по своему опыту на 3 живые главы.`
        }
      },
      {
        id: 'node_split',
        type: 'rich_split_parts',
        title: 'Разделение Rich по смыслу',
        subtitle: 'По смыслу • 3 ч.',
        x: 320,
        y: 545,
        enabled: true,
        cost: 1,
        config: { partsCount: 3, splitMode: 'ai_semantic', keepPartHeadings: true, handoffMode: 'parts_stream' }
      },
      {
        id: 'node_part_prompt',
        type: 'ai_generate_image_prompt',
        title: 'Промпты к частям Rich',
        subtitle: 'По прошлому шагу • 1 Иирка',
        x: 320,
        y: 715,
        enabled: true,
        cost: 1,
        config: {
          promptVisualStyle: starterVisualHint,
          inputScope: 'upstream',
          handoffMode: 'parts_stream'
        }
      },
      {
        id: 'node_part_img',
        type: 'rich_part_image',
        title: isComic ? 'Комикс-кадр к каждой сцене' : 'Картинка к каждой главе',
        subtitle: `${getScenarioFnLabel(starterFnMode)} • по 1 фото к частям`,
        x: 320,
        y: 885,
        enabled: true,
        cost: getScenarioFnUnitCost(starterFnMode) * 3,
        config: {
          applyToParts: 'all',
          partVisualPosition: 'after_heading',
          functionMode: starterFnMode,
          ...(starterFnMode === 'func_829'
            ? {
                ai_model: 'nano-banana-3',
                resolution: '1K',
                background: 'opaque',
                output_format: 'jpg',
                censorshipFallbackMode: 'stop_free'
              }
            : {}),
          styleHint: starterVisualHint,
          imageCount: 1,
          mediaType: 'photo',
          aspectRatio:
            starterAspectRatio ||
            (starterFnMode === 'func_829' || starterFnMode === 'func_826'
              ? 'auto'
              : isComic
              ? '4:5'
              : '16:9'),
          size: '1024x1024',
          quality: starterFnMode === 'func_826' ? 'low' : 'auto',
          output_format: starterFnMode === 'func_829' ? 'jpg' : 'png'
        }
      },
      {
        id: 'node_assemble',
        type: 'rich_assemble_post',
        title: 'Сборка в единый Rich-пост',
        subtitle: 'Единый Rich-пост из частей',
        x: 320,
        y: 1055,
        enabled: true,
        cost: 0,
        config: { includeMainTitle: true, partSeparator: 'line', appendSignatureInAssemble: false }
      },
      {
        id: 'node_beauty',
        type: 'format_beauty_post',
        title: 'Красивое оформление поста',
        subtitle: 'Rich • Заголовок темы • Нейростиль • 1 Иирка',
        x: 320,
        y: 1225,
        enabled: true,
        cost: 1,
        config: {
          formattingEngine: 'ai_stylist',
          includeTopicHeading: true,
          headingDecor: 'sparkle',
          topicHeadingTemplate: '{{topic}}',
          postStyleId: resolvedStyleId,
          postStyle: styleLabel,
          ...(effectiveTplId ? { scenarioId: effectiveTplId } : {}),
          richLayoutPreset: starterLayoutPreset !== 'none' ? starterLayoutPreset : 'step_by_step_guide',
          maxCharsRich: starterMaxChars,
          richUseSubheadings: true,
          richUseBoldItalic: true,
          richUseBlockquote: true,
          richUseChecklist: !isComic,
          richUseDividers: true
        }
      },
      {
        id: 'node_publish',
        type: 'publish_post',
        title: 'Публикация (черновик и Telegram)',
        subtitle: `${targetChs.length} кан. • Через 2 ч. 0 м.`,
        x: 320,
        y: 1395,
        enabled: true,
        cost: 0,
        config: {
          channelId: primaryCh,
          channels: targetChs,
          publishTimingMode: 'delay_after_start',
          delayHours: 2,
          delayMinutesAfterStart: 0,
          publishTimeOfDay: '14:00',
          offsetDays: 1,
          sameDayFallback: 'plus_15m',
          publishToSocialFeed: true,
          ...(matchedStyle ? { styleId: matchedStyle.id, styleTitle: styleLabel } : {}),
          ...(starterLayoutPreset !== 'none' ? { structureId: starterLayoutPreset } : {}),
          ...(effectiveTplId ? { scenarioId: effectiveTplId } : {})
        }
      }
    ];
    edges = [
      { id: 'e1', sourceNodeId: 'node_trigger', targetNodeId: 'node_topic_fast', branch: 'default' },
      { id: 'e2', sourceNodeId: 'node_topic_fast', targetNodeId: 'node_rich_text', branch: 'default' },
      { id: 'e3', sourceNodeId: 'node_rich_text', targetNodeId: 'node_split', branch: 'default' },
      { id: 'e4', sourceNodeId: 'node_split', targetNodeId: 'node_part_prompt', branch: 'default' },
      { id: 'e5', sourceNodeId: 'node_part_prompt', targetNodeId: 'node_part_img', branch: 'default' },
      { id: 'e6', sourceNodeId: 'node_part_img', targetNodeId: 'node_assemble', branch: 'default' },
      { id: 'e7', sourceNodeId: 'node_assemble', targetNodeId: 'node_beauty', branch: 'default' },
      { id: 'e8', sourceNodeId: 'node_beauty', targetNodeId: 'node_publish', branch: 'default' }
    ];
  } else if (format === 'rich') {
    nodes = [
      {
        id: 'node_trigger',
        type: 'trigger_schedule',
        title: 'Запуск по расписанию',
        subtitle: `Ежедневно • ${defaultCronTime}`,
        x: 320,
        y: 40,
        enabled: true,
        cost: 0,
        config: { cronInterval: 'daily', cronTime: defaultCronTime, cronDays: [1, 2, 3, 4, 5, 6, 7] }
      },
      {
        id: 'node_topic_fast',
        type: 'ai_generate_topic_fast',
        title: 'Живая тема / история',
        subtitle: cat,
        x: 320,
        y: 215,
        enabled: true,
        cost: 1,
        config: { topicCategory: cat, topicAngle: topicAngleText }
      },
      {
        id: 'node_rich_text',
        type: 'ai_generate_text',
        title: 'Генератор текста Rich',
        subtitle: `Rich • до ${starterMaxChars} симв.`,
        x: 165,
        y: 395,
        enabled: true,
        cost: 1,
        config: {
          postStyle: styleLabel,
          postStyleId: resolvedStyleId,
          styleDesc: matchedStyle?.prompt || '',
          ...(effectiveTplId ? { scenarioId: effectiveTplId } : {}),
          messageFormat: 'rich',
          maxChars: starterMaxChars,
          userPrompt: `${stylePromptText}\n\nТема: «{{topic}}». Пиши живым языком, с реальными деталями и без ИИ-штампов.`
        }
      },
      {
        id: 'node_image',
        type: 'ai_generate_image',
        title: 'Генерация обложки',
        subtitle: `${getScenarioFnLabel(starterFnMode)} • Атмосферная обложка • 1 фото`,
        x: 475,
        y: 395,
        enabled: true,
        cost: getScenarioFnUnitCost(starterFnMode),
        config: buildStarterImageNodeConfig(starterFnMode, starterVisualHint, 'rich', starterAspectRatio)
      },
      {
        id: 'node_beauty',
        type: 'format_beauty_post',
        title: 'Красивое оформление поста',
        subtitle: isExplicitNoneTemplate
          ? 'Rich • Свободное оформление • 1 Иирка'
          : 'Rich • Заголовок темы • Нейростиль • 1 Иирка',
        x: 320,
        y: 575,
        enabled: true,
        cost: 1,
        config: {
          formattingEngine: 'ai_stylist',
          includeTopicHeading: true,
          headingDecor: 'pin',
          topicHeadingTemplate: '{{topic}}',
          postStyleId: resolvedStyleId,
          postStyle: styleLabel,
          ...(effectiveTplId ? { scenarioId: effectiveTplId } : {}),
          richLayoutPreset: starterLayoutPreset,
          maxCharsRich: starterMaxChars,
          richUseSubheadings: true,
          richUseBoldItalic: true,
          richUseBlockquote: true,
          richUseChecklist: true,
          richUseTable:
            starterLayoutPreset === 'analytical_review' ||
            starterLayoutPreset === 'forecast_essay_rich',
          richUseDividers: true
        }
      },
      {
        id: 'node_buttons',
        type: 'format_inline_buttons',
        title: 'Инлайн-кнопки по тексту',
        subtitle: 'Нейрогенерация (2 шт.) • 1 Иирка',
        x: 320,
        y: 755,
        enabled: true,
        cost: 1,
        config: {
          buttonsMode: 'ai_from_post',
          aiButtonsCount: 2,
          aiButtonsPerRow: 1,
          defaultButtonUrl: defaultBotLink,
          inlineButtons: []
        }
      },
      {
        id: 'node_publish',
        type: 'publish_post',
        title: 'Публикация (черновик и Telegram)',
        subtitle: `${targetChs.length} кан. • Через 2 ч. 0 м.`,
        x: 320,
        y: 935,
        enabled: true,
        cost: 0,
        config: {
          channelId: primaryCh,
          channels: targetChs,
          publishTimingMode: 'delay_after_start',
          delayHours: 2,
          delayMinutesAfterStart: 0,
          publishTimeOfDay: '14:00',
          offsetDays: 1,
          sameDayFallback: 'plus_15m',
          publishToSocialFeed: true,
          ...(matchedStyle ? { styleId: matchedStyle.id, styleTitle: styleLabel } : {}),
          ...(starterLayoutPreset !== 'none' ? { structureId: starterLayoutPreset } : {}),
          ...(effectiveTplId ? { scenarioId: effectiveTplId } : {})
        }
      }
    ];
    edges = [
      { id: 'e1', sourceNodeId: 'node_trigger', targetNodeId: 'node_topic_fast', branch: 'default' },
      { id: 'e2', sourceNodeId: 'node_topic_fast', targetNodeId: 'node_rich_text', branch: 'default' },
      { id: 'e3', sourceNodeId: 'node_topic_fast', targetNodeId: 'node_image', branch: 'default' },
      { id: 'e4', sourceNodeId: 'node_rich_text', targetNodeId: 'node_beauty', branch: 'default' },
      { id: 'e5', sourceNodeId: 'node_image', targetNodeId: 'node_beauty', branch: 'default' },
      { id: 'e6', sourceNodeId: 'node_beauty', targetNodeId: 'node_buttons', branch: 'default' },
      { id: 'e7', sourceNodeId: 'node_buttons', targetNodeId: 'node_publish', branch: 'default' }
    ];
  } else {
    const useDeepHistory = effectiveTplId === 'v2_deep_history' || Boolean(cfg.useDeepHistory);
    const isLightNoBeauty =
      effectiveTplId === 'v2_light_no_beauty' ||
      isExplicitNoneTemplate ||
      cfg.v2BeautyEnabled === false;
    const topicNodeId = useDeepHistory ? 'node_topic' : 'node_topic_fast';
    const v2Preset = isLightNoBeauty ? 'none' : starterLayoutPreset;
    const enableV2Beauty = !isLightNoBeauty && v2Preset !== 'none';

    const isV2StarterAlbum =
      String(cfg.mediaType || '').toLowerCase() === 'album' || Number(cfg.imageCount || 1) > 1;
    const includeV2StarterButtons = useDeepHistory && !isV2StarterAlbum;
    nodes = [
      {
        id: 'node_trigger',
        type: 'trigger_schedule',
        title: 'Запуск по расписанию',
        subtitle: `Ежедневно • ${defaultCronTime}`,
        x: 320,
        y: 40,
        enabled: true,
        cost: 0,
        config: { cronInterval: 'daily', cronTime: defaultCronTime, cronDays: [1, 2, 3, 4, 5, 6, 7] }
      },
      useDeepHistory
        ? {
            id: 'node_topic',
            type: 'ai_generate_topic',
            title: 'Тема с анализом истории (30 дней)',
            subtitle: 'Анализ архива 30 дней • 10 Иирок',
            x: 320,
            y: 215,
            enabled: true,
            cost: 10,
            config: {
              topicCategory: cat,
              topicAngle: topicAngleText,
              historyDaysLimit: 30,
              excludeHistory: true
            }
          }
        : {
            id: 'node_topic_fast',
            type: 'ai_generate_topic_fast',
            title: 'Живая тема / идея',
            subtitle: cat,
            x: 320,
            y: 215,
            enabled: true,
            cost: 1,
            config: { topicCategory: cat, topicAngle: topicAngleText }
          },
      {
        id: 'node_text',
        type: 'ai_generate_text',
        title: enableV2Beauty ? 'Генератор текста и оформления v2' : 'Генератор текста v2 (1 шаг)',
        subtitle: enableV2Beauty
          ? `Текст + ИИ-оформление v2 (2 шага) • до ${starterMaxChars} симв.`
          : `Только текст v2 (1 шаг) • до ${starterMaxChars} симв.`,
        x: 165,
        y: 395,
        enabled: true,
        cost: enableV2Beauty ? 2 : 1,
        config: {
          postStyle: styleLabel,
          postStyleId: resolvedStyleId,
          styleDesc: matchedStyle?.prompt || '',
          stylePromptOverride: isExplicitNoneTemplate ? '' : stylePromptText,
          ...(effectiveTplId ? { scenarioId: effectiveTplId } : {}),
          messageFormat: 'v2',
          maxChars: starterMaxChars,
          includeTopicHeading: true,
          headingDecor: 'sparkle',
          topicHeadingTemplate: '{{topic}}',
          v2BeautyEnabled: enableV2Beauty,
          v2LayoutPreset: v2Preset,
          v2UseBoldAccents: enableV2Beauty,
          v2UseItalicLead: enableV2Beauty,
          v2UseMonospace: false,
          v2UseBlockquote: enableV2Beauty,
          v2UseEmojiBullets: enableV2Beauty,
          userPrompt: `${stylePromptText}\n\nТема: «{{topic}}». Пиши понятным живым языком без канцелярита и штампов.`
        }
      },
      {
        id: 'node_img_prompt',
        type: 'ai_generate_image_prompt',
        title: 'Генератор промпта картинки',
        subtitle: 'По прошлому шагу • 1 Иирка',
        x: 475,
        y: 395,
        enabled: true,
        cost: 1,
        config: {
          promptVisualStyle: starterVisualHint,
          inputScope: 'upstream',
          handoffMode: 'summary'
        }
      },
      {
        id: 'node_image',
        type: 'ai_generate_image',
        title: 'Генерация картинки',
        subtitle: `${getScenarioFnLabel(starterFnMode)} • Живая иллюстрация • 1 фото`,
        x: 475,
        y: 570,
        enabled: true,
        cost: getScenarioFnUnitCost(starterFnMode),
        config: buildStarterImageNodeConfig(starterFnMode, starterVisualHint, 'v2', starterAspectRatio)
      },
      ...((includeV2StarterButtons
        ? [
            {
              id: 'node_buttons',
              type: 'format_inline_buttons',
              title: 'Инлайн-кнопки по тексту',
              subtitle: 'Нейрогенерация (2 шт.) • 1 Иирка',
              x: 320,
              y: 745,
              enabled: true,
              cost: 1,
              config: {
                buttonsMode: 'ai_from_post',
                aiButtonsCount: 2,
                aiButtonsPerRow: 1,
                defaultButtonUrl: defaultBotLink,
                inlineButtons: []
              }
            }
          ]
        : []) as WorkflowNode[]),
      {
        id: 'node_publish',
        type: 'publish_post',
        title: 'Сборка и публикация (черновик и Telegram)',
        subtitle: `${targetChs.length} кан. • Через 2 ч. 0 м.`,
        x: 320,
        y: includeV2StarterButtons ? 920 : 745,
        enabled: true,
        cost: 0,
        config: {
          channelId: primaryCh,
          channels: targetChs,
          publishTimingMode: 'delay_after_start',
          delayHours: 2,
          delayMinutesAfterStart: 0,
          publishTimeOfDay: '14:00',
          offsetDays: 1,
          sameDayFallback: 'plus_15m',
          publishToSocialFeed: true,
          ...(matchedStyle ? { styleId: matchedStyle.id, styleTitle: styleLabel } : {}),
          ...(v2Preset !== 'none' ? { structureId: v2Preset } : {}),
          ...(effectiveTplId ? { scenarioId: effectiveTplId } : {})
        }
      }
    ];

    edges = includeV2StarterButtons
      ? [
          { id: 'e1', sourceNodeId: 'node_trigger', targetNodeId: topicNodeId, branch: 'default' },
          { id: 'e2', sourceNodeId: topicNodeId, targetNodeId: 'node_text', branch: 'default' },
          { id: 'e3', sourceNodeId: topicNodeId, targetNodeId: 'node_img_prompt', branch: 'default' },
          { id: 'e4', sourceNodeId: 'node_img_prompt', targetNodeId: 'node_image', branch: 'default' },
          { id: 'e5', sourceNodeId: 'node_text', targetNodeId: 'node_buttons', branch: 'default' },
          { id: 'e6', sourceNodeId: 'node_image', targetNodeId: 'node_buttons', branch: 'default' },
          { id: 'e7', sourceNodeId: 'node_buttons', targetNodeId: 'node_publish', branch: 'default' }
        ]
      : [
          { id: 'e1', sourceNodeId: 'node_trigger', targetNodeId: topicNodeId, branch: 'default' },
          { id: 'e2', sourceNodeId: topicNodeId, targetNodeId: 'node_text', branch: 'default' },
          { id: 'e3', sourceNodeId: topicNodeId, targetNodeId: 'node_img_prompt', branch: 'default' },
          { id: 'e4', sourceNodeId: 'node_img_prompt', targetNodeId: 'node_image', branch: 'default' },
          { id: 'e5', sourceNodeId: 'node_text', targetNodeId: 'node_publish', branch: 'default' },
          { id: 'e6', sourceNodeId: 'node_image', targetNodeId: 'node_publish', branch: 'default' }
        ];
  }

  const repairedGraph = repairScenarioGraphIfNeeded(nodes, edges);

  return {
    nodes: repairedGraph.nodes,
    edges: repairedGraph.edges,
    schedule: customRssSchedule
      ? customRssSchedule
      : isParserWebhookTemplate
      ? 'По вебхуку бота-парсера (@iismmAI)'
      : `Ежедневно в ${defaultCronTime}`,
    description:
      tpl?.description ||
      'Свободный сценарий генерации и публикации без привязки к готовому шаблону стиля.',
    name: opts.name || tpl?.title || 'Свободный автосценарий',
    messageFormat: format,
    templateId: effectiveTplId
  };
}
