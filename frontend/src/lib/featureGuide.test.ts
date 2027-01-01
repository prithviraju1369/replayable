import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FEATURE_GUIDE, FIRST_TESTS, QA_WORDS, GUIDE_SCHEDULES_WHERE, guideNames, HOW_IT_WORKS, GUIDE_PARTS, CAN_TEST, NOT_FOR, WORKS_WITH, SET_UP } from './featureGuide.ts';
import { saysForm, sentAsForm } from './apiCallEdit.ts';

const here = path.dirname(fileURLToPath(import.meta.url));

test('the guide names every step of "Add step" as the dialog names it', () => {
  const dialog = fs.readFileSync(path.join(here, '../components/AddStepDialog.tsx'), 'utf8');
  const block = dialog.slice(dialog.indexOf('const ACTION_TYPES'), dialog.indexOf('];', dialog.indexOf('const ACTION_TYPES')));
  const labels = Array.from(block.matchAll(/label: (?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)")/g)).map(m => (m[1] ?? m[2]).replace(/\\'/g, "'"));
  assert.ok(labels.length >= 15, `read ${labels.length} labels`);
  assert.deepEqual(guideNames('steps'), labels);
});

test('the guide names every entry of the recorder\'s "+ Add check" menu as the menu names it', (t) => {
  // The menu's list lives in checkMenu.js since recorder 1.0.32 (in RecordingToolbar.jsx before that).
  const dir = path.join(here, '../../../../replayable-recorder/src/overlay/components');
  const toolbar = [path.join(dir, 'checkMenu.js'), path.join(dir, 'RecordingToolbar.jsx')].find(f => fs.existsSync(f) && fs.readFileSync(f, 'utf8').includes('export const CHECK_MENU'));
  if (!toolbar) { t.skip('the recorder\'s repository is not beside this one'); return; }
  const src = fs.readFileSync(toolbar, 'utf8');
  const block = src.slice(src.indexOf('export const CHECK_MENU'), src.indexOf('];', src.indexOf('export const CHECK_MENU')));
  const labels = Array.from(block.matchAll(/label: '((?:[^'\\]|\\.)*)'/g)).map(m => m[1]);
  assert.equal(labels.length, 5, 'two ways to check and three tools');
  // Every entry of the menu is explained under its own name (the guide also explains what a card offers beyond that).
  for (const label of labels) assert.ok(guideNames('checks').includes(label), label);
});

test('every entry says what it does and how', () => {
  for (const s of FEATURE_GUIDE) {
    assert.ok(s.title && s.where && s.intro && s.items.length > 0, s.id);
    for (const i of s.items) assert.ok(i.name && i.does.length > 10 && i.how.length > 0 && i.how.every(h => h.length > 3), `${s.id}: ${i.name}`);
  }
});

const item = (name: string) => FEATURE_GUIDE.flatMap(s => s.items).find(i => i.name === name)!;

test('the rules said to be added on the test\'s page are in its "Add a rule…" list, under the same words', () => {
  const editor = fs.readFileSync(path.join(here, '../components/ListCheckEditor.tsx'), 'utf8');
  const block = editor.slice(editor.indexOf('const NEW_RULES'), editor.indexOf('\n  ];', editor.indexOf('const NEW_RULES')));
  const labels = Array.from(block.matchAll(/label: (?:'((?:[^'\\]|\\.)*)'|`([^`]*)`)/g)).map(m => (m[1] ?? m[2]).toLowerCase());
  const said = /Rules that are needed less often \(([^)]*)\) are added on the test’s page/.exec(item('Several values together').more || '');
  assert.ok(said, 'the guide says which rules');
  const rules = said![1].split(', ');
  assert.deepEqual(rules, ['in sequence', 'at least one', 'none of them', 'exactly these']);
  for (const r of rules) assert.ok(labels.some(l => l.startsWith(r)), r);
});

test('the guide\'s words for form fields are what the API editor sends as form fields', () => {
  const more = item('Ask a server directly (API)').more || '';
  const header = /the header (Content-Type): ([^\s]+) and the fields written as (\{ "name": "value" \})/.exec(more);
  assert.ok(header, more);
  assert.equal(saysForm([[header![1], header![2]]]), true);
  assert.equal(sentAsForm({ stored: undefined, headers: [[header![1], header![2]]], text: header![3], hasBody: true, changed: true }), true);
});

test('the block says how to act once for each thing found', () => {
  assert.match(item('A block: repeat steps, or run them only if…').does, /repeats them while something is shown: for example once for each row shown, acting on the first one each time\.$/);
});

test('the guide says the known fault, the comparison and "Fail a step when the page…" as the test page says them', async () => {
  const { MARK_LABEL, removeLabel } = await import('./knownFault.js');
  const { FAIL_WHEN_HEADING } = await import('./failWhen.ts');
  const page = fs.readFileSync(path.join(here, '../pages/SessionDetail.tsx'), 'utf8');
  assert.ok(item('A known issue').how[0].includes(`“${MARK_LABEL}”`));
  assert.ok(item('A known issue').how[1].includes(`“${removeLabel([], { why: 'x' }).label}”`));
  assert.ok(page.includes('>Compare it with another value</MenuItem>') && item('Compare it with another value').how[0].includes('“Compare it with another value”'));
  assert.ok(item(FAIL_WHEN_HEADING).how[0].includes(`“${FAIL_WHEN_HEADING}”`));
  // The warn-only line is named as the step's menu names it now.
  const { WARN_ONLY_LABEL } = await import('./knownFault.js');
  assert.ok(item('A step that may or may not be there').how[0].includes(`“${WARN_ONLY_LABEL}”`));
});

test('the first five tests come before the tables, each with what to record and what to check', () => {
  assert.deepEqual(FIRST_TESTS.map(t => t.title), ['Sign in', 'Search', 'Add to basket', 'Checkout', 'Contact form']);
  for (const t of FIRST_TESTS) assert.ok(t.record.length > 0 && t.check.length > 0, t.title);
  const page = fs.readFileSync(path.join(here, '../pages/Guide.tsx'), 'utf8');
  assert.ok(page.indexOf('Your first five tests') > 0 && page.indexOf('Your first five tests') < page.indexOf('FEATURE_GUIDE.map(s => {'), 'the first tests are above the tables');
  // the recorder's own words, not older ones
  const all = JSON.stringify(FIRST_TESTS);
  assert.match(all, /Record this site/); assert.match(all, /\+ Add check/); assert.doesNotMatch(all, /selector|assertion|validation/i);
});

test('the steps the dialog lists under "Advanced" are the guide\'s "Advanced steps", and no other', () => {
  const dialog = fs.readFileSync(path.join(here, '../components/AddStepDialog.tsx'), 'utf8');
  const block = dialog.slice(dialog.indexOf('const ACTION_TYPES'), dialog.indexOf('];', dialog.indexOf('const ACTION_TYPES')));
  // an entry with an `example` line is one the dialog puts under "Advanced"
  const advancedThere = block.split('\n').filter(l => /label: /.test(l) && /example: /.test(l)).map(l => /label: (?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)")/.exec(l)!).map(m => (m[1] ?? m[2]).replace(/\\'/g, "'"));
  assert.ok(advancedThere.length >= 5, `read ${advancedThere.length}`);
  const advancedHere = FEATURE_GUIDE.flatMap(s => s.items.filter(i => i.advanced).map(i => i.name));
  assert.deepEqual(advancedHere, advancedThere);
  for (const name of ['Check something on the page', 'Click', 'Type into a field', 'Wait']) assert.ok(!advancedHere.includes(name), name);
});

test('the words a tester may know: each has the word used here and a place the search can open', () => {
  const want = ['assertion', 'test case', 'test suite', 'test cycle', 'regression', 'smoke', 'defect', 'requirement', 'retry', 'data-driven', 'mock', 'stub', 'locator', 'selector', 'baseline', 'test plan'];
  const terms = QA_WORDS.map(w => w.term.toLowerCase()).join(' | ');
  for (const w of want) assert.ok(terms.includes(w), w);
  const anchors = new Set(['first-tests', 'advanced-steps', 'words', ...FEATURE_GUIDE.map(s => s.id)]);
  for (const w of QA_WORDS) {
    assert.ok(w.here && w.where && w.to.startsWith('/'), w.term);
    if (w.to.startsWith('/guide#')) assert.ok(anchors.has(w.to.slice(7)), `${w.term} opens ${w.to}`);
  }
});

test('schedules: the guide says where they are set, in the sentence every page uses', () => {
  const links = fs.readFileSync(path.join(here, 'links.ts'), 'utf8');
  assert.ok(links.includes(`'${GUIDE_SCHEDULES_WHERE}'`), 'links.ts SCHEDULES_WHERE is the same sentence');
  assert.deepEqual(item('Schedules').how, [GUIDE_SCHEDULES_WHERE]);
  assert.equal(item('Schedules').link?.to, 'download');
});

// ---- The direction around the tables: the parts, what can be tested, the tools, where things are set up ----

const read = (rel: string) => fs.readFileSync(path.join(here, rel), 'utf8');

test('every link of the guide opens a page, a Settings section or a part of the guide that exists', () => {
  const routes = read('../routes.tsx');
  const settings = read('../pages/Settings.tsx');
  const page = read('../pages/Guide.tsx');
  const sections = Array.from(settings.slice(settings.indexOf('const SECTIONS'), settings.indexOf('];', settings.indexOf('const SECTIONS'))).matchAll(/\['([a-z-]+)', '/g)).map(m => m[1]);
  assert.ok(sections.length >= 12, `read ${sections.length} Settings sections`);
  const guideParts = new Set(['advanced-steps', ...FEATURE_GUIDE.map(s => s.id), ...Array.from(page.matchAll(/<section id="([a-z-]+)"/g)).map(m => m[1])]);
  const links = [
    ...GUIDE_PARTS.map(p => p.link?.to), ...CAN_TEST.map(c => c.to), ...WORKS_WITH.map(w => w.to), ...SET_UP.flatMap(g => g.rows.map(r => r.to)),
    ...FEATURE_GUIDE.flatMap(s => s.items.map(i => i.link?.to)),
  ].filter(Boolean) as string[];
  assert.ok(links.length > 40, `${links.length} links`);
  for (const to of links) {
    if (to === 'download' || to === 'extension') continue;
    const [where, part] = to.split('#');
    if (where === '/guide') { assert.ok(guideParts.has(part), `${to}: no such part of the guide`); continue; }
    assert.ok(routes.includes(`path: '${where.slice(1)}'`), `${to}: no such page`);
    if (part) { assert.equal(where, '/settings', to); assert.ok(sections.includes(part), `${to}: no such Settings section`); }
  }
  // "What you can test" sends a person to a table that is on the page.
  for (const c of CAN_TEST) assert.ok(c.to.startsWith('/guide#'), c.want);
});

test('the guide page has its parts in the order a person needs them', () => {
  const page = read('../pages/Guide.tsx');
  const order = ['id="how"', 'id="parts"', 'id="first-tests"', 'id="can-test"', 'id="everything"', 'id="tools"', 'id="set-up"', 'id="words"'].map(x => page.indexOf(x));
  assert.ok(order.every(n => n > 0), order.join(' '));
  assert.deepEqual([...order].sort((a, b) => a - b), order);
  // the list at the top of the page names the same parts
  const top = page.slice(page.indexOf('const TOP = '), page.indexOf('];', page.indexOf('const TOP = ')));
  for (const id of ['how', 'parts', 'first-tests', 'can-test', 'everything', 'tools', 'set-up', 'words']) assert.ok(top.includes(`['${id}', `), id);
});

test('the parts: recorder, web app, desktop app, command line, Ask Replayable, AI assistants, each with how to get it', () => {
  assert.deepEqual(GUIDE_PARTS.map(p => p.id), ['recorder', 'dashboard', 'desktop', 'cli', 'ask', 'assistants']);
  for (const p of GUIDE_PARTS) assert.ok(p.forWhat.length > 10 && p.does.length >= 2 && p.get.length > 20 && p.link, p.id);
  assert.equal(HOW_IT_WORKS.length, 5);
  assert.match(NOT_FOR, /not for apps installed on a phone or a computer/);
  // the command is the one the product shows to copy, never the package's internal name
  const all = JSON.stringify([GUIDE_PARTS, WORKS_WITH, SET_UP, FEATURE_GUIDE, HOW_IT_WORKS]);
  // this copy has no package on npm: the command runs from a checkout
  assert.doesNotMatch(all, /npx replayable/);
  assert.ok(read('./commandLine.ts').includes("export const CLI_COMMAND = 'replayable-runner';"));
  assert.match(GUIDE_PARTS.find(p => p.id === 'cli')!.name, /replayable-runner/);
  // and no plans
  assert.doesNotMatch(all, /\bPro\b|Enterprise|Billing/);
});

test('the labels the direction quotes are the product\'s own', () => {
  // [words in the guide, the file that shows them]
  const said: [string, string][] = [
    ['Connect Jira', '../components/JiraSettingsSection.tsx'], ['Create in Jira', '../components/ReportBugDialog.tsx'], ['Report a bug', '../pages/RunResults.tsx'],
    ['Create a Jira bug for each failed test', '../components/RunPlans.tsx'], ['Linked test case', '../components/TestLinksPanel.tsx'], ['Connect Zephyr', '../components/ZephyrSettingsSection.tsx'],
    ['Design checks', '../components/ProjectCard.tsx'], ['Add a Figma token', '../components/ProjectCard.tsx'], ['Advanced: sent with every run', '../components/ProjectCard.tsx'],
    ['More browsers, on real computers (BrowserStack)', '../pages/SessionDetail.tsx'], ['Configure and run…', '../pages/SessionDetail.tsx'],
    ['From your pipeline, on the pipeline’s own machine', '../pages/RunPlan.tsx'], ['Copy pipeline for Harness', '../pages/RunPlan.tsx'],
    ['Pipeline key', '../pages/Settings.tsx'], ['Computer key', '../pages/Settings.tsx'],
    ['Summarize with AI', '../components/RunAiPanel.tsx'], ['Ask about this run', '../components/RunAiPanel.tsx'],
    ['Scheduled runs on this computer', '../components/ThisMachine.tsx'], ['Sign in with SSO', '../pages/Login.tsx'],
    ['Tags and links', '../pages/SessionDetail.tsx'], ['When it runs', '../pages/SessionDetail.tsx'], ['Default environment', '../pages/SessionDetail.tsx'],
    ['Recorded secrets', '../pages/SessionDetail.tsx'], ['More settings', '../pages/SessionDetail.tsx'], ['Run once per row', '../pages/SessionDetail.tsx'],
  ];
  const all = JSON.stringify([HOW_IT_WORKS, GUIDE_PARTS, CAN_TEST, WORKS_WITH, SET_UP]);
  for (const [words, file] of said) {
    assert.ok(all.includes(words), `the guide no longer says “${words}”: take it out of this list`);
    assert.ok(read(file).replace(/'/g, '’').includes(words.replace(/'/g, '’')), `“${words}” is not in ${file} any more`);
  }
  // each Settings section the guide names is called that on the Settings page
  const settings = read('../pages/Settings.tsx');
  for (const name of ['Jira', 'Zephyr', 'Notifications', 'BrowserStack', 'API keys', 'Connected apps', 'Ask Replayable', 'Single sign-on', 'Members', 'Audit log']) {
    assert.ok(all.includes(`Settings → ${name}`), `Settings → ${name}`);
    assert.ok(settings.includes(`'${name}']`), `Settings has no section called ${name}`);
  }
  // and each page of the menu
  const menu = read('../components/layout/AppShell.tsx');
  for (const name of ['Environments', 'Datasets', 'Dynamic placeholders', 'Page elements', 'Batches', 'Export and import', 'Where tests run']) {
    assert.ok(all.includes(name), name);
    assert.ok(menu.includes(`label: '${name}'`), `the menu has no ${name}`);
  }
});

test('every tool says what it gives, where it is set up, who may and where it is used', () => {
  for (const w of WORKS_WITH) assert.ok(w.gives.length > 20 && w.setUp.length > 10 && w.who.length > 5 && w.use.length > 10, w.name);
  for (const name of ['Jira', 'Zephyr', 'Slack', 'Figma', 'BrowserStack']) assert.ok(WORKS_WITH.some(w => w.name === name), name);
  assert.deepEqual(SET_UP.map(g => g.id), ['test', 'project', 'shared', 'where', 'workspace']);
  for (const g of SET_UP) for (const r of g.rows) assert.ok(r.what.length > 8 && r.where.length > 5, `${g.id}: ${r.what}`);
});
