// Words and checks of the environment and dataset pages. Imports nothing, so it is tested as it is.

// The run browser's language and time zone, as the server checks them (environmentService browserSettingValue).
export function browserSettingProblem(key: string, value: string): string | null {
  const text = value.trim();
  if (!text) return null;
  if (key === 'BROWSER_LOCALE') {
    let ok = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(text);
    if (ok) { try { Intl.getCanonicalLocales(text); } catch { ok = false; } }
    return ok ? null : `“${text}” is not a browser language. Write it like de-DE or en-IN.`;
  }
  if (key === 'BROWSER_TIMEZONE') {
    try { new Intl.DateTimeFormat('en-US', { timeZone: text }); return null; } catch { return `“${text}” is not a timezone. Write it like Europe/Berlin or Asia/Kolkata.`; }
  }
  return null;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const named = (names: string[]) => `${names.slice(0, 3).map(p => `“${p}”`).join(', ')}${names.length > 3 ? ` and ${names.length - 3} more` : ''}`;
// What deleting a dataset or one of its rows takes from what runs with it, for the confirmation text.
// `everyRow`: tests that run with all rows of the dataset, for a row.
export function deleteDataSentence(what: 'dataset' | 'row', tests: number, plans: string[], runs: number, everyRow = 0): string {
  const parts = [];
  if (everyRow > 0) parts.push(`${plural(everyRow, 'test runs', 'tests run')} with every row of this dataset, and will run one time less.`);
  if (tests > 0) parts.push(what === 'row'
    ? `${plural(tests, 'test is', 'tests are')} set to run with it. A test with no other row chosen will not run until one is.`
    : `${plural(tests, 'test runs', 'tests run')} with its data and will no longer have it.`);
  if (plans.length) parts.push(`The batch ${plans.length === 1 ? 'plan' : 'plans'} ${named(plans)} ${plans.length === 1 ? 'uses' : 'use'} ${what === 'row' ? 'it. Where it is the only row chosen, the plan will not run until you choose another' : 'it and will not run until other data is chosen'}.`);
  if (runs > 0) parts.push(`${plural(runs, 'run', 'runs')} used it; ${runs === 1 ? 'its' : 'their'} results stay.`);
  return parts.join(' ') || 'No test or batch plan uses it, and no run used it.';
}
