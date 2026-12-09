// What the test page's accessibility editor saves (components/AccessibilityEditor.tsx): the
// standard, what fails the test, the known places, and (APP-SIDE.md feature 15) "Also best
// practices" (`bestPractice: true`) and the parts left out of the scan (`ignore`, with the words
// of each in `partNames`). The new keys are written only when given, so a scan of today saved with
// only its standard or level changed reads exactly as it always did (runner a11yCheck.js). The parts
// left out are added by lib/partsLeftOut.ts withParts.

// "Also inside frames" (`frames: true`, since the review of 2026-12-06): a chat window or a payment
// form that sits in a frame of the page is scanned too. A scan made before reads the top page only,
// and its run says how many frames it passed by (framesWords, the engine's words: a11yCheck.js).

export interface ScanChoice { standard: string; failOn: string; known: string[]; bestPractice: boolean; frames?: boolean }

export function scanValue(parsed: Record<string, unknown>, choice: ScanChoice): Record<string, unknown> {
  const out: Record<string, unknown> = { ...parsed, standard: choice.standard, failOn: choice.failOn, known: choice.known };
  if (choice.bestPractice) out.bestPractice = true; else delete out.bestPractice;
  // Left as it is where the caller says nothing of it.
  if (choice.frames === true) out.frames = true; else if (choice.frames === false) delete out.frames;
  return out;
}

/** What a run's page says of the frames a scan did not get into: the engine's sentence (a11yCheck.js framesWords). */
export function framesWords(details: { frames?: boolean; framesNotScanned?: number } | null | undefined): string | null {
  const n = Math.floor(Number(details && details.framesNotScanned)) || 0;
  if (n <= 0) return null;
  const frames = `${n} ${n === 1 ? 'frame' : 'frames'} of the page`;
  return details!.frames === true
    ? `This scan could not look inside ${frames}.`
    : `This scan did not look inside ${frames}. To scan ${n === 1 ? 'it' : 'them'} too, tick “Also inside frames” on the step.`;
}
