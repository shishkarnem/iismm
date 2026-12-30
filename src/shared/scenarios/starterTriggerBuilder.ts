import { Scenario, WorkflowNode } from '../../types';
import { pickRandomMorningTimeMsk } from '../../utils/schedule/morningTimeRandomizer';
import { toFiniteCoord } from './scenarioGraphLayoutRepair';

export type StarterTriggerType =
  | 'trigger_schedule'
  | 'trigger_manual'
  | 'trigger_telegram_webhook'
  | 'trigger_rss_feed'
  | 'trigger_ok_group';

export interface StarterTriggerOption {
  type: StarterTriggerType;
  title: string;
  shortLabel: string;
  description: string;
  badge: string;
}

export const STARTER_TRIGGER_OPTIONS: StarterTriggerOption[] = [
  {
    type: 'trigger_schedule',
    title: 'Запуск по расписанию',
    shortLabel: 'По расписанию',
    description: 'Автоматический старт по дням недели, времени или интервалу с кроном.',
    badge: 'Крон'
  },
  {
    type: 'trigger_telegram_webhook',
    title: 'Парсер Telegram-канала',
    shortLabel: 'Парсер канала',
    description: 'Мгновенный запуск при новом посте из Telegram-канала через бота @iismmAI.',
    badge: 'Вебхук'
  },
  {
    type: 'trigger_rss_feed',
    title: 'Внешняя Rss-лента',
    shortLabel: 'Rss-лента',
    description: 'Сбор свежих новостей и статей с полным текстом из Rss / Atom-источников.',
    badge: 'Rss'
  },
  {
    type: 'trigger_ok_group',
    title: 'Мониторинг группы Одноклассников',
    shortLabel: 'Группа OK.ru',
    description: 'Автоматический запуск при появлении нового поста в группе OK.ru для пересылки в Telegram или ВК.',
    badge: 'OK.ru'
  },
  {
    type: 'trigger_manual',
    title: 'Ручной запуск',
    shortLabel: 'Вручную',
    description: 'Свободный старт цепочки по нажатию кнопки запуска в редакторе.',
    badge: 'Кнопка'
  }
];

export function isStarterTriggerType(nodeType?: string | null): nodeType is StarterTriggerType {
  return (
    nodeType === 'trigger_schedule' ||
    nodeType === 'trigger_manual' ||
    nodeType === 'trigger_telegram_webhook' ||
    nodeType === 'trigger_rss_feed' ||
    nodeType === 'trigger_ok_group'
  );
}

export function buildDefaultStarterNodePayload(
  type: StarterTriggerType,
  preferredMorningTime?: string
): {
  title: string;
  subtitle: string;
  scheduleLabel: string;
  config: Record<string, any>;
} {
  const morningTime = preferredMorningTime || pickRandomMorningTimeMsk();

  if (type === 'trigger_telegram_webhook') {
    return {
      title: 'Парсер Telegram-канала (вебхук)',
      subtitle: 'Вебхук @iismmAI • укажите канал-источник',
      scheduleLabel: 'Вебхук Telegram-парсера (@iismmAI)',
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
    };
  }

  if (type === 'trigger_rss_feed') {
    return {
      title: 'Внешняя Rss-лента (триггер)',
      subtitle: 'Rss (1 ист.) • Каждые 5 мин. · 1 шт.',
      scheduleLabel: 'Rss-лента (каждые 5 мин.)',
      config: {
        rssUrls: ['https://lenta.ru/rss/news/russia'],
        rssTriggerMode: 'on_update',
        rssCheckIntervalMinutes: 5,
        rssCronDays: [1, 2, 3, 4, 5, 6, 7],
        rssCronTimes: [morningTime],
        rssItemsCount: 1,
        rssDigestCombine: false,
        rssDedupScope: 'per_scenario',
        rssMaxAgeHours: 72,
        rssIncludeKeywords: '',
        rssExcludeKeywords: '',
        rssReuploadMedia: true,
        rssFields: {
          title: true,
          description: true,
          pubDate: false,
          link: false,
          media: true,
          authorCategory: false
        }
      }
    };
  }

  if (type === 'trigger_ok_group') {
    return {
      title: 'Парсер группы Одноклассников',
      subtitle: 'Мониторинг OK.ru • каждые 10 мин.',
      scheduleLabel: 'Мониторинг группы OK.ru (каждые 10 мин.)',
      config: {
        okSourceGroupId: '',
        okSourceTargetId: '',
        okPollIntervalMinutes: 10
      }
    };
  }

  if (type === 'trigger_manual') {
    return {
      title: 'Ручной запуск',
      subtitle: 'Триггеры запуска',
      scheduleLabel: 'Ручной запуск по кнопке',
      config: {}
    };
  }

  return {
    title: 'Запуск по расписанию',
    subtitle: `Ежедневно в ${morningTime} (Мск)`,
    scheduleLabel: `Ежедневно в ${morningTime} (Мск)`,
    config: {
      cronInterval: 'daily',
      cronTime: morningTime,
      cronDays: [1, 2, 3, 4, 5, 6, 7],
      sleepMode: false,
      sleepStartTime: '23:00',
      sleepEndTime: '08:00'
    }
  };
}

export function createReplacedStarterNode(
  existingNode: WorkflowNode,
  nextType: StarterTriggerType,
  preferredMorningTime?: string
): { node: WorkflowNode; scheduleLabel: string } {
  const payload = buildDefaultStarterNodePayload(nextType, preferredMorningTime);
  return {
    node: {
      id: existingNode.id,
      type: nextType,
      title: payload.title,
      subtitle: payload.subtitle,
      x: toFiniteCoord(existingNode.x, 320),
      y: toFiniteCoord(existingNode.y, 40),
      enabled: existingNode.enabled !== false,
      cost: 0,
      isUnderDevelopment: false,
      config: payload.config
    },
    scheduleLabel: payload.scheduleLabel
  };
}

export function buildEmptyStarterScenarioWorkflow(params: {
  name?: string;
  category?: string;
  targetChannels?: string[];
  format?: 'v2' | 'rich';
  starterTriggerType?: StarterTriggerType;
}): Scenario {
  const fmt: 'v2' | 'rich' = params.format === 'rich' ? 'rich' : 'v2';
  const triggerType: StarterTriggerType = isStarterTriggerType(params.starterTriggerType)
    ? params.starterTriggerType
    : 'trigger_schedule';
  const payload = buildDefaultStarterNodePayload(triggerType);
  const targetChs = Array.isArray(params.targetChannels) ? params.targetChannels.filter(Boolean) : [];
  const category = String(params.category || 'Личный опыт и наблюдения').trim() || 'Личный опыт и наблюдения';
  const name = String(params.name || 'Пустой сценарий').trim() || 'Пустой сценарий';

  const starterNode: WorkflowNode = {
    id: `node_${Date.now()}_start`,
    type: triggerType,
    title: payload.title,
    subtitle: payload.subtitle,
    x: 320,
    y: 40,
    enabled: true,
    cost: 0,
    config: payload.config
  };

  return {
    id: `scen_${Date.now()}`,
    name,
    description: `Пустой сценарий (${fmt === 'rich' ? 'Rich' : 'v2'}) со стартовым блоком «${payload.title}»`,
    category,
    topicCategory: category,
    enabled: triggerType !== 'trigger_telegram_webhook',
    schedule: payload.scheduleLabel,
    targetChannels: targetChs,
    messageFormat: fmt,
    steps: [],
    nodes: [starterNode],
    edges: [],
    testResults: {},
    workflowLayout: 'canvas',
    createdAt: new Date().toISOString()
  };
}
