// AI analysis of a run, as GET /runs/:id/ai returns it (backend services/runAiService.js).
import { apiFetch } from './api';

export type AiCategory = 'bot-protection' | 'site-changed' | 'test-data' | 'environment' | 'product-bug' | 'timing' | 'test-setup' | 'unknown';

// `failedStep` is computed by the server from the run's results, never asked of the model.
// `tested` is only on summaries written before that change.
export interface AiFailureSummary { headline: string; whatHappened: string; failedStep: number | null; evidence: string[]; likelyCause: string; category: AiCategory; confidence: 'low' | 'medium' | 'high'; nextSteps: string[]; tested?: string[] }
export interface AiPassNote { headline: string; tested: string[]; notes: string[] }

export interface AiSummaryRow {
  run_id: string;
  status: 'queued' | 'working' | 'ready' | 'failed' | 'skipped';
  reason: string | null;
  outcome: 'passed' | 'failed' | null;
  category: AiCategory | null;
  headline: string | null;
  summary: AiFailureSummary | AiPassNote | null;
  reused_from: string | null;
  feedback: number | null;
}
export interface AiMessage { id: string; role: 'user' | 'assistant'; content: string; created_at: string; author: string | null }
export interface RunAiOverview {
  available: boolean;
  setting: { workspace: 'off' | 'failures' | 'all'; test: 'on' | 'off' | null; batch: boolean | null } | null;
  summary: AiSummaryRow | null;
  messages: AiMessage[];
  chatLimit: number;
}

// The same words as the backend's lib/runAi.js CATEGORY_LABEL.
export const CATEGORY_LABEL: Record<string, string> = {
  'bot-protection': 'Blocked by bot protection', 'site-changed': 'The site changed', 'test-data': 'Test data or sign-in details',
  environment: 'Environment or network', 'product-bug': 'Likely a defect in the site', timing: 'Timing or flakiness',
  'test-setup': 'How the test is set up', unknown: 'Cause not clear',
};

// Why there is no summary, in words a person can act on.
export function reasonText(reason: string | null): string {
  switch (reason) {
    case 'LLM_NOT_CONFIGURED': return 'No AI key is saved for this workspace.';
    case 'BUDGET_REACHED': return "This month's AI token budget is used up.";
    case 'LLM_KEY_REFUSED': return "The AI provider refused the workspace's saved key.";
    case 'LLM_LIMITED': return "The AI provider is limiting the workspace's saved key (quota or rate).";
    case 'LLM_UNAVAILABLE': return 'The model could not be reached.';
    case 'LLM_BAD_ANSWER': return 'The model gave an answer that could not be used.';
    default: return 'The summary could not be written.';
  }
}
// The reasons a person fixes in Settings → AI (the key, or the monthly budget).
export const fixedInSettings = (reason: string | null) => reason === 'LLM_NOT_CONFIGURED' || reason === 'LLM_KEY_REFUSED' || reason === 'LLM_LIMITED' || reason === 'BUDGET_REACHED';

export const SUGGESTIONS = {
  failed: ['Why did it fail?', 'Is the problem in the test or in the site?', 'What should I do next?'],
  passed: ['What did this test check?', 'Is there anything I should look at?'],
};

// Asks for a summary of a finished run. `fresh` has one that is already there written
// again by the model: nothing is reused and the new one replaces the old.
export const requestSummary = (runId: string, fresh = false) =>
  apiFetch<{ summary: AiSummaryRow }>(`/runs/${runId}/ai/summary`, { method: 'POST', body: JSON.stringify(fresh ? { fresh: true } : {}) });

// Failed runs of a batch grouped by the kind of cause, biggest group first; needs no model
// call. A group is a label and a count, never one run's sentence: two runs with the same
// kind of cause can have different causes, so each run keeps its own headline.
export interface CauseGroup<T> { category: string; label: string; count: number; runs: T[] }
export function groupByCause<T extends { status: string; ai_status?: string | null; ai_category?: string | null; ai_headline?: string | null }>(runs: T[]): CauseGroup<T>[] {
  const groups = new Map<string, CauseGroup<T>>();
  for (const r of runs) {
    if (r.status !== 'failed' || r.ai_status !== 'ready') continue;
    const category = r.ai_category || 'unknown';
    if (!groups.has(category)) groups.set(category, { category, label: CATEGORY_LABEL[category] || category, count: 0, runs: [] });
    const g = groups.get(category)!;
    g.runs.push(r); g.count += 1;
  }
  return [...groups.values()].sort((a, b) => b.count - a.count);
}
