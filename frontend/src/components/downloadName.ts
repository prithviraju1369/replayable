// A pattern that finds a file name like the recorded one again: letters kept, each run of
// digits any digits ("orders-2026-11.csv" → "^orders-\\d+-\\d+\\.csv$"). Offered by the
// download step's editor, never set by itself.
export function namePatternFor(fileName: string): string {
  return `^${String(fileName).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\d+/g, '\\d+')}$`;
}
