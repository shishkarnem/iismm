import type { WorkflowEdge, WorkflowNode, Scenario } from '../../types';

export function isV2AlbumNode(node?: Partial<WorkflowNode> | null): boolean {
  if (!node || node.enabled === false) return false;
  const cfg = node.config || {};
  if (node.type === 'v2_media_attachment') {
    const kind = String(cfg.v2AttachmentKind || cfg.mediaType || '').toLowerCase();
    return kind === 'album';
  }
  if (
    node.type === 'ai_generate_image' ||
    node.type === 'ai_generate_image_with_text' ||
    node.type === 'ai_generate_image_free' ||
    node.type === 'ai_generate_image_no_text'
  ) {
    const mediaType = String(cfg.mediaType || '').toLowerCase();
    const count = Number(cfg.imageCount || 1);
    return mediaType === 'album' || count > 1;
  }
  if (node.type === 'format_media') {
    const mediaType = String(cfg.mediaType || '').toLowerCase();
    const urlsCount = Array.isArray(cfg.imageUrls) ? cfg.imageUrls.filter(Boolean).length : 0;
    return mediaType === 'album' || urlsCount > 1;
  }
  return false;
}

export function resolveScenarioFormatSafe(scenario?: Partial<Scenario> | null): 'v2' | 'rich' {
  if (!scenario) return 'v2';
  if (scenario.messageFormat === 'rich') return 'rich';
  if (scenario.messageFormat === 'v2') return 'v2';
  const nodes = scenario.nodes || [];
  const hasRichOnlyNode = nodes.some((n) =>
    [
      'rich_split_parts',
      'rich_part_image',
      'rich_part_slideshow',
      'rich_part_collage',
      'rich_assemble_post',
      'format_beauty_post'
    ].includes(n.type)
  );
  if (hasRichOnlyNode) return 'rich';
  const textNode = nodes.find((n) => n.type === 'ai_generate_text');
  if (textNode?.config?.messageFormat === 'rich') return 'rich';
  return 'v2';
}

export function isV2AlbumScenario(
  scenarioOrNodes?: Partial<Scenario> | WorkflowNode[] | null,
  explicitFormat?: 'v2' | 'rich'
): boolean {
  if (!scenarioOrNodes) return false;
  const nodes = Array.isArray(scenarioOrNodes)
    ? scenarioOrNodes
    : scenarioOrNodes.nodes || [];
  const fmt =
    explicitFormat ||
    (Array.isArray(scenarioOrNodes) ? 'v2' : resolveScenarioFormatSafe(scenarioOrNodes));
  if (fmt !== 'v2') return false;
  return nodes.some((n) => isV2AlbumNode(n));
}

/**
 * Telegram Bot API `sendMediaGroup` does not accept `reply_markup` (inline keyboards).
 * When a V2 workflow uses an album attachment, removes any `format_inline_buttons` node
 * and cleanly bridges edges (`incoming source -> outgoing target`).
 */
export function stripInlineButtonsFromV2AlbumGraph(
  nodes: WorkflowNode[],
  edges: WorkflowEdge[],
  format?: 'v2' | 'rich'
): { nodes: WorkflowNode[]; edges: WorkflowEdge[]; removedCount: number } {
  if (!isV2AlbumScenario(nodes, format || 'v2')) {
    return { nodes, edges, removedCount: 0 };
  }

  const buttonNodeIds = new Set(
    (nodes || []).filter((n) => n.type === 'format_inline_buttons').map((n) => n.id)
  );
  if (buttonNodeIds.size === 0) {
    return { nodes, edges, removedCount: 0 };
  }

  const nextNodes = (nodes || []).filter((n) => !buttonNodeIds.has(n.id));
  const rawEdges = Array.isArray(edges) ? edges : [];
  const bridgedEdges: WorkflowEdge[] = [];
  const seenPairs = new Set<string>();

  const pushUniqueEdge = (edge: WorkflowEdge) => {
    if (!edge.sourceNodeId || !edge.targetNodeId) return;
    if (edge.sourceNodeId === edge.targetNodeId) return;
    if (buttonNodeIds.has(edge.sourceNodeId) || buttonNodeIds.has(edge.targetNodeId)) return;
    const key = `${edge.sourceNodeId}::${edge.targetNodeId}::${edge.branch || 'default'}`;
    if (seenPairs.has(key)) return;
    seenPairs.add(key);
    bridgedEdges.push(edge);
  };

  for (const e of rawEdges) {
    if (!buttonNodeIds.has(e.sourceNodeId) && !buttonNodeIds.has(e.targetNodeId)) {
      pushUniqueEdge(e);
    }
  }

  buttonNodeIds.forEach((btnId) => {
    const incoming = rawEdges.filter((e) => e.targetNodeId === btnId);
    const outgoing = rawEdges.filter((e) => e.sourceNodeId === btnId);

    for (const inEdge of incoming) {
      let srcId = inEdge.sourceNodeId;
      let resolvedTargets = outgoing.map((o) => o.targetNodeId);
      while (buttonNodeIds.has(srcId)) {
        const prev = rawEdges.find((e) => e.targetNodeId === srcId);
        if (!prev) break;
        srcId = prev.sourceNodeId;
      }
      if (buttonNodeIds.has(srcId)) continue;

      const resolvedNonBtnTargets: string[] = [];
      const queue = [...resolvedTargets];
      const visited = new Set<string>();
      while (queue.length > 0) {
        const cur = queue.shift()!;
        if (visited.has(cur)) continue;
        visited.add(cur);
        if (buttonNodeIds.has(cur)) {
          rawEdges
            .filter((e) => e.sourceNodeId === cur)
            .forEach((e) => queue.push(e.targetNodeId));
        } else {
          resolvedNonBtnTargets.push(cur);
        }
      }

      for (const dstId of resolvedNonBtnTargets) {
        pushUniqueEdge({
          id: `edge_bypass_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          sourceNodeId: srcId,
          targetNodeId: dstId,
          branch: inEdge.branch || 'default'
        });
      }
    }
  });

  return { nodes: nextNodes, edges: bridgedEdges, removedCount: buttonNodeIds.size };
}
