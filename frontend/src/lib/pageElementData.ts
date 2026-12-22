import { apiFetch } from './api';
import type { PageElement, ElementUse } from './pageElements';

export interface PageElementFull extends PageElement {
  uses: ElementUse[];
  earlier: { id: string; locators: string[]; frameChain: unknown[] | null; replacedAt: string; replacedBy: string | null }[];
}
export interface ElementPreview { version: number; uses: ElementUse[]; /** what it would be named today */ called: string | null; /** the element that has these selectors already */ already: { id: string; name: string; steps: number; tests: number } | null; withoutValue: { sessionId: string; test: string; names: string[] }[] }
export interface ElementChange { element: PageElement; changedSteps: number; changedTests: number; before: string | null; separate: boolean }
export type ChangeScope = 'everywhere' | 'tests' | 'site' | 'step';
const send = (method: string, body: unknown) => ({ method, body: JSON.stringify(body) });

export const listElements = () => apiFetch<{ elements: PageElement[] }>('/page-elements').then(r => r.elements);
export const getElement = (id: string) => apiFetch<{ element: PageElementFull }>(`/page-elements/${id}`).then(r => r.element);
export const elementsOfTest = (sessionId: string) => apiFetch<{ elements: Record<string, PageElement> }>(`/page-elements/of-test/${sessionId}`).then(r => r.elements);
export const previewElement = (pageElementId: string, locators: string[], frameChain?: unknown[] | null) => apiFetch<ElementPreview>('/page-elements/preview', send('POST', { pageElementId, locators, ...(frameChain !== undefined ? { frameChain } : {}) }));
export const renameElement = (id: string, name: string) => apiFetch<{ element: PageElement }>(`/page-elements/${id}`, send('PATCH', { name })).then(r => r.element);
export const changeElement = (id: string, body: { locators: string[]; frameChain?: unknown[] | null; scope: ChangeScope; sessionIds?: string[]; actionId?: string; site?: string; version: number; /** another name, which the changed steps say too */ name?: string }) =>
  apiFetch<ElementChange>(`/page-elements/${id}/locators`, send('PUT', body));
export const restoreElement = (id: string, earlierId: string, version: number) => apiFetch<ElementChange>(`/page-elements/${id}/restore`, send('POST', { earlierId, version }));
export const joinElements = (id: string, pageElementId: string, versions: { version: number; otherVersion: number }) => apiFetch<ElementChange & { joined: string }>(`/page-elements/${id}/join`, send('POST', { pageElementId, ...versions }));
export const notTheSame = (id: string, pageElementId: string) => apiFetch(`/page-elements/${id}/not-the-same`, send('POST', { pageElementId }));
export const deleteElement = (id: string) => apiFetch(`/page-elements/${id}`, { method: 'DELETE' });
