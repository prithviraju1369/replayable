// Where the test's first page is, for the hint of a step that stores a value (APP-SIDE.md feature
// 6). The server's rule (backend lib/firstPage.js): a storage step that no step before it opens a
// page for is stored for the site of the first page the test opens, before that page loads. A page
// is opened by "Open a page" and by a new tab opened at an address.
interface StepLike { sequence?: number | null; action_type?: string | null; value?: string | null }

export function opensPage(step: StepLike): boolean {
  if (step.action_type === 'navigate') return true;
  if (step.action_type !== 'browser') return false;
  let s: any;
  try { s = JSON.parse(step.value || ''); } catch { return false; }
  return !!s && s.do === 'newTab' && typeof s.url === 'string' && s.url.trim() !== '';
}

/** True when no step numbered below `sequence` opens a page: a step there comes before the test's first page. */
export function beforeFirstPage(steps: StepLike[], sequence: number | null | undefined): boolean {
  return !steps.some(s => sequence != null && Number(s.sequence ?? 0) < Number(sequence) && opensPage(s));
}

/**
 * The line under a cookie or a stored value in "Set something in the browser". Before the first page,
 * a stored value waits for that page (the server marks the step `early`: backend lib/firstPage.js).
 */
export function storeHint(does: string, firstPage: boolean): string | null {
  if (does === 'setStorage' && firstPage) return 'For the site of the first page the test opens, before that page loads. A sign-in goes into a secret of the environment, or a value remembered from an API step: write {{NAME}} here.';
  if (does === 'setCookie' || does === 'setStorage') return 'For the site that is open. A sign-in goes into a secret of the environment: write {{NAME}} here.';
  return null;
}
