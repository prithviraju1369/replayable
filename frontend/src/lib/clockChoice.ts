// The page's clock, as "Set something in the browser" offers it (APP-SIDE.md feature 14). Two ways
// to set it, the new one first: only the page's date stands still and everything else keeps
// running ({ do: 'clock', only: 'date' }, runner engine/browserSteps.js), or the whole clock
// stops, timers too ({ do: 'clock' }: every stored clock step without `only`, run as before).
export type BrowserSpec = Record<string, any>;

export const CLOCK_DOES: { value: string; label: string }[] = [
  { value: 'clockDate', label: 'Set the page’s date and time (everything else keeps running)' },
  { value: 'clock', label: 'Stop the page’s clock at a time (animations and timers stop too)' },
  { value: 'clockForward', label: 'Let the stopped clock run on' },
];

/** Which choice of the list a browser step is. */
export const browserChoiceOf = (s: BrowserSpec): string => (s?.do === 'clock' && s?.only === 'date' ? 'clockDate' : s?.do);

/** The value of a clock choice, or null for any other choice. The time chosen stays when the step goes from one way of setting the clock to the other. */
export function clockSpec(choice: string, was: BrowserSpec = {}): BrowserSpec | null {
  if (choice !== 'clockDate' && choice !== 'clock') return null;
  const at = was?.do === 'clock' && was.at != null && was.at !== '' ? { at: was.at } : {};
  return choice === 'clockDate' ? { do: 'clock', only: 'date', ...at } : { do: 'clock', ...at };
}
