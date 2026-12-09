// The cited lines of a person's code (lines.json, written by the checker): read in the browser
// to stand under each step of the upload page, and never sent. What is them, or only looks like
// them, is told from the file that is uploaded, whatever is wrong with it. Pure.
export const LINES = 'replayable-migration-lines/1';
export interface CodeLines { of: string | null; lines: Record<string, string> }

/** Is this (or may it be) the file of code lines? Such a file is never sent. */
export function looksLikeLines(name: string, text: string): boolean {
  let format: unknown = null;
  try { format = JSON.parse(text.replace(/^\uFEFF/, ''))?.format; } catch { /* broken: judged by what it says and is called */ }
  // What it says it is, however that was written; else its words and its name.
  if (typeof format === 'string') { if (/^\s*replayable-migration-lines/i.test(format)) return true; if (format === 'replayable-migration/1') return false; }
  return /replayable-migration-lines/i.test(text) || /lines[^/\\]*\.json$/i.test(name);
}
/** What it holds, or null when it cannot be read. */
export function readCodeLines(text: string): CodeLines | null {
  try {
    const doc = JSON.parse(text.replace(/^﻿/, ''));
    if (doc?.format !== LINES || !doc.lines || typeof doc.lines !== 'object' || Array.isArray(doc.lines)) return null;
    return { of: typeof doc.of === 'string' ? doc.of : null, lines: doc.lines };
  } catch { return null; }
}
/** Which of the chosen files is uploaded and which is only read here; a sentence when that is not plain. */
export function sortChosen<T extends { name: string; text: string }>(all: T[]): { main: T | null; lines: T | null; wrong: string | null } {
  const lines = all.filter(f => looksLikeLines(f.name, f.text)), mains = all.filter(f => !looksLikeLines(f.name, f.text));
  if (mains.length > 1 || lines.length > 1) return { main: null, lines: null, wrong: 'Choose one replayable-migration.json, and the lines.json beside it if you like.' };
  return { main: mains[0] || null, lines: lines[0] || null, wrong: null };
}

/** How many of `total` things go unsaid under a list that shows the first `shown` of the `listed`
 *  (0 when nothing is listed: the count above the list says it all). */
export function notShown(total: number, listed: number, shown = 8): number {
  return listed > 0 ? Math.max(0, total - Math.min(shown, listed)) : 0;
}
