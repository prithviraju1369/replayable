import { apiFetch } from './api';
import type { Placeholder, BuiltIn, DatePreset, PlaceholderKind, CodeLabel, KindInfo } from './placeholderWords';

export interface PlaceholderList { placeholders: Placeholder[]; builtIn: BuiltIn[]; datePresets: DatePreset[]; languages?: CodeLabel[]; countries?: CodeLabel[]; currencies?: CodeLabel[]; kinds?: KindInfo[] }
export interface PlaceholderBody { name?: string; kind?: PlaceholderKind; config?: any; description?: string }

export const listPlaceholders = () => apiFetch<PlaceholderList & { ok: boolean }>('/dynamic-placeholders');
export const createPlaceholder = (body: PlaceholderBody) => apiFetch<{ placeholder: Placeholder }>('/dynamic-placeholders', { method: 'POST', body: JSON.stringify(body) });
export const updatePlaceholder = (id: string, body: PlaceholderBody) => apiFetch<{ placeholder: Placeholder }>(`/dynamic-placeholders/${id}`, { method: 'PUT', body: JSON.stringify(body) });
export const deletePlaceholder = (id: string) => apiFetch<{ usedBy?: number }>(`/dynamic-placeholders/${id}`, { method: 'DELETE' });
export const previewPlaceholder = (kind: PlaceholderKind, config: any) => apiFetch<{ example: string }>('/dynamic-placeholders/preview', { method: 'POST', body: JSON.stringify({ kind, config }) });

// The workspace's own placeholders, kept for the pages that offer them beside TODAY (a check's rule box). One request
// per page view; the page that changes them calls forgetPlaceholders().
let cached: Promise<Placeholder[]> | null = null;
export function ownPlaceholders(): Promise<Placeholder[]> {
  if (!cached) cached = listPlaceholders().then(d => d.placeholders || []).catch(() => { cached = null; return [] as Placeholder[]; });
  return cached;
}
export const forgetPlaceholders = () => { cached = null; };
