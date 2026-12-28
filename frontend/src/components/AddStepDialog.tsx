import { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { withState } from '../lib/stateRule';
import { wordsLocators, type WordsKind } from '../lib/wordsLocators';
import { Select, useDialog } from '../ui';
import { stepLabel, plainStep, scrollValue } from '../lib/stepLabels';
import { useProjectTests, testItems } from './RunTestEditor';
import { Picker } from '../ui/Picker';
import { ATTRIBUTE_CHOICES, ATTRIBUTE_OPS_WITHOUT_VALUE, classAttributeProblem, cleanClassName, elementOfStep, elementsOfTest, othersOfTest, savedAttributeRule } from '../lib/classAttributeRules';
import { BlockFields, blockProblem, blockToSave, blockExplained, knownElementsOf, type BlockSpec } from './BlockEditor';
import { plainTarget } from '../lib/stepLabels';
import { NUMBER_PART, compareSentence, type ElementRule } from '../lib/stepWords.js';
import { ValueTerms } from './ValueTerms';
import { COMPARE_IT_OPS, COMPARE_TEXT_OPS, termsFor, termsOf, comparableInTest, compareSpecOf, conditionName, conditionNames, namesUsed, placeAfter, placeProblem, termsProblem, tooManyValues, type Term } from '../lib/valueTerms';
import { BrowserStepFields, browserStepProblem, startSpec, type Spec as BrowserSpec } from './BrowserStepEditor';
import { RequestPicker } from './RequestPicker';
import { TagCheckFields } from './TagCheckFields';
import { TAG_KINDS, savedTag, startTag, tagProblem, type TagSpec } from '../lib/tagCheck';
import { beforeFirstPage } from '../lib/firstPage';
import { SizeFields } from './SizeFields';
import { OtherTextFields } from './OtherTextFields';
import { RememberedChips } from './RememberedChips';
import { NUMBER_OPS, COMPARE_CHOICES } from '../lib/compareChoices';
import { KeepMoreFields, KeepSelect, type KeepMore } from './KeepSelect';
import { OTHER_FRAME, sameFrame, sizeAgainst, sizeProblem, startSize } from '../lib/sizeRule';
import { rememberedInTest } from '../lib/remembered';
import { THING_RULES, WORKED_OUT, namesIn, type ThingRule, afterItsChecks } from '../lib/thingRules';
import { KEEPS, KEEPS_WITH_PART, PAGE_VALUES, keepProblem, keptKind, sizesAmong, elementSpec, nameAlsoGiven, nameProblem, normalizeName, pageValueProblem, suggestedName } from '../lib/rememberStep';

// 'compare' is not in the dialog's own list: it is opened set to it, by "Compare it with another value".
type ActionType = 'check' | 'remember' | 'browser' | 'element' | 'assert-browser' | 'page-value' | 'wait' | 'navigate' | 'wait-for-url' | 'click' | 'fill' | 'select' | 'hover' | 'press' | 'scroll' | 'history' | 'reopen' | 'set-offline' | 'api-call' | 'run-test' | 'force-response' | 'db-query' | 'email' | 'block' | 'compare';
type LocatorType = 'words' | 'css' | 'xpath';

interface Props {
  /** The test's project and its own id: for "Run another test's steps". */
  projectId?: string | null;
  sessionId?: string | null;
  actions: { id: string; sequence: number; action_type: string; value?: string | null; url?: string | null; locator_value_1?: string | null; locator_value_2?: string | null; locator_value_3?: string | null }[];
  /** the test's last run: its requests are offered to pick a forced answer's address from */
  lastRunId?: string | null;
  /** the time zone of the test's environment (BROWSER_TIMEZONE), for a time the page's clock is set to */
  timeZone?: string | null;
  afterSequence: number | null;
  onConfirm: (afterSequence: number | null, action: any) => Promise<void>;
  onClose: () => void;
  /** "Compare it with another value": the names the step it was opened from remembers (the dialog is set to a comparison) */
  compare?: { names: string[] } | null;
  /** "Add a check of this element": the step whose element is checked (the dialog is set to a check of it) */
  checkOf?: string | null;
  /** "Remember a value from this element": the step whose element it is read from */
  keepOf?: string | null;
  /** the default environment's variables that are not secret: an "only if" may look at them */
  environmentNames?: string[];
  /** every name the default environment or a recorded secret of the test gives a value, secret ones too */
  givenNames?: string[];
}

// The usability review of 2026-12-06 (B1, F16): the commonest thing a tester adds, a check of what the
// page shows, is the first entry, in the recorder's words; the kinds a developer uses are under
// "Advanced", each with one line that says what it is for.
const ACTION_TYPES: { value: ActionType; label: string; /** under "Advanced": what it is for, in one line */ example?: string }[] = [
  { value: 'check', label: 'Check something on the page' },
  { value: 'remember', label: 'Remember a value, to compare or type later' },
  { value: 'wait', label: 'Wait' },
  { value: 'navigate', label: 'Open a page' },
  { value: 'wait-for-url', label: 'Wait until a page opens' },
  { value: 'click', label: 'Click' },
  { value: 'fill', label: 'Type into a field' },
  { value: 'select', label: 'Choose from a list' },
  { value: 'hover', label: 'Point at something' },
  { value: 'press', label: 'Press a key' },
  { value: 'scroll', label: 'Scroll' },
  { value: 'history', label: 'Reload the page, go back or forward' },
  { value: 'reopen', label: 'Close the browser and open it again' },
  { value: 'set-offline', label: 'Go offline or back online' },
  { value: 'run-test', label: "Run another test's steps" },
  { value: 'element', label: 'Scroll to something, put the cursor in it, set its value…' },
  { value: 'page-value', label: 'Check analytics data (dataLayer) or another JavaScript value', example: 'For example: check that dataLayer or digitalData holds what your analytics needs.' },
  { value: 'block', label: 'A block: repeat steps, or run them only if…', example: 'For example: close a pop-up only if it is shown, or add three items with the same steps.' },
  { value: 'force-response', label: 'Pretend the server answers something', example: 'For example: see what the page shows when the server answers with an error.' },
  { value: 'email', label: 'Wait for an email', example: 'For example: read the sign-up code your site sends, to type it in the next step.' },
  { value: 'api-call', label: 'Ask a server directly (API)', example: 'For example: make the order the test needs before it starts, without clicking through the shop.' },
  { value: 'db-query', label: 'Look something up in a database', example: 'For example: see that the order just placed is really in the orders table.' },
  { value: 'browser', label: 'Set something in the browser: cookie, storage, window, clock, place, tab', example: 'For example: set a cookie so the cookie banner does not show.' },
  { value: 'assert-browser', label: 'Check a cookie, a stored value or the tabs', example: 'For example: check that signing in stored a cookie.' },
];
const exampleOf = (t: ActionType) => ACTION_TYPES.find(x => x.value === t)?.example || null;

// "Check something on the page": what must be true, in the words of the recorder's check card. Each
// becomes a step the recorder itself saves (lib/stepWords.js says how it reads), never a kind of its own.
type CheckKind = 'says' | 'notSays' | 'textThere' | 'textGone' | 'address' | 'title' | 'thing' | 'tag';
const CHECK_KINDS: { value: CheckKind; label: string; field: string; placeholder: string; missing: string }[] = [
  { value: 'says', label: 'The page says…', field: 'The words the page should show', placeholder: 'Thank you for your order!', missing: 'Write the words the page should show' },
  { value: 'notSays', label: 'The page does not say…', field: 'The words the page should not show', placeholder: 'Something went wrong', missing: 'Write the words the page should not show' },
  { value: 'textThere', label: 'A text is on the page, shown or hidden…', field: 'The words the page should have', placeholder: 'Settings', missing: 'Write the words the page should have' },
  { value: 'textGone', label: 'A text is not on the page at all…', field: 'The words the page should not have', placeholder: 'Settings', missing: 'Write the words the page should not have' },
  { value: 'address', label: 'The page address contains…', field: 'A part of the page address', placeholder: '/cart', missing: 'Write a part of the page address, such as /cart' },
  { value: 'title', label: 'The page title is…', field: 'The page title (the name on the browser tab)', placeholder: 'Your cart', missing: 'Write the page title, as the browser tab shows it' },
  { value: 'thing', label: 'Something on the page…', field: '', placeholder: '', missing: '' },
  { value: 'tag', label: 'A tag in the page’s code (script, meta…)', field: '', placeholder: '', missing: '' },
];
// How the thing is found: by its words, as an element a step of this test already finds, or by a locator.
type ThingBy = LocatorType | 'step';

// The first is what a person who does not write selectors uses: the words they see on the page.
// The other two sit under "More choices" (review 2026-12-07): a person who does not write locators never meets them.
const LOCATOR_TYPES: { value: LocatorType; label: string }[] = [
  { value: 'words', label: 'Its words, as the page shows them' },
  { value: 'css', label: 'A CSS locator' },
  { value: 'xpath', label: 'An XPath locator' },
];
const LOCATOR_TIP = 'A locator is how a program finds something on a page (also called a selector). Use it only when the words on it are not enough.';

/** A step in a list to choose from, as it reads on the test page: "6 Check that the address contains /inventory.html". */
export function stepOption(a: { sequence: number; action_type: string | null }, timeZone: string | null = null): string {
  const s = plainStep(a as any, { timeZone });
  return `${a.sequence} ${s.length > 60 ? `${s.slice(0, 59)}…` : s}`;
}

// Playwright key names, the form the recorder stores for `press` steps.
const COMMON_KEYS = ['Enter', 'Escape', 'Tab', 'Space', 'Backspace', 'Delete', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];

export function AddStepDialog({ actions, afterSequence: initialAfter, onConfirm, onClose, projectId = null, sessionId = null, lastRunId = null, compare = null, checkOf = null, keepOf = null, environmentNames = [], givenNames = [], timeZone = null }: Props) {
  const [afterSeq, setAfterSeq] = useState<string>(initialAfter != null ? String(checkOf || keepOf ? afterItsChecks(actions, initialAfter) : initialAfter) : 'end');
  const [actionType, setActionType] = useState<ActionType>(compare ? 'compare' : keepOf ? 'remember' : 'check');
  // "Check something on the page"
  const [checkKind, setCheckKind] = useState<CheckKind>(checkOf ? 'thing' : 'says');
  const [checkText, setCheckText] = useState('');
  const [tagSpec, setTagSpec] = useState<TagSpec>(() => startTag(TAG_KINDS[0]));
  const [thingWords, setThingWords] = useState('');
  const [thingRule, setThingRule] = useState<ThingRule | ''>(checkOf ? '' : 'shown');
  // Opened from a step's menu: which element, and what kind of step, is decided. Only what is left to say is asked.
  const fromMenu = !!(compare || checkOf || keepOf);
  const [changePlace, setChangePlace] = useState(false);
  const [thingValue, setThingValue] = useState('');
  const [thingBy, setThingBy] = useState<ThingBy>(checkOf || keepOf ? 'step' : 'words');
  const knownThings = elementsOfTest(actions);
  // The step it was opened from may find the same thing as an earlier one: it is then listed under that one.
  const [thingStep, setThingStep] = useState(checkOf ?? keepOf ?? '');
  const openedFrom = checkOf ?? keepOf;
  const thingChoices = openedFrom && !knownThings.some(k => k.id === openedFrom) ? elementsOfTest(actions.filter(a => a.id === openedFrom)).concat(knownThings) : knownThings;
  // The other elements of the test: a size, a text or a gap can be set against one of them.
  const others = othersOfTest(actions, thingBy === 'step' ? thingStep : null);
  // Another element is chosen to look at: what it was set against may be that very one.
  const lookAt = (id: string) => { setThingStep(id); setSizeRule(r => (r.against === 'element' ? startSize() : r)); setTextRule({ kind: 'text', op: 'equals' }); setKeepMore(m => ({ called: m.called })); };
  const [textRule, setTextRule] = useState<ElementRule>({ kind: 'text', op: 'equals' });
  const [className, setClassName] = useState('');
  const [attrName, setAttrName] = useState('');
  const [attrOp, setAttrOp] = useState('equals');
  const [attrValue, setAttrValue] = useState('');
  // "Compare it with another value": the remembered value, how it compares, and what it should be.
  const remembered = comparableInTest(actions);
  const [compareLeft, setCompareLeft] = useState<string>(compare?.names[0] ?? '');
  const [compareOp, setCompareOp] = useState('equals');
  // How it is compared follows what the step keeps: yes or no is chosen, a text is a text, the rest are numbers.
  const kindOfName = (name: string) => { const at = remembered.find(r => r.name === name)?.sequence, s = actions.find(a => a.sequence === at && a.action_type === 'remember'); return s ? keptKind(s) : 'unknown'; };
  const startAs = compare && ['text', 'yesno'].includes(kindOfName(compare.names[0])) ? 'text' : 'number';
  const [compareAs, setCompareAs] = useState<'number' | 'text'>(startAs);
  const yesNo = actionType === 'compare' && kindOfName(compareLeft) === 'yesno';
  const sums = compareAs === 'number';
  const [compareTerms, setCompareTerms] = useState<Term[]>(() => (compare && kindOfName(compare.names[0]) === 'yesno' ? [{ kind: 'text', value: 'yes', sign: '+' }] : compare ? [{ kind: startAs, value: '', sign: '+' }] : []));
  const [numberOp, setNumberOp] = useState('numEquals');
  const [workedOp, setWorkedOp] = useState('equals');
  const chooseRule = (r: ThingRule) => { setThingRule(r); setThingValue(''); const w = WORKED_OUT[r]; if (w) setWorkedOp(w.op); };
  // Where the comparison goes follows what it uses, until the person chooses a place.
  const [placeChosen, setPlaceChosen] = useState(false);
  // "Its height or width…", and "Remember a value": its name follows what is kept until the person writes one.
  const [sizeRule, setSizeRule] = useState<ElementRule>(startSize);
  const [keepFrom, setKeepFrom] = useState<'page' | 'thing'>(keepOf ? 'thing' : 'page');
  const [pageValue, setPageValue] = useState(PAGE_VALUES[0].js);
  const [otherValue, setOtherValue] = useState('');
  const [keep, setKeep] = useState('text');
  const [keepMore, setKeepMore] = useState<KeepMore>({ called: '' });
  const [keepPart, setKeepPart] = useState<'all' | 'number' | 'pattern'>('all');
  const [partPattern, setPartPattern] = useState('');
  const [ownName, setOwnName] = useState<string | null>(null);
  // A check of a number the run first works out (how many, the lowest…): one step remembers it, the next compares it.
  const worked = actionType === 'check' && checkKind === 'thing' && thingRule ? WORKED_OUT[thingRule] : undefined;
  const takenNames = rememberedInTest(actions as Parameters<typeof rememberedInTest>[0]).map(r => r.name);
  // (a name typed under "Remember a value" is no name for a check, which has no such box)
  const keepName = (worked ? null : ownName) ?? suggestedName(keepFrom === 'page' && !worked ? { js: pageValue || otherValue } : { keep: worked ? thingRule : keep, words: thingBy === 'words' ? thingWords : '' }, [...takenNames, ...givenNames]);
  const compareUses = namesUsed(compareLeft, compareTerms);
  // The remembered values a check uses: it goes after the steps that remember them.
  const checkUses = actionType !== 'check' ? [] : checkKind !== 'thing' ? namesIn(checkText) : thingRule === 'size' ? namesIn(String(sizeRule.value ?? '')) : thingRule === 'says' || thingRule === 'contains' || thingRule === 'number' || worked ? namesIn(thingValue) : thingRule === 'attribute' && !ATTRIBUTE_OPS_WITHOUT_VALUE.has(attrOp) ? namesIn(attrValue) : [];
  // (never before the step it was opened from: that step may remember the value again)
  const comparePlace = Math.max(initialAfter ?? 0, placeAfter(compareUses, remembered) ?? 0) || null;
  // A value of a step's element: before the step when that is a click (it may take the element away) or when the time until
  // it is shown is counted (right after what brings it), else after it.
  const keptWhat = worked ? thingRule : keep;
  const keptStep = (keepOf || (checkOf && worked)) && thingBy === 'step' ? actions.find(a => a.id === thingStep) : undefined;
  const earlier = keptStep ? actions.filter(a => a.sequence < keptStep.sequence).pop() : undefined;
  const keepPlace = !keptStep ? null : earlier && (keptWhat === 'time' || /click|navigate|press/.test(keptStep.action_type)) ? earlier.sequence : afterItsChecks(actions, keptStep.sequence);
  const checkPlace = checkUses.length ? placeAfter(checkUses, remembered) : null;
  const shownAfter = actionType === 'check' && !placeChosen && (worked && keepPlace != null ? true : checkPlace != null && afterSeq !== 'end') ? String(Math.max(worked && keepPlace != null ? keepPlace : Number(afterSeq) || 0, checkPlace ?? 0)) : actionType === 'compare' && !placeChosen && comparePlace != null ? String(comparePlace) : actionType === 'remember' && !placeChosen && keepPlace != null ? String(keepPlace) : afterSeq;
  const dialogRef = useDialog<HTMLDivElement>(onClose);
  const [duration, setDuration] = useState('1');
  const [url, setUrl] = useState('');
  const [locatorType, setLocatorType] = useState<LocatorType>('words');
  // "More choices" of a form that finds something: another way to find it than by its words.
  const [moreWays, setMoreWays] = useState(false);
  const [selector, setSelector] = useState('');
  const [fillValue, setFillValue] = useState('');
  const [key, setKey] = useState('Enter');
  const [customKey, setCustomKey] = useState('');
  const [urlPattern, setUrlPattern] = useState('');
  const [scrollDir, setScrollDir] = useState<'down' | 'up'>('down');
  const [scrollAmount, setScrollAmount] = useState('300');
  const [offline, setOffline] = useState<'on' | 'off'>('on');
  const [historyMove, setHistoryMove] = useState<'reload' | 'back' | 'forward'>('reload');
  const [apiMethod, setApiMethod] = useState('GET');
  const [apiUrl, setApiUrl] = useState('');
  const [otherTest, setOtherTest] = useState('');
  const [forcedPattern, setForcedPattern] = useState('');
  const [forcedStatus, setForcedStatus] = useState('500');
  const [forcedMethod, setForcedMethod] = useState('');
  const [dbQuery, setDbQuery] = useState('');
  const [emailSubject, setEmailSubject] = useState('');
  const [emailKeep, setEmailKeep] = useState<'code' | 'link' | 'none'>('code');
  // A block holds steps that are already in the test: from one of them to another.
  const [block, setBlock] = useState<BlockSpec>({ kind: 'repeat', times: 3 });
  const [blockSelector, setBlockSelector] = useState('');
  const [blockFrom, setBlockFrom] = useState<string>(actions.length ? String(actions[actions.length - 1].sequence) : '');
  const [blockTo, setBlockTo] = useState<string>(actions.length ? String(actions[actions.length - 1].sequence) : '');
  const tests = useProjectTests(actionType === 'run-test' ? projectId : null, sessionId);
  const [browserSpec, setBrowserSpec] = useState<BrowserSpec>({});
  const browserKind = actionType === 'reopen' ? 'browser' : actionType === 'page-value' ? 'assert-browser' : actionType === 'browser' || actionType === 'element' || actionType === 'assert-browser' ? actionType : null;
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const resolvedAfter = shownAfter === 'end'
    ? (actions.length > 0 ? actions[actions.length - 1].sequence : null)
    : (shownAfter === 'start' ? null : Number(shownAfter));
  // The name is one the environment has too: refused, or said, by where the step goes.
  const alsoGiven = worked ? {} : nameAlsoGiven(keepName.replace(/_+$/, ''), givenNames, actions as Parameters<typeof nameAlsoGiven>[2], (resolvedAfter ?? 0) + 0.5);
  const keepNameProblem = nameProblem(keepName, takenNames) || alsoGiven.problem || null;
  // What the test remembers: a check that uses one goes after the step that remembers it.
  const keptNames = remembered.map(r => r.name);
  const compareProblem = actionType === 'compare'
    ? (!compareLeft ? 'Choose the value to compare.' : termsProblem(compareTerms, sums) || tooManyValues(compareTerms.length) || placeProblem(resolvedAfter, compareUses, remembered))
    : null;
  // What an "only if" may look at: values remembered before the block's first step, then the environment's.
  const blockStart = Number(blockFrom);
  const blockNames = conditionNames(remembered.filter(r => r.sequence < blockStart).map(r => r.name), environmentNames);

  // How the step finds its element: by the words a person sees (made into the selectors a
  // run replays), or by a selector typed here.
  const found = (kind: WordsKind) => (locatorType === 'words'
    ? { locatorType: 'xpath', locatorValues: wordsLocators(kind, selector) }
    : { locatorType, locatorValues: [selector.trim()] });
  const missing = locatorType === 'words' ? 'Say the words on it, as the page shows them' : 'Write the locator';

  // The thing "Find it by" names, and how a run finds it.
  function foundThing(kind: WordsKind): { problem: string } | { target: string; words: string; locatorType: string | null; locatorValues: string[]; frameChain?: unknown[]; code?: Record<string, unknown> } {
    const words = thingWords.replace(/\s+/g, ' ').trim();
    if (thingBy === 'step') {
      const step = actions.find(a => a.id === thingStep), known = step ? elementOfStep(step) : null;
      return known ? { ...known, words } : { problem: 'Choose which element of the test' };
    }
    if (!words) return { problem: thingBy === 'words' ? 'Write the words on it, as the page shows them' : 'Write the locator' };
    return { target: `“${words}”`, words, ...(thingBy === 'words' ? { locatorType: 'xpath', locatorValues: wordsLocators(kind, words) } : { locatorType: thingBy, locatorValues: [thingWords.trim()] }) };
  }
  // "Remember a value": the step it becomes, or what is still missing.
  function rememberStep(keep_ = keep, more = keepMore, partOf = keepPart): { action?: { actionType: string; locatorType?: string | null; locatorValues?: string[]; frameChain?: unknown[]; code?: Record<string, unknown>; value: string }; problem?: string } {
    const js = (pageValue || otherValue).trim(), name = keepName.replace(/_+$/, ''), wrongName = nameProblem(name, takenNames) || alsoGiven.problem || null;
    if (keepFrom === 'page' && !worked) {
      const problem = pageValueProblem(js) || wrongName;
      return problem ? { problem } : { action: { actionType: 'remember', value: JSON.stringify({ name, from: 'js', js }) } };
    }
    const thing = foundThing('anything');
    if ('problem' in thing) return { problem: thing.problem };
    const unsaid = keepProblem(keep_, more, thing.frameChain);
    if (unsaid) return { problem: unsaid };
    const part = !KEEPS_WITH_PART.has(keep_) || partOf === 'all' ? '' : partOf === 'number' ? NUMBER_PART : partPattern.trim();
    if (KEEPS_WITH_PART.has(keep_) && partOf === 'pattern' && !part) return { problem: 'Write the pattern of the part to keep' };
    if (wrongName) return { problem: wrongName };
    const { target, words: _w, ...found } = thing;
    return { action: { actionType: 'remember', ...found, value: JSON.stringify(elementSpec(name, keep_, more.called, target, {
      ...(keep_ === 'gap' ? { other: more.other, ...(more.side === 'across' ? { side: 'across' as const } : {}) } : {}),
      // A locator written here may find several: all of them are the ones meant.
      ...((thingBy === 'css' || thingBy === 'xpath') && ['count', 'texts', 'textsAny', 'lowest', 'highest', 'total'].includes(keep_) ? { which: 'locator' as const } : {}), ...(part ? { pattern: part } : {}),
    })) } };
  }

  // The check as the step it becomes; `problem` when a field is still empty.
  function checkStep(): { action?: { actionType: string; locatorType?: string | null; locatorValues?: string[]; frameChain?: unknown[]; code?: Record<string, unknown>; value: string }; /** a second step, right after it */ then?: { actionType: string; value: string }; problem?: string } {
    if (checkKind === 'tag') {
      const problem = tagProblem(tagSpec);
      return problem ? { problem } : { action: { actionType: 'assert-page', value: JSON.stringify(savedTag(tagSpec)) } };
    }
    const late = placeProblem(resolvedAfter, checkUses, remembered);
    if (late) return { problem: late };
    if (checkKind === 'thing') {
      if (!thingRule) return { problem: 'Choose what should be true of it' };
      const value = thingValue.trim(), thing = foundThing(['hidden', 'present', 'absent'].includes(thingRule) ? 'there' : 'anything');
      if ('problem' in thing) return { problem: thing.problem };
      const { target, words, ...found } = thing;
      if (worked) {
        const terms = termsOf(value, true), wrong = !value ? 'Write a number, or choose a value remembered earlier' : termsProblem(terms, true);
        if (wrong) return { problem: wrong };
        const kept = rememberStep(thingRule, { called: '' }, 'all');
        return kept.action ? { action: kept.action, then: { actionType: 'assert-compare', value: JSON.stringify(compareSpecOf(keepName, workedOp, terms)) } } : kept;
      }
      let rule: ElementRule;
      if (thingRule === 'class' || thingRule === 'noClass') rule = { kind: 'class', name: cleanClassName(className), present: thingRule === 'class' };
      else if (thingRule === 'present' || thingRule === 'absent') rule = { kind: 'state', name: thingRule };
      else if (thingRule === 'hidden') rule = withState({ kind: 'state' }, 'hidden');
      else if (thingRule === 'size') { const from = sizeAgainst(sizeRule), wrong = sizeProblem(sizeRule) || (from === 'window' || from === 'pixels' ? null : from === 'element' ? (sameFrame(thing.frameChain, sizeRule.other?.frameChain) ? null : OTHER_FRAME) : null); if (wrong) return { problem: wrong }; rule = sizeRule; }
      else if (thingRule === 'sameText') { const wrong = !textRule.other ? 'Choose the other element.' : sameFrame(thing.frameChain, textRule.other.frameChain) ? null : OTHER_FRAME; if (wrong) return { problem: wrong }; rule = textRule; }
      else if (thingRule === 'number') { if (!value) return { problem: 'Write a number, or choose a value remembered earlier' }; rule = { kind: 'text', op: numberOp, value }; }
      else if (thingRule === 'scrolls' || thingRule === 'notScrolls') rule = { kind: 'state', name: thingRule };
      else if (thingRule === 'inside') rule = { kind: 'state', name: 'wholeInView' };
      else if (thingRule === 'attribute') rule = savedAttributeRule(attrName, attrOp, attrValue);
      else {
        if (thingRule !== 'shown' && thingRule !== 'notShown' && !value) return { problem: thingRule === 'says' ? 'Write what it should say' : 'Write what it should contain' };
        rule = thingRule === 'shown' ? { kind: 'state', name: 'visible' } : { kind: 'text', op: thingRule === 'says' ? 'equals' : 'contains', value };
      }
      const unnamed = classAttributeProblem(rule);
      if (unnamed) return { problem: unnamed };
      // Not shown: hidden, or not there. The step's value is the thing's name, when it has one.
      if (thingRule === 'notShown') return { action: { actionType: 'assert-element-not-visible', ...found, value: thingBy === 'words' ? words : target.match(/^“([^“”]+)”$/)?.[1] ?? '' } };
      return { action: { actionType: 'assert-element-has', ...found, value: JSON.stringify({ target, rules: [rule] }) } };
    }
    const text = checkText.replace(/\s+/g, ' ').trim();
    if (!text) return { problem: CHECK_KINDS.find(k => k.value === checkKind)!.missing };
    if (checkKind === 'says') return { action: { actionType: 'assert-text-visible', value: text } };
    if (checkKind === 'notSays') return { action: { actionType: 'assert-text-not-visible', value: text } };
    if (checkKind === 'textThere' || checkKind === 'textGone') return { action: { actionType: 'assert-page', value: JSON.stringify({ what: 'text', op: checkKind === 'textThere' ? 'present' : 'absent', value: text }) } };
    if (checkKind === 'address') return { action: { actionType: 'assert-url-contains', value: text } };
    return { action: { actionType: 'assert-page', value: JSON.stringify({ what: 'title', op: 'equals', value: text }) } };
  }
  const checked = actionType === 'check' ? checkStep() : undefined;
  const checkMade = checked ? checked.action : actionType === 'remember' ? rememberStep().action : undefined;

  function buildAction(): { actionType: string; url?: string; locatorType?: string | null; locatorValues?: string[]; value?: string } | null {
    switch (actionType) {
      case 'check': {
        const made = checkStep();
        if (!made.action) { setError(made.problem || 'Say what should be true'); return null; }
        return made.action;
      }
      case 'remember': {
        const made = rememberStep();
        if (!made.action) { setError(made.problem || 'Say what to remember'); return null; }
        return made.action;
      }
      case 'wait': {
        const ms = Math.round(parseFloat(duration) * 1000);
        if (isNaN(ms) || ms <= 0) { setError('Say how many seconds to wait'); return null; }
        return { actionType: 'wait', value: String(ms) };
      }
      case 'navigate': {
        if (!url.trim()) { setError('Type the address of the page'); return null; }
        // Loaded even when the page is open already: someone who adds this step wants the page as new.
        return { actionType: 'navigate', url: url.trim(), value: 'fresh' };
      }
      case 'click':
      case 'hover': {
        if (!selector.trim()) { setError(missing); return null; }
        return { actionType, ...found('control') };
      }
      case 'fill': {
        if (!selector.trim()) { setError(locatorType === 'words' ? 'Say the field\'s label or placeholder, as the page shows it' : 'Write the locator'); return null; }
        return { actionType: 'fill', ...found('field'), value: fillValue };
      }
      case 'select': {
        // The option as the list shows it. The list itself: by its label, or (most lists
        // have none) as the one list on the page that offers that option.
        if (!fillValue.trim()) { setError('Say which option to choose, as the list shows it'); return null; }
        if (locatorType !== 'words' && !selector.trim()) { setError('Write the locator'); return null; }
        return { actionType: 'select', ...(locatorType === 'words' ? { locatorType: 'xpath', locatorValues: wordsLocators('list', selector, fillValue) } : { locatorType, locatorValues: [selector.trim()] }), value: fillValue.trim() };
      }
      case 'wait-for-url': {
        // Path only, `*` for one changing segment (an id): "/orders/*".
        let pattern = urlPattern.trim();
        try { if (/^https?:\/\//i.test(pattern)) pattern = new URL(pattern).pathname; } catch { /* keep what was typed */ }
        if (!pattern.startsWith('/')) { setError('Enter the path the page should reach, starting with /'); return null; }
        return { actionType: 'wait-for-url', value: pattern };
      }
      case 'press': {
        // “Ctrl+K” or “Cmd+K”: the shortcut key of the computer the test runs on.
        const k = key === '_custom' ? customKey.trim().replace(/^(?:ctrl|cmd|command)\s*\+\s*(.+)$/i, (_, rest: string) => `ControlOrMeta+${rest.length === 1 ? rest.toLowerCase() : rest}`) : key;
        if (!k) { setError('Key is required'); return null; }
        // With a selector the key goes to that element; without, to the page.
        return selector.trim()
          ? { actionType: 'press', ...found('control'), value: k }
          : { actionType: 'press', value: k };
      }
      case 'scroll': {
        // By so many pixels from where the page stands (`by`, desktop app 1.1.39). A scroll stored
        // before it was written goes to the top, as it always has (lib/stepLabels.ts scrollMade).
        return { actionType: 'scroll', value: scrollValue(scrollDir, scrollAmount) };
      }
      case 'reopen': {
        const problem = browserStepProblem('browser', browserSpec);
        if (problem) { setError(problem); return null; }
        return { actionType: 'browser', value: JSON.stringify(browserSpec.url?.trim() ? { do: 'reopen', url: browserSpec.url.trim() } : { do: 'reopen' }) };
      }
      case 'page-value': {
        const problem = browserStepProblem('assert-browser', browserSpec);
        if (problem) { setError(problem); return null; }
        return { actionType: 'assert-browser', value: JSON.stringify({ ...browserSpec, name: String(browserSpec.name).trim() }) };
      }
      case 'browser': case 'assert-browser': case 'element': {
        if (actionType === 'element' && !selector.trim()) { setError(missing); return null; }
        const problem = browserStepProblem(actionType, browserSpec);
        if (problem) { setError(problem); return null; }
        return { actionType, ...(actionType === 'element' ? found(browserSpec.do === 'click' ? 'control' : 'field') : {}), value: JSON.stringify(browserSpec) };
      }
      case 'set-offline': return { actionType: 'set-offline', value: offline };
      case 'history': return { actionType: 'history', value: historyMove };
      case 'email': {
        const remember = emailKeep === 'code' ? [{ name: 'CODE', from: 'body', pattern: '\\b\\d{4,8}\\b' }] : emailKeep === 'link' ? [{ name: 'LINK', from: 'link', contains: '' }] : [];
        return { actionType: 'email', value: JSON.stringify({ mailbox: '{{MAILBOX}}', to: '{{UNIQUE_EMAIL}}', subject: emailSubject.trim(), withinSeconds: 60, checks: [], remember }) };
      }
      case 'db-query': {
        if (!dbQuery.trim()) { setError('Write the query to ask the database'); return null; }
        return { actionType: 'db-query', value: JSON.stringify({ connection: '{{DATABASE_URL}}', query: dbQuery, write: false, checks: [], remember: [] }) };
      }
      case 'force-response': {
        const pattern = forcedPattern.trim();
        if (!pattern) { setError('Say which address the page asks for: a path such as /api/orders*, or a full address'); return null; }
        const code = Number(forcedStatus);
        if (!(Number.isInteger(code) && code >= 200 && code <= 599)) { setError('The answer code is a number from 200 to 599 (200 is fine, 404 not found, 500 a server error)'); return null; }
        return { actionType: 'force-response', value: JSON.stringify({ urlPattern: pattern, method: forcedMethod, answer: 'respond', status: code, body: '', headers: {} }) };
      }
      case 'run-test': {
        const picked = (tests || []).find(t => t.id === otherTest);
        if (!picked) { setError('Choose the test whose steps should run here'); return null; }
        return { actionType: 'run-test', value: JSON.stringify({ sessionId: picked.id, title: picked.title }) };
      }
      case 'compare': {
        if (compareProblem) { setError(compareProblem); return null; }
        return { actionType: 'assert-compare', value: JSON.stringify(compareSpecOf(compareLeft, compareOp, compareTerms, compareAs)) };
      }
      case 'api-call': {
        const address = apiUrl.trim();
        if (!address) { setError('Enter the address to call: in full (https://…), or a path on your site such as /api/orders'); return null; }
        if (!/^(https?:\/\/|\/|\{\{)/i.test(address)) { setError('The address starts with https://, with / for a path on your site, or with a variable such as {{BASE_URL}}'); return null; }
        return { actionType: 'api-call', value: JSON.stringify({ method: apiMethod, url: address, as: 'browser', headers: {}, body: null, checks: [], remember: [] }) };
      }
      default: return null;
    }
  }

  // A block is two steps: its end goes in first (after the last step it holds), then its
  // start (before the first), so the numbers the second one counts from are still right.
  async function addBlock() {
    setError('');
    const problem = blockProblem(block, blockSelector);
    if (problem) { setError(problem); return; }
    const from = Number(blockFrom), to = Number(blockTo);
    if (!actions.length || !Number.isFinite(from) || !Number.isFinite(to)) { setError('A block holds steps that are already in the test: add those first'); return; }
    if (to < from) { setError('The last step the block holds comes after the first'); return; }
    const before = actions.filter(a => a.sequence < from).map(a => a.sequence);
    const byElement = block.kind !== 'repeat' && (block.when === 'shown' || block.when === 'notShown');
    // An "only if" on a remembered value starts after the step that remembers it.
    const late = block.kind === 'if' && block.when === 'value' ? placeProblem(before.length ? Math.max(...before) : null, namesUsed(conditionName(block), block.terms || []), remembered, 'This block') : null;
    if (late) { setError(late); return; }
    setSaving(true);
    try {
      await onConfirm(to, { actionType: 'block-end' });
      await onConfirm(before.length ? Math.max(...before) : null, { actionType: 'block-start', value: JSON.stringify(blockToSave(block)), ...(byElement ? { locatorType: /^(\/|\(\/|\.\/)/.test(blockSelector.trim()) ? 'xpath' : 'css', locatorValues: [blockSelector.trim()] } : {}) });
      onClose();
    } catch (err: any) { setError(err.message || 'Failed to add the block'); setSaving(false); }
  }

  async function handleConfirm() {
    if (actionType === 'block') return addBlock();
    setError('');
    const action = buildAction(), then = checked?.then;
    if (!action) return;
    setSaving(true);
    try {
      await onConfirm(resolvedAfter, action);
      if (then) {
        try { await onConfirm((resolvedAfter ?? 0) + 1, then); } catch (err: any) { throw new Error(`The number is remembered, but its check could not be added: ${err.message || 'try again'}. Close this, open the menu of the new step and choose “Compare it with another value”.`); }
      }
      onClose();
    } catch (err: any) {
      setError(err.message || 'Failed to add step');
      setSaving(false);
    }
  }

  const needsLocator = actionType === 'element' || actionType === 'click' || actionType === 'fill' || actionType === 'select' || actionType === 'hover' || actionType === 'press';
  const byWords = locatorType === 'words';
  const whereLabel = actionType === 'select' ? (byWords ? 'The list\'s label (only if several lists offer that option)' : 'Locator of the list')
    : actionType === 'fill' ? (byWords ? 'The field\'s label or placeholder' : 'Locator')
      : actionType === 'press' ? (byWords ? 'Which field or button gets the key: the words on it (optional)' : 'Which field or button gets the key: its locator (optional)') : (byWords ? 'The words on it' : 'Locator');
  const wherePlaceholder = byWords ? (actionType === 'fill' ? 'Username' : actionType === 'select' ? 'Sort by' : 'Add to cart') : locatorType === 'css' ? '#btn' : '';

  const afterClick = thingBy === 'step' && !worked && /click/.test(actions.find(a => a.id === thingStep)?.action_type || '') && <p className="mt-1 text-xs text-subtle" data-testid="after-click-note">If the click takes it away or puts something else in its place, the check will not find it.{fromMenu ? ' Then choose “Add a step after this” instead, and find the new thing by its words.' : ' Then use the words on the new thing, or a locator.'}</p>;
  // Which thing on the page: for a check of it, and for a value remembered from it.
  const findFields = (
    <>
      <div>
        <label className="block text-xs font-medium text-muted mb-1">Find it by</label>
        <Select value={thingBy} aria-label="Find it by" onChange={e => { const by = e.target.value as ThingBy; if ((by === 'words') !== (thingBy === 'words')) setThingWords(''); setThingBy(by); }} className="w-full text-sm">
          <option value="words">The words on it</option>
          {thingChoices.length > 0 && <option value="step">An element this test already uses</option>}
          <option value="css">A CSS locator</option>
          <option value="xpath">An XPath locator</option>
        </Select>
      </div>
      <div>
        {thingBy === 'step' ? (
          <Select value={thingStep} aria-label="Which element" onChange={e => lookAt(e.target.value)} className="w-full text-sm">
            <option value="" disabled>Choose an element…</option>
            {thingChoices.map(k => <option key={k.id} value={k.id}>{k.label}</option>)}
          </Select>
        ) : (
          <input value={thingWords} placeholder={thingBy === 'words' ? 'Total' : thingBy === 'css' ? '.cart-badge' : '//div[@id="cart"]'} aria-label={thingBy === 'words' ? 'The words on it' : 'Locator'} spellCheck={thingBy === 'words'} onChange={e => setThingWords(e.target.value)}
            className={`w-full px-3 py-2 border rounded-md text-sm outline-none focus:ring-2 focus:ring-brand-300 ${thingBy === 'words' ? '' : 'font-mono'}`} />
        )}
        {thingBy === 'words' && <p className="mt-1 text-xs text-subtle">All of its words, or how they begin when the rest changes: for “Total: $32.39” write “Total”.</p>}
        {afterClick}
        {thingBy === 'words' && (actionType === 'check' ? thingRule === 'size' || thingRule === 'inside' : keep === 'height' || keep === 'width') && <p className="mt-1 text-xs text-subtle" data-testid="measures-words-note">This measures the smallest thing with these words, often one line of text. To measure the card or panel around it, choose a locator, or an element this test already uses.</p>}
        {actionType === 'check' && thingBy === 'words' && (thingRule === 'class' || thingRule === 'noClass' || thingRule === 'attribute') && <p className="mt-1 text-xs text-subtle" data-testid="innermost-note">This looks at the smallest thing with these words. If the class or attribute is on a box around them, use a locator.</p>}
      </div>
    </>
  );

  const title = checkOf ? 'Add a check of this element' : keepOf ? 'Remember a value from this element' : compare ? 'Compare it with another value' : 'Add step';
  const placeStep = actions.find(a => String(a.sequence) === String(resolvedAfter));
  const about = checkOf || keepOf ? foundThing('anything') : null;

  return (
    <div className="fixed inset-0 qa-backdrop z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} className="bg-card rounded-xl shadow-2xl w-full max-w-md max-h-[calc(100vh-2rem)] flex flex-col outline-none" onClick={e => e.stopPropagation()}>
        <div className="shrink-0 px-6 py-4 border-b bg-raised rounded-t-xl flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Plus className="w-5 h-5 text-brand-600" />
            <h3 className="text-lg font-semibold text-ink">{title}</h3>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1 text-subtle hover:text-ink"><X className="w-5 h-5" aria-hidden /></button>
        </div>

        {/* A refusal is of the fields as they were when "Add step" was pressed: a change to one takes it away. */}
        <div className="px-6 py-5 flex flex-col gap-4 min-h-0 overflow-y-auto" onChange={() => { if (error) setError(''); }}>
          {error && <div className="bg-danger-bg border border-danger-border text-danger-fg text-sm rounded-lg px-4 py-2">{error}</div>}

          {actionType === 'compare' && <p className="text-sm text-ink" data-testid="compare-first-line">Say what {compareLeft || 'the value'} should be.</p>}
          {about && 'target' in about && <p className="text-sm text-muted" data-testid="about-element">The element of step {actions.find(a => a.id === openedFrom)?.sequence}: <span className="font-medium text-ink">{about.target}</span></p>}
          {!fromMenu && <p className="text-sm text-ink" data-testid="add-step-first-line">Choose what the step does, fill in the rest, then press “Add step”.</p>}

          <div className={actionType === 'block' || (fromMenu && !changePlace) ? 'hidden' : fromMenu ? 'order-last' : undefined}>
            <label className="block text-xs font-medium text-muted mb-1">Where it goes</label>
            <Select
              value={shownAfter}
              onChange={e => { setAfterSeq(e.target.value); setPlaceChosen(true); }} aria-label="Where it goes" className="w-full text-sm">
              <option value="start">Before step 1 (beginning)</option>
              {actions.map(a => (
                <option key={a.id} value={String(a.sequence)}>
                  After step {a.sequence}: {(() => { const s = plainStep(a as any, { timeZone }); return s.length > 58 ? `${s.slice(0, 57)}…` : s; })()}
                </option>
              ))}
              <option value="end">At the end</option>
            </Select>
          </div>

          <div className={fromMenu ? 'hidden' : undefined}>
            <label className="block text-xs font-medium text-muted mb-1">What the step does</label>
            <Select
              value={actionType} aria-label="What the step does" data-testid="step-kind"
              onChange={e => { const t = e.target.value as ActionType; setActionType(t); if (t === 'browser' || t === 'element' || t === 'assert-browser') setBrowserSpec(startSpec(t)); if (t === 'reopen') setBrowserSpec({ do: 'reopen' }); if (t === 'page-value') setBrowserSpec({ what: 'js', op: 'exists' }); }} className="w-full text-sm">
              {ACTION_TYPES.filter(t => !t.example).map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
              <optgroup label="Advanced">
                {ACTION_TYPES.filter(t => t.example).map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
              </optgroup>
            </Select>
            {exampleOf(actionType) && <p className="mt-1 text-xs text-subtle" data-testid="advanced-example">Advanced. {exampleOf(actionType)}</p>}
          </div>

          {actionType === 'check' && (
            <div className="space-y-3" data-testid="check-something">
              <div className={fromMenu ? 'hidden' : undefined}>
                <label className="block text-xs font-medium text-muted mb-1">What to check</label>
                <Select value={checkKind} aria-label="What to check" onChange={e => setCheckKind(e.target.value as CheckKind)} className="w-full text-sm">
                  {CHECK_KINDS.map(k => <option key={k.value} value={k.value}>{k.label}</option>)}
                </Select>
              </div>
              {checkKind === 'tag' && <TagCheckFields spec={tagSpec} onChange={setTagSpec} />}
              {checkKind !== 'thing' && checkKind !== 'tag' && (() => { const k = CHECK_KINDS.find(x => x.value === checkKind)!; return (
                <div>
                  <label className="block text-xs font-medium text-muted mb-1">{k.field}</label>
                  <input value={checkText} placeholder={k.placeholder} aria-label={k.field} onChange={e => setCheckText(e.target.value)}
                    className="w-full px-3 py-2 border rounded-md text-sm outline-none focus:ring-2 focus:ring-brand-300" />
                  {(checkKind === 'says' || checkKind === 'notSays') && <p className="mt-1 text-xs text-subtle">Write them exactly as the page shows them, capital letters included.</p>}
                  {checkKind === 'notSays' && <p className="mt-1 text-xs text-subtle" data-testid="not-says-note">Words that are on the page but hidden pass this check. To make sure they are not there at all, choose “A text is not on the page at all”.</p>}
                  {(checkKind === 'says' || checkKind === 'textThere') && <RememberedChips names={keptNames} onPick={n => setCheckText(v => `${v}{{${n}}}`)} />}
                  {checkKind === 'textGone' && <p className="mt-1 text-xs text-subtle">Fails when the words are anywhere on the page, also in a part that is hidden, such as a closed menu.</p>}
                  {checkKind === 'textThere' && <p className="mt-1 text-xs text-subtle">Passes when the words are anywhere on the page, also in a part that is hidden, such as a closed menu.</p>}
                </div>
              ); })()}
              {checkKind === 'thing' && (
                <>
                  {fromMenu ? afterClick : findFields}
                  <div className={['says', 'contains', 'class', 'noClass'].includes(thingRule) ? 'grid grid-cols-2 gap-3' : 'space-y-3'}>
                    <div>
                      <label className="block text-xs font-medium text-muted mb-1">What should be true of it</label>
                      <Select value={thingRule} aria-label="What should be true of it" onChange={e => chooseRule(e.target.value as ThingRule)} className="w-full text-sm">
                        {!thingRule && <option value="" disabled>Choose…</option>}
                        {THING_RULES.map(g => <optgroup key={g.group} label={g.group}>{g.rules.filter(r => r.value !== 'sameText' || others.choices.length > 0).map(r => <option key={r.value} value={r.value}>{r.label}</option>)}</optgroup>)}
                      </Select>
                    </div>
                    {worked && (
                      <div data-testid="worked-out">
                        <div className="flex items-center gap-2">
                          <Select value={workedOp} aria-label="How the number should be" onChange={e => setWorkedOp(e.target.value)} className="!w-auto text-sm">
                            {COMPARE_IT_OPS.map(o => <option key={o.op} value={o.op}>{o.label}</option>)}
                          </Select>
                          <input value={thingValue} placeholder={worked.example} aria-label="The number" inputMode="decimal" onChange={e => setThingValue(e.target.value)} className="min-w-0 flex-1 px-3 py-2 border rounded-md text-sm outline-none focus:ring-2 focus:ring-brand-300" />
                          {worked.unit && <span className="text-sm text-muted">{worked.unit}</span>}
                        </div>
                        {thingRule !== 'time' && <RememberedChips names={keptNames.filter(n => !['yesno', 'text'].includes(kindOfName(n)))} onPick={n => setThingValue(`{{${n}}}`)} />}
                        <p className="mt-1 text-xs text-subtle">{thingRule === 'time' ? 'Counted from the last click, typing or page the test opened before it.' : KEEPS.find(k => k.value === thingRule)?.hint}</p>
                      </div>
                    )}
                    {(thingRule === 'class' || thingRule === 'noClass') && (
                      <div>
                        <label className="block text-xs font-medium text-muted mb-1">Class name</label>
                        <input value={className} placeholder="is-active" aria-label="Class name" spellCheck={false} onChange={e => setClassName(e.target.value)}
                          className="w-full px-3 py-2 border rounded-md text-sm font-mono outline-none focus:ring-2 focus:ring-brand-300" />
                      </div>
                    )}
                    {thingRule === 'size' && (
                      <div>
                        <SizeFields rule={sizeRule} onChange={setSizeRule} remembered={sizesAmong(actions, keptNames)} others={others} />
                        <p className="mt-1 text-xs text-subtle">{sizeRule.against === 'element' ? 'Both are measured at the same moment, in every run.' : <>The window is the part of the browser that shows the page. Each run measures it, so the check works at every screen size.</>}</p>
                      </div>
                    )}
                    {thingRule === 'sameText' && <OtherTextFields rule={textRule} others={others} onChange={setTextRule} />}
                    {thingRule === 'attribute' && (
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-medium text-muted mb-1">Attribute name</label>
                          <input value={attrName} placeholder="data-state" aria-label="Attribute name" spellCheck={false} onChange={e => setAttrName(e.target.value)}
                            className="w-full px-3 py-2 border rounded-md text-sm font-mono outline-none focus:ring-2 focus:ring-brand-300" />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-muted mb-1">How it should be</label>
                          <Select value={attrOp} aria-label="How the attribute should be" onChange={e => setAttrOp(e.target.value)} className="w-full text-sm">
                            {ATTRIBUTE_CHOICES.map(c => <option key={c.op} value={c.op}>{c.label}</option>)}
                          </Select>
                        </div>
                        {!ATTRIBUTE_OPS_WITHOUT_VALUE.has(attrOp) && (
                          <div className="col-span-2">
                            <label className="block text-xs font-medium text-muted mb-1">Its value</label>
                            <input value={attrValue} placeholder="open" aria-label="Its value" spellCheck={false} onChange={e => setAttrValue(e.target.value)}
                              className="w-full px-3 py-2 border rounded-md text-sm outline-none focus:ring-2 focus:ring-brand-300" />
                          </div>
                        )}
                      </div>
                    )}
                    {thingRule === 'number' && (
                      <div>
                        <div className="grid grid-cols-2 gap-3">
                          <Select value={numberOp} aria-label="How the number should be" onChange={e => setNumberOp(e.target.value)} className="w-full text-sm">
                            {COMPARE_CHOICES.filter(c => NUMBER_OPS.has(c.op)).map(c => <option key={c.op} value={c.op}>{c.label}</option>)}
                          </Select>
                          <input value={thingValue} placeholder="32.39" aria-label="The number" onChange={e => setThingValue(e.target.value)} className="w-full px-3 py-2 border rounded-md text-sm outline-none focus:ring-2 focus:ring-brand-300" />
                        </div>
                        <RememberedChips names={keptNames.filter(n => !['yesno', 'text'].includes(kindOfName(n)))} onPick={n => setThingValue(`{{${n}}}`)} />
                        <p className="mt-1 text-xs text-subtle">The first number in its text is read: 89 in “Lowest price: $89”.</p>
                      </div>
                    )}
                    {(thingRule === 'says' || thingRule === 'contains') && (
                      <div>
                        <label className="block text-xs font-medium text-muted mb-1">{thingRule === 'says' ? 'What it should say' : 'What it should contain'}</label>
                        <input value={thingValue} placeholder={thingRule === 'says' ? 'Total: $32.39' : '$32.39'} aria-label={thingRule === 'says' ? 'What it should say' : 'What it should contain'} onChange={e => setThingValue(e.target.value)}
                          className="w-full px-3 py-2 border rounded-md text-sm outline-none focus:ring-2 focus:ring-brand-300" />
                        <RememberedChips names={keptNames} onPick={n => setThingValue(v => `${v}{{${n}}}`)} />
                      </div>
                    )}
                  </div>
                </>
              )}
              {checkMade && checked?.then && <div className="text-xs text-muted" data-testid="check-reads">Two steps are added, one after the other:<ol className="mt-1 list-decimal pl-4 space-y-0.5 text-ink">{[checkMade, checked.then].map((s, i) => <li key={i}>{plainStep({ action_type: s.actionType, value: s.value } as any)}</li>)}</ol></div>}
              {checkMade && !checked?.then && <p className="text-xs text-muted" data-testid="check-reads">The step reads: <span className="text-ink">{plainStep({ action_type: checkMade.actionType, value: checkMade.value, locator_value_1: checkMade.locatorValues?.[0] ?? null } as any)}</span></p>}
              {checkKind !== 'tag' && !fromMenu && <p className="text-xs text-subtle">To check something by pointing at it on the real page, record it with the recorder instead.</p>}
            </div>
          )}

          {actionType === 'remember' && (
            <div className="space-y-3" data-testid="remember-value">
              <div className={fromMenu ? 'hidden' : undefined}>
                <label className="block text-xs font-medium text-muted mb-1">Where the value is</label>
                <Select value={keepFrom} aria-label="Where the value is" onChange={e => setKeepFrom(e.target.value as 'page' | 'thing')} className="w-full text-sm">
                  <option value="page">The window or the page (window, document)</option>
                  <option value="thing">Something on the page</option>
                </Select>
              </div>
              {keepFrom === 'page' ? (
                <>
                  <div>
                    <label className="block text-xs font-medium text-muted mb-1">Which value</label>
                    <Select value={pageValue} aria-label="Which value" onChange={e => setPageValue(e.target.value)} className="w-full text-sm">
                      {PAGE_VALUES.map(v => <option key={v.js} value={v.js}>{v.label}</option>)}
                    </Select>
                  </div>
                  {pageValue === '' && (
                    <div>
                      <label className="block text-xs font-medium text-muted mb-1">Its name, as you would type it in the browser’s console</label>
                      <input value={otherValue} placeholder="digitalData.page.name" aria-label="Its name in the browser’s console" spellCheck={false} onChange={e => setOtherValue(e.target.value)}
                        className="w-full px-3 py-2 border rounded-md text-sm font-mono outline-none focus:ring-2 focus:ring-brand-300" />
                      <p className="mt-1 text-xs text-subtle">A name, not code. Cookies, stored values and anything that looks like a sign-in are not kept.</p>
                    </div>
                  )}
                </>
              ) : (
                <>
                  {fromMenu ? null : findFields}
                  <div>
                    <label className="block text-xs font-medium text-muted mb-1">What to remember</label>
                    <KeepSelect value={keep} label="What to remember" onChange={k => { setKeep(k); setKeepMore({ called: '' }); }} className="w-full text-sm" />
                  </div>
                  <KeepMoreFields keep={keep} more={keepMore} onChange={setKeepMore} others={others} />
                  {KEEPS_WITH_PART.has(keep) && !['lowest', 'highest', 'total'].includes(keep) && (
                    <div>
                      <label className="block text-xs font-medium text-muted mb-1">How much of it</label>
                      <Select value={keepPart} aria-label="How much of it" onChange={e => setKeepPart(e.target.value as 'all' | 'number' | 'pattern')} className="w-full text-sm">
                        <option value="all">All of it</option>
                        <option value="number">Only the first number in it</option>
                        <option value="pattern">A part, by a pattern…</option>
                      </Select>
                      {keepPart === 'pattern' && <><input value={partPattern} placeholder="Order #(\S+)" aria-label="The pattern of the part" spellCheck={false} onChange={e => setPartPattern(e.target.value)} className="mt-2 w-full px-3 py-2 border rounded-md text-sm font-mono outline-none focus:ring-2 focus:ring-brand-300" /><p className="mt-1 text-xs text-subtle">The part in brackets is kept.</p></>}
                    </div>
                  )}
                </>
              )}
              <div>
                <label className="block text-xs font-medium text-muted mb-1">Name to remember it by</label>
                <input value={keepName} aria-label="Name to remember it by" spellCheck={false} onChange={e => setOwnName(normalizeName(e.target.value))}
                  className="w-full px-3 py-2 border rounded-md text-sm font-mono outline-none focus:ring-2 focus:ring-brand-300" />
                {keepName && keepNameProblem ? <p className="mt-1 text-xs text-danger-fg">{keepNameProblem}</p>
                  : <p className="mt-1 text-xs text-subtle">{alsoGiven.note ? `${alsoGiven.note} ` : ''}To check it later, open the new step’s menu and choose “Compare it with another value”.</p>}
              </div>
              {checkMade && <p className="text-xs text-muted" data-testid="remember-reads">The step reads: <span className="text-ink">{plainStep({ action_type: 'remember', value: checkMade.value, locator_value_1: checkMade.locatorValues?.[0] ?? null } as any)}</span></p>}
            </div>
          )}

          {actionType === 'wait' && (
            <div>
              <label className="block text-xs font-medium text-muted mb-1">How long (seconds)</label>
              <input
                type="number" min="0.1" step="any" value={duration} aria-label="How long, in seconds"
                onChange={e => setDuration(e.target.value)}
                className="w-full px-3 py-2 border rounded-md text-sm outline-none focus:ring-2 focus:ring-brand-300"
              />
            </div>
          )}

          {actionType === 'navigate' && (
            <div>
              <label className="block text-xs font-medium text-muted mb-1">The address of the page</label>
              <input
                type="url" aria-label="The address of the page" value={url} placeholder="https://example.com"
                onChange={e => setUrl(e.target.value)}
                className="w-full px-3 py-2 border rounded-md text-sm outline-none focus:ring-2 focus:ring-brand-300"
              />
            </div>
          )}

          {browserKind && <BrowserStepFields kind={browserKind} only={actionType === 'reopen' || actionType === 'page-value'} spec={browserSpec} onChange={setBrowserSpec} firstPage={beforeFirstPage(actions, (resolvedAfter ?? 0) + 1)} timeZone={timeZone} />}

          {needsLocator && (
            <>
              <div>
                <label className="block text-xs font-medium text-muted mb-1">{whereLabel}</label>
                <input
                  value={selector} placeholder={wherePlaceholder} aria-label={whereLabel}
                  onChange={e => setSelector(e.target.value)}
                  className={`w-full px-3 py-2 border rounded-md text-sm outline-none focus:ring-2 focus:ring-brand-300 ${byWords ? '' : 'font-mono'}`}
                />
              </div>
              {byWords && actionType !== 'select' && <p className="text-xs text-subtle">Write them exactly as the page shows them. A run finds {actionType === 'fill' ? 'the field' : 'it'} by these words.</p>}
              {/* By its words is how it is found unless asked otherwise: a locator is for technical people. */}
              {!(moreWays || !byWords) ? (
                <button type="button" className="text-xs text-brand-600 hover:underline" data-testid="more-ways" aria-expanded={false} onClick={() => setMoreWays(true)}>More choices</button>
              ) : (
                <div data-testid="find-it-using">
                  <label className="block text-xs font-medium text-muted mb-1" title={LOCATOR_TIP}>Find it using</label>
                  <Select value={locatorType} aria-label="Find it using" onChange={e => { setLocatorType(e.target.value as LocatorType); setSelector(''); }} className="w-full text-sm">
                    {LOCATOR_TYPES.map(l => <option key={l.value} value={l.value}>{l.label}</option>)}
                  </Select>
                  <p className="mt-1 text-xs text-subtle">{LOCATOR_TIP}</p>
                </div>
              )}
              {actionType === 'select' && (
                <div>
                  <label className="block text-xs font-medium text-muted mb-1">The option to choose</label>
                  <input
                    value={fillValue} placeholder="Price (low to high)" aria-label="The option to choose"
                    onChange={e => setFillValue(e.target.value)}
                    className="w-full px-3 py-2 border rounded-md text-sm outline-none focus:ring-2 focus:ring-brand-300"
                  />
                  <p className="mt-1 text-xs text-subtle">As the list shows it. With no label, a run takes the list on the page that offers this option.</p>
                </div>
              )}
              {actionType === 'fill' && (
                <div>
                  <label className="block text-xs font-medium text-muted mb-1">Value to type</label>
                  <input
                    value={fillValue} placeholder="Text to enter" aria-label="Value to type"
                    onChange={e => setFillValue(e.target.value)}
                    className="w-full px-3 py-2 border rounded-md text-sm outline-none focus:ring-2 focus:ring-brand-300"
                  />
                </div>
              )}
            </>
          )}

          {actionType === 'wait-for-url' && (
            <div>
              <label className="block text-xs font-medium text-muted mb-1">The page’s address, after the site’s name</label>
              <input
                value={urlPattern} placeholder="/orders/*" aria-label="The page’s address, after the site’s name"
                onChange={e => setUrlPattern(e.target.value)}
                className="w-full px-3 py-2 border rounded-md text-sm font-mono outline-none focus:ring-2 focus:ring-brand-300"
              />
              <p className="mt-1 text-xs text-muted">Waits up to 15 seconds for the previous step to lead to this page. Where a part of the address is different every time (an order number), write * in its place: /orders/*</p>
            </div>
          )}

          {actionType === 'press' && (
            <div>
              <label className="block text-xs font-medium text-muted mb-1">Key</label>
              <Select
                value={key} aria-label="Key"
                onChange={e => setKey(e.target.value)} className="w-full text-sm">
                {COMMON_KEYS.map(k => <option key={k} value={k}>{k}</option>)}
                <option value="_custom">Custom…</option>
              </Select>
              {key === '_custom' && (
                <input
                  value={customKey} aria-label="Custom key" placeholder="e.g. F5, PageDown, Ctrl+K (Cmd+K on a Mac)"
                  onChange={e => setCustomKey(e.target.value)}
                  className="mt-2 w-full px-3 py-2 border rounded-md text-sm outline-none focus:ring-2 focus:ring-brand-300"
                />
              )}
            </div>
          )}

          {actionType === 'compare' && (
            <div className="space-y-3 text-xs" data-testid="compare-it">
              <div className="flex flex-wrap items-center gap-1.5">
                {compare && compare.names.length > 1
                  ? <Select value={compareLeft} onChange={e => { const n = e.target.value; setCompareLeft(n); setCompareTerms(ts => ts.filter(t => t.kind !== 'name' || t.name !== n)); }} aria-label="The value" className="!w-auto text-xs font-mono">
                    {compare.names.map(n => <option key={n} value={n}>{n}</option>)}
                  </Select>
                  : <span className="font-mono text-[11px] bg-card border border-line rounded px-1.5 py-0.5 text-ink">{compareLeft}</span>}
                <Select value={compareOp} onChange={e => setCompareOp(e.target.value)} aria-label="How it compares" className="!w-auto text-xs">
                  {(yesNo ? COMPARE_TEXT_OPS.slice(0, 1) : sums ? COMPARE_IT_OPS : COMPARE_TEXT_OPS).map(o => <option key={o.op} value={o.op}>{o.label}</option>)}
                </Select>
                {yesNo && (
                  <Select value={compareTerms[0]?.kind === 'text' ? compareTerms[0].value : 'yes'} onChange={e => setCompareTerms([{ kind: 'text', value: e.target.value, sign: '+' }])} aria-label="Yes or no" className="!w-auto text-xs">
                    <option value="yes">yes</option>
                    <option value="no">no</option>
                  </Select>
                )}
                {!yesNo && !['number', 'pixels'].includes(kindOfName(compareLeft)) && <Select value={compareAs} onChange={e => { const as = e.target.value as 'number' | 'text'; setCompareAs(as); setCompareOp('equals'); setCompareTerms(ts => termsFor(ts, as === 'number')); }} aria-label="Numbers or texts" className="!w-auto text-xs">
                  <option value="number">compared as numbers</option>
                  <option value="text">compared as texts</option>
                </Select>}
              </div>
              <div className={yesNo ? 'hidden' : undefined}>
                <span className="block text-xs font-medium text-muted mb-1">What it should be</span>
                <ValueTerms terms={compareTerms} names={remembered.map(r => r.name).filter(n => n !== compareLeft)} sums={sums} onChange={setCompareTerms} />
              </div>
              {compareTerms.length > 0 && !termsProblem(compareTerms, sums) && <p className="text-muted">The step reads: <span className="text-ink">Check {compareSentence(compareSpecOf(compareLeft, compareOp, compareTerms, compareAs))}</span></p>}
              {compareProblem && compareTerms.some(t => t.kind === 'name' || String(t.value).trim()) && <p className="text-danger-fg">{compareProblem}</p>}
            </div>
          )}

          {actionType === 'block' && (
            <div className="space-y-3 text-xs">
              <BlockFields spec={block} selector={blockSelector} onSpec={setBlock} onSelector={setBlockSelector} elements={knownElementsOf(actions as any[], plainTarget)} names={blockNames} />
              {/* How it decides: the same line as under a block on the test page. */}
              <p className="text-subtle" data-testid="block-explained">{blockExplained(block)}</p>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-muted mb-1">From step</label>
                  <Select value={blockFrom} aria-label="From step" onChange={e => { setBlockFrom(e.target.value); if (Number(blockTo) < Number(e.target.value)) setBlockTo(e.target.value); }} className="w-full text-sm">
                    {actions.map(a => <option key={a.id} value={String(a.sequence)}>{stepOption(a, timeZone)}</option>)}
                  </Select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-muted mb-1">To step</label>
                  <Select value={blockTo} aria-label="To step" onChange={e => setBlockTo(e.target.value)} className="w-full text-sm">
                    {actions.filter(a => a.sequence >= Number(blockFrom)).map(a => <option key={a.id} value={String(a.sequence)}>{stepOption(a, timeZone)}</option>)}
                  </Select>
                </div>
              </div>
              <p className="text-muted">The block holds the steps you choose, which are already in the test. It is two steps of its own: one before the first step it holds, and "End of block" after the last. Steps added between them later are in it too.</p>
            </div>
          )}

          {actionType === 'email' && (
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-muted mb-1">Subject contains <span className="font-normal">(optional)</span></label>
                <input value={emailSubject} aria-label="Subject contains (optional)" onChange={e => setEmailSubject(e.target.value)} placeholder="Your code"
                  className="w-full px-3 py-2 border rounded-md text-sm outline-none focus:ring-2 focus:ring-brand-300" />
              </div>
              <div>
                <label className="block text-xs font-medium text-muted mb-1">Remember from it</label>
                <select value={emailKeep} aria-label="Remember from it" onChange={e => setEmailKeep(e.target.value as 'code' | 'link' | 'none')} className="w-full px-3 py-2 border rounded-md text-sm outline-none focus:ring-2 focus:ring-brand-300">
                  <option value="code">The code in it, for a later step to type</option>
                  <option value="link">The link in it, for a later step to open</option>
                  <option value="none">Nothing: only check that it arrives</option>
                </select>
              </div>
              <p className="text-xs text-muted">The test reads a mailbox of yours for the email your application sent: a sign-up code, a password link. Set the mailbox up once under Environments → an environment → “Advanced” → “Mailbox for email steps”. Everything can be changed on the step afterwards.</p>
              {/* The written names are for the person who sets it up: small print behind a fold (review 2026-12-07, F16). */}
              <details className="text-xs text-subtle">
                <summary className="cursor-pointer select-none w-fit hover:text-ink">Technical names</summary>
                <p className="mt-1">{emailKeep === 'code' ? <>The code is remembered as <span className="font-mono">{'{{CODE}}'}</span>: type that in the step that fills it in. </> : emailKeep === 'link' ? <>The link is remembered as <span className="font-mono">{'{{LINK}}'}</span>: use that as the address of a “Go to” step. </> : null}The mailbox is kept in the environment as the secret variable MAILBOX (where the mailbox is and its password), with UNIQUE_EMAIL_BASE beside it (the mailbox's own address, from which each run makes up a new address, <span className="font-mono">{'{{UNIQUE_EMAIL}}'}</span>, so that it reads its own email and no other's).</p>
              </details>
            </div>
          )}

          {actionType === 'db-query' && (
            <div>
              <label className="block text-xs font-medium text-muted mb-1">What to ask the database</label>
              <textarea value={dbQuery} aria-label="What to ask the database" onChange={e => setDbQuery(e.target.value)} rows={3} spellCheck={false} placeholder={'select status from orders where number = {{ORDER_NUMBER}}'}
                className="w-full px-3 py-2 border rounded-md text-sm font-mono outline-none focus:ring-2 focus:ring-brand-300" />
              <p className="mt-1 text-xs text-muted">The test asks your application's own database and checks the answer: that the order a click placed is really there. A developer can write the question for you. What the answer should be is set on the step once it is added.</p>
              <details className="mt-1 text-xs text-subtle">
                <summary className="cursor-pointer select-none w-fit hover:text-ink">Technical details</summary>
                <p className="mt-1">The question is written in the database's language (an SQL query). Databases of the kinds Postgres and MySQL (also MariaDB) can be asked. The database's address is kept in the environment as the secret variable DATABASE_URL (where the database is and its password; the person who runs the database knows it), unless you name another on the step.</p>
              </details>
            </div>
          )}

          {actionType === 'force-response' && (
            <div className="space-y-3">
              <RequestPicker runId={lastRunId} onPick={r => { setForcedPattern(r.pattern); setForcedMethod(r.method); }} />
              <div className="grid grid-cols-[minmax(0,1fr)_11rem] gap-3">
                <div>
                  <label className="block text-xs font-medium text-muted mb-1" title="The address of the request the page sends, or a part of it with * for what changes">When the page asks for</label>
                  <input value={forcedPattern} aria-label="When the page asks for" placeholder="/api/orders*" onChange={e => { setForcedPattern(e.target.value); setForcedMethod(''); }}
                    className="w-full px-3 py-2 border rounded-md text-sm font-mono outline-none focus:ring-2 focus:ring-brand-300" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-muted mb-1" title="The status code of the answer: 200 is fine, 404 not found, 500 a server error">The answer's number <span className="font-normal text-subtle">(200 means it worked, 500 is a server error)</span></label>
                  <input value={forcedStatus} aria-label="The answer’s number" onChange={e => setForcedStatus(e.target.value)}
                    className="w-full px-3 py-2 border rounded-md text-sm outline-none focus:ring-2 focus:ring-brand-300" />
                </div>
              </div>
              <p className="text-xs text-muted">From this step on the page gets this answer instead of the server's: for an error, an empty list or a slow answer you cannot make the real server give on demand. What the answer holds, a connection that fails, a wait and turning it off again are set on the step once it is added.</p>
            </div>
          )}

          {actionType === 'run-test' && (
            <div>
              <label className="block text-xs font-medium text-muted mb-1">The test whose steps run here</label>
              <Picker value={otherTest} onChange={setOtherTest} items={testItems(tests)} label="The test whose steps run here" disabled={tests === null || !tests.length}
                placeholder={tests === null ? 'Reading the tests…' : (tests.length ? 'Choose a test…' : 'This project has no other test yet')} searchPlaceholder="Find a test" recentKey="run-test" testId="add-step-run-test" />
              <p className="mt-1 text-xs text-muted">For what many tests share, such as signing in: record it once, make it a helper on its page, and run its steps here. Change that test and every test that uses it follows.</p>
            </div>
          )}

          {actionType === 'api-call' && (
            <div className="space-y-3">
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-muted mb-1">What the call does</label>
                  <Select value={apiMethod} onChange={e => setApiMethod(e.target.value)} aria-label="Kind of call (method)" className="w-full text-sm">
                    {/* What it does first; the method's own name is the small print in brackets. */}
                    {Object.entries({ GET: 'Read something', POST: 'Make something new', PUT: 'Replace something', PATCH: 'Change a part of something', DELETE: 'Remove something', HEAD: 'Ask only whether it is there' }).map(([m, words]) => <option key={m} value={m}>{words} ({m})</option>)}
                  </Select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-muted mb-1">Address</label>
                  <input value={apiUrl} aria-label="Address" placeholder="/api/orders or https://api.example.com/orders" onChange={e => setApiUrl(e.target.value)}
                    className="w-full px-3 py-2 border rounded-md text-sm font-mono outline-none focus:ring-2 focus:ring-brand-300" />
                </div>
              </div>
              <p className="text-xs text-muted">The test asks the server itself: to make the data it needs, to sign in without the form, or to look at what the server holds after a click. What is sent with it, what its answer should be and what to remember from it are set on the step once it is added.</p>
            </div>
          )}

          {actionType === 'history' && (
            <div>
              <label className="block text-xs font-medium text-muted mb-1">What to do</label>
              <Select value={historyMove} aria-label="What to do" onChange={e => setHistoryMove(e.target.value as 'reload' | 'back' | 'forward')} className="w-full text-sm">
                <option value="reload">Reload the page</option>
                <option value="back">Go back to the page before</option>
                <option value="forward">Go forward again</option>
              </Select>
              <p className="mt-1 text-xs text-muted">{historyMove === 'reload' ? 'The page that is open is loaded again: for what must still be there afterwards.' : 'Like the arrow beside the browser’s address. The step fails when there is no page to go to.'}</p>
            </div>
          )}

          {actionType === 'set-offline' && (
            <div>
              <label className="block text-xs font-medium text-muted mb-1">The browser's network</label>
              <Select value={offline} aria-label="The browser’s network" onChange={e => setOffline(e.target.value as 'on' | 'off')} className="w-full text-sm">
                <option value="on">Go offline</option>
                <option value="off">Go back online</option>
              </Select>
              <p className="mt-1 text-xs text-muted">From this step on the browser has no connection, in every tab, until a "Go back online" step: for what your site shows without one, and that it recovers. The page that is open stays. A run in your own browser skips this step.</p>
            </div>
          )}

          {actionType === 'scroll' && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-muted mb-1">Direction</label>
                <Select
                  value={scrollDir} aria-label="Direction"
                  onChange={e => setScrollDir(e.target.value as 'down' | 'up')} className="w-full text-sm">
                  <option value="down">Down</option>
                  <option value="up">Up</option>
                </Select>
              </div>
              <div>
                <label className="block text-xs font-medium text-muted mb-1">How far (pixels)</label>
                <input
                  type="number" min="0" value={scrollAmount} aria-label="How far, in pixels"
                  onChange={e => setScrollAmount(e.target.value)}
                  className="w-full px-3 py-2 border rounded-md text-sm outline-none focus:ring-2 focus:ring-brand-300"
                />
              </div>
            </div>
          )}
          {fromMenu && !changePlace && (
            <p className="text-xs text-muted" data-testid="place-line">
              {resolvedAfter == null ? 'Goes at the beginning.' : <>Goes after step {resolvedAfter}{placeStep ? `: ${(() => { const t = plainStep(placeStep as any, { timeZone }); return t.length > 70 ? `${t.slice(0, 69)}…` : t; })()}` : ''}.</>}{' '}
              <button type="button" className="text-brand-700 hover:underline" onClick={() => setChangePlace(true)}>Change</button>
            </p>
          )}
        </div>

        <div className="px-6 py-4 border-t flex gap-3">
          <button
            onClick={handleConfirm}
            disabled={saving}
            className="flex-1 px-4 py-2.5 bg-brand-600 text-white rounded-lg text-sm font-medium hover:bg-brand-hover disabled:opacity-50"
          >
            {saving ? 'Adding…' : checked?.then ? 'Add both steps' : 'Add step'}
          </button>
          <button onClick={onClose} className="px-4 py-2.5 border border-line-strong rounded-lg text-sm text-muted hover:bg-raised">Cancel</button>
        </div>
      </div>
    </div>
  );
}
