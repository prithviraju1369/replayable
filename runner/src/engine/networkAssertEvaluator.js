import { JSONPath } from 'jsonpath-plus';
import { evaluateRules, subjectOf, isListPath } from './networkRules.js';
import './safePattern.js';   // patterns get a time limit in this process

// The rules themselves are networkRules.js (the same file in the extension). What is this engine's
// own: a path with wildcards, filters, slices or a deep scan is read by jsonpath-plus.
export { FIELDS, OPS, OPS_WITHOUT_VALUE, evaluateBackCompat, resolveSimplePath, parseLongNumbers, applyOp } from './networkRules.js';

function readPath(json, path) {
  let items;
  try { items = JSONPath({ path, json, wrap: true, resultType: 'all' }) || []; } catch (err) { return { message: `invalid path: ${err.message}` }; }
  const results = items.map(i => i.value);
  let keyPaths = null;   // null: not known, so nothing read by this path is shown
  try { keyPaths = items.map(i => JSONPath.toPathArray(i.path).slice(1).map(String)); } catch { keyPaths = null; }
  return { found: results.length > 0 && results[0] !== undefined, value: isListPath(path) ? results : results[0], keyPaths };
}
export const resolveSubject = (check, event) => subjectOf(check, event, readPath);
export const evaluate = (spec, event) => evaluateRules(spec, event, readPath);
