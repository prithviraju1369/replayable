import { ActionType } from '../constants/actions.js';

export type SessionStatus = 'recording' | 'paused' | 'completed';

export interface VisualCheckData {
  figmaNodeId: string;
  elementSelector: string;
  properties: string[];
}

export interface Action {
  id: string;
  sessionId: string;
  sequence: number;
  actionType: ActionType;
  url: string | null;
  locatorType: string | null;
  locatorValues: (string | null)[];
  inputType: string | null;
  value: string | null;
  visualCheckData: VisualCheckData | null;
  createdAt: string;
}

export interface ActionInput {
  sequence: number;
  actionType: ActionType;
  url?: string;
  locatorType?: string;
  locatorValues?: (string | null)[];
  inputType?: string;
  value?: string;
  visualCheckData?: VisualCheckData;
  /** Recorder-assigned UUID, stable across retries: PUT /sessions/:id/actions is idempotent on it. */
  clientId?: string;
  capturedAt?: number;
  /** Session-wide, monotonic across batches and page loads. */
  arrivalIndex?: number;
}

export interface Session {
  id: string;
  projectId: string;
  title: string;
  status: SessionStatus;
  actionCount?: number;
  createdAt: string;
  completedAt: string | null;
}

export interface CreateSessionInput {
  projectId: string;
  title: string;
}
