// What a step may open: a web page. A `file:` address (or a browser's own page, or an
// address that wraps one, such as view-source:) would show what is on the computer the run
// is on: in the cloud that computer holds other people's runs, and on a teammate's computer
// it is theirs. The browsers refuse a page that tries to lead there; only a step could, so
// a step is refused before anything is opened, in every browser (Firefox does not ask the
// cloud's guard about such addresses at all).
//
// The sentence never repeats the address: it may hold a value of the run that whoever reads
// the sentence may not see.
//
// This file is the original; backend/src/lib/openableAddress.js is the same text (runner
// openableAddress.test.js compares them): the server refuses such a run before it starts,
// so that a computer with an older app is never sent one.
const WEB = new Set(['http:', 'https:']);
const OWN = new Set(['data:', 'blob:']);
export const NOT_OPENABLE = 'A test opens web pages only: the address of this step has to start with http:// or https://';

export function notOpenable(address) {
  const raw = String(address == null ? '' : address);
  let u = null;
  // The browser's own reading: spaces around it, capitals and line breaks in it do not count.
  try { u = new URL(raw); } catch { u = null; }
  if (u) {
    if (WEB.has(u.protocol) || OWN.has(u.protocol)) return null;
    if (u.protocol === 'about:' && (u.pathname === 'blank' || u.pathname === 'srcdoc')) return null;
    return NOT_OPENABLE;
  }
  // Not an address we can read: one without a scheme fails by itself when it is opened. One
  // with a scheme is judged by that, so that nothing we read otherwise than a browser gets by.
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(raw.replace(/[\t\n\r]/g, '').replace(/^[\u0000-\u0020]+/, ''));
  return !scheme || WEB.has(`${scheme[1].toLowerCase()}:`) ? null : NOT_OPENABLE;
}
