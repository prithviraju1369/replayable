// What the test page's "Looks the same as last time" editor saves (components/LooksSameEditor.tsx).
// "How strict" is one of three levels or "Up to a percentage I choose" (APP-SIDE.md feature 13):
// the percentage is saved as `mayDiffer: { share }` at the normal level's sensitivity (runner
// looksSame.js: the share decides how much of the picture may differ, the level how far off a
// point must be to count). A step from code that says its own share shows it under the same choice
// (no separate "As the code says"). "The whole page, top to bottom" is `whole: true`. A level chosen
// in place of a percentage saves the step without it, so the list never says "Loose" while a share
// still decides. A step saved without a change of these keeps its value. The parts left out are
// added by lib/partsLeftOut.ts withParts (with `keepEmptyIgnore`: a picture step always says `ignore`).

export const LEVELS = ['normal', 'exact', 'loose'];
export const SHARE = 'share';
export const PERCENT_MIN = 0.01;
export const PERCENT_MAX = 49;
export const HALF_WORDS = 'Half the picture or more could change: the check could not fail';

const round2 = (n: number) => Math.round(n * 100) / 100;

/** The percentage a step's value lets differ (`mayDiffer.share`, from code or chosen), or null when the level decides. */
export function percentOf(spec: Record<string, unknown> | null | undefined): number | null {
  const m = spec?.mayDiffer as { share?: unknown } | undefined;
  const share = m && typeof m === 'object' ? m.share : undefined;
  return typeof share === 'number' && share >= 0 && share < 0.5 ? round2(share * 100) : null;
}

/** The percentage as typed, read: "2", "0.5", "2,5"; NaN when it is not a number. */
export const readPercent = (text: string) => (String(text).trim() === '' ? NaN : Number(String(text).trim().replace(',', '.')));

/** Why a typed percentage cannot be saved, or null when it can. `allowZero`: the step's own value is 0 (a step from code). */
export function percentRefusal(text: string, { allowZero = false } = {}): string | null {
  const n = readPercent(text);
  if (!Number.isFinite(n)) return `Write a number from ${PERCENT_MIN} to ${PERCENT_MAX}.`;
  if (n >= 50) return HALF_WORDS;
  if (allowZero && n === 0) return null;
  if (n < PERCENT_MIN || n > PERCENT_MAX) return `Write a number from ${PERCENT_MIN} to ${PERCENT_MAX}.`;
  return null;
}

export interface LookChoice {
  /** 'normal' | 'exact' | 'loose' | SHARE */
  strictness: string;
  /** the percentage typed, with SHARE */
  percent?: string;
  /** the whole page, top to bottom (a step that pictures the page) */
  whole: boolean;
}

export function lookValue(parsed: Record<string, unknown>, choice: LookChoice): Record<string, unknown> {
  const out: Record<string, unknown> = { ...parsed };
  if (choice.strictness === SHARE) {
    // A share stands in for the level's; how far off a point must be is normal's.
    out.strictness = 'normal';
    out.mayDiffer = { share: Math.round(readPercent(choice.percent ?? '') * 100) / 10000 };
  } else {
    delete out.mayDiffer;
    out.strictness = LEVELS.includes(choice.strictness) ? choice.strictness : 'normal';
  }
  if (choice.whole) out.whole = true; else delete out.whole;
  return out;
}
