import type { ListRule, ListSpec } from '../stepWords.js';
export const LIST_RULE_KINDS: string[];
export function evaluateListRule(rule: ListRule, items: { text: string; where?: (string | null)[] }[], spec?: ListSpec | { rules?: ListRule[]; each?: { label?: string; locators?: string[] }[] }): { passed: boolean; actual: string };
export function detectListKind(texts: string[], dateOrder?: 'mdy' | 'dmy'): 'text' | 'number' | 'date';
export function orderOf(texts: string[], by: string, dateOrder?: 'mdy' | 'dmy'): 'asc' | 'desc' | 'both' | null;
