import { Scenario } from '../../../types';

export type WorkflowAuditSeverity = 'error' | 'warning' | 'info';

export interface WorkflowAuditIssue {
  id: string;
  severity: WorkflowAuditSeverity;
  code: string;
  title: string;
  whatWillHappen: string;
  howToFix: string;
  executionModeHint?: 'sequential' | 'parallel';
  autoFixable: boolean;
  affectedNodeIds?: string[];
}

export interface WorkflowAuditReport {
  status: 'valid' | 'warnings' | 'errors';
  format: 'v2' | 'rich';
  whatWillHappenSummary: string[];
  sequentialGuide: string[];
  parallelGuide: string[];
  issues: WorkflowAuditIssue[];
  autoFixCount: number;
}

export interface WorkflowAutoFixResult {
  scenario: Scenario;
  appliedFixes: string[];
  reportAfter: WorkflowAuditReport;
}
