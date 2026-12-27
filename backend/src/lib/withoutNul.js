// PostgreSQL keeps no NUL character, neither in a text nor in JSON: one in a page's text, a file's
// name or an answer's body made the whole write fail, and with it the run or the save.
export function withoutNul(value) {
  if (typeof value === 'string') return value.includes('\u0000') ? value.replaceAll('\u0000', '') : value;
  if (Array.isArray(value)) { for (let i = 0; i < value.length; i++) value[i] = withoutNul(value[i]); return value; }
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      const key = withoutNul(k);
      if (key !== k) delete value[k];
      if (key !== '__proto__') value[key] = withoutNul(v);
    }
  }
  return value;
}
/** For express.json({ verify }): only a body that can hold one is walked afterwards. */
export const noteNul = (req, _res, buf) => { req.mayHoldNul = buf.includes('\\u0000'); };
export const cleanBody = (req, _res, next) => { if (req.mayHoldNul) req.body = withoutNul(req.body); next(); };
