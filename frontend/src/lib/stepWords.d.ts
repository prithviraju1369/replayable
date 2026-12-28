// Types for stepWords.js: a whole-file mirror of the extension's src/services/stepWords.js,
// kept as JavaScript so the two copies stay byte-identical (stepWords.test.ts compares them).
export interface StepWordsInput {
  action_type?: string | null; actionType?: string | null;
  value?: unknown; url?: string | null;
  locatorValues?: (string | null | undefined)[];
  locator_value_1?: string | null; locator_value_2?: string | null; locator_value_3?: string | null;
  locator_value_4?: string | null; locator_value_5?: string | null; locator_value_6?: string | null;
  locator_value_7?: string | null;
  visual_check_data?: any; visualCheckData?: any;
  code?: StepCode | null;
}
/** What the code a step came from says about it (backend lib/codeImport/stepCode.js). */
export interface StepCode { locator?: any; each?: boolean; to?: unknown; key?: string; shown?: string; words?: string; src?: string[]; note?: string; within?: number; always?: boolean; own?: string; learned?: string[] }
export function codeWords(step?: { code?: StepCode | null } | null): string | null;
export function codeShown(step?: { code?: StepCode | null } | null): string | null;
export function ownStep(selector: string | null | undefined): string;
export function targetName(locators?: (string | null | undefined)[]): string | null;
/** What a sentence may be told by its caller. `timeZone`: the time zone of the test's environment (an IANA name), for the moment of a clock step. */
export interface StepWordsOptions { timeZone?: string | null }
export function describeStep(step?: StepWordsInput, options?: StepWordsOptions | null): { verb: string; detail: string | null; check: boolean };
export function stepSentence(step?: StepWordsInput, options?: StepWordsOptions | null): string;
/** The name the recorder kept for what a step clicks or points at: “Add to cart” in “Sauce Labs Backpack”. null for a step recorded before that. */
export function capturedName(step?: StepWordsInput): string | null;
export function ordinal(n: number): string;
/** Another element of the test, as a step holds it (runner elementValues.js otherAction). */
export interface OtherElement { target: string; locatorType: string | null; locatorValues: string[]; frameChain?: unknown[]; code?: Record<string, unknown> }
export interface ElementRule { other?: OtherElement; kind: 'class' | 'attribute' | 'state' | 'count' | 'text' | 'value' | 'style' | 'property' | 'size'; name?: string; present?: boolean; op?: string; value?: string | number; /** a rule made in the recorder may carry words of its own ("shows 3 of 5 stars"), used only while the rule is the one they were written for (`saysFor`) */ says?: string; saysFor?: string; selector?: string; dateOrder?: 'mdy' | 'dmy'; of?: 'option' | 'content' | 'raw' | 'resolved'; matchCase?: boolean; /** on a text compared as a text: spaces and line breaks count as they are */ exact?: boolean; code?: unknown; like?: string; /** on visible / hidden: as a person sees it, so what is transparent is hidden */ seen?: boolean; /** a size set against the window instead of a number: `percent` of its height or width (100 when missing) */ against?: 'window' | 'element'; percent?: number }
export function browserStepWords(spec?: any, options?: StepWordsOptions | null): { verb: string; detail: string | null };
/** A moment a step sets the page's clock to, in the app's one date shape ("24 Dec 2026, 18:00"); what is no moment, as it is. */
export function momentWords(value: unknown): string;
/** The same moment for a step's sentence, in the time zone named (the test environment's) or the reader's own, with the zone's name after it ("24 Dec 2026, 18:00, Asia/Kolkata time"). */
export function momentInZone(value: unknown, zone?: string | null): string;
export function browserCheckSentence(spec?: any): string;
export function elementRuleWords(rule?: ElementRule): string;
/** What a rule compares, as one string (kind, name, comparison, value): what `saysFor` holds. */
export function ruleSignature(rule?: ElementRule): string;
export function saidRule<T extends ElementRule>(rule: T, says: string): T & { says: string; saysFor: string };
export function compareWords(op: string | null | undefined, expected?: unknown): string;
export function valueConditionWords(spec?: { left?: string; op?: string; value?: string; name?: string } | null): string;
export function colourWords(value: unknown): string;
export interface PageSpec { what?: 'address' | 'title' | 'text' | 'tag'; tag?: string; which?: string; read?: string; part?: string; op?: string; value?: string; matchCase?: boolean; like?: string }
export function pageSentence(spec?: PageSpec | null, options?: { the?: boolean }): string;
export function tagSentence(spec?: PageSpec | null): string;
export interface ListRule { kind: 'sorted' | 'every' | 'none' | 'some' | 'unique' | 'count' | 'row' | 'sequence' | 'exact' | 'same' | 'sum' | 'total' | 'pair'; by?: 'text' | 'number' | 'date' | 'code'; direction?: 'asc' | 'desc'; op?: string; value?: string | number; dateOrder?: 'mdy' | 'dmy'; where?: { selector?: string; label?: string; op?: string; value?: string }; step?: number; values?: string[]; which?: 'first' | 'last' | number; a?: number; b?: number; like?: string; matchCase?: boolean }
export interface ListSpec { target?: string; each?: { label?: string; locators?: string[]; from?: 'text' | 'value' }[]; sample?: string[]; items?: { selector: string; code?: unknown }; read?: { attribute?: string; resolved?: boolean; content?: boolean } | null; part?: { selector: string; label?: string } | null; rules?: ListRule[]; pages?: { next: string[]; max?: number } | null; timeoutMs?: number }
export function listRuleWords(rule?: ListRule, partLabel?: string | null, each?: { label?: string }[] | null): string;
export function compareSentence(spec?: unknown): string;
export function compareValueWords(value?: unknown): string;
export function markKindOf(text: string): 'number' | 'letters' | 'any';
export function patternFromMarks(example: string, marks: { start: number; end: number; kind: 'number' | 'letters' | 'any' }[], options?: { whole?: boolean }): string;
export function exampleWithMarks(example: string, marks: { start: number; end: number }[]): string;
export function listSentence(spec?: ListSpec | null, options?: { all?: boolean }): string;
export interface ApiCheck { field: string; op: string; value?: string; path?: string; name?: string; warnOnly?: boolean }
export interface ApiRemember { name: string; field?: string; path?: string; headerName?: string }
export interface ApiSpec { method?: string; url?: string; headers?: Record<string, string>; body?: string | Record<string, unknown> | null; bodyAs?: 'form'; as?: 'browser' | 'plain'; checks?: ApiCheck[]; remember?: ApiRemember[]; timeoutMs?: number }
export function apiSentence(spec?: ApiSpec | null): string;
export interface DownloadRule { kind: 'name' | 'size' | 'text'; op: string; value?: string; bytes?: number }
export function downloadRuleWords(rule?: DownloadRule): string;
export function downloadSentence(spec?: { rules?: DownloadRule[] } | null, options?: { all?: boolean }): string;
export interface HealthRule { kind: 'errors' | 'images' | 'links' | 'loadTime' | 'shownTime'; known?: string[]; max?: number; maxMs?: number; warnOnly?: boolean }
export function healthRuleWords(rule?: HealthRule): string;
export function emailSentence(spec?: { to?: string; from?: string; subject?: string } | null): string;
export function looksSentence(spec?: { target?: string; ignore?: string[]; whole?: boolean; mayDiffer?: { share?: number } } | null, part?: string): string;
export function healthSentence(spec?: { rules?: HealthRule[] } | null, options?: { all?: boolean }): string;
export interface RememberSpec { name?: string; from?: 'text' | 'value' | 'attribute' | 'content' | 'raw' | 'size' | 'js' | 'style' | 'property' | 'count' | 'state' | 'like' | 'gap' | 'time'; of?: 'resolved' | 'count' | 'texts' | 'lowest' | 'highest' | 'total'; order?: 'any'; which?: 'locator'; state?: 'shown' | 'ticked' | 'enabled' | 'inView'; side?: 'down' | 'across'; other?: OtherElement; property?: string; style?: string; attribute?: string; /** of 'size' */ size?: 'width' | 'height' | 'x' | 'y'; /** of 'js': a name as the console takes it, window.innerHeight */ js?: string; pattern?: string; target?: string; timeoutMs?: number; label?: string; sample?: string }
export const NUMBER_PART: string;
export function rememberSentence(spec?: RememberSpec | null): string;
/** A thing named by the very words its rule expects, said once: "the heading" for heading “Thank you” that says “Thank you”. */
export function nameSaidOnce(target?: string | null, rules?: ElementRule[]): string;
export function elementHasSentence(spec: { target?: string; rules?: ElementRule[] } | null | undefined, options?: { all?: boolean }): string;
export const EXACT_TEXT_OPS: string[];
/** Whether a rule compares its text letter for letter, spaces and line breaks as they are. */
export function exactTextRule(r?: ElementRule | null): boolean;
export function accessibilitySentence(spec?: { target?: string | null; standard?: string; ignore?: string[]; bestPractice?: boolean; frames?: boolean } | null, options?: { all?: boolean }): string;
export interface CallRule { field?: string; op?: string; value?: unknown; expected?: unknown; path?: string | null; name?: string | null }
export function requestName(address?: string | null): string;
export function requestSentence(method?: string | null, address?: string | null): string;
export function answerWords(status?: number | string | null): string;
export function pathWords(path?: string | null): string;
export function callSubjectWords(rule?: CallRule): string;
export function callRuleWords(rule?: CallRule): string;
/** The rules of a check in words, "it works" said once for its two rules (at least 200, less than 300). */
export function callRulesWords(rules?: CallRule[] | null): string[];
/** `background`: set by the recorder on a check of traffic that is not the tested site's own. `pageUrl`: the page the step was recorded on; with it a pattern that names another site reads "to another site (name)". */
export interface CallSpec { method?: string | null; urlPattern?: string; url?: string; background?: { kind?: string; host?: string; other?: boolean } | null }
export function callWords(spec?: CallSpec | null, pageUrl?: string | null): string;
/** The other site a check of what the page sent is about ("google-analytics.com"), or '' for the tested site itself. */
export function otherSiteOf(spec?: CallSpec | null, pageUrl?: string | null): string;
/** How long a "Wait" step waits, from its milliseconds: "2 seconds", "1 second", "1 minute 5 seconds". */
export function waitWords(value: unknown): string;
/** How a remembered value is called where a person reads it ("cart count"). */
export function rememberedLabel(spec?: { name?: string; label?: string } | null): string;
/** How many times a request should be sent, after its sentence: " exactly 1 time"; '' when the check does not ask. */
export function timesWords(spec: unknown): string;
/** "{{PASSWORD}}" as "the saved password"; null for anything that is not one saved name alone. */
export function savedValueWords(value: unknown): string | null;
/** What a check says, after "Check that"; '' for a step that is no check. */
export function checkSaid(step?: StepWordsInput): string;
/** One step for a list a person reads while recording: a check as a sentence, a saved secret said as that. */
export function plainStepWords(step?: StepWordsInput, options?: StepWordsOptions | null): { verb: string; detail: string | null; check: boolean };
/** One row of a "Sent and received" check's result, as a person reads it. */
export interface CallRuleRow { words: string; passed: boolean | null; warned: boolean; actual: unknown; message: string | null; rules: Array<CallRule & { passed?: boolean | null; warned?: boolean; actual?: unknown; message?: string | null }> }
/** The results of a check's rules as rows: "it works" (at least 200, less than 300) is ONE row with one verdict, where the pair's first rule was; every other rule is a row of its own. */
export function callRuleRows(results?: Array<CallRule & { passed?: boolean | null; warned?: boolean; actual?: unknown; message?: string | null }> | null): CallRuleRow[];
/** "Check the space between “$29.99” and “Add to cart”": a spacing check in one sentence. */
export function spacingSentence(data?: Record<string, unknown> | null): string;
/** "Check that the button “Checkout” matches its Figma design": a design check in one sentence. */
export function designSentence(data?: Record<string, unknown> | null): string;
