// A test the code runs once per row as ONE test and a dataset of its rows (services/codeImportService.js).
// Kept out of format.js: the checker in the kit people download is built from that file, and this is
// only the platform's way of storing what the file says.
import { testsOf, expand, newCounter, stable, runMakesUp, NAME, MOST_RETRIES, WHY_LEAST, WHY_MOST } from './format.js';

const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const isRetries = (v) => Number.isInteger(v) && v >= 0 && v <= MOST_RETRIES;
const isWhy = (v) => typeof v === 'string' && !/[\u0000-\u001f\u007f\u2028\u2029]/.test(v) && v.trim().length >= WHY_LEAST && v.trim().length <= WHY_MOST;
// Names Replayable uses itself, or that only an environment gives (format.js RESERVED, lib/variables.js).
const RESERVED = /^(?:HEADER_.*|PROXY_URL|BASE_URL|BROWSER_.*|REPEAT_NUMBER|IDENTIFIER)$/;

// A test the code runs once per row, as ONE test whose steps say {{COLUMN}} and a dataset of its rows
// (run once per row wherever the test runs): only where that is provably the same, row by row. Each row's
// steps written out as before must be what the one test's steps become with that row's values put in, as
// texts; a row value that is not a text or a number, an empty one, a value used whole where the code wants
// a number or a list, a column in a condition by a value or a comparison of values, a row wrong on
// purpose: the test stays one test per row. null where it does; else
// { key, title, tags, from, retries, expectedToFail, steps, data: { columns: [{ name, column }], rows: [{ id, label, values }] } }.
// What a person sees of a row: its name in the code, else the first value a step uses, else its id.
const ROW_LABEL = (row, i, values = {}) => String(row.name ?? row.title ?? row.case ?? Object.values(values)[0] ?? row.id ?? `Row ${i + 1}`).replace(/\s+/g, ' ').trim().slice(0, 200) || `Row ${i + 1}`;
const asColumn = (k) => { let n = String(k).replace(/([a-z0-9])([A-Z])/g, '$1_$2').toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, ''); if (/^[0-9]/.test(n)) n = `COL_${n}`; return n; };
const PUT_NAME = /\{\{\s*([A-Z][A-Z0-9_]*)\s*\}\}/g;
function putRow(v, values) {
  if (typeof v === 'string') return v.includes('{{') ? v.replace(PUT_NAME, (all, n) => (has(values, n) ? values[n] : all)) : v;
  if (Array.isArray(v)) return v.map(x => putRow(x, values));
  if (isObject(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, putRow(x, values)]));
  return v;
}
// Where a row's value would decide before the run what the run does: not a value the run is given.
function decidesBy(steps, names) {
  for (const s of steps) {
    const own = { ...s }; delete own.steps; delete own.pieces;
    if ((has(own, 'ifValue') || own.check === 'remembered') && [...JSON.stringify(own).matchAll(PUT_NAME)].some(m => names.has(m[1]))) return true;
    if (Array.isArray(s.steps) && decidesBy(s.steps, names)) return true;
  }
  return false;
}
export function asDataTest(doc, t, settingNames = new Set()) {
  const rows = Array.isArray(t.rows) ? t.rows : [];
  if (rows.length < 2 || rows.some(r => !isObject(r) || r.wrongOnPurpose === true)) return null;
  const keys = [...new Set(rows.flatMap(r => Object.keys(r)))].filter(k => !['id', 'wrongOnPurpose'].includes(k));
  const columns = new Map();
  const written = JSON.stringify(t.steps) + JSON.stringify(doc.pieces || []);
  for (const k of keys) {
    const name = asColumn(k);
    if (!NAME.test(name) || settingNames.has(name) || RESERVED.test(name) || runMakesUp(name) || [...columns.values()].includes(name) || written.includes(`{{${name}}}`) || written.includes(`"${name}"`) || new RegExp(`\\{\\{\\s*${name}\\s*\\}\\}`).test(written)) return null;
    columns.set(k, name);
  }
  const whole = { ...doc, pieceMap: new Map((doc.pieces || []).map(p => [p.id, p])) };
  let steps;
  try { steps = expand(t.steps, whole, Object.fromEntries([...columns].map(([k, n]) => [k, `{{${n}}}`])), 0, [], newCounter()); } catch { return null; }
  const text = JSON.stringify(steps);
  const used = [...columns].filter(([, n]) => text.includes(`{{${n}}}`));
  if (!used.length || /\$\{/.test(text)) return null;
  const names = new Set(used.map(([, n]) => n));
  if (decidesBy(steps, names)) return null;
  const out = [];
  const labels = new Set();
  for (const [i, row] of rows.entries()) {
    const values = {};
    for (const [k, n] of used) {
      const v = row[k];
      if (!((typeof v === 'string' && v !== '' && !v.includes('{{')) || (typeof v === 'number' && Number.isFinite(v)))) return null;
      values[n] = String(v);
    }
    let mine;
    try { mine = expand(t.steps, whole, row, 0, [], newCounter()); } catch { return null; }
    if (stable(putRow(steps, values)) !== stable(mine)) return null;
    // What the person sees of a row: its name in the code, else its place.
    let label = ROW_LABEL(row, i, values);
    if (labels.has(label)) label = `Row ${i + 1}`;
    if (labels.has(label)) return null;
    labels.add(label);
    out.push({ id: String(row.id ?? i + 1), label, values });
  }
  // The title without a row's words in it: the column's name stands where a value would.
  const title = String(t.title).replace(/\$\{([\w.]+)\}/g, (all, k) => (columns.has(k) ? `<${k}>` : all)).replace(/\s+/g, ' ').trim().slice(0, 250);
  const retries = isRetries(t.retries) ? t.retries : isRetries(doc.source?.retries) ? doc.source.retries : null;
  const expected = isWhy(t.expectedToFail) ? { why: t.expectedToFail.replace(/\s+/g, ' ').trim(), ...(t.mayPass === true ? { mayPass: true } : {}) } : null;
  if ((t.tags || []).some(x => /\$\{/.test(String(x)))) return null;
  return { key: t.id, title, tags: t.tags || [], from: t.from, retries, expectedToFail: expected, steps, data: { columns: used.map(([column, name]) => ({ name, column })), rows: out } };
}
/** testsOf, with each test that can be one test over a dataset (asDataTest) as that one test. */
export function testsWithData(doc) {
  const settingNames = new Set((doc.settings || []).map(s => s && s.name));
  const asData = new Map();
  for (const t of doc.tests) { const d = asDataTest(doc, t, settingNames); if (d) asData.set(t.id, d); }
  if (!asData.size) return testsOf(doc);
  const out = [];
  const done = new Set();
  for (const x of testsOf(doc)) {
    const id = String(x.key).split('#')[0];
    const d = String(x.key).includes('#') ? asData.get(id) : null;
    if (!d) { out.push(x); continue; }
    if (!done.has(id)) { done.add(id); out.push(d); }
  }
  return out;
}

