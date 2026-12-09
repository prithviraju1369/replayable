// A moment as a date-and-time picker shows it in a time zone, and back. A step that sets the
// page's clock keeps a moment ("2026-12-24T12:30:00.000Z"); a person picks it in the test's time
// zone (the environment's BROWSER_TIMEZONE, otherwise their own), never as UTC text.

/** The time zone named, when this browser knows it (an IANA name such as Europe/London), else null. */
export function knownZone(zone: string | null | undefined): string | null {
  const z = String(zone ?? '').trim();
  if (!z) return null;
  // Said as the environment names it (Asia/Kolkata, which some browsers call Asia/Calcutta).
  try { new Intl.DateTimeFormat('en-US', { timeZone: z }); return z; } catch { return null; }
}
/** The person's own time zone. */
export const ownZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

const partsIn = (t: number, zone: string) => Object.fromEntries(
  new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    .formatToParts(new Date(t)).map(p => [p.type, p.value]));
// How far the zone's clock is ahead of UTC at the moment t, in milliseconds.
function offsetAt(t: number, zone: string): number {
  const p = partsIn(t, zone);
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(t / 1000) * 1000;
}
const timeOf = (moment: unknown): number => {
  const t = String(moment ?? '').trim();
  return t ? new Date(/^\d+$/.test(t) ? Number(t) : t).getTime() : NaN;
};

/** Can a picker show this stored time? (A moment; not a {{NAME}}, not text that is no time.) */
export const pickable = (moment: unknown): boolean => moment == null || String(moment).trim() === '' || (!String(moment).includes('{{') && !Number.isNaN(timeOf(moment)));

/** The wall clock of a moment in a zone, as <input type="datetime-local"> takes it ("2026-12-24T18:00"); '' when there is none. */
export function pickerValue(moment: unknown, zone: string): string {
  const t = timeOf(moment);
  if (Number.isNaN(t)) return '';
  const p = partsIn(t, zone);
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

/** The moment that a picker's wall clock means in a zone ("2026-12-24T18:00" in Asia/Kolkata → "2026-12-24T12:30:00.000Z"); '' for none. */
export function momentOf(local: string, zone: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(String(local ?? '').trim());
  if (!m) return '';
  const wall = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
  // The zone's offset at that moment; asked twice, for a wall clock near the zone's own clock change.
  let t = wall - offsetAt(wall, zone);
  t = wall - offsetAt(t, zone);
  return new Date(t).toISOString();
}
