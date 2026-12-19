import { WorkflowEdge, WorkflowNode } from '../../types';

export const SCENARIO_CARD_WIDTH = 270;
export const SCENARIO_CARD_HEIGHT = 142;
export const SCENARIO_LAYOUT_GAP_X = 310;
export const SCENARIO_LAYOUT_GAP_Y = 185;
export const SCENARIO_LAYOUT_CENTER_X = 320;
export const SCENARIO_LAYOUT_TOP_Y = 40;
export const SCENARIO_LAYOUT_MIN_X = 40;

export function isScenarioTriggerNodeType(nodeType?: string | null): boolean {
  return (
    nodeType === 'trigger_schedule' ||
    nodeType === 'trigger_manual' ||
    nodeType === 'trigger_telegram_webhook' ||
    nodeType === 'trigger_rss_feed'
  );
}

export function toFiniteCoord(value: unknown, fallback = 0): number {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : fallback;
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  return fallback;
}

export function hasFiniteNodeCoords(node?: Partial<WorkflowNode> | null): boolean {
  if (!node) return false;
  return (
    typeof node.x === 'number' &&
    Number.isFinite(node.x) &&
    typeof node.y === 'number' &&
    Number.isFinite(node.y)
  );
}

export function nodesOverlap(a: Pick<WorkflowNode, 'x' | 'y'>, b: Pick<WorkflowNode, 'x' | 'y'>): boolean {
  const ax = toFiniteCoord(a.x, Number.NaN);
  const ay = toFiniteCoord(a.y, Number.NaN);
  const bx = toFiniteCoord(b.x, Number.NaN);
  const by = toFiniteCoord(b.y, Number.NaN);
  if (!Number.isFinite(ax) || !Number.isFinite(ay) || !Number.isFinite(bx) || !Number.isFinite(by)) {
    return true;
  }
  // Card size is 270x142 + ports; leave safe margin so cards never touch or overlap
  return Math.abs(ax - bx) < 280 && Math.abs(ay - by) < 160;
}

export function hasOverlappingOrInvalidNodes(nodes?: WorkflowNode[] | null): boolean {
  if (!Array.isArray(nodes) || nodes.length === 0) return false;
  for (let i = 0; i < nodes.length; i++) {
    if (!hasFiniteNodeCoords(nodes[i])) return true;
    for (let j = i + 1; j < nodes.length; j++) {
      if (!hasFiniteNodeCoords(nodes[j])) return true;
      if (nodesOverlap(nodes[i], nodes[j])) return true;
    }
  }
  return false;
}

export function findNonOverlappingPosition(
  desiredX: number,
  desiredY: number,
  existingNodes: WorkflowNode[],
  excludeNodeId?: string
): { x: number; y: number } {
  let x = Math.max(SCENARIO_LAYOUT_MIN_X, Math.round(toFiniteCoord(desiredX, SCENARIO_LAYOUT_CENTER_X)));
  const y = Math.max(20, Math.round(toFiniteCoord(desiredY, SCENARIO_LAYOUT_TOP_Y)));
  const others = existingNodes.filter((n) => n && n.id !== excludeNodeId && hasFiniteNodeCoords(n));

  for (let step = 0; step < 30; step++) {
    const collides = others.some((n) => Math.abs(n.x - x) < 285 && Math.abs(n.y - y) < 160);
    if (!collides) break;
    x += SCENARIO_LAYOUT_GAP_X;
  }
  return { x, y };
}

function makeEdgeId(prefix: string, idx: number, existingIds: Set<string>): string {
  const base = `${prefix}_${idx}_${Date.now().toString(36)}`;
  let candidate = base;
  let n = 1;
  while (existingIds.has(candidate)) {
    candidate = `${base}_${n++}`;
  }
  existingIds.add(candidate);
  return candidate;
}

function repairGraphConnectivity(
  nodes: WorkflowNode[],
  edges: WorkflowEdge[],
  opts: { connectOrphans: boolean; connectWhenEmpty: boolean }
): WorkflowEdge[] {
  const nodeIdSet = new Set(nodes.map((n) => n.id));
  const seenPairs = new Set<string>();
  const usedEdgeIds = new Set<string>();

  const activeEdges: WorkflowEdge[] = [];
  for (const e of edges || []) {
    if (!e || !e.sourceNodeId || !e.targetNodeId) continue;
    const srcId = String(e.sourceNodeId);
    const dstId = String(e.targetNodeId);
    if (srcId === dstId || !nodeIdSet.has(srcId) || !nodeIdSet.has(dstId)) continue;
    const branch: 'yes' | 'no' | 'default' =
      e.branch === 'yes' || e.branch === 'no' ? e.branch : 'default';
    const pairKey = `${srcId}->${dstId}:${branch}`;
    if (seenPairs.has(pairKey)) continue;
    seenPairs.add(pairKey);
    const edgeId = e.id && !usedEdgeIds.has(String(e.id))
      ? String(e.id)
      : makeEdgeId('edge', activeEdges.length + 1, usedEdgeIds);
    usedEdgeIds.add(edgeId);
    activeEdges.push({
      id: edgeId,
      sourceNodeId: srcId,
      targetNodeId: dstId,
      branch
    });
  }

  if (nodes.length <= 1) return activeEdges;

  if (activeEdges.length === 0 && (opts.connectWhenEmpty || opts.connectOrphans)) {
    for (let i = 0; i < nodes.length - 1; i++) {
      const src = nodes[i];
      const dst = nodes[i + 1];
      activeEdges.push({
        id: makeEdgeId('edge_seq', i + 1, usedEdgeIds),
        sourceNodeId: src.id,
        targetNodeId: dst.id,
        branch: src.type === 'logic_filter' ? 'yes' : 'default'
      });
    }
    return activeEdges;
  }

  if (!opts.connectOrphans) {
    return activeEdges;
  }

  const inDegree = new Map<string, number>();
  const outDegree = new Map<string, number>();
  nodes.forEach((n) => {
    inDegree.set(n.id, 0);
    outDegree.set(n.id, 0);
  });
  activeEdges.forEach((e) => {
    inDegree.set(e.targetNodeId, (inDegree.get(e.targetNodeId) || 0) + 1);
    outDegree.set(e.sourceNodeId, (outDegree.get(e.sourceNodeId) || 0) + 1);
  });

  // Connect every non-trigger node that lacks an incoming edge to a sensible earlier predecessor
  for (let i = 1; i < nodes.length; i++) {
    const cur = nodes[i];
    if (isScenarioTriggerNodeType(cur.type)) continue;
    if ((inDegree.get(cur.id) || 0) > 0) continue;

    // Prefer earlier non-delivery node with zero outgoing edges, else immediate predecessor (avoiding notify_author)
    let sourceIdx = -1;
    for (let j = i - 1; j >= 0; j--) {
      const cand = nodes[j];
      if (cand.type === 'notify_author') continue;
      if ((outDegree.get(cand.id) || 0) === 0 && cand.type !== 'publish_post') {
        sourceIdx = j;
        break;
      }
    }
    if (sourceIdx < 0) {
      for (let j = i - 1; j >= 0; j--) {
        if (nodes[j].type !== 'notify_author' && (cur.type === 'notify_author' || nodes[j].type !== 'publish_post')) {
          sourceIdx = j;
          break;
        }
      }
    }
    if (sourceIdx < 0) sourceIdx = i - 1;

    const src = nodes[sourceIdx];
    const branch: 'yes' | 'no' | 'default' = src.type === 'logic_filter' ? 'yes' : 'default';
    const pairKey = `${src.id}->${cur.id}:${branch}`;
    if (!seenPairs.has(pairKey)) {
      seenPairs.add(pairKey);
      activeEdges.push({
        id: makeEdgeId('edge_auto', i, usedEdgeIds),
        sourceNodeId: src.id,
        targetNodeId: cur.id,
        branch
      });
      inDegree.set(cur.id, (inDegree.get(cur.id) || 0) + 1);
      outDegree.set(src.id, (outDegree.get(src.id) || 0) + 1);
    }
  }

  // Ensure intermediate content nodes don't terminate as dead-ends while publish_post exists later
  const publishNode = nodes.find((n) => n.type === 'publish_post');
  if (publishNode) {
    const pubIdx = nodes.findIndex((n) => n.id === publishNode.id);
    for (let i = 0; i < pubIdx; i++) {
      const n = nodes[i];
      if (n.type === 'notify_author' || n.type === 'publish_post') continue;
      if ((outDegree.get(n.id) || 0) === 0) {
        const nextNode = nodes[i + 1] || publishNode;
        const branch: 'yes' | 'no' | 'default' = n.type === 'logic_filter' ? 'yes' : 'default';
        const pairKey = `${n.id}->${nextNode.id}:${branch}`;
        if (nextNode.id !== n.id && !seenPairs.has(pairKey)) {
          seenPairs.add(pairKey);
          activeEdges.push({
            id: makeEdgeId('edge_bridge', i, usedEdgeIds),
            sourceNodeId: n.id,
            targetNodeId: nextNode.id,
            branch
          });
          inDegree.set(nextNode.id, (inDegree.get(nextNode.id) || 0) + 1);
          outDegree.set(n.id, (outDegree.get(n.id) || 0) + 1);
        }
      }
    }
  }

  return activeEdges;
}

export function layoutScenarioGraphParallelAware(
  rawNodes: WorkflowNode[],
  rawEdges: WorkflowEdge[],
  options?: {
    autoConnectOrphans?: boolean;
    autoConnectWhenEmpty?: boolean;
  }
): { nodes: WorkflowNode[]; edges: WorkflowEdge[]; repaired: boolean } {
  const nodes = (rawNodes || []).map((n) => ({ ...n }));
  if (nodes.length === 0) {
    return { nodes: [], edges: [], repaired: false };
  }

  const activeEdges = repairGraphConnectivity(nodes, rawEdges || [], {
    connectOrphans: options?.autoConnectOrphans !== false,
    connectWhenEmpty: options?.autoConnectWhenEmpty !== false
  });

  // Longest-path topological layer depth (cycle-safe)
  const inDegree = new Map<string, number>();
  nodes.forEach((n) => inDegree.set(n.id, 0));
  activeEdges.forEach((e) => inDegree.set(e.targetNodeId, (inDegree.get(e.targetNodeId) || 0) + 1));

  const depthMap = new Map<string, number>();
  nodes.forEach((n, idx) => {
    const isRoot = isScenarioTriggerNodeType(n.type) || (inDegree.get(n.id) || 0) === 0 || idx === 0;
    depthMap.set(n.id, isRoot ? 0 : -1);
  });

  for (let pass = 0; pass < nodes.length + 2; pass++) {
    let changed = false;
    for (const edge of activeEdges) {
      const srcDepth = depthMap.get(edge.sourceNodeId) ?? 0;
      if (srcDepth < 0) continue;
      const curTargetDepth = depthMap.get(edge.targetNodeId) ?? -1;
      if (srcDepth + 1 > curTargetDepth && srcDepth + 1 <= nodes.length) {
        depthMap.set(edge.targetNodeId, srcDepth + 1);
        changed = true;
      }
    }
    if (!changed) break;
  }

  let fallbackLayer = 0;
  nodes.forEach((n) => {
    const d = depthMap.get(n.id) ?? -1;
    if (d < 0) {
      fallbackLayer += 1;
      depthMap.set(n.id, fallbackLayer);
    } else {
      fallbackLayer = Math.max(fallbackLayer, d);
    }
  });

  const layers = new Map<number, WorkflowNode[]>();
  nodes.forEach((n) => {
    const d = depthMap.get(n.id) || 0;
    if (!layers.has(d)) layers.set(d, []);
    layers.get(d)!.push(n);
  });

  const sortedDepths = Array.from(layers.keys()).sort((a, b) => a - b);
  sortedDepths.forEach((depthKey, layerIdx) => {
    const rowNodes = layers.get(depthKey) || [];
    const count = rowNodes.length;
    const minOffsetX =
      SCENARIO_LAYOUT_CENTER_X - ((count - 1) * SCENARIO_LAYOUT_GAP_X) / 2;
    const shiftRight = Math.max(0, SCENARIO_LAYOUT_MIN_X - minOffsetX);

    rowNodes.forEach((node, colIdx) => {
      if (count === 1) {
        node.x = SCENARIO_LAYOUT_CENTER_X;
      } else {
        const offsetFromCenter = (colIdx - (count - 1) / 2) * SCENARIO_LAYOUT_GAP_X;
        node.x = Math.round(SCENARIO_LAYOUT_CENTER_X + offsetFromCenter + shiftRight);
      }
      node.y = SCENARIO_LAYOUT_TOP_Y + layerIdx * SCENARIO_LAYOUT_GAP_Y;
    });
  });

  // Final safety assertion: guarantee zero bounding-box overlaps across the entire canvas
  const placed: WorkflowNode[] = [];
  for (const node of nodes) {
    while (placed.some((p) => nodesOverlap(p, node))) {
      node.x += SCENARIO_LAYOUT_GAP_X;
    }
    placed.push(node);
  }

  const repaired =
    activeEdges.length !== (rawEdges || []).length ||
    nodes.some((n, i) => n.x !== rawNodes[i]?.x || n.y !== rawNodes[i]?.y);

  return { nodes, edges: activeEdges, repaired };
}

/**
 * Repairs a stored scenario graph when coordinates are missing/NaN/overlapping
 * or when a multi-node graph has zero edges. Valid, non-overlapping manual layouts stay untouched.
 */
export function repairScenarioGraphIfNeeded(
  nodes: WorkflowNode[],
  edges: WorkflowEdge[]
): { nodes: WorkflowNode[]; edges: WorkflowEdge[]; didRepair: boolean } {
  const safeNodes = Array.isArray(nodes) ? nodes : [];
  const safeEdges = Array.isArray(edges) ? edges : [];
  if (safeNodes.length === 0) {
    return { nodes: [], edges: [], didRepair: false };
  }

  const needsCoordRepair = hasOverlappingOrInvalidNodes(safeNodes);
  const needsEdgeRepair = safeNodes.length > 1 && safeEdges.length === 0;

  if (!needsCoordRepair && !needsEdgeRepair) {
    return { nodes: safeNodes, edges: safeEdges, didRepair: false };
  }

  const laidOut = layoutScenarioGraphParallelAware(safeNodes, safeEdges, {
    autoConnectOrphans: needsEdgeRepair,
    autoConnectWhenEmpty: true
  });

  return {
    nodes: laidOut.nodes,
    edges: needsEdgeRepair ? laidOut.edges : safeEdges,
    didRepair: true
  };
}
