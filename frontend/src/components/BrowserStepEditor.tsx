// Steps about the browser and about special ways to act (runner engine/browserSteps.js): set a
// cookie or a stored value, the window's size, the page's clock, a place, a new tab; put the
// cursor somewhere, scroll to something; and checks of a cookie, a stored value, the tabs.
// Used by "Add step" and, in place, on the test page.
import { useState } from 'react';
import { Button, Input, Select } from '../ui';
import { COMPARE_CHOICES, OPS_WITHOUT_EXPECTED } from '../lib/compareChoices';
import { storeHint } from '../lib/firstPage';
import { knownZone, ownZone, pickable, pickerValue, momentOf } from '../lib/zonedTime';
import { momentWords } from '../lib/stepWords.js';
import { CLOCK_DOES, browserChoiceOf, clockSpec } from '../lib/clockChoice';
import { isPageValueName } from '../lib/pageValueName';
import { SaveStep } from './SaveStep';

export type Spec = Record<string, any>;
export const BROWSER_DOES: { value: string; label: string }[] = [
  { value: 'setCookie', label: 'Set a cookie' }, { value: 'deleteCookies', label: 'Delete cookies' }, { value: 'setStorage', label: 'Store a value (local or session storage)' }, { value: 'clearStorage', label: 'Remove stored values' },
  { value: 'windowSize', label: 'Change the size of the window' }, { value: 'location', label: 'Say where the browser is' }, { value: 'reopen', label: 'Close the browser and open it again' }, { value: 'newTab', label: 'Open a new tab' },
  ...CLOCK_DOES,
];
export const ELEMENT_DOES: { value: string; label: string }[] = [
  { value: 'scrollTo', label: 'Scroll to it' }, { value: 'focus', label: 'Put the cursor in it' }, { value: 'blur', label: 'Leave it (the cursor goes)' }, { value: 'submit', label: 'Send the form it is in' }, { value: 'setValue', label: 'Set its value (a slider, a date)' }, { value: 'click', label: 'Click it with a key held' },
];
const WHATS = [{ value: 'cookie', label: 'a cookie' }, { value: 'localStorage', label: 'a value in the local storage' }, { value: 'sessionStorage', label: 'a value in the session storage' }, { value: 'tabs', label: 'how many tabs are open' }, { value: 'js', label: 'a JavaScript value of the page (window…)' }];
const STORED = [{ op: 'exists', label: 'is there' }, { op: 'notExists', label: 'is not there' }, ...COMPARE_CHOICES.filter(c => !/^date/.test(c.op))];
const TABS = COMPARE_CHOICES.filter(c => ['numEquals', 'gt', 'lt'].includes(c.op));

const num = (v: string) => (v.trim() === '' ? undefined : Number(v));
const fresh = (kind: string, d: string): Spec => (kind === 'browser' ? (clockSpec(d) || { do: d, ...(d === 'windowSize' ? { width: 375, height: 667 } : {}) }) : kind === 'element' ? { do: d, ...(d === 'click' ? { keys: ['ControlOrMeta'] } : {}) } : { what: d, op: d === 'tabs' ? 'numEquals' : 'exists', ...(d === 'tabs' ? { value: '2' } : {}) });
export const startSpec = (kind: string): Spec => fresh(kind, kind === 'browser' ? 'setCookie' : kind === 'element' ? 'scrollTo' : 'cookie');

/** What is missing, in words, or ''. */
export function browserStepProblem(kind: string, s: Spec): string {
  const has = (k: string) => String(s[k] ?? '').trim() !== '';
  if (kind === 'assert-browser' && s.what === 'js' && has('name') && !isPageValueName(String(s.name).trim())) return 'Write only the name of the value, such as digitalData.page.name or dataLayer[*].event: no brackets ( ), no = and no spaces';
  if (kind === 'assert-browser') return s.what !== 'tabs' && !has('name') ? 'Say its name' : !OPS_WITHOUT_EXPECTED.has(s.op) && !['exists', 'notExists'].includes(s.op) && !has('value') ? 'Say what you expect' : '';
  if (s.do === 'setCookie') return has('name') ? '' : 'Say the cookie’s name';
  if (s.do === 'setStorage') return has('key') ? '' : 'Say the key it is stored under';
  if (s.do === 'windowSize') return [s.width, s.height].every(n => Number.isFinite(n) && n >= 100 && n <= 5000) ? '' : 'The width and the height are numbers from 100 to 5000';
  if (s.do === 'location') return Number.isFinite(s.latitude) && Number.isFinite(s.longitude) ? '' : 'Say the latitude and the longitude';
  if (s.do === 'clockForward') return Number.isFinite(s.ms) && s.ms >= 0 ? '' : 'Say for how many seconds';
  if ((s.do === 'newTab' || s.do === 'reopen') && has('url') && !/^(https?:\/\/|\{\{)/.test(String(s.url).trim())) return 'The address starts with https:// or {{BASE_URL}}';
  if (s.do === 'clock' && has('at') && !pickable(s.at) && !String(s.at).includes('{{')) return 'This time is not a date: empty the field, then pick the date and time';
  return '';
}

// The moment a clock step sets, picked in the test's time zone (`timeZone`: the environment's
// BROWSER_TIMEZONE, otherwise the person's own) and kept as a moment. A stored time a picker
// cannot show (a {{NAME}}) keeps its text field.
function ClockTime({ spec, onChange, timeZone }: { spec: Spec; onChange: (s: Spec) => void; timeZone?: string | null }) {
  const { at: _at, ...rest } = spec;
  if (!pickable(spec.at)) {
    return <label className="block text-xs text-muted min-w-0 flex-1 basis-32">Time (empty: the moment the step runs)
      <Input value={spec.at ?? ''} onChange={e => onChange(e.target.value === '' ? rest : { ...rest, at: e.target.value })} className="mt-1 w-full text-sm" />
    </label>;
  }
  const environment = knownZone(timeZone), own = ownZone(), zone = environment || own;
  return (
    <div className="min-w-0 flex-1 basis-56">
      <label className="block text-xs text-muted">Date and time (empty: the moment the step runs)
        <Input type="datetime-local" step={60} value={pickerValue(spec.at, zone)} onChange={e => { const at = momentOf(e.target.value, zone); onChange(at ? { ...rest, at } : rest); }} className="mt-1 w-full text-sm" />
      </label>
      <p className="text-xs text-subtle mt-1">
        {environment ? `In ${environment}, the time zone of this test’s environment.` : `In your own time zone (${own}).`}
        {environment && environment !== own && spec.at ? ` Where you are: ${momentWords(spec.at)}.` : ''}
      </p>
    </div>
  );
}

export function BrowserStepFields({ kind, spec, onChange, firstPage = false, timeZone = null, only = false }: { kind: 'browser' | 'element' | 'assert-browser'; /** what to do was chosen already: no list of it */ only?: boolean; spec: Spec; onChange: (s: Spec) => void; /** the step stands before the test's first page (lib/firstPage.ts) */ firstPage?: boolean; timeZone?: string | null }) {
  const set = (patch: Spec) => onChange({ ...spec, ...patch });
  const field = (label: string, key: string, placeholder = '', type = 'text') => (
    <label className="block text-xs text-muted min-w-0 flex-1 basis-32">{label}
      <Input type={type} value={spec[key] ?? ''} placeholder={placeholder} onChange={e => set({ [key]: type === 'number' ? num(e.target.value) : e.target.value })} className="mt-1 w-full text-sm" />
    </label>);
  const store = <label className="block text-xs text-muted basis-32">Where<Select value={spec.session === true ? 'session' : 'local'} onChange={e => { const { session: _s, ...rest } = spec; onChange(e.target.value === 'session' ? { ...rest, session: true } : rest); }} className="mt-1 w-full text-sm"><option value="local">Local storage</option><option value="session">Session storage</option></Select></label>;
  const choices = kind === 'browser' ? BROWSER_DOES : kind === 'element' ? ELEMENT_DOES : WHATS;
  const now = kind === 'assert-browser' ? spec.what : kind === 'browser' ? browserChoiceOf(spec) : spec.do;
  const ops = now === 'tabs' ? TABS : STORED;
  // From one way of setting the page's clock to the other, the time chosen stays.
  const choose = (d: string) => onChange((kind === 'browser' && clockSpec(d, spec)) || fresh(kind, d));
  return (
    <div className="space-y-2" data-testid="browser-step-fields">
      {!only && <Select aria-label={kind === 'assert-browser' ? 'What to look at' : 'What to do'} value={now} onChange={e => choose(e.target.value)} className="w-full text-sm">
        {choices.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
      </Select>}
      <div className="flex flex-wrap gap-2">
        {kind === 'browser' && now === 'setCookie' && <>{field('Name', 'name', 'theme')}{field('Value', 'value', 'dark')}</>}
        {kind === 'browser' && now === 'deleteCookies' && field('Name (empty: all of them)', 'name')}
        {kind === 'browser' && now === 'setStorage' && <>{field('Key', 'key', 'theme')}{field('Value', 'value', 'dark')}{store}</>}
        {kind === 'browser' && now === 'clearStorage' && <>{field('Key (empty: all of them)', 'key')}{store}</>}
        {kind === 'browser' && now === 'windowSize' && <>{field('Width', 'width', '375', 'number')}{field('Height', 'height', '667', 'number')}</>}
        {kind === 'browser' && now === 'location' && <>{field('Latitude', 'latitude', '48.85', 'number')}{field('Longitude', 'longitude', '2.35', 'number')}</>}
        {kind === 'browser' && now === 'newTab' && field('Address (empty: a blank tab)', 'url', '{{BASE_URL}}/orders')}
        {kind === 'browser' && now === 'reopen' && field('Page to open afterwards (empty: the page it was on)', 'url', 'https://www.your-site.com/account')}
        {kind === 'browser' && (now === 'clock' || now === 'clockDate') && <ClockTime spec={spec} onChange={onChange} timeZone={timeZone} />}
        {kind === 'browser' && now === 'clockForward' && <label className="block text-xs text-muted">Seconds<Input type="number" value={spec.ms == null ? '' : spec.ms / 1000} onChange={e => set({ ms: e.target.value === '' ? undefined : Math.round(Number(e.target.value) * 1000) })} className="mt-1 w-32 text-sm" /></label>}
        {kind === 'element' && now === 'setValue' && field('Value', 'value', '25')}
        {kind === 'element' && now === 'click' && <label className="block text-xs text-muted">Key held<Select value={(spec.keys || [])[0] || 'ControlOrMeta'} onChange={e => set({ keys: [e.target.value] })} className="mt-1 text-sm"><option value="ControlOrMeta">Ctrl (Command on a Mac)</option><option value="Shift">Shift</option><option value="Alt">Alt</option></Select></label>}
        {kind === 'assert-browser' && now !== 'tabs' && (now === 'js' ? field('Its name, as you would type it in the browser’s console', 'name', 'digitalData.page.name') : field('Its name', 'name', 'theme'))}
        {kind === 'assert-browser' && <label className="block text-xs text-muted basis-40">It<Select aria-label="How it should compare" value={spec.op} onChange={e => set({ op: e.target.value })} className="mt-1 w-full text-sm">{ops.map(c => <option key={c.op} value={c.op}>{c.label}</option>)}</Select></label>}
        {kind === 'assert-browser' && !OPS_WITHOUT_EXPECTED.has(spec.op) && !['exists', 'notExists'].includes(spec.op) && field('What you expect', 'value')}
      </div>
      {kind === 'browser' && now === 'reopen' && (
        <div className="text-xs text-muted space-y-1" data-testid="reopen-hint">
          <p>Like quitting the browser and starting it again: all its tabs close. A sign-in meant to last only until the browser closes is gone. One that has an end date stays: that is what “Remember me” usually makes, and some sites always do.</p>
          <p>Then add a check of what should be true now, such as the page says “Sign out”.</p>
        </div>
      )}
      {kind === 'browser' && storeHint(now, firstPage) && <p className="text-xs text-subtle">{storeHint(now, firstPage)}</p>}
      {kind === 'assert-browser' && now === 'js' && (
        <div className="text-xs text-muted space-y-1" data-testid="page-value-hint">
          <p>For a list such as dataLayer, write <code>[*]</code> for any entry: <code>dataLayer[*].event</code> is exactly <code>purchase</code> passes when one entry has it. To count the entries, check <code>dataLayer.length</code>.</p>
          <p>It is read on the page the test is on at this step, and waited for up to 5 seconds. When the check fails, the run shows what the page had.</p>
        </div>
      )}
      {kind === 'assert-browser' && now !== 'tabs' && now !== 'js' && <p className="text-xs text-subtle">What it holds is never shown on a run: it may be a sign-in.</p>}
    </div>
  );
}

export function BrowserStepEditor({ kind, value, onSave, firstPage = false, timeZone = null }: { kind: 'browser' | 'element' | 'assert-browser'; value: string | null; onSave: (value: string) => void; firstPage?: boolean; timeZone?: string | null }) {
  const stored: Spec = (() => { try { return JSON.parse(value || '{}') || {}; } catch { return {}; } })();
  const [spec, setSpec] = useState<Spec>(stored);
  const problem = browserStepProblem(kind, spec), dirty = JSON.stringify(spec) !== JSON.stringify(stored);
  return (
    <div className="rounded-md border border-line bg-raised p-3 text-xs space-y-2">
      <BrowserStepFields kind={kind} spec={spec} onChange={setSpec} firstPage={firstPage} timeZone={timeZone} />
      {dirty && problem && <p className="text-muted">{problem}</p>}
      <SaveStep dirty={dirty} disabled={!!problem} onSave={() => onSave(JSON.stringify(spec))} />
    </div>
  );
}
