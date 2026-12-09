// COPY of frontend/src/lib/waitWords.js. Do not edit: change the original and run
// `node scripts/sync-run-page-words.mjs`.
// How long a "Wait" step waits, as a person says it (the usability review of 2026-12-06, B20: the step
// read "Wait 2 s" in one view and "2000" in the other). The step stores milliseconds. Pure; imports nothing.

/** "2 seconds", "1 second", "0.5 seconds", "1 minute 5 seconds"; anything that is not a number of milliseconds as it is. */
export function waitWords(value) {
  const raw = String(value ?? '').trim();
  if (!/^\d+(\.\d+)?$/.test(raw)) return raw;
  const ms = Number(raw);
  const s = Math.round(ms / 100) / 10;
  if (s >= 60) { const m = Math.floor(s / 60), rest = Math.round(s - m * 60); return `${m} ${m === 1 ? 'minute' : 'minutes'}${rest ? ` ${rest} ${rest === 1 ? 'second' : 'seconds'}` : ''}`; }
  return `${s} ${s === 1 ? 'second' : 'seconds'}`;
}
