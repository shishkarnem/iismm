import type { Scenario, WorkflowNode } from '../../types';

export type ScenarioStoredFormat = 'auto' | 'v2' | 'rich';

export function hasFormatBranchFilter(nodes?: WorkflowNode[]): boolean {
  if (!Array.isArray(nodes)) return false;
  return nodes.some(
    (n) =>
      n.type === 'logic_filter' &&
      (n.config?.filterCondition === 'message_format_is' ||
        (Array.isArray(n.config?.conditionRules) &&
          n.config.conditionRules.some((r: any) => r?.field === 'message_format_is')))
  );
}

export function getScenarioStoredFormat(scen?: Scenario | null): ScenarioStoredFormat {
  if (!scen) return 'v2';
  const nodes = Array.isArray(scen.nodes) ? scen.nodes : [];
  if (hasFormatBranchFilter(nodes)) return 'auto';

  const trigWh = nodes.find((n) => n.type === 'trigger_telegram_webhook');
  const trigRss = nodes.find((n) => n.type === 'trigger_rss_feed');
  const rwNode = nodes.find((n) => n.type === 'ai_rewrite' && n.enabled !== false);
  const textNode = nodes.find((n) => n.type === 'ai_generate_text' && n.enabled !== false);

  const candidates = [
    trigWh?.config?.outputFormatMode,
    trigRss?.config?.rssOutputFormat ?? trigRss?.config?.outputFormatMode,
    rwNode?.config?.messageFormat,
    textNode?.config?.messageFormat,
    scen.messageFormat
  ];

  for (const cand of candidates) {
    const clean = String(cand || '').trim().toLowerCase();
    if (clean === 'auto') return 'auto';
    if (clean === 'rich') return 'rich';
    if (clean === 'v2') return 'v2';
  }
  return 'v2';
}

export function syncScenarioNodesFormatMode(
  nodes: WorkflowNode[],
  nextMode: ScenarioStoredFormat
): WorkflowNode[] {
  const isDualBranch = hasFormatBranchFilter(nodes);
  return (nodes || []).map((n) => {
    if (!n) return n;
    if (n.type === 'trigger_telegram_webhook') {
      return {
        ...n,
        config: { ...(n.config || {}), outputFormatMode: nextMode }
      };
    }
    if (n.type === 'trigger_rss_feed') {
      return {
        ...n,
        config: { ...(n.config || {}), rssOutputFormat: nextMode }
      };
    }
    if (!isDualBranch && (n.type === 'ai_rewrite' || n.type === 'ai_generate_text')) {
      return {
        ...n,
        config: { ...(n.config || {}), messageFormat: nextMode }
      };
    }
    if (!isDualBranch && (n.type === 'publish_post' || n.type === 'save_draft')) {
      return {
        ...n,
        config: { ...(n.config || {}), messageFormat: nextMode }
      };
    }
    return n;
  });
}

export function formatScenarioFormatLabel(
  storedFmt: ScenarioStoredFormat,
  opts?: { isRss?: boolean }
): string {
  if (storedFmt === 'auto') {
    return opts?.isRss ? 'Авто (v2 для Rss)' : 'Авто (Rich / v2)';
  }
  return storedFmt === 'rich' ? 'Формат Rich' : 'Формат v2';
}
