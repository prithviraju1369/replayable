// The answer an API step got in the test's LAST RUN, laid out field by field, so a rule
// or a remembered value is made by choosing a field and not by writing its path. What a
// run keeps of an answer is cut and has its secret-looking fields blanked, so some
// answers show only their beginning, and a blanked field can be checked for being there.
import { useState } from 'react';
import { Button } from '../ui';

export interface AnswerLeaf { path: string; key: string; value: string; kind: 'text' | 'number' | 'boolean' | 'null' | 'list' | 'blanked'; count?: number }
const SIMPLE_KEY = /^[A-Za-z_][A-Za-z0-9_]*$/;
const BLANKED = '«redacted»';

/** The fields of a JSON answer a rule can name: every plain value, and each list by how many items it has (its first item stands for the rest). */
export function leavesOf(json: unknown, max = 80): AnswerLeaf[] {
  const out: AnswerLeaf[] = [];
  const walk = (node: unknown, path: string, key: string, depth: number) => {
    if (out.length >= max || depth > 6) return;
    if (Array.isArray(node)) {
      out.push({ path, key, value: `${node.length} ${node.length === 1 ? 'item' : 'items'}`, kind: 'list', count: node.length });
      if (node.length) walk(node[0], `${path}[0]`, key, depth + 1);
      return;
    }
    if (node && typeof node === 'object') {
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) if (SIMPLE_KEY.test(k)) walk(v, `${path}.${k}`, k, depth + 1);
      return;
    }
    if (path === '$') return;
    const kind = node === null ? 'null' : node === BLANKED ? 'blanked' : typeof node === 'number' ? 'number' : typeof node === 'boolean' ? 'boolean' : 'text';
    out.push({ path, key, value: node === null ? 'null' : String(node), kind });
  };
  walk(json, '$', '', 0);
  return out;
}
/** The JSON of an answer as a run kept it, or null when it is not JSON (or was cut mid-way). */
export function answerJson(body: unknown): unknown | null {
  if (typeof body !== 'string' || !body.trim()) return null;
  try { const v = JSON.parse(body); return v && typeof v === 'object' ? v : null; } catch { return null; }
}

export function AnswerFields({ body, onCheck, onRemember }: { body: unknown; onCheck: (leaf: AnswerLeaf) => void; onRemember: (leaf: AnswerLeaf) => void }) {
  const [open, setOpen] = useState(false);
  const json = answerJson(body);
  if (!json) return null;
  const leaves = leavesOf(json);
  if (!leaves.length) return null;
  return (
    <div data-testid="answer-fields">
      <button type="button" className="text-brand-700 hover:underline" onClick={() => setOpen(v => !v)} aria-expanded={open}>{open ? 'Hide the answer of the last run' : 'Choose from the answer of the last run'}</button>
      {open && (
        <ul className="mt-1.5 max-h-56 overflow-auto rounded border border-line bg-card divide-y divide-line">
          {leaves.map(leaf => (
            <li key={leaf.path} className="flex flex-wrap items-center gap-2 px-2 py-1" data-testid="answer-field">
              <span className="font-mono text-ink">{leaf.path.replace(/^\$\./, '')}</span>
              <span className="min-w-0 flex-1 truncate text-subtle" title={leaf.value}>{leaf.kind === 'blanked' ? 'not kept (it looks like a secret)' : leaf.kind === 'list' ? leaf.value : `“${leaf.value}”`}</span>
              <Button size="sm" variant="secondary" onClick={() => onCheck(leaf)}>Check it</Button>
              {leaf.kind !== 'list' && <Button size="sm" variant="secondary" onClick={() => onRemember(leaf)}>Remember it</Button>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
