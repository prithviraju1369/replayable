export type RunStatus = 'queued' | 'running' | 'completed' | 'failed';
export type StepStatus = 'passed' | 'failed' | 'skipped';

export interface VisualComparison {
  matchScore: number;
  mismatches: VisualMismatch[];
  propertiesCompared: string[];
}

export interface VisualMismatch {
  property: string;
  expected: string;
  actual: string;
  difference?: string;
}

export interface RunResult {
  id: string;
  runId: string;
  actionId: string;
  sequence: number;
  status: StepStatus;
  screenshotPath: string | null;
  errorMessage: string | null;
  selectorUsed: string | null;
  visualComparison: VisualComparison | null;
  executionTimeMs: number | null;
  createdAt: string;
}

export interface Run {
  id: string;
  sessionId: string;
  status: RunStatus;
  triggeredBy: string | null;
  startedAt: string | null;
  completedAt: string | null;
}

export interface Report {
  id: string;
  runId: string;
  functionalPassRate: number;
  visualMatchScore: number;
  totalSteps: number;
  passedSteps: number;
  failedSteps: number;
  visualChecksCount: number;
  summary: ReportSummary;
  createdAt: string;
}

export interface ReportSummary {
  topFailures: { actionId: string; error: string }[];
  visualMismatches: { property: string; count: number }[];
}
