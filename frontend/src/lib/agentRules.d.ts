// Types for agentRules.js (a copy of runner/src/agent/rules.js; see that file).
export const VARIABLE_NAME: RegExp;
export function isVariableName(name: unknown): boolean;
export const VARIABLE_NAME_HELP: string;
export const MAX_VARIABLES: number;
export const MAX_INSTRUCTION: number;
export function webAddress(raw: unknown): string;
export function cleanStart(input: unknown): { instruction: string; targetUrl: string; projectId: string; variables: Record<string, string> };
export const COMMANDS: string[];
export function cleanCommand(c: unknown): { cmd: string; text?: string; note?: string; exclude?: string[] } | null;
export const TERMINAL_EVENTS: string[];
export function isTerminal(type: string): boolean;
