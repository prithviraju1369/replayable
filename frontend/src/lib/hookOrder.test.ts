// A hook after an early return breaks the page the moment the return is no longer taken
// ("Rendered more hooks than during the previous render"): the Comparison page did that on
// 2026-12-28. The type check does not see it, so this reads every component.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? files(path.join(dir, e.name)) : /\.tsx?$/.test(e.name) && !/\.test\./.test(e.name) ? [path.join(dir, e.name)] : []);

function lateHooks(text: string, name: string): string[] {
  const src = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true, name.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const found: string[] = [];
  // Inside one function only: a function in it has its own order.
  const has = (node: ts.Node, test: (n: ts.Node) => boolean): boolean => test(node) || (!!ts.forEachChild(node, c => (ts.isFunctionLike(c) ? undefined : has(c, test) || undefined)));
  const isHook = (n: ts.Node) => ts.isCallExpression(n) && /^use[A-Z]/.test(ts.isPropertyAccessExpression(n.expression) ? n.expression.name.text : n.expression.getText(src));
  const visit = (node: ts.Node) => {
    if (ts.isFunctionLike(node) && 'body' in node && node.body && ts.isBlock(node.body as ts.Node)) {
      let left = false;
      for (const st of (node.body as ts.Block).statements) {
        if (left && has(st, isHook)) found.push(`${name}:${src.getLineAndCharacterOfPosition(st.getStart(src)).line + 1}`);
        if (!ts.isReturnStatement(st) && !ts.isFunctionLike(st) && has(st, ts.isReturnStatement)) left = true;
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(src);
  return found;
}

test('the reader finds a hook after an early return', () => {
  assert.deepEqual(lateHooks('function A() { const a = useState(0); if (!a) return null; const b = useRef(1); return b; }', 'a.tsx'), ['a.tsx:1']);
  assert.deepEqual(lateHooks('function A() { const b = useRef(1); useEffect(() => { if (b) return; }); return b; }', 'a.tsx'), []);
});

test('no component calls a hook after an early return', () => {
  const root = path.join(import.meta.dirname, '..');
  assert.deepEqual(files(root).flatMap(f => lateHooks(fs.readFileSync(f, 'utf8'), path.relative(root, f))), []);
});
