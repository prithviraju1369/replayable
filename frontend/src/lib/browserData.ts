// What a run in this browser does with the test's data when the recorder is older than 1.0.45 (from then on
// the run dialog offers the rows: BrowserRow in SessionDetail), said before it starts. The
// server decides (backend services/testDataService.js rowForBrowser); this says the same thing.
export interface BrowserDataRow { datasetId: string; datasetName?: string; identifier?: string }

/** `rows`: the rows of the test's own list for the environment chosen. `inUse`: the datasets a step the
 *  run does uses. → `refused`: why this browser is not offered, or null; `note`: what is said when it is. */
export function browserData(rows: BrowserDataRow[], inUse: string[]): { refused: string | null; note: string | null } {
  if (rows.length === 0) return { refused: null, note: null };
  const used = rows.some(r => inUse.includes(r.datasetId));
  if (used && rows.length > 1) return { refused: `this test runs once for each of its ${rows.length} rows of data, and this browser runs one test at a time. To choose a row here, update the Replayable Recorder to 1.0.45 or newer, or choose a single row under Data on the test’s page.`, note: null };
  if (!used) return { refused: null, note: 'No step that is turned on uses this test’s data, so it runs once.' };
  const [r] = rows;
  return { refused: null, note: `Runs with the row ${r.identifier ? `“${r.identifier}”` : 'chosen'}${r.datasetName ? ` of ${r.datasetName}` : ''}.` };
}
