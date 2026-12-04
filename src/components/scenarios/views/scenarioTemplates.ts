import { Scenario, Channel, WorkflowNode, WorkflowEdge } from '../../../types';
import { SCENARIO_HUMAN_TEMPLATES } from '../../../shared/humanPrompts/scenarioAndOnboardingSeed';
import { HUMAN_POST_STYLES } from '../../../shared/humanPrompts/postAndStructureTemplates';

type ScenarioImageFn = 'func_787' | 'func_621' | 'func_784' | 'func_791';
function normalizeFnMode(v: unknown): ScenarioImageFn {
  if (v === 'func_787' || v === 'func_621' || v === 'func_784' || v === 'func_791') return v;
  return 'func_621';
}

export interface ScenarioStarterTemplate {
  id: string;
  format: 'v2' | 'rich';
  title: string;
  description: string;
  prompt: string;
  badge: string;
  postStyleId: string;
  layoutPreset: string;
  visualStylePrompt: string;
  functionMode: ScenarioImageFn;
  maxChars: number;
}

export const SCENARIO_STARTER_TEMPLATES: ScenarioStarterTemplate[] = SCENARIO_HUMAN_TEMPLATES.map((tpl) => {
  const cfg = tpl.configJson || {};
  const format: 'v2' | 'rich' = cfg.format === 'rich' || tpl.category === 'scenario_rich' ? 'rich' : 'v2';
  return {
    id: tpl.id,
    format,
    title: tpl.title,
    description: tpl.description,
    prompt: tpl.prompt,
    badge: String(cfg.badge || (format === 'rich' ? 'Живой Rich' : 'Живой v2')),
    postStyleId: String(cfg.postStyleId || 'life_incident'),
    layoutPreset: String(
      format === 'rich'
        ? cfg.richLayoutPreset || 'editorial_longread'
        : cfg.v2LayoutPreset ?? 'magazine_v2'
    ),
    visualStylePrompt: String(
      cfg.visualStylePrompt || 'Живая естественная фотография в тёплом свете без пластикового глянца'
    ),
    functionMode: normalizeFnMode(cfg.functionMode),
    maxChars: Number(cfg.maxChars || (format === 'rich' ? 5200 : 1000))
  };
});

export function createDefaultWorkflow(
  name: string,
  category: string,
  channels: Channel[],
  format: 'v2' | 'rich' = 'v2',
  templateId?: string,
  selectedChannelIds?: string[],
  customTemplateOverride?: { title?: string; prompt?: string }
): Scenario {
  const fallbackChannel = (channels[0] as any)?.channel_id || channels[0]?.username || '';
  const targetChs =
    Array.isArray(selectedChannelIds) && selectedChannelIds.length > 0
      ? selectedChannelIds
      : fallbackChannel
      ? [fallbackChannel]
      : [];
  const primaryCh = targetChs[0] || '';
  const cat = category || 'Личный опыт и наблюдения';

  const starter =
    SCENARIO_STARTER_TEMPLATES.find((t) => t.id === templateId && t.format === format) ||
    SCENARIO_STARTER_TEMPLATES.find((t) => t.id === templateId) ||
    SCENARIO_STARTER_TEMPLATES.find((t) => t.format === format) ||
    SCENARIO_STARTER_TEMPLATES[0];

  const matchedStyle =
    HUMAN_POST_STYLES.find((s) => s.id === starter.postStyleId) || HUMAN_POST_STYLES[0];
  const styleLabel = matchedStyle.title;
  const stylePromptText = customTemplateOverride?.prompt?.trim() || starter.prompt;
  const topicAngleText =
    customTemplateOverride?.title?.trim() ||
    starter.description ||
    'Живая история из практики автора с честными выводами';
  const defaultBotLink = primaryCh.startsWith('@')
    ? `https://t.me/${primaryCh.slice(1)}`
    : 'https://t.me/IIrkiBot';

  let nodes: WorkflowNode[] = [];
  let edges: WorkflowEdge[] = [];

  if (
    format === 'rich' &&
    (templateId === 'rich_parts_pipeline' || templateId === 'rich_comic_chapters')
  ) {
    const isComic = templateId === 'rich_comic_chapters';
    nodes = [
      {
        id: 'node_trigger',
        type: 'trigger_schedule',
        title: 'Запуск по расписанию',
        subtitle: 'Ежедневно • 10:00',
        x: 320,
        y: 35,
        enabled: true,
        cost: 0,
        config: { cronInterval: 'daily', cronTime: '10:00', cronDays: [1, 2, 3, 4, 5, 6, 7] }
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
        subtitle: `Rich • до ${starter.maxChars} симв.`,
        x: 320,
        y: 375,
        enabled: true,
        cost: 1,
        config: {
          postStyle: styleLabel,
          postStyleId: matchedStyle.id,
          styleDesc: matchedStyle.prompt,
          scenarioId: starter.id,
          messageFormat: 'rich',
          maxChars: starter.maxChars,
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
          promptVisualStyle: starter.visualStylePrompt,
          inputScope: 'upstream',
          handoffMode: 'parts_stream'
        }
      },
      {
        id: 'node_part_img',
        type: 'rich_part_image',
        title: isComic ? 'Комикс-кадр к каждой сцене' : 'Картинка к каждой главе',
        subtitle: `${starter.functionMode.replace('func_', '')} • по 1 фото к частям`,
        x: 320,
        y: 885,
        enabled: true,
        cost: 15,
        config: {
          applyToParts: 'all',
          partVisualPosition: 'after_heading',
          functionMode: starter.functionMode,
          styleHint: starter.visualStylePrompt,
          imageCount: 1,
          mediaType: 'photo',
          aspectRatio: isComic ? '4:5' : '16:9',
          size: '1024x1024',
          quality: 'auto',
          output_format: 'png'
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
          postStyleId: matchedStyle.id,
          postStyle: styleLabel,
          scenarioId: starter.id,
          richLayoutPreset: starter.layoutPreset || 'step_by_step_guide',
          maxCharsRich: starter.maxChars,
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
          styleId: matchedStyle.id,
          styleTitle: styleLabel,
          structureId: starter.layoutPreset,
          scenarioId: starter.id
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
        subtitle: 'Ежедневно • 10:00',
        x: 320,
        y: 40,
        enabled: true,
        cost: 0,
        config: { cronInterval: 'daily', cronTime: '10:00', cronDays: [1, 2, 3, 4, 5, 6, 7] }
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
        subtitle: `Rich • до ${starter.maxChars} симв.`,
        x: 165,
        y: 395,
        enabled: true,
        cost: 1,
        config: {
          postStyle: styleLabel,
          postStyleId: matchedStyle.id,
          styleDesc: matchedStyle.prompt,
          scenarioId: starter.id,
          messageFormat: 'rich',
          maxChars: starter.maxChars,
          userPrompt: `${stylePromptText}\n\nТема: «{{topic}}». Пиши от первого лица живым языком, с реальными деталями и без ИИ-штампов.`
        }
      },
      {
        id: 'node_image',
        type: 'ai_generate_image',
        title: 'Генерация обложки',
        subtitle: `${starter.functionMode.replace('func_', '')} • Атмосферная обложка • 1 фото`,
        x: 475,
        y: 395,
        enabled: true,
        cost: 12,
        config: {
          functionMode: starter.functionMode,
          promptMode: 'auto_context',
          styleHint: starter.visualStylePrompt,
          messageFormat: 'rich',
          imageCount: 1,
          mediaType: 'photo',
          aspectRatio: '16:9',
          size: '1024x1024',
          quality: 'auto',
          output_format: 'png'
        }
      },
      {
        id: 'node_beauty',
        type: 'format_beauty_post',
        title: 'Красивое оформление поста',
        subtitle: 'Rich • Заголовок темы • Нейростиль • 1 Иирка',
        x: 320,
        y: 575,
        enabled: true,
        cost: 1,
        config: {
          formattingEngine: 'ai_stylist',
          includeTopicHeading: true,
          headingDecor: 'pin',
          topicHeadingTemplate: '{{topic}}',
          postStyleId: matchedStyle.id,
          postStyle: styleLabel,
          scenarioId: starter.id,
          richLayoutPreset: starter.layoutPreset || 'editorial_longread',
          maxCharsRich: starter.maxChars,
          richUseSubheadings: true,
          richUseBoldItalic: true,
          richUseBlockquote: true,
          richUseChecklist: true,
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
          styleId: matchedStyle.id,
          styleTitle: styleLabel,
          structureId: starter.layoutPreset,
          scenarioId: starter.id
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
    const useDeepHistory = templateId === 'v2_deep_history';
    const isLightNoBeauty = templateId === 'v2_light_no_beauty';
    const topicNodeId = useDeepHistory ? 'node_topic' : 'node_topic_fast';
    const v2Preset = isLightNoBeauty ? 'none' : starter.layoutPreset || 'magazine_v2';

    nodes = [
      {
        id: 'node_trigger',
        type: 'trigger_schedule',
        title: 'Запуск по расписанию',
        subtitle: 'Ежедневно • 10:00',
        x: 320,
        y: 40,
        enabled: true,
        cost: 0,
        config: { cronInterval: 'daily', cronTime: '10:00', cronDays: [1, 2, 3, 4, 5, 6, 7] }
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
        title: isLightNoBeauty ? 'Генератор текста v2 (1 шаг)' : 'Генератор текста и оформления v2',
        subtitle: isLightNoBeauty
          ? `Только текст v2 (1 шаг) • до ${starter.maxChars} симв.`
          : `Текст + ИИ-оформление v2 (2 шага) • до ${starter.maxChars} симв.`,
        x: 165,
        y: 395,
        enabled: true,
        cost: isLightNoBeauty ? 1 : 2,
        config: {
          postStyle: styleLabel,
          postStyleId: matchedStyle.id,
          styleDesc: matchedStyle.prompt,
          stylePromptOverride: stylePromptText,
          scenarioId: starter.id,
          messageFormat: 'v2',
          maxChars: starter.maxChars,
          includeTopicHeading: true,
          headingDecor: 'sparkle',
          topicHeadingTemplate: '{{topic}}',
          v2BeautyEnabled: !isLightNoBeauty,
          v2LayoutPreset: v2Preset,
          v2UseBoldAccents: !isLightNoBeauty,
          v2UseItalicLead: !isLightNoBeauty,
          v2UseMonospace: false,
          v2UseBlockquote: !isLightNoBeauty,
          v2UseEmojiBullets: !isLightNoBeauty,
          userPrompt: `${stylePromptText}\n\nТема: «{{topic}}». Пиши от своего лица как живой автор канала, без канцелярита и штампов.`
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
          promptVisualStyle: starter.visualStylePrompt,
          inputScope: 'upstream',
          handoffMode: 'summary'
        }
      },
      {
        id: 'node_image',
        type: 'ai_generate_image',
        title: 'Генерация картинки',
        subtitle: `${starter.functionMode.replace('func_', '')} • Живая иллюстрация • 1 фото`,
        x: 475,
        y: 570,
        enabled: true,
        cost: 12,
        config: {
          functionMode: starter.functionMode,
          promptMode: 'auto_context',
          styleHint: starter.visualStylePrompt,
          messageFormat: 'v2',
          imageCount: 1,
          mediaType: 'photo',
          aspectRatio: '16:9',
          size: '1024x1024',
          quality: 'auto',
          output_format: 'png'
        }
      },
      ...((useDeepHistory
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
        y: useDeepHistory ? 920 : 745,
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
          styleId: matchedStyle.id,
          styleTitle: styleLabel,
          structureId: v2Preset,
          scenarioId: starter.id
        }
      }
    ];

    edges = useDeepHistory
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

  return {
    id: `scen_${Date.now()}`,
    name: name || starter.title || 'Живой авторский автопостинг',
    description: starter.description,
    category: cat,
    topicCategory: cat,
    enabled: true,
    schedule: 'Ежедневно в 10:00',
    targetChannels: targetChs,
    messageFormat: format,
    steps: [],
    nodes,
    edges,
    testResults: {},
    workflowLayout: 'canvas',
    createdAt: new Date().toISOString()
  };
}
