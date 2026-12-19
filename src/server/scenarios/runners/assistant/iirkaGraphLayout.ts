import { WorkflowEdge, WorkflowNode } from '../../../../types';
import { layoutScenarioGraphParallelAware } from '../../../../shared/scenarios/scenarioGraphLayoutRepair';

/**
 * Lays out workflow nodes in 2D topological layers so parallel branches
 * sit cleanly side-by-side without overlapping or disconnected orphan blocks.
 */
export function applyParallelAwareGraphLayout(
  nodes: WorkflowNode[],
  edges: WorkflowEdge[]
): { nodes: WorkflowNode[]; edges: WorkflowEdge[] } {
  const res = layoutScenarioGraphParallelAware(nodes, edges, {
    autoConnectOrphans: true,
    autoConnectWhenEmpty: true
  });
  return { nodes: res.nodes, edges: res.edges };
}
