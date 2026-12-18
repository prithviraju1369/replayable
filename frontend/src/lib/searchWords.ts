// What the search (Ctrl K or ⌘ K) finds beyond pages, projects and tests: the words a tester
// knows from other tools (they open where that thing is done here), the parts of the guide,
// and the sections of Settings. Plain data, so a test can hold it to the pages it points at.
// The guide's own lists are handed in (lib/featureGuide.ts), so this file imports nothing.
import type { GuideSection, FirstTest, QaWord } from './featureGuide';
export interface GuideLists { FEATURE_GUIDE: GuideSection[]; FIRST_TESTS: FirstTest[]; QA_WORDS: QaWord[] }

export interface SearchEntry { id: string; label: string; group: string; to: string; keywords?: string }

/**
 * Where an entry opens, by name: the search adds a "Go to" row with it under a tester's word or a section of
 * Settings (the third look of 2026-12-07, finding 10: "Flaky test: here “Try again when a run fails”" was the only
 * line, and nothing said where pressing it leads, unlike "slack", which listed "Go to: Settings").
 */
// The parts of the guide that are not one of its tables, by their place on the page (pages/Guide.tsx).
const GUIDE_TOP: Record<string, string> = { how: 'How it works', parts: 'The parts of Replayable', 'first-tests': 'Your first five tests', 'can-test': 'What you can test', tools: 'Works with your other tools', 'set-up': 'Where things are set up', words: 'Words a tester may know' };
const PLACES: Record<string, string> = {
  '/projects': 'Projects', '/batches': 'Batches', '/traceability': 'Traceability', '/datasets': 'Datasets', '/dynamic-placeholders': 'Dynamic placeholders', '/page-elements': 'Page elements', '/environments': 'Environments', '/workers': 'Where tests run',
};
export function placeName(to: string, guide: GuideLists): string {
  const [path, part] = to.split('#');
  if (path === '/settings') { const s = SETTINGS_SECTIONS.find(x => x.id === part); return s ? `Settings, “${s.label}”` : 'Settings'; }
  if (path === '/guide') {
    const title = GUIDE_TOP[part || ''] || (part === 'advanced-steps' ? 'Advanced steps' : guide.FEATURE_GUIDE.find(x => x.id === part)?.title);
    return title ? `The guide, “${title}”` : 'The guide';
  }
  return PLACES[path] || '';
}
/**
 * The "Go to" rows for what was found: one per place a found word or Settings section opens, in the order found.
 * `already`: the addresses the "Go to" group lists anyway (a page that matched by itself is not said twice).
 */
export function goToRows(found: SearchEntry[], guide: GuideLists, already: string[] = []): SearchEntry[] {
  const seen = new Set(already);
  const out: SearchEntry[] = [];
  for (const e of found) {
    if (e.group !== 'Words a tester may know' && e.group !== 'Settings') continue;
    const name = placeName(e.to, guide);
    if (!name || seen.has(e.to)) continue;
    seen.add(e.to);
    out.push({ id: `goto-${e.id}`, label: name, group: 'Go to', to: e.to });
  }
  return out;
}

/** The sections of Settings, by the id each has on the page (pages/Settings.tsx and its section components). */
export const SETTINGS_SECTIONS: { id: string; label: string; keywords: string }[] = [
  { id: 'usage', label: 'Usage', keywords: 'minutes storage used month cloud tokens editors viewers' },
  { id: 'workspace', label: 'Workspace', keywords: 'rename name organization org company' },
  { id: 'members', label: 'Members', keywords: 'invite people users team editors viewers roles admin owner invitation' },
  { id: 'api-keys', label: 'API keys', keywords: 'key token ci pipeline runner computer recorder' },
  { id: 'notifications', label: 'Notifications', keywords: 'slack alerts messages webhook failed runs notify' },
  { id: 'ai', label: 'Ask Replayable', keywords: 'openai key agent summary summaries limits' },
  { id: 'browserstack', label: 'BrowserStack', keywords: 'real devices phones browsers cross-browser' },
  { id: 'jira', label: 'Jira', keywords: 'stories bugs tickets atlassian' },
  { id: 'zephyr', label: 'Zephyr', keywords: 'test cases test cycles executions' },
  { id: 'connected-apps', label: 'Connected apps', keywords: 'claude chatgpt mcp assistant apps' },
  { id: 'sso', label: 'Single sign-on', keywords: 'sso okta entra azure google saml oidc company sign-in login' },
  { id: 'audit-log', label: 'Audit log', keywords: 'history who changed what' },
  { id: 'profile', label: 'Your profile', keywords: 'my name email password account sign-in change password' },
  { id: 'new-workspace', label: 'New workspace', keywords: 'create another workspace organization' },
  { id: 'delete-account', label: 'Delete my account', keywords: 'remove close account leave cancel erase my data' },
];

const guideParts = ({ FEATURE_GUIDE, FIRST_TESTS }: GuideLists): SearchEntry[] => [
  { id: 'guide-how', label: 'Guide: How it works', group: 'Guide', to: '/guide#how', keywords: 'how to use start begin overview order record check run result getting started' },
  { id: 'guide-parts', label: 'Guide: The parts of Replayable', group: 'Guide', to: '/guide#parts', keywords: 'recorder chrome extension web app dashboard desktop app windows mac command line npx npm cli ask replayable ai assistants claude chatgpt cursor which do i need install' },
  { id: 'guide-can-test', label: 'Guide: What you can test', group: 'Guide', to: '/guide#can-test', keywords: 'what can i test be tested check sorted list email api database download accessibility figma browsers phone staging' },
  { id: 'guide-tools', label: 'Guide: Works with your other tools', group: 'Guide', to: '/guide#tools', keywords: 'integrations integrate jira zephyr xray testrail slack figma browserstack pipeline jenkins github actions gitlab harness claude chatgpt cursor sso okta' },
  { id: 'guide-set-up', label: 'Guide: Where things are set up', group: 'Guide', to: '/guide#set-up', keywords: 'configure configuration settings where set up options change' },
  { id: 'guide-first-tests', label: 'Guide: Your first five tests', group: 'Guide', to: '/guide#first-tests', keywords: `examples start begin how to first test ${FIRST_TESTS.map(t => t.title).join(' ')} cart login` },
  ...FEATURE_GUIDE.map(s => ({ id: `guide-${s.id}`, label: `Guide: ${s.title}`, group: 'Guide', to: `/guide#${s.id}`, keywords: s.items.filter(i => !i.advanced).map(i => i.name).join(' ') })),
  { id: 'guide-advanced-steps', label: 'Guide: Advanced steps', group: 'Guide', to: '/guide#advanced-steps', keywords: FEATURE_GUIDE.flatMap(s => s.items.filter(i => i.advanced).map(i => i.name)).join(' ') },
  { id: 'guide-words', label: 'Guide: Words a tester may know', group: 'Guide', to: '/guide#words', keywords: 'glossary vocabulary terms dictionary qa words' },
];

/**
 * What the search answers for a word a tester knows: the word used here, in the plainest form, with a few words
 * of what it is where the word alone would need another word ("a check (what must be true on the page)").
 * By the term of QA_WORDS; the guide's own table keeps its fuller wording. searchWords.test.ts holds every term to a line here.
 */
export const SEARCH_ANSWERS: Record<string, string> = {
  'Assertion': 'a check (what must be true on the page)',
  'Test case': 'a test',
  'Test suite, test cycle': 'a batch',
  'Test plan': 'a batch (several tests run together)',
  'Regression, smoke': 'a tag, such as smoke',
  'Test execution': 'a run',
  'Expected and actual result': 'Expected and What happened',
  'Defect': 'a bug',
  'Requirement': 'a story (the ticket a test belongs to)',
  'Retry': '“Try again when a run fails”',
  'Data-driven test': 'a dataset (one run for each row)',
  'Mock, stub': '“Pretend the server answers something”',
  'Locator, selector, XPath': 'under Technical details',
  'Baseline, visual regression': 'an accepted screenshot',
  'Evidence': 'a screenshot',
  'Runner, agent, worker': 'a computer that runs tests',
  'Environment (staging, live)': 'an environment (a website address)',
};
/** "Assertion: here a check (what must be true on the page)" */
export const searchAnswer = (w: Pick<QaWord, 'term' | 'here'>): string => `${w.term}: here ${SEARCH_ANSWERS[w.term] ?? `“${w.here}”`}`;

/** Everything fixed the search adds. The label says the word a person typed AND what it is here. */
export const searchEntries = (guide: GuideLists): SearchEntry[] => [
  ...guide.QA_WORDS.map((w, n) => ({ id: `word-${n}`, label: searchAnswer(w), group: 'Words a tester may know', to: w.to, keywords: `${w.here} ${w.where}` })),
  // Words the guide's table does not list, asked for by a tester in the second review (2026-12-07).
  { id: 'word-validation', label: 'Validation: here a check (what must be true on the page)', group: 'Words a tester may know', to: '/guide#checks', keywords: 'validate validations verify verification add check' },
  { id: 'word-flaky', label: 'Flaky test: here “Try again when a run fails” (retry)', group: 'Words a tester may know', to: '/guide#edit', keywords: 'flaky flakiness unstable intermittent sometimes fails retries the test’s page more settings when a run fails' },
  { id: 'word-skipped', label: 'Skipped: here a step says “Not checked” or “Not shown, left out”', group: 'Words a tester may know', to: '/guide#run', keywords: 'skip skips a step that did not run not executed ignored a test a batch could not run is left out' },
  { id: 'word-schedule', label: 'Schedule, nightly run: set in the desktop app', group: 'Words a tester may know', to: '/workers', keywords: 'schedules scheduled cron timer every night recurring' },
  // Dynamic placeholders (the page for a value a run works out itself, such as a date in the site's own format).
  { id: 'word-page-elements', label: 'Selector, locator, page object: here Page elements', group: 'Words a tester may know', to: '/page-elements', keywords: 'selector selectors locator locators xpath css page object model object repository element change everywhere' },
  { id: 'word-placeholders', label: 'Placeholder, variable: here Dynamic placeholders', group: 'Words a tester may know', to: '/dynamic-placeholders', keywords: 'dynamic placeholder placeholders variable variables date dates today tomorrow random number letters email unique timestamp braces value changes with each run' },
  ...guideParts(guide),
  ...SETTINGS_SECTIONS.map(s => ({ id: `settings-${s.id}`, label: `Settings: ${s.label}`, group: 'Settings', to: `/settings#${s.id}`, keywords: s.keywords })),
];

/** A tag of the workspace, as the search lists it: it opens Batches on that tag. */
export const tagEntry = (tag: string): SearchEntry => ({ id: `tag-${tag}`, label: `Tag: ${tag}`, group: 'Tags', to: `/batches?tag=${encodeURIComponent(tag)}`, keywords: 'tag label suite run the tests with this tag' });

/** Whether an entry answers what was typed: every word typed is somewhere in its label, group or keywords. */
export function matches(e: { label: string; group: string; keywords?: string }, typed: string): boolean {
  const hay = `${e.label} ${e.group} ${e.keywords || ''}`.toLowerCase();
  return typed.toLowerCase().split(/\s+/).filter(Boolean).every(w => hay.includes(w));
}
