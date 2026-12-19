import { Scenario, Channel } from '../../../types';
import { SCENARIO_HUMAN_TEMPLATES } from '../../../shared/humanPrompts/scenarioAndOnboardingSeed';
import {
  HUMAN_POST_STYLES,
  HUMAN_RICH_POST_STYLES,
  type GenerationTemplateItem
} from '../../../shared/humanPrompts/postAndStructureTemplates';
import { buildScenarioWorkflowFromDbTemplate } from '../../../shared/museRobotCarouselWorkflow';
import { getChannelCanonicalValue } from '../../../utils/telegram/channelCanonicalizer';
import {
  buildEmptyStarterScenarioWorkflow,
  StarterTriggerType
} from '../../../shared/scenarios/starterTriggerBuilder';

type ScenarioImageFn =
  | 'func_829'
  | 'func_787'
  | 'func_621'
  | 'func_826'
  | 'func_818'
  | 'func_791';
function normalizeFnMode(v: unknown): ScenarioImageFn {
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
  aspectRatio?: string;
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
    postStyleId: String(cfg.postStyleId || 'none'),
    layoutPreset: String(
      format === 'rich'
        ? cfg.richLayoutPreset || 'none'
        : cfg.v2LayoutPreset ?? 'none'
    ),
    visualStylePrompt: String(
      cfg.visualStylePrompt || 'Живая естественная фотография в тёплом свете без пластикового глянца'
    ),
    functionMode: normalizeFnMode(cfg.functionMode),
    aspectRatio: typeof cfg.aspectRatio === 'string' ? cfg.aspectRatio : undefined,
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
  customTemplateOverride?: Partial<GenerationTemplateItem> | { title?: string; prompt?: string } | null,
  starterOptions?: { starterMode?: 'template' | 'empty'; starterTriggerType?: StarterTriggerType }
): Scenario {
  const fallbackChannel = channels[0] ? getChannelCanonicalValue(channels[0]) : '';
  const targetChs =
    Array.isArray(selectedChannelIds) && selectedChannelIds.length > 0
      ? selectedChannelIds
      : fallbackChannel
      ? [fallbackChannel]
      : [];

  if (starterOptions?.starterMode === 'empty') {
    return buildEmptyStarterScenarioWorkflow({
      name,
      category,
      targetChannels: targetChs,
      format,
      starterTriggerType: starterOptions.starterTriggerType
    });
  }

  const isExplicitNone = !templateId || templateId === 'none';

  // Prefer the exact DB template object passed from the UI catalog
  let dbTpl: Partial<GenerationTemplateItem> | null = customTemplateOverride
    ? { ...customTemplateOverride }
    : null;

  if (!dbTpl && !isExplicitNone) {
    const fallbackSeed =
      SCENARIO_HUMAN_TEMPLATES.find((t) => t.id === templateId) || null;
    if (fallbackSeed) {
      dbTpl = { ...fallbackSeed };
    }
  }

  const effectiveTplId = isExplicitNone
    ? undefined
    : String((dbTpl as any)?.id || templateId || '').trim() || undefined;
  const cfg = (
    dbTpl && 'configJson' in dbTpl && dbTpl.configJson && typeof dbTpl.configJson === 'object'
      ? dbTpl.configJson
      : {}
  ) as Record<string, any>;

  const styleId = String(cfg.postStyleId || '').trim();
  const matchedStyle =
    styleId && styleId !== 'none'
      ? HUMAN_POST_STYLES.find((s) => s.id === styleId) ||
        HUMAN_RICH_POST_STYLES.find((s) => s.id === styleId) ||
        null
      : null;

  const built = buildScenarioWorkflowFromDbTemplate({
    name: name || undefined,
    category: category || 'Личный опыт и наблюдения',
    targetChannels: targetChs,
    format,
    templateId: effectiveTplId,
    dbTemplate: dbTpl
      ? {
          id: effectiveTplId,
          category: (dbTpl as any).category,
          title: dbTpl.title,
          description: (dbTpl as any).description,
          prompt: dbTpl.prompt,
          configJson: cfg
        }
      : null,
    matchedStyle: matchedStyle
      ? { id: matchedStyle.id, title: matchedStyle.title, prompt: matchedStyle.prompt }
      : null
  });

  const hasUnconfiguredParserWebhook = built.nodes.some((n) => {
    if (n.type !== 'trigger_telegram_webhook' || n.enabled === false) return false;
    const chList = Array.isArray(n.config?.sourceParserChannels) ? n.config.sourceParserChannels.filter(Boolean) : [];
    const ch = String(n.config?.sourceParserChannel || '').trim();
    return chList.length === 0 && (!ch || ch === '*');
  });

  return {
    id: `scen_${Date.now()}`,
    templateId: built.templateId,
    name: built.name,
    description: built.description,
    category: category || 'Личный опыт и наблюдения',
    topicCategory: category || 'Личный опыт и наблюдения',
    enabled: !hasUnconfiguredParserWebhook,
    schedule: built.schedule,
    targetChannels: targetChs,
    messageFormat: built.messageFormat,
    steps: [],
    nodes: built.nodes,
    edges: built.edges,
    testResults: {},
    workflowLayout: 'canvas',
    createdAt: new Date().toISOString()
  };
}
