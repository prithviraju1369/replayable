export interface CompareValue { kind: 'element' | 'list' | 'value'; label?: string; locators?: string[]; from?: 'text' | 'value'; agg?: 'sum' | 'count'; items?: { selector: string }; part?: { selector: string } | null; value?: string; sign?: '+' | '-' }
export interface CompareSpec { left: CompareValue; op: string; right: CompareValue[]; as?: 'number' | 'date' | 'text'; dateOrder?: 'mdy' | 'dmy'; timeoutMs?: number }
export const COMPARE_OPS: Record<'number' | 'date' | 'text', string[]>;
export function parseCompareSpec(value: unknown): Required<Pick<CompareSpec, 'left' | 'op' | 'right'>> & { as: 'number' | 'date' | 'text'; dateOrder: 'mdy' | 'dmy'; timeoutMs: number };
export function compareWords(spec: CompareSpec): string;
