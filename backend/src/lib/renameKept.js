// A remembered value gets another name: the later steps of its test that use it by the old one follow, so that no
// run is refused for a name nobody remembers. Pure: the rows in, the fields to write out (services/sessionService.js).
const NAME = /^[A-Z][A-Z0-9_]*$/;
const nameOf = (value) => { try { const n = JSON.parse(value || '{}')?.name; return typeof n === 'string' && NAME.test(n) ? n : null; } catch { return null; } };

/** `before`, `after`: the remembering step's settings; `later`: the steps after it; `others`: the settings of every other
 *  remembering step of the test. → [{ id, value?, url?, extra_headers? }] */
export function renameUses(before, after, later, others = []) {
  const from = nameOf(before), to = nameOf(after);
  // (remembered under the old name elsewhere too: which one a step means cannot be told, so nothing is touched)
  if (!from || !to || from === to || others.some(v => nameOf(v) === from)) return [];
  const used = new RegExp(`\\{\\{\\s*${from}\\s*\\}\\}`, 'g');
  const put = (text) => text.replace(used, `{{${to}}}`);
  return later.flatMap(step => {
    const change = {};
    if (typeof step.value === 'string' && put(step.value) !== step.value) {
      change.value = put(step.value);
      // A comparison also says the name in words.
      if (step.action_type === 'assert-compare') change.value = change.value.replace(new RegExp(`("label"\\s*:\\s*)"${from}"`, 'g'), `$1"${to}"`);
    }
    if (typeof step.url === 'string' && put(step.url) !== step.url) change.url = put(step.url);
    if (step.extra_headers) { const text = JSON.stringify(step.extra_headers), now = put(text); if (now !== text) change.extra_headers = JSON.parse(now); }
    return Object.keys(change).length ? [{ id: step.id, ...change }] : [];
  });
}
