import { Channel, Scenario, WorkflowEdge, WorkflowNode, WorkflowNodeType } from '../../../../types';
import { computeSingleNodeExecutionCost } from '../../scenarioGraphHelpers';
import { IirkaStepDiff } from './iirkaPromptBuilder';
import { applyParallelAwareGraphLayout } from './iirkaGraphLayout';
import { hasConfiguredV2BeautyStep } from '../../../../shared/beautyPostPresets';
import { clampAspectRatio818 } from '../../../image-gen/callProTalkFunction818';
import { clampAspectRatio826 } from '../../../image-gen/callProTalkFunction826';
import {
  clampAspectRatio829,
  clampBackground829
} from '../../../image-gen/banana829/callProTalkFunction829';
import {
  buildFallbackScenarioFromIntent,
  extractTimeFromTask,
  inferFormatFromTask,
  sanitizeProseNoCaps
} from './iirkaFallbackBuilder';
import { stripInlineButtonsFromV2AlbumGraph } from '../../../../utils/telegram/v2AlbumButtonsGuard';
import { pickRandomMorningTimeMsk } from '../../../../utils/schedule/morningTimeRandomizer';
import {
  extractSourceChannelsFromConfig,
  formatSourceChannelsDisplay
} from '../../../../utils/telegram/sourceChannelsHelper';
import { applyScenarioAutoFix } from '../../../../shared/scenarios/validation';

export { buildFallbackScenarioFromIntent, sanitizeProseNoCaps };

const RICH_ONLY_TYPES = new Set<string>([
  'rich_split_parts',
  'rich_part_image',
  'rich_part_slideshow',
  'rich_part_collage',
  'rich_assemble_post'
]);

const V2_ONLY_TYPES = new Set<string>(['v2_media_attachment']);
const BLOCKED_TYPES = new Set<string>(['publish_crosspost']);

const ALLOWED_NODE_TYPES = new Set<string>([
  'trigger_schedule',
  'trigger_manual',
  'trigger_telegram_webhook',
  'trigger_rss_feed',
  'ai_generate_topic_fast',
  'ai_generate_topic',
  'ai_generate_text',
  'ai_rewrite',
  'ai_generate_image_prompt',
  'ai_generate_image',
  'rich_split_parts',
  'rich_part_image',
  'rich_part_slideshow',
  'rich_part_collage',
  'rich_assemble_post',
  'v2_media_attachment',
  'format_beauty_post',
  'format_inline_buttons',
  'format_signature',
  'logic_filter',
  'logic_delay',
  'publish_post',
  'notify_author'
]);

const DEFAULT_TITLES: Record<string, string> = {
  trigger_schedule: 'Запуск по расписанию',
  trigger_manual: 'Ручной запуск',
  trigger_telegram_webhook: 'Парсер Telegram-канала (вебхук)',
  trigger_rss_feed: 'Внешняя Rss-лента (триггер)',
  ai_generate_topic_fast: 'Быстрая тема / идея',
  ai_generate_topic: 'Тема с анализом истории (30 дней)',
  ai_generate_text: 'Генератор текста поста',
  ai_rewrite: 'ИИ-рерайт контента',
  ai_generate_image_prompt: 'Генератор промпта картинки',
  ai_generate_image: 'Генерация картинки',
  rich_split_parts: 'Разделение Rich по смыслу',
  rich_part_image: 'Картинка к частям Rich',
  rich_part_slideshow: 'Слайдер к частям Rich',
  rich_part_collage: 'Коллаж к частям Rich',
  rich_assemble_post: 'Сборка частей в единый Rich-пост',
  v2_media_attachment: 'Медиа-вложение v2',
  format_beauty_post: 'Красивое оформление поста',
  format_inline_buttons: 'Инлайн-кнопки',
  format_signature: 'Шаблон и подпись',
  logic_filter: 'Условие (если / иначе)',
  logic_delay: 'Задержка по времени',
  publish_post: 'Публикация (черновик и Telegram)',
  notify_author: 'Уведомление автору'
};

export function resolveChannelsFromIntent(
  taskText: string,
  selectedChannels: string[],
  availableChannels: Channel[],
  defaultChannel: string
): string[] {
  const lower = taskText.toLowerCase();
  const matchedFromVoice: string[] = [];

  for (const ch of availableChannels) {
    const chAny = ch as any;
    const identifier = String(chAny.channel_id || ch.username || ch.id || '').trim();
    const title = String(chAny.title || ch.name || '').trim().toLowerCase();
    const cleanUser = String(ch.username || '').replace(/^@/, '').trim().toLowerCase();
    if (!identifier) continue;
    if ((title && title.length >= 3 && lower.includes(title)) || (cleanUser && cleanUser.length >= 3 && lower.includes(cleanUser))) {
      if (!matchedFromVoice.includes(identifier)) {
        matchedFromVoice.push(identifier);
      }
    }
  }

  if (matchedFromVoice.length > 0) return matchedFromVoice;
  const validSelected = (selectedChannels || []).map((c) => String(c || '').trim()).filter(Boolean);
  if (validSelected.length > 0) return validSelected;
  return [defaultChannel || '@SAV_AI'];
}

export function buildServerNodeSubtitle(node: WorkflowNode, fmt: 'v2' | 'rich'): string {
  const cfg: any = node.config || {};
  switch (node.type) {
    case 'trigger_schedule': {
      const interval = cfg.cronInterval || 'daily';
      const lbl =
        interval === 'daily'
          ? 'Ежедневно'
          : interval === 'weekly'
          ? 'По дням недели'
          : `Интервал ${interval}`;
      return `${lbl} • ${cfg.cronTime || '10:00'}`;
    }
    case 'trigger_manual':
      return 'Запуск вручную по кнопке';
    case 'trigger_telegram_webhook': {
      const chList = extractSourceChannelsFromConfig(cfg);
      return chList.length > 0
        ? `Вебхук @iismmAI • ${formatSourceChannelsDisplay(chList)}`
        : 'Вебхук @iismmAI • укажите канал-источник';
    }
    case 'trigger_rss_feed': {
      const urls = Array.isArray(cfg.rssUrls) ? cfg.rssUrls.filter(Boolean) : [];
      const modeLbl = cfg.rssTriggerMode === 'schedule' ? 'По расписанию' : 'По обновлению';
      return urls.length > 0 ? `Rss (${urls.length} ист.) • ${modeLbl}` : 'Rss-лента • добавьте ссылку';
    }
    case 'ai_generate_topic_fast':
      return `${cfg.topicCategory || 'Быстрая идея'} • 1 Иирка`;
    case 'ai_generate_topic':
      return 'Анализ архива 30 дней • 10 Иирок';
    case 'ai_rewrite': {
      const hasSt = Boolean(cfg.rewriteStyleId && cfg.rewriteStyleId !== 'none') || Boolean(cfg.postStyleId && cfg.postStyleId !== 'none');
      const useSt = hasSt && cfg.useScenarioStyle !== false;
      return useSt ? 'Рерайт + стиль • 3 Иирки' : 'Рерайт по промпту • 2 Иирки';
    }
    case 'ai_generate_text':
      if (fmt === 'rich') return `Rich • до ${cfg.maxChars || 7000} симв.`;
      return hasConfiguredV2BeautyStep(cfg)
        ? `Текст + оформление v2 (2 шага) • до ${cfg.maxChars || 2500} симв.`
        : `Только текст v2 (1 шаг) • до ${cfg.maxChars || 2500} симв.`;
    case 'ai_generate_image_prompt':
      return cfg.promptSourceMode === 'each_rich_part'
        ? 'Для каждой части Rich'
        : 'По прошлому шагу • 1 Иирка';
    case 'ai_generate_image': {
      const fn = cfg.functionMode === 'func_784' ? 'func_826' : (cfg.functionMode || 'func_829');
      const fnLbl =
        fn === 'func_829'
          ? '829 🍌🍌🍌'
          : fn === 'func_818'
          ? '818 Muse'
          : fn === 'func_791'
          ? '791 GPT'
          : fn === 'func_826'
          ? '826 Flux'
          : fn === 'func_787'
          ? '787 Free'
          : '621 Grok';
      return `${fnLbl} · ${cfg.imageCount || 1} шт.`;
    }
    case 'rich_split_parts':
      return `По смыслу • ${cfg.partsCount || 3} ч.`;
    case 'rich_part_image':
      return `Картинка к частям (${cfg.applyToParts === 'selected' ? 'выбр.' : 'все'})`;
    case 'rich_part_slideshow':
      return `Слайдер • ${cfg.slidesPerPart || 3} кадр.`;
    case 'rich_part_collage':
      return `Коллаж • ${cfg.slidesPerPart || 3} кадр.`;
    case 'rich_assemble_post':
      return 'Единый Rich-пост из частей';
    case 'v2_media_attachment':
      return `Вложение v2 • ${cfg.v2AttachmentKind || 'photo'}`;
    case 'format_beauty_post': {
      const eng = cfg.formattingEngine === 'smart_rules' ? 'Правила • 0 Иирок' : 'Нейростиль • 1 Иирка';
      return `${fmt === 'rich' ? 'Rich' : 'v2'} • Заголовок темы • ${eng}`;
    }
    case 'format_inline_buttons':
      return cfg.buttonsMode === 'ai_from_post'
        ? `Нейрогенерация (${cfg.aiButtonsCount || 2} шт.) • 1 Иирка`
        : 'Кнопки под постом';
    case 'format_signature':
      return 'Подпись и хэштеги';
    case 'logic_filter':
      return `Ветки Да / Нет • правил: ${Array.isArray(cfg.conditionRules) ? cfg.conditionRules.length : 1}`;
    case 'logic_delay': {
      const totalM = Math.max(1, Number(cfg.delayMinutes || 15));
      const h = Math.floor(totalM / 60);
      const m = totalM % 60;
      return h > 0 ? `Пауза ${h} ч. ${m} мин.` : `Пауза ${m} мин.`;
    }
    case 'publish_post': {
      const chs = Array.isArray(cfg.channels) && cfg.channels.length > 0 ? cfg.channels : [cfg.channelId || '@SAV_AI'];
      const m = cfg.publishTimingMode || 'delay_after_start';
      const dH = Math.max(0, Number(cfg.delayHours ?? cfg.publishDelayHours ?? 2));
      const dM = Math.min(59, Math.max(0, Number(cfg.delayMinutesAfterStart ?? cfg.publishDelayMinutes ?? 0)));
      const mLbl =
        m === 'draft_only'
          ? 'Только черновик'
          : m === 'immediate'
          ? 'Сразу в канал'
          : m === 'channel_queue'
          ? 'Очередь канала (слоты)'
          : m === 'same_day_time'
          ? `В ${cfg.publishTimeOfDay || '14:00'}`
          : m === 'offset_days_time'
          ? `+${cfg.offsetDays || 1} дн. в ${cfg.publishTimeOfDay || '12:00'}`
          : `Через ${dH} ч. ${dM} мин.`;
      return `${chs.length} кан. • ${mLbl}`;
    }
    case 'notify_author':
      return 'Отчет автору в Telegram';
    default:
      return DEFAULT_TITLES[node.type] || 'Шаг сценария';
  }
}



function makeUniqueScenarioName(
  desiredName: string,
  existingNames: string[],
  allowSameName?: string
): string {
  const base = sanitizeProseNoCaps(String(desiredName || 'Автосценарий Иирки').trim()) || 'Автосценарий Иирки';
  const takenSet = new Set(
    existingNames
      .map((n) => String(n || '').trim().toLowerCase())
      .filter((n) => n && (!allowSameName || n !== allowSameName.trim().toLowerCase()))
  );
  if (!takenSet.has(base.toLowerCase())) return base;
  for (let i = 2; i <= 99; i++) {
    const candidate = `${base} (${i})`;
    if (!takenSet.has(candidate.toLowerCase())) return candidate;
  }
  return `${base} (${Date.now().toString().slice(-4)})`;
}

export function normalizeIirkaScenarioOutput(params: {
  mode: 'create' | 'edit';
  rawAiPayload: any;
  taskText: string;
  preferredFormat: 'auto' | 'v2' | 'rich';
  resolvedChannels: string[];
  existingScenario?: Scenario | null;
  existingNames: string[];
  settings: any;
  cleanUserId: string;
}): {
  assistantSummary: string;
  highlights: string[];
  estimatedRunCost: number;
  scenario: Scenario;
  stepDiffs: IirkaStepDiff[];
} {
  const {
    mode,
    rawAiPayload,
    taskText,
    preferredFormat,
    resolvedChannels,
    existingScenario,
    existingNames,
    settings,
    cleanUserId
  } = params;

  const rawScen = rawAiPayload?.scenario || rawAiPayload || {};
  const activeFormat: 'v2' | 'rich' =
    preferredFormat === 'rich' || preferredFormat === 'v2'
      ? preferredFormat
      : rawScen.messageFormat === 'rich'
      ? 'rich'
      : rawScen.messageFormat === 'v2'
      ? 'v2'
      : inferFormatFromTask(taskText, preferredFormat, existingScenario);

  const channels: string[] =
    Array.isArray(rawScen.targetChannels) && rawScen.targetChannels.length > 0
      ? rawScen.targetChannels.map((c: any) => String(c || '').trim()).filter(Boolean)
      : resolvedChannels;

  let rawNodes: any[] = Array.isArray(rawScen.nodes) ? rawScen.nodes : [];

  // Filter & adapt nodes strictly to activeFormat
  const cleanedNodes: WorkflowNode[] = [];
  rawNodes.forEach((n, idx) => {
    if (!n || typeof n !== 'object') return;
    let type = String(n.type || '').trim();
    if (BLOCKED_TYPES.has(type)) return;

    // Remap legacy aliases
    if (type === 'publish_telegram' || type === 'save_draft') {
      type = 'publish_post';
    }
    if (type === 'format_media' && activeFormat === 'v2') {
      type = 'v2_media_attachment';
    }

    if (activeFormat === 'v2' && RICH_ONLY_TYPES.has(type)) {
      if (type === 'rich_part_image' || type === 'rich_part_slideshow' || type === 'rich_part_collage') {
        type = 'ai_generate_image';
      } else {
        return;
      }
    }
    if (activeFormat === 'rich' && V2_ONLY_TYPES.has(type)) {
      type = 'rich_part_image';
    }
    if (!ALLOWED_NODE_TYPES.has(type)) return;

    const cfg = { ...(n.config || {}) };
    if (type === 'ai_generate_text') {
      cfg.messageFormat = activeFormat;
      if (!cfg.maxChars) cfg.maxChars = activeFormat === 'rich' ? 7500 : 2500;
      if (cfg.userPrompt) cfg.userPrompt = sanitizeProseNoCaps(cfg.userPrompt);
      if (activeFormat === 'v2') {
        if (cfg.includeTopicHeading === undefined) {
          cfg.includeTopicHeading = cfg.richIncludeHeadings !== false;
        }
        if (!cfg.headingDecor) cfg.headingDecor = 'sparkle';
        if (!cfg.topicHeadingTemplate) cfg.topicHeadingTemplate = '{{topic}}';
        if (cfg.v2BeautyEnabled === false) {
          cfg.v2LayoutPreset = 'none';
        } else {
          if (!cfg.v2LayoutPreset) cfg.v2LayoutPreset = 'none';
          if (cfg.v2UseBoldAccents === undefined) cfg.v2UseBoldAccents = true;
          if (cfg.v2UseItalicLead === undefined) cfg.v2UseItalicLead = true;
          if (cfg.v2UseMonospace === undefined) cfg.v2UseMonospace = true;
          if (cfg.v2UseBlockquote === undefined) cfg.v2UseBlockquote = true;
          if (cfg.v2UseEmojiBullets === undefined) cfg.v2UseEmojiBullets = true;
        }
      }
    }
    if (['ai_generate_image', 'rich_part_image', 'rich_part_slideshow', 'rich_part_collage'].includes(type)) {
      if (cfg.functionMode === 'func_784') cfg.functionMode = 'func_826';
      if (!['func_829', 'func_787', 'func_621', 'func_826', 'func_791', 'func_818'].includes(cfg.functionMode)) cfg.functionMode = 'func_829';
      if (cfg.functionMode === 'func_829') {
        cfg.ai_model = 'nano-banana-3';
        cfg.aspectRatio = clampAspectRatio829(cfg.aspectRatio || 'auto');
        cfg.resolution = '1K';
        cfg.background = clampBackground829(cfg.background || 'opaque');
        if (!cfg.censorshipFallbackMode) cfg.censorshipFallbackMode = 'stop_free';
      }
      if (!cfg.ai_model && cfg.functionMode === 'func_787') cfg.ai_model = 'am/flux.2-klein-4b';
      if (cfg.functionMode === 'func_818') {
        cfg.ai_model = 'muse-image';
        cfg.aspectRatio = clampAspectRatio818(cfg.aspectRatio || 'auto');
      }
      if (cfg.functionMode === 'func_826') {
        cfg.ai_model = 'flux-826';
        cfg.aspectRatio = clampAspectRatio826(cfg.aspectRatio || 'auto');
        cfg.resolution = '1K';
        cfg.quality = 'low';
        cfg.output_format = 'png';
      }
    }
    if (type === 'publish_post') {
      cfg.channels = Array.isArray(cfg.channels) && cfg.channels.length > 0 ? cfg.channels : channels;
      cfg.channelId = cfg.channels[0] || channels[0] || '@SAV_AI';
      if (!cfg.publishTimingMode) cfg.publishTimingMode = 'delay_after_start';
      const dH = Math.min(72, Math.max(0, Number(cfg.delayHours ?? cfg.publishDelayHours ?? 2)));
      const dM = Math.min(59, Math.max(0, Number(cfg.delayMinutesAfterStart ?? cfg.publishDelayMinutes ?? 0)));
      cfg.delayHours = dH;
      cfg.publishDelayHours = dH;
      cfg.delayMinutesAfterStart = dM;
      cfg.publishDelayMinutes = dM;
    }
    if (type === 'trigger_schedule') {
      if (!cfg.cronInterval) cfg.cronInterval = 'daily';
      if (!cfg.cronTime) cfg.cronTime = extractTimeFromTask(taskText, pickRandomMorningTimeMsk());
      if (!Array.isArray(cfg.cronDays) || cfg.cronDays.length === 0) {
        cfg.cronDays = Array.isArray(cfg.cronDaysOfWeek) && cfg.cronDaysOfWeek.length > 0
          ? cfg.cronDaysOfWeek
          : [1, 2, 3, 4, 5, 6, 7];
      }
    }
    if (type === 'trigger_rss_feed') {
      const rawUrls = Array.isArray(cfg.rssUrls)
        ? cfg.rssUrls
        : typeof cfg.rssUrl === 'string' && cfg.rssUrl.trim()
        ? [cfg.rssUrl.trim()]
        : [];
      const cleanedUrls = rawUrls.map((u: any) => String(u || '').trim()).filter((u: string) => /^https?:\/\//i.test(u));
      cfg.rssUrls = cleanedUrls.length > 0 ? cleanedUrls : ['https://lenta.ru/rss/news/russia'];
      if (cfg.rssTriggerMode !== 'schedule') cfg.rssTriggerMode = 'on_update';
      if (!cfg.rssCheckIntervalMinutes) cfg.rssCheckIntervalMinutes = 5;
      if (!Array.isArray(cfg.rssCronDays) || cfg.rssCronDays.length === 0) cfg.rssCronDays = [1, 2, 3, 4, 5, 6, 7];
      if (!Array.isArray(cfg.rssCronTimes) || cfg.rssCronTimes.length === 0) cfg.rssCronTimes = ['09:00'];
      cfg.rssItemsCount = Math.max(1, Math.min(30, Number(cfg.rssItemsCount || 1)));
      if (cfg.rssReuploadMedia === undefined) cfg.rssReuploadMedia = true;
      if (!cfg.rssDedupScope) cfg.rssDedupScope = 'per_scenario';
      if (!cfg.rssFields || typeof cfg.rssFields !== 'object') {
        cfg.rssFields = { title: true, description: true, pubDate: false, link: false, media: true, authorCategory: false };
      }
    }
    if (type === 'ai_rewrite') {
      if (!cfg.handoffMode) cfg.handoffMode = 'full';
    }
    if (type === 'format_beauty_post') {
      if (cfg.includeTopicHeading === undefined) cfg.includeTopicHeading = true;
      if (!cfg.topicHeadingTemplate) cfg.topicHeadingTemplate = '{{topic}}';
      if (!cfg.formattingEngine) cfg.formattingEngine = 'ai_stylist';
      if (!cfg.v2LayoutPreset) cfg.v2LayoutPreset = 'magazine_v2';
      if (!cfg.richLayoutPreset) cfg.richLayoutPreset = 'editorial_longread';
    }
    if (cfg.topicCategory) cfg.topicCategory = sanitizeProseNoCaps(cfg.topicCategory);
    if (cfg.signature) cfg.signature = sanitizeProseNoCaps(cfg.signature);

    const nodeId = String(n.id || `node_${idx + 1}_${Math.random().toString(36).slice(2, 6)}`);
    cleanedNodes.push({
      id: nodeId,
      type: type as WorkflowNodeType,
      title: sanitizeProseNoCaps(String(n.title || DEFAULT_TITLES[type] || 'Шаг сценария').trim()),
      x: 320,
      y: 40 + cleanedNodes.length * 185,
      enabled: n.enabled !== false,
      cost: 0,
      config: cfg
    });
  });

  // In v2 format, fold any AI-emitted format_beauty_post config into ai_generate_text and remove format_beauty_post
  const droppedBeautyEdgesBypass = new Map<string, string[]>();
  const rawEdgesPre: any[] = Array.isArray(rawScen.edges) ? rawScen.edges : [];
  if (activeFormat === 'v2') {
    const v2BeautyNodes = cleanedNodes.filter((n) => n.type === 'format_beauty_post');
    if (v2BeautyNodes.length > 0) {
      const targetTextNode = cleanedNodes.find((n) => n.type === 'ai_generate_text');
      const bCfg = v2BeautyNodes[0].config || {};
      if (targetTextNode) {
        const tCfg = targetTextNode.config || {};
        targetTextNode.config = {
          ...tCfg,
          includeTopicHeading:
            bCfg.includeTopicHeading !== undefined ? bCfg.includeTopicHeading : tCfg.includeTopicHeading,
          richIncludeHeadings:
            bCfg.includeTopicHeading !== undefined ? bCfg.includeTopicHeading : tCfg.richIncludeHeadings,
          headingDecor: bCfg.headingDecor || tCfg.headingDecor || 'sparkle',
          topicHeadingTemplate: bCfg.topicHeadingTemplate || tCfg.topicHeadingTemplate || '{{topic}}',
          v2LayoutPreset: bCfg.v2LayoutPreset || tCfg.v2LayoutPreset || 'magazine_v2',
          v2UseBoldAccents: bCfg.v2UseBoldAccents ?? tCfg.v2UseBoldAccents ?? true,
          v2UseItalicLead: bCfg.v2UseItalicLead ?? tCfg.v2UseItalicLead ?? true,
          v2UseMonospace: bCfg.v2UseMonospace ?? tCfg.v2UseMonospace ?? true,
          v2UseBlockquote: bCfg.v2UseBlockquote ?? tCfg.v2UseBlockquote ?? true,
          v2UseSpoiler: bCfg.v2UseSpoiler ?? tCfg.v2UseSpoiler ?? false,
          v2UseEmojiBullets: bCfg.v2UseEmojiBullets ?? tCfg.v2UseEmojiBullets ?? true,
          formatExampleV2: bCfg.formatExampleV2 || bCfg.formatExample || tCfg.formatExampleV2 || '',
          customFormatNotes: bCfg.customFormatNotes || tCfg.customFormatNotes || '',
          stylePromptOverride: bCfg.stylePromptOverride || tCfg.stylePromptOverride || tCfg.styleDesc || '',
          postStyleId: bCfg.postStyleId || tCfg.postStyleId,
          postStyle: bCfg.postStyle || tCfg.postStyle
        };
      }
      const removedIds = new Set(v2BeautyNodes.map((n) => n.id));
      removedIds.forEach((remId) => {
        const outgoing = rawEdgesPre
          .filter((e) => String(e?.sourceNodeId) === remId && e?.targetNodeId)
          .map((e) => String(e.targetNodeId));
        droppedBeautyEdgesBypass.set(remId, outgoing);
      });
      for (let i = cleanedNodes.length - 1; i >= 0; i--) {
        if (removedIds.has(cleanedNodes[i].id)) {
          cleanedNodes.splice(i, 1);
        }
      }
    }
  }

  // Guarantee trigger at index 0
  const hasTriggerAtStart =
    cleanedNodes.length > 0 &&
    (cleanedNodes[0].type === 'trigger_schedule' ||
      cleanedNodes[0].type === 'trigger_manual' ||
      cleanedNodes[0].type === 'trigger_telegram_webhook' ||
      cleanedNodes[0].type === 'trigger_rss_feed');
  if (!hasTriggerAtStart) {
    const existingTrigIdx = cleanedNodes.findIndex(
      (n) =>
        n.type === 'trigger_schedule' ||
        n.type === 'trigger_manual' ||
        n.type === 'trigger_telegram_webhook' ||
        n.type === 'trigger_rss_feed'
    );
    if (existingTrigIdx > 0) {
      const [trig] = cleanedNodes.splice(existingTrigIdx, 1);
      cleanedNodes.unshift(trig);
    } else {
      cleanedNodes.unshift({
        id: `node_trig_${Date.now()}`,
        type: 'trigger_schedule',
        title: 'Запуск по расписанию',
        x: 320,
        y: 40,
        enabled: true,
        cost: 0,
        config: {
          cronInterval: 'daily',
          cronTime: extractTimeFromTask(taskText, pickRandomMorningTimeMsk()),
          cronDays: [1, 2, 3, 4, 5, 6, 7]
        }
      });
    }
  }

  // Guarantee at least text generation if graph only had trigger
  if (cleanedNodes.length < 2) {
    cleanedNodes.push({
      id: `node_txt_${Date.now()}`,
      type: 'ai_generate_text',
      title: 'Генератор текста поста',
      x: 320,
      y: 225,
      enabled: true,
      cost: activeFormat === 'rich' ? 1 : 2,
      config: {
        postStyle: 'Стандартный экспертный',
        messageFormat: activeFormat,
        maxChars: activeFormat === 'rich' ? 7000 : 2500,
        userPrompt: 'Напиши полезный структурированный пост по теме {{topic}}'
      }
    });
  }

  // Ensure complete Rich multi-part pipeline when rich_part_* or rich_split_parts is present
  if (
    activeFormat === 'rich' &&
    cleanedNodes.some((n) => ['rich_part_image', 'rich_part_slideshow', 'rich_part_collage'].includes(n.type))
  ) {
    for (let i = cleanedNodes.length - 1; i >= 0; i--) {
      if (cleanedNodes[i].type === 'ai_generate_image' || cleanedNodes[i].type === 'ai_generate_image_prompt') {
        cleanedNodes.splice(i, 1);
      }
    }
    if (!cleanedNodes.some((n) => n.type === 'rich_split_parts')) {
      const txtIdx = cleanedNodes.findIndex((n) => n.type === 'ai_generate_text');
      cleanedNodes.splice(txtIdx >= 0 ? txtIdx + 1 : 1, 0, {
        id: `node_spl_${Date.now()}`,
        type: 'rich_split_parts',
        title: 'Разделение Rich по смыслу',
        x: 320,
        y: 0,
        enabled: true,
        cost: 0,
        config: { partsCount: 3, splitMode: 'ai_semantic' }
      });
    }
  }
  if (
    activeFormat === 'rich' &&
    cleanedNodes.some((n) => n.type === 'rich_split_parts') &&
    !cleanedNodes.some((n) => n.type === 'rich_assemble_post')
  ) {
    const beforeIdx = cleanedNodes.findIndex((n) =>
      ['format_inline_buttons', 'format_signature', 'publish_post'].includes(n.type)
    );
    const assembleNode: WorkflowNode = {
      id: `node_asm_${Date.now()}`,
      type: 'rich_assemble_post',
      title: 'Сборка частей в единый Rich-пост',
      x: 320,
      y: 0,
      enabled: true,
      cost: 0,
      config: { includeMainTitle: true, partSeparator: 'line' }
    };
    if (beforeIdx >= 0) cleanedNodes.splice(beforeIdx, 0, assembleNode);
    else cleanedNodes.push(assembleNode);
  }

  // Guarantee publish_post delivery node
  if (!cleanedNodes.some((n) => n.type === 'publish_post')) {
    const notifyIdx = cleanedNodes.findIndex((n) => n.type === 'notify_author');
    const pubNode: WorkflowNode = {
      id: `node_pub_${Date.now()}`,
      type: 'publish_post',
      title: 'Публикация (черновик и Telegram)',
      x: 320,
      y: 0,
      enabled: true,
      cost: 0,
      config: {
        channels,
        channelId: channels[0] || '@SAV_AI',
        publishTimingMode: 'delay_after_start',
        delayHours: 2,
        delayMinutesAfterStart: 0
      }
    };
    if (notifyIdx >= 0) cleanedNodes.splice(notifyIdx, 0, pubNode);
    else cleanedNodes.push(pubNode);
  }

  // Deduplicate node IDs
  const seenIds = new Set<string>();
  cleanedNodes.forEach((n, idx) => {
    if (seenIds.has(n.id)) {
      n.id = `${n.id}_${idx + 1}`;
    }
    seenIds.add(n.id);
  });

  // Compute parts count for accurate Rich cost estimation
  const splitNode = cleanedNodes.find((n) => n.type === 'rich_split_parts' && n.enabled !== false);
  const activePartsCount = splitNode
    ? Math.min(10, Math.max(1, Number(splitNode.config?.partsCount || 3)))
    : 1;

  // Validate edges (preserving parallel branches + rewiring around dropped v2 beauty nodes)
  const validNodeIdSet = new Set(cleanedNodes.map((n) => n.id));
  const rawEdges: any[] = [];
  rawEdgesPre.forEach((e) => {
    if (!e || !e.sourceNodeId || !e.targetNodeId) return;
    const srcId = String(e.sourceNodeId);
    const dstId = String(e.targetNodeId);
    if (droppedBeautyEdgesBypass.has(srcId)) return;
    if (droppedBeautyEdgesBypass.has(dstId)) {
      const targets = droppedBeautyEdgesBypass.get(dstId) || [];
      targets.forEach((tId, ti) => {
        rawEdges.push({
          ...e,
          id: `${e.id || 'edge'}_rewire_${ti}`,
          targetNodeId: tId
        });
      });
    } else {
      rawEdges.push(e);
    }
  });
  const candidateEdges: WorkflowEdge[] = rawEdges
    .filter(
      (e) =>
        e &&
        e.sourceNodeId &&
        e.targetNodeId &&
        e.sourceNodeId !== e.targetNodeId &&
        validNodeIdSet.has(String(e.sourceNodeId)) &&
        validNodeIdSet.has(String(e.targetNodeId))
    )
    .map((e, i) => {
      const src = cleanedNodes.find((n) => n.id === String(e.sourceNodeId));
      const branch: 'yes' | 'no' | 'default' =
        src?.type === 'logic_filter' ? (e.branch === 'no' ? 'no' : 'yes') : 'default';
      return {
        id: String(e.id || `edge_${i + 1}_${Date.now()}`),
        sourceNodeId: String(e.sourceNodeId),
        targetNodeId: String(e.targetNodeId),
        branch
      };
    });

  const strippedButtonsRes = stripInlineButtonsFromV2AlbumGraph(
    cleanedNodes,
    candidateEdges,
    activeFormat
  );
  if (strippedButtonsRes.removedCount > 0) {
    cleanedNodes.splice(0, cleanedNodes.length, ...strippedButtonsRes.nodes);
    candidateEdges.splice(0, candidateEdges.length, ...strippedButtonsRes.edges);
  }

  const autoFixResult = applyScenarioAutoFix({
    id: mode === 'edit' && existingScenario?.id ? existingScenario.id : 'scen_preview',
    userId: cleanUserId,
    name: rawScen.name || existingScenario?.name || 'Сценарий',
    description: '',
    category: rawScen.category || existingScenario?.category || 'Автопостинг',
    enabled: true,
    schedule: '',
    targetChannels: channels,
    messageFormat: activeFormat,
    steps: [],
    nodes: cleanedNodes,
    edges: candidateEdges,
    createdAt: existingScenario?.createdAt || new Date().toISOString()
  });
  cleanedNodes.splice(0, cleanedNodes.length, ...(autoFixResult.scenario.nodes || []));
  candidateEdges.splice(0, candidateEdges.length, ...(autoFixResult.scenario.edges || []));

  const laidOut = applyParallelAwareGraphLayout(cleanedNodes, candidateEdges);
  cleanedNodes.splice(0, cleanedNodes.length, ...laidOut.nodes);
  const finalEdges = laidOut.edges;

  let estimatedRunCost = 0;
  cleanedNodes.forEach((n) => {
    n.cost = computeSingleNodeExecutionCost(n.type, n.config, settings, activePartsCount, activeFormat, cleanedNodes);
    n.subtitle = buildServerNodeSubtitle(n, activeFormat);
    if (n.enabled !== false) {
      estimatedRunCost += n.cost;
    }
  });

  const desiredName =
    rawScen.name ||
    (mode === 'edit' && existingScenario?.name ? existingScenario.name : `Сценарий: ${rawScen.category || 'Контент'}`);
  const finalName = makeUniqueScenarioName(
    desiredName,
    existingNames,
    mode === 'edit' ? existingScenario?.name : undefined
  );

  const trigNode = cleanedNodes.find((n) => n.type === 'trigger_schedule');
  const webhookTrigNode = cleanedNodes.find((n) => n.type === 'trigger_telegram_webhook' && n.enabled !== false);
  const rssTrigNode = cleanedNodes.find((n) => n.type === 'trigger_rss_feed' && n.enabled !== false);
  const webhookChanList = extractSourceChannelsFromConfig(webhookTrigNode?.config);
  const validWebhookChan = webhookChanList.length > 0 ? formatSourceChannelsDisplay(webhookChanList) : '';
  const humanSched = trigNode
    ? buildServerNodeSubtitle(trigNode, activeFormat).replace(' • ', ' в ')
    : rssTrigNode
    ? buildServerNodeSubtitle(rssTrigNode, activeFormat)
    : webhookTrigNode
    ? `По вебхуку бота-парсера${validWebhookChan ? ` (${validWebhookChan})` : ' (укажите источник)'}`
    : 'Ручной запуск';

  const finalCategory = sanitizeProseNoCaps(
    String(
      rawScen.category ||
        existingScenario?.category ||
        cleanedNodes.find((n) => n.config?.topicCategory)?.config?.topicCategory ||
        'Автопостинг'
    ).trim()
  );

  const shouldForceDisableUnconfiguredWebhook = Boolean(webhookTrigNode && !validWebhookChan);
  const finalScenario: Scenario = {
    id:
      mode === 'edit' && existingScenario?.id
        ? existingScenario.id
        : `scen_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    userId: cleanUserId,
    name: finalName,
    description: sanitizeProseNoCaps(
      String(rawScen.description || existingScenario?.description || taskText.slice(0, 180)).trim()
    ),
    category: finalCategory,
    topicCategory: finalCategory,
    enabled: shouldForceDisableUnconfiguredWebhook ? false : existingScenario ? existingScenario.enabled !== false : true,
    schedule: humanSched,
    targetChannels: channels,
    messageFormat: activeFormat,
    steps: existingScenario?.steps || [],
    nodes: cleanedNodes,
    edges: finalEdges,
    workflowLayout: existingScenario?.workflowLayout || 'canvas',
    testResults: mode === 'edit' ? existingScenario?.testResults || {} : {},
    createdAt: existingScenario?.createdAt || new Date().toISOString()
  };

  // Compute human-friendly step diffs
  const prevNodes = mode === 'edit' && existingScenario?.nodes ? existingScenario.nodes : [];
  const prevById = new Map(prevNodes.map((n) => [n.id, n]));
  const nextIdSet = new Set(cleanedNodes.map((n) => n.id));

  const stepDiffs: IirkaStepDiff[] = cleanedNodes.map((n) => {
    if (mode === 'create' || !prevById.has(n.id)) {
      return {
        nodeId: n.id,
        nodeType: n.type,
        title: n.title,
        subtitle: n.subtitle || '',
        status: 'added',
        cost: n.cost
      };
    }
    const oldNode = prevById.get(n.id)!;
    const oldSig = JSON.stringify({ type: oldNode.type, title: oldNode.title, cfg: oldNode.config || {} });
    const newSig = JSON.stringify({ type: n.type, title: n.title, cfg: n.config || {} });
    return {
      nodeId: n.id,
      nodeType: n.type,
      title: n.title,
      subtitle: n.subtitle || '',
      status: oldSig === newSig ? 'unchanged' : 'modified',
      cost: n.cost
    };
  });

  if (mode === 'edit') {
    prevNodes.forEach((oldN) => {
      if (!nextIdSet.has(oldN.id)) {
        stepDiffs.push({
          nodeId: oldN.id,
          nodeType: oldN.type,
          title: oldN.title,
          subtitle: oldN.subtitle || 'Удален из цепочки',
          status: 'removed',
          cost: 0
        });
      }
    });
  }

  const rawSummary = sanitizeProseNoCaps(
    String(
      rawAiPayload?.assistantSummary ||
        (mode === 'edit'
          ? `Иирка обновила сценарий «${finalName}» и проверила совместимость всех шагов.`
          : `Иирка создала сценарий «${finalName}» (${activeFormat === 'rich' ? 'Rich' : 'v2'}) из ${cleanedNodes.length} шагов.`)
    ).trim()
  );

  const rawHighlights: string[] = Array.isArray(rawAiPayload?.highlights)
    ? rawAiPayload.highlights
        .map((h: any) => sanitizeProseNoCaps(String(h || '').trim()))
        .filter(Boolean)
        .slice(0, 5)
    : [];

  if (autoFixResult.appliedFixes.length > 0) {
    autoFixResult.appliedFixes.forEach((fixMsg) => {
      if (rawHighlights.length < 6 && !rawHighlights.includes(fixMsg)) {
        rawHighlights.push(sanitizeProseNoCaps(fixMsg));
      }
    });
  }

  if (rawHighlights.length === 0) {
    rawHighlights.push(
      `Формат цепочки: ${activeFormat === 'rich' ? 'Rich' : 'v2'} (${cleanedNodes.length} шагов)`,
      `Расписание: ${humanSched}`,
      `Стоимость одного запуска: ${estimatedRunCost} Иирок`
    );
  }

  return {
    assistantSummary: rawSummary,
    highlights: rawHighlights,
    estimatedRunCost,
    scenario: finalScenario,
    stepDiffs
  };
}
