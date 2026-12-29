import { WhichOne } from '../components/fromCode/WhichOne';
import { TestDataList, UnusedColumns } from '../components/TestDataList';
import { fetchBrowserOptions, fetchDatasetRows, fetchTestData, type BrowserOptions, type TestDataEntry } from '../lib/api';
import { useState, useEffect, useRef } from 'react';
import { Crumbs, crumbsOf } from '../components/Crumbs';
import { callRuleWords, ordinal } from '../lib/stepWords.js';
import { plainStep, plainTarget, stepLabel, networkRuleWords, LOADS_AGAIN, uploadFiles, scrollMade, hasElement } from '../lib/stepLabels';
import { useParams, useNavigate, useSearchParams, Link } from 'react-router';
import { detectExtension, runInBrowser, extensionFeatures, startsClean, takesRow } from '../lib/extensionBridge';
import { useRunTargets, gridHint, browserRunRefusal, engineNote, isPrivateAddress, GRID_PRIVATE_ADDRESS_MESSAGE, speedOptions, speedHint, stepDelayFor, type Execution, type RunSpeed } from '../lib/runTargets';
import { browserData } from '../lib/browserData';
import { describeRoute } from '../lib/runRoute';
import { BROWSER_NAMES, DEVICE_LABEL, ENGINE_SMALL_PRINT, engineName, browserWords } from '../lib/browserNames';
import { faultOf, removeLabel, detailsLine, warnOnlyLabel, MARK_LABEL, TAG as KNOWN_FAULT_TAG } from '../lib/knownFault';
import { SaveStep, StepNameContext, UnsavedContext, useUnsaved, UNSAVED_LABEL, SAVED_TOAST } from '../components/SaveStep';
import { waitWords } from '../lib/waitWords';
import { countSteps, stepsLine, checksLine, countsOfRun, COUNT_RULE } from '../lib/runCounts';
import { KnownFaultField } from '../components/KnownFaultField';
import { otherItems } from '../lib/runTrace';
import { failedBecause, amongRuns, withTurnedOff } from '../lib/lastRunWords';
import { MARK_MENU_LABEL, EITHER_MENU_LABEL, EITHER_CONFIRM, eitherTitle } from '../lib/stepMenuWords';
import { useRunRoute, useComputerConnecting } from '../lib/useRunRoute';
import { RunPlace } from '../components/RunPlace';
import { useTechnicalDetails } from '../lib/technicalDetails';
import { TechnicalSwitch } from '../components/TechnicalSwitch';
import { NotBrought, Opens, count } from '../components/fromCode/parts';
import { humanizeStepError } from '../lib/stepErrors';
import { useDesktopStatus } from '../lib/desktop';
import { toast } from 'sonner';
import { fetchSession, apiFetch, fetchRunResults, triggerRun, getExportUrl, updateAction, deleteAction, addVisualCheck, addSpacingCheck, insertAction, insertActions, fetchEnvironments, patchSession, reorderActions, removeKnownFault, fetchDevices, fetchGridBrowsers, type DeviceProfile, type GridBrowser, type LocalEngine, fetchProjects } from '../lib/api';
import { ElementDialog, sayChanged } from '../components/ElementDialog';
import { StepElement } from '../components/ElementLine';
import { changeElement, elementsOfTest } from '../lib/pageElementData';
import type { PageElement } from '../lib/pageElements';
import { LOCATOR_FIELDS, type LocatorField } from '../lib/selectorVariables';
import { StepLocators } from '../components/StepLocators';
import { wrongInStep } from '../lib/selectorVariables';
import { AddStepDialog } from '../components/AddStepDialog';
import { nameAlsoGiven, sizesAmong } from '../lib/rememberStep';
import { elementOfStep, keepsItsWords, othersOfTest } from '../lib/classAttributeRules';
import { SessionLiveIndicator } from '../components/SessionLiveIndicator';
import { SplitSessionDrawer } from '../components/SplitSessionDrawer';
import { LineagePanel } from '../components/LineagePanel';
import { FailWhenSetting } from '../components/FailWhenSetting';
import { failWhenSummary, pageWentWrongOf, ownSettingLine, failWhenSettingHref, OPEN_THAT_SETTING, MAY_BE_ERROR_PAGE, mayBeErrorPage, offersMayBeErrorPage, mayBeErrorPageLabel, MAY_BE_ERROR_PAGE_LINE, mayBeErrorPageToast } from '../lib/failWhen';
import { stepTone } from '../components/StepBadge';
import { DeviceBadge } from '../components/DeviceBadge';
import { recordedChoice, deviceChoice } from '../lib/screenWords';
import { RanOnBadge } from '../components/RanOnBadge';
import type { Run } from '../types';
import type { Session, Action, SpacingCheckData } from '../types';
import { PaddingSidesEditor } from '../components/CheckOptions';
import { isPaddingCheck } from '../lib/checkOptions';
import { DesignChecksPanel } from '../components/designChecks/DesignChecksPanel';
import { designStepLabel } from '../lib/designThings';
import { Play, Bookmark, ListChecks, Download, Pencil, Check, X, Shield, Trash2, Plus, Eye, Ruler, Scissors, Database, ArrowRight, ChevronDown, ChevronRight, Globe, Layers, GripVertical, AlertTriangle, Copy, Flag, Sparkles, ArrowUp, ArrowDown, Braces, FileJson, FileSpreadsheet, Settings2, ListOrdered, Monitor, CircleCheck, CircleAlert, CircleX, CircleDashed, Tag, KeyRound, ClipboardPaste, History, CircleDot, ScanEye, MoreHorizontal, Keyboard, TextCursorInput, RotateCcw, RefreshCw, Scale, Bug, Equal, CopyPlus, Undo2 } from 'lucide-react';
import { CopyStepsDrawer } from '../components/CopyStepsDrawer';
import { TestLinksPanel } from '../components/TestLinksPanel';
import { ElementHasEditor } from '../components/ElementHasEditor';
import { PageCheckEditor, RememberEditor } from '../components/ValueStepEditors';
import { ListCheckEditor } from '../components/ListCheckEditor';
import { PageHealthEditor } from '../components/PageHealthEditor';
import { LooksSameEditor } from '../components/LooksSameEditor';
import { EmailEditor } from '../components/EmailEditor';
import { CompareEditor } from '../components/CompareEditor';
import { DownloadEditor } from '../components/DownloadEditor';
import { ApiCallEditor } from '../components/ApiCallEditor';
import { RunTestEditor } from '../components/RunTestEditor';
import { ScrollEditor } from '../components/ScrollEditor';
import { BrowserStepEditor } from '../components/BrowserStepEditor';
import { ForceResponseEditor } from '../components/ForceResponseEditor';
import { DbQueryEditor } from '../components/DbQueryEditor';
import { BlockEditor, knownElementsOf } from '../components/BlockEditor';
import { rememberedBefore, rememberedByStep, rememberedInTest } from '../lib/remembered';
import { beforeFirstPage } from '../lib/firstPage';
import { comparableNamesOf, comparableInTest, conditionNames } from '../lib/valueTerms';
import { AccessibilityEditor } from '../components/AccessibilityEditor';
import { kindOf, onlyThisLabel, ONLY_THIS_HINT, ONLY_THIS_TAG } from '../lib/anotherItem';
import { PasteStepsDialog, PasteFromRecordingDrawer, RecordIntoDialog, positionText, ONLY_IF_SHOWN_HINT } from '../components/StepsIntoTest';
import { looksLikeSteps, parseAddedRange, canBeOnlyIfShown, type ClipboardStep, rowToInsertAction } from '../lib/stepClipboard';
import { typesOver, typingLine, TYPE_OVER_LABEL } from '../lib/typingOver';
import { useAuth } from '../context/AuthContext';
import { SessionMeta } from '../components/SessionMeta';
import { RecordedSecrets } from '../components/RecordedSecrets';
import { initialEnvironmentChoice, StepValueCell, DatasetRunDialog, useSessionVariables } from '../components/SessionVariables';
import { NO_ENVIRONMENT } from '../lib/envData';
import { useConfirm } from '../ui/confirm';
import { countsAsPassed } from '../lib/passRate';
import { usePageTitle, useDialog, Select, Input, Button, IconButton, Badge, TONE, cx, Callout, EmptyState, shownRunStatus, runLabel, NOTHING_CHECKED_WHY } from '../ui';
import { DateTime } from '../ui/format';
import { StepIcon, RunHistory, Menu, MenuItem, MenuCheck, MenuLabel, MenuDivider } from '../ui/TestsKit';
import { toastError } from '../lib/planToast';

function VarHighlight({ text }: { text: string }) {
  if (!text || !text.includes('{{')) return <span>{text || '-'}</span>;
  const parts = text.split(/({{[^}]+}})/g);
  return (
    <span>
      {parts.map((part, i) =>
        /^{{[^}]+}}$/.test(part)
          ? <span key={i} className="inline-block font-mono text-xs bg-warning-bg text-warning-fg border border-warning-border px-1 rounded">{part}</span>
          : <span key={i}>{part}</span>
      )}
    </span>
  );
}

// The test's name, with a pencil to rename it.
function TestTitle({ title, editable, onSave }: { title: string; editable: boolean; onSave: (title: string) => Promise<void> }) {
  const [draft, setDraft] = useState<string | null>(null);
  const save = async () => {
    const next = (draft || '').trim();
    if (!next || next === title) { setDraft(null); return; }
    try { await onSave(next); setDraft(null); toast.success('Renamed'); } catch (err: any) { toast.error(err.message || 'Could not rename the test'); }
  };
  if (draft !== null) return (
    <form className="flex flex-wrap items-center gap-2" onSubmit={e => { e.preventDefault(); save(); }}>
      <Input autoFocus value={draft} maxLength={200} onChange={e => setDraft(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') setDraft(null); }} aria-label="The test's name" className="!w-96 max-w-full text-lg" />
      <Button type="submit" size="sm">Save</Button><Button type="button" size="sm" variant="secondary" onClick={() => setDraft(null)}>Cancel</Button>
    </form>
  );
  return (
    <div className="flex items-start gap-2">
      <h1 className="text-2xl font-semibold tracking-tight text-ink break-words">{title}</h1>
      {editable && <button type="button" onClick={() => setDraft(title)} className="mt-1 p-1 text-subtle hover:text-brand-600 rounded" aria-label="Rename this test" title="Rename this test"><Pencil className="w-4 h-4" /></button>}
    </div>
  );
}

function EditableCell({ value, onSave, mono, highlight, label = 'Edit value', wrap, startOpen = false }: { label?: string; value: string; onSave: (v: string) => void; mono?: boolean; highlight?: boolean; wrap?: boolean; startOpen?: boolean }) {
  const [editing, setEditing] = useState(startOpen);
  const [draft, setDraft] = useState(value);
  // The step's title says "Unsaved change" until this is saved or given up (components/SaveStep.tsx).
  useUnsaved(editing && draft !== value);

  if (!editing) {
    return (
      <div className="group flex items-center gap-1">
        {highlight
          ? <VarHighlight text={value} />
          : <span className={`${wrap ? 'break-all' : 'truncate'} ${mono ? 'font-mono text-xs' : ''}`}>{value || '-'}</span>}
        <button onClick={() => { setDraft(value); setEditing(true); }}
          className="p-0.5 text-subtle hover:text-brand-600 rounded focus-visible:ring-2 focus-visible:ring-brand-300 outline-none" aria-label={label} title={label}>
          <Pencil className="w-3 h-3" />
        </button>
      </div>
    );
  }

  const commit = () => { if (draft !== value) onSave(draft); setEditing(false); };
  return (
    <div>
      <div className="flex items-center gap-1">
        <input value={draft} onChange={e => setDraft(e.target.value)} autoFocus aria-label={label}
          onKeyDown={e => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') setEditing(false); }}
          className={`w-full px-1.5 py-0.5 border border-brand-300 rounded text-sm outline-none focus:ring-1 focus:ring-brand-300 ${mono ? 'font-mono text-xs' : ''}`}
        />
        <Button size="sm" onClick={commit} aria-label="Save value">Save</Button>
        <Button size="sm" variant="secondary" onClick={() => setEditing(false)}>Cancel</Button>
      </div>
      {draft !== value && <p className="mt-1 text-xs font-medium text-warning-fg" data-testid="unsaved-inline">{UNSAVED_LABEL}. Press Save (or Enter) to keep it.</p>}
    </div>
  );
}

// How long a "Wait" step waits, read and changed in seconds (review 2026-12-06, B20: the title said
// "Wait 2 s" and the details "2000"). The step stores milliseconds.
function WaitCell({ value, onSave }: { value: string; onSave: (ms: string) => void }) {
  const seconds = /^\d+(\.\d+)?$/.test(value.trim()) ? String(Number(value) / 1000) : '';
  const [draft, setDraft] = useState<string | null>(null);
  const ms = draft === null ? NaN : Math.round(parseFloat(draft) * 1000);
  const changed = draft !== null && draft !== seconds;
  useUnsaved(changed);
  // A wait that names a variable ({{DELAY}}) is not a number of seconds: it is changed as text.
  if (!seconds) return <EditableCell value={value} onSave={onSave} label="Edit how long it waits" />;
  if (draft === null) return (
    <div className="group flex items-center gap-1" data-testid="wait-value">
      <span>{waitWords(value)}</span>
      <button onClick={() => setDraft(seconds)} aria-label="Edit how long it waits" title="Edit how long it waits"
        className="p-0.5 text-subtle hover:text-brand-600 rounded focus-visible:ring-2 focus-visible:ring-brand-300 outline-none"><Pencil className="w-3 h-3" /></button>
    </div>
  );
  const commit = () => { if (!(ms > 0)) return; if (changed) onSave(String(ms)); setDraft(null); };
  return (
    <div>
      <div className="flex items-center gap-1.5">
        <input type="number" min="0.1" step="any" value={draft} onChange={e => setDraft(e.target.value)} autoFocus aria-label="How long, in seconds"
          onKeyDown={e => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') setDraft(null); }}
          className="w-24 px-1.5 py-0.5 border border-brand-300 rounded text-sm outline-none focus:ring-1 focus:ring-brand-300" />
        <span className="text-xs text-muted">seconds</span>
        <Button size="sm" onClick={commit} disabled={!(ms > 0)} aria-label="Save value">Save</Button>
        <Button size="sm" variant="secondary" onClick={() => setDraft(null)}>Cancel</Button>
      </div>
      {changed && <p className="mt-1 text-xs font-medium text-warning-fg" data-testid="unsaved-inline">{UNSAVED_LABEL}. Press Save (or Enter) to keep it.</p>}
    </div>
  );
}

// The engines every run dialog can offer even before the catalogue has loaded.
const BUILT_IN_ENGINES: LocalEngine[] = [
  { id: 'chromium', label: BROWSER_NAMES.chromium, cdp: true },
  { id: 'firefox', label: BROWSER_NAMES.firefox, cdp: false },
  { id: 'webkit', label: BROWSER_NAMES.webkit, cdp: false },
];

// The narrowest width a "Make the window W × H" step asks for, when a real browser window cannot
// be that narrow (Chrome stops near 500): the run dialog says so for a run in this browser.
function narrowestWindow(actions: Array<{ action_type: string; value?: string | null; disabled?: boolean }>): number | null {
  let least: number | null = null;
  for (const a of actions || []) {
    if (a.action_type !== 'browser' || a.disabled) continue;
    try { const v = JSON.parse(a.value || '{}'); if (v?.do === 'windowSize' && Number(v.width) > 0 && Number(v.width) < 500) least = least == null ? Number(v.width) : Math.min(least, Number(v.width)); } catch { /* not a size step */ }
  }
  return least;
}

function RunConfigDialog({ sessionId, projectId, firstUrl = null, defaultEnvironmentId, recordedSize = null, browserRun = null, narrowWindow = null, onRun, onCancel }: { sessionId: string; projectId: string; /** The narrowest width a step of the test makes the window, when under what a browser window can be. */ narrowWindow?: number | null; browserRun?: import('../types').BrowserRunAccess | null; firstUrl?: string | null; defaultEnvironmentId?: string | null; recordedSize?: { width: number; height: number } | null; onRun: (opts: any) => void; onCancel: () => void }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [environments, setEnvironments] = useState<{ id: string; name: string }[]>([]);
  // The test's default environment is preselected: it is what a run uses when nothing is chosen.
  const [environmentId, setEnvironmentId] = useState('');
  // Where the run goes is the platform's choice (lib/runRoute.ts); the one thing a person
  // may still ask for is their own browser (a site that refuses automated browsers).
  const [preferBrowser, setPreferBrowser] = useState(false);
  const [devices, setDevices] = useState<DeviceProfile[]>([]);
  // '' = no device named: the run uses the size the test was recorded at (when it has one).
  const [device, setDevice] = useState(recordedSize ? '' : 'desktop');
  const [extension, setExtension] = useState<string | null | undefined>(undefined); // undefined = still detecting
  // What the organization's computers allow (which browsers can be ticked);
  // inside the desktop app it is read again as that computer's test engine comes up.
  const desktopStatus = useDesktopStatus();
  const targets = useRunTargets(desktopStatus?.worker.state || '');
  const ready = !targets.loading && extension !== undefined;
  // Browsers. Built-in engines (Chromium, Firefox, WebKit) are Playwright's own, launched by
  // our runner with no other account. BrowserStack opens real browsers on the organization's
  // own BrowserStack account. One run per browser picked; several make a comparison.
  const [engines, setEngines] = useState<LocalEngine[]>(BUILT_IN_ENGINES);
  const [enginePick, setEnginePick] = useState<string[]>(['chromium']);
  const [gridOn, setGridOn] = useState(false);
  const [gridBrowsers, setGridBrowsers] = useState<GridBrowser[]>([]);
  const [gridPick, setGridPick] = useState<string[]>([]);
  // The test's data list (components/TestDataList): which datasets this run uses, unticked ones left out.
  const [dataList, setDataList] = useState<TestDataEntry[]>([]);
  const [dataOff, setDataOff] = useState<string[]>([]);
  // The rows of each dataset of the list that this run may use, and those unticked for this run only.
  const [dataRows, setDataRows] = useState<Record<string, { id: string; identifier: string }[]>>({});
  const [rowsOff, setRowsOff] = useState<string[]>([]);
  useEffect(() => {
    let mine = true;
    for (const e of dataList) fetchDatasetRows(e.datasetId).then(r => mine && setDataRows(prev => ({ ...prev, [e.datasetId]: r.rows.filter(x => !e.rowIds || e.rowIds.includes(x.id)) }))).catch(() => {});
    return () => { mine = false; };
  }, [dataList]);
  // Datasets that fit the steps (a helper's included) and are not in the list: offered unticked.
  const [offeredIds, setOfferedIds] = useState<string[]>([]);
  const [unusedColumns, setUnusedColumns] = useState<Record<string, string[]>>({});
  const [dataInUse, setDataInUse] = useState<string[]>([]);
  const [dataNames, setDataNames] = useState<{ name: string; helper: string | null }[]>([]);
  useEffect(() => {
    fetchTestData(sessionId).then(r => {
      const ids = (r.offered || []).map(o => o.datasetId);
      setOfferedIds(ids); setDataOff(ids); setDataNames(r.names || []); setUnusedColumns(r.unused || {}); setDataInUse(r.inUse || []); setDataList([...r.entries, ...(r.offered || [])]);
    }).catch(() => {});
  }, [sessionId]);
  const runEnvId = environmentId === NO_ENVIRONMENT ? null : environmentId || defaultEnvironmentId || null;
  const dataForRun = dataList.filter(e => !e.environmentIds || (runEnvId && e.environmentIds.includes(runEnvId)));
  const dataOn = dataForRun.filter(e => !dataOff.includes(e.datasetId));
  const rowsOn = (e: TestDataEntry) => (dataOff.includes(e.datasetId) ? [] : (dataRows[e.datasetId] || []).filter(r => !rowsOff.includes(r.id)));
  // Without the names of the rows (still loading, or not read) a dataset runs with all of them.
  const rowCountOn = dataOn.reduce((n, e) => n + (dataRows[e.datasetId] ? rowsOn(e).length : e.rowIds?.length ?? e.rowCount ?? 0), 0);
  // The run names its rows when some are unticked, and for a dataset that is only offered: then the names of
  // the rows of every dataset ticked must be here first.
  const namesRows = dataOn.some(e => offeredIds.includes(e.datasetId) || (dataRows[e.datasetId] || []).some(r => rowsOff.includes(r.id)));
  const rowsMissing = namesRows && dataOn.some(e => !dataRows[e.datasetId]);
  // Why datasets are offered: the variables, and the helper they are in.
  const namesSaid = [...new Set(dataNames.map(n => n.name))].slice(0, 4).map(n => `{{${n}}}`).join(', ');
  const namesIn = [...new Set(dataNames.map(n => n.helper).filter(Boolean))].map(h => `“${h}”`).join(' and ');
  // "This browser" is not offered when the server would refuse it for this person and this
  // environment (the run would carry a private value); the reason is shown as a hint instead.
  const ownRows = dataForRun.filter(e => !offeredIds.includes(e.datasetId)).flatMap(e => dataRows[e.datasetId]?.map(r => ({ datasetId: e.datasetId, datasetName: e.datasetName, identifier: r.identifier }))
    ?? Array.from({ length: e.rowIds?.length ?? e.rowCount ?? 0 }, () => ({ datasetId: e.datasetId, datasetName: e.datasetName })));
  const hereWith = browserData(ownRows, dataInUse);
  const rowsHere = !!extension && takesRow();
  const browserWhyNot = browserRunRefusal(browserRun, environmentId, defaultEnvironmentId) || (rowsHere ? null : hereWith.refused);
  // The rows this browser may run with, one at a time, for the environment chosen: the server's own answer.
  const [browserOptions, setBrowserOptions] = useState<BrowserOptions | null>(null);
  const [browserRow, setBrowserRow] = useState('none');
  // "Sign me out first": ticked by itself for a test that signs in, then as the person left it for this test.
  const cleanKey = `qa_clean_start:${sessionId}`;
  const [cleanSaid, setCleanSaid] = useState<string | null>(() => { try { return localStorage.getItem(cleanKey); } catch { return null; } });
  const cleanSite = browserOptions?.clean || null, cleanFirst = cleanSaid ? cleanSaid === 'yes' : !!cleanSite?.advised;
  // Unticked is for this run only: the next one of a test that signs in would fail again.
  function sayClean(on: boolean) { setCleanSaid(on ? 'yes' : 'no'); try { if (on) localStorage.setItem(cleanKey, 'yes'); else localStorage.removeItem(cleanKey); } catch { /* private window */ } }
  const severalSets = new Set(browserOptions?.rows.map(r => r.dataset)).size > 1;
  useEffect(() => {
    if (!rowsHere || !environmentId) return;
    let mine = true;
    setBrowserOptions(null);
    fetchBrowserOptions(sessionId, environmentId).then(o => { if (mine) { setBrowserOptions(o); setBrowserRow(o.row || 'none'); } })
      .catch(() => { if (mine) { setBrowserOptions({ environmentId: null, rows: [], row: null }); setBrowserRow(''); } });
    return () => { mine = false; };
  }, [rowsHere, sessionId, environmentId]);
  const extraEngines = enginePick.some(e => e !== 'chromium');
  const gridWhyNot = ready ? gridHint(targets) : null;
  // A site on the person's own machine or network cannot be opened from BrowserStack.
  const privateSite = isPrivateAddress(firstUrl);
  const gridAvailable = ready && targets.known && targets.gridConfigured && !privateSite;
  const pickedGrid = gridOn ? gridBrowsers.filter(b => gridPick.includes(b.id)) : [];
  const runCount = enginePick.length + pickedGrid.length;
  // Where this run would go now, asked of the server for this test, this environment and
  // these browsers, and again every few seconds (a computer comes online, another gets
  // busy). One browser window cannot run Firefox, WebKit, BrowserStack or several at once.
  // Inside the desktop app, just after it opens, its own engine may not have reached the
  // platform yet: the form waits that moment for this computer and asks more often.
  const [hurry, setHurry] = useState(false);
  const { route, failed: routeFailed } = useRunRoute({ sessionId, environmentId, engines: enginePick, grid: pickedGrid.length > 0 }, { pollMs: hurry ? 1500 : 4000 });
  const connecting = useComputerConnecting(desktopStatus?.worker.state, route);
  useEffect(() => { setHurry(connecting); }, [connecting]);
  const saying = describeRoute(ready ? route : null, {
    extension: !!extension, browserRefused: browserWhyNot, browserPossible: !extraEngines && pickedGrid.length === 0 && runCount <= 1,
    preferBrowser, desktopWorker: desktopStatus ? desktopStatus.worker : null, thisComputer: desktopStatus?.hostname || null, connecting, failed: ready && routeFailed,
  });
  // The kind of place, as the rest of the dialog reads it: this browser, a computer of the
  // organization's (where a run can be slowed down), or wherever the platform sends it.
  // A run is slowed down to be watched, so only where the person can watch it: never on a
  // teammate's computer.
  const onTeammates = !!route?.computer && !route.computer.mine && !!route.computer.ownerName;
  const execution: Execution | '' = saying.execution === 'browser' ? 'browser' : !saying.canRun ? '' : saying.place === 'computer' && !onTeammates ? 'local' : 'auto';
  const engineSaid = ready ? engineNote(targets, enginePick, execution) : null;
  // Phone and tablet emulation exists in Chromium only (Playwright rejects it elsewhere).
  const noMobile = [...enginePick.filter(e => e !== 'chromium').map(e => engineName(e)), ...pickedGrid.filter(b => (b.engine || (b.cdp ? 'chromium' : 'firefox')) !== 'chromium').map(b => browserWords(b.label))];
  const mobileBlocked = noMobile.length > 0;
  // Replay speed: only for a run on the person's own computer or in this browser, never
  // for the cloud or BrowserStack (lib/runTargets.ts speedOptions).
  const [speed, setSpeed] = useState<RunSpeed>('normal');
  function tickDataset(e: TestDataEntry, on: boolean) {
    const ids = (dataRows[e.datasetId] || []).map(r => r.id);
    setRowsOff(prev => prev.filter(id => !ids.includes(id)));
    setDataOff(prev => on ? prev.filter(x => x !== e.datasetId) : [...new Set([...prev, e.datasetId])]);
  }
  function tickRow(e: TestDataEntry, rowId: string, on: boolean) {
    const ids = (dataRows[e.datasetId] || []).map(r => r.id);
    const now = rowsOn(e).map(r => r.id), next = on ? [...now, rowId] : now.filter(id => id !== rowId);
    if (!next.length) return tickDataset(e, false);
    setDataOff(prev => prev.filter(x => x !== e.datasetId));
    setRowsOff(prev => [...prev.filter(id => !ids.includes(id)), ...ids.filter(id => !next.includes(id))]);
  }
  const speedContext = { extensionFeatures: extension ? extensionFeatures() : [], cloudBrowsers: pickedGrid.length > 0 || extraEngines };
  const speeds = ready ? speedOptions(execution, speedContext) : [];
  const speedWhyNot = ready ? speedHint(execution, speedContext) : null;
  const chosenSpeed: RunSpeed = speeds.some(s => s.value === speed) ? speed : 'normal';

  useEffect(() => {
    fetchEnvironments()
      .then(d => { setEnvironments(d.environments); setEnvironmentId(initialEnvironmentChoice(defaultEnvironmentId, d.environments)); })
      .catch(() => {});
    fetchDevices().then(d => { setDevices(d.devices); if (!recordedSize) setDevice(d.default); }).catch(() => {});
    fetchGridBrowsers().then(d => {
      // Suggested targets first; the Chrome ones (the same engine as built-in Chromium) last.
      setGridBrowsers([...d.browsers].sort((a, b) => Number(b.suggested !== false) - Number(a.suggested !== false)));
      setGridPick(d.default);
      if (d.engines?.length) setEngines(d.engines);
    }).catch(() => {});
    // Always re-ping: the extension may have been reloaded or disabled since the page loaded.
    detectExtension(true).then(v => setExtension(v?.version ?? null)).catch(() => setExtension(null));
  }, [projectId]);

  // A phone or tablet picked before a browser that cannot emulate it goes back to desktop.
  useEffect(() => {
    if (mobileBlocked && devices.find(d => d.id === device)?.playwright) setDevice('desktop');
  }, [mobileBlocked, device, devices]);

  function toggleGridBrowser(id: string) {
    setGridPick(p => p.includes(id) ? p.filter(x => x !== id) : [...p, id]);
  }
  function toggleEngine(id: string) {
    setEnginePick(p => p.includes(id) ? p.filter(x => x !== id) : engines.map(e => e.id).filter(e => e === id || p.includes(e)));
  }
  // Turning BrowserStack on means "run it there": the untouched built-in default steps
  // aside (it can be ticked again for a side-by-side); turning it off brings Chromium back.
  function toggleGrid(on: boolean) {
    setGridOn(on);
    setEnginePick(p => on ? (p.length === 1 && p[0] === 'chromium' ? [] : p) : (p.length === 0 ? ['chromium'] : p));
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!saying.canRun || !execution) return;
    if (execution !== 'browser' && runCount === 0) return;
    const options: any = {};
    if (username.trim() && password.trim()) {
      options.basicAuth = { username: username.trim(), password: password.trim() };
    }
    // An id, or 'none' for "no environment" said on purpose (the backend then skips the test's default).
    if (environmentId) options.environmentId = environmentId;
    if (execution !== 'browser' && dataOff.length && dataForRun.length) options.datasets = dataOn.map(e => e.datasetId);
    if (execution !== 'browser' && namesRows) options.rows = dataOn.flatMap(e => rowsOn(e).map(r => r.id));
    // The platform chooses the place. Only a slowed-down run names one: a computer of the
    // organization's, the only place a run is slowed (backend lib/stepDelay.js).
    options.execution = execution === 'browser' ? 'browser' : execution === 'local' && stepDelayFor(chosenSpeed) > 0 ? 'local' : 'auto';
    if (device) options.device = device;
    if (execution !== 'browser') {
      if (pickedGrid.length > 0) options.grid = { browsers: pickedGrid.map(b => b.id) };
      // Plain Chromium alone is the ordinary run and needs no `engines`.
      if (enginePick.length > 0 && (pickedGrid.length > 0 || extraEngines || enginePick.length > 1)) options.engines = enginePick;
      // A pause after each step, on the person's own computer only.
      if (stepDelayFor(chosenSpeed) > 0) options.stepDelayMs = stepDelayFor(chosenSpeed);
    } else if (speeds.length > 0) {
      options.speed = chosenSpeed;
    }
    if (execution === 'browser' && rowsHere && browserRow) options.row = browserRow;
    if (execution === 'browser' && cleanSite && startsClean()) options.clean = cleanFirst;
    onRun(options);
  }

  // Escape closes it, focus stays inside it and goes back where it was (ui useDialog).
  const dialogRef = useDialog<HTMLDivElement>(onCancel);
  // The options most runs never touch (speed, BrowserStack, basic sign-in) are one closed
  // row; what is set there is said on the row, so nothing chosen is out of sight.
  const [more, setMore] = useState(false);
  const basicAuthSet = !!username.trim() && !!password.trim();
  const moreSet = [
    chosenSpeed === 'slow' ? 'Slow' : chosenSpeed === 'step' ? 'Step by step' : null,
    pickedGrid.length > 0 ? `BrowserStack · ${pickedGrid.length}` : null,
    execution !== 'browser' && basicAuthSet ? 'Sign-in box' : null,
  ].filter(Boolean) as string[];
  const emulated = !!devices.find(d => d.id === device)?.playwright;
  const chip = (on: boolean, locked = false) => cx('inline-flex items-center gap-2 h-8 px-2.5 rounded-md border text-sm transition-colors',
    locked ? 'opacity-60 cursor-not-allowed border-line bg-card text-muted' : on ? 'cursor-pointer border-brand-300 bg-brand-50 text-brand-800' : 'cursor-pointer border-line bg-card text-ink hover:border-line-strong');
  const LABEL = 'block text-xs font-medium text-muted mb-1';
  const cannotStart = (execution === 'browser' ? rowsHere && !browserOptions : rowsMissing) || !ready || !saying.canRun || !execution || (execution !== 'browser' && runCount === 0);

  return (
    <div className="fixed inset-0 qa-backdrop z-50 flex items-center justify-center p-4" onClick={onCancel}>
      <div ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="run-dialog-title"
        className="bg-card rounded-xl shadow-2xl w-full max-w-xl max-h-full flex flex-col outline-none" onClick={e => e.stopPropagation()}>
        <div className="flex items-center gap-2 pl-5 pr-3 h-14 border-b border-line shrink-0">
          <h3 id="run-dialog-title" className="flex-1 text-base font-semibold text-ink">Run test</h3>
          <IconButton label="Close" onClick={onCancel}><X /></IconButton>
        </div>
        <form onSubmit={handleSubmit} className="flex flex-col min-h-0">
          <div className="px-5 py-4 space-y-4 overflow-y-auto">
            <RunPlace saying={saying} heading={null} className="!p-3" preferBrowser={preferBrowser} onPreferBrowser={setPreferBrowser} onNavigate={onCancel}>
              {browserWhyNot && extension && <p className="text-xs mt-2" data-testid="browser-run-refused">This browser is not offered: {browserWhyNot}</p>}
            </RunPlace>

            {/* This browser still remembers the recording: a test that signs in finds no sign-in form. */}
            {execution === 'browser' && cleanSite && (startsClean() ? (
              <label className="flex items-start gap-2.5 rounded-lg border border-line px-3 py-2.5 cursor-pointer" data-testid="run-clean">
                <input type="checkbox" className="mt-0.5" checked={cleanFirst} onChange={e => sayClean(e.target.checked)} />
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-ink">Sign me out of {cleanSite.host} first</span>
                  <span className="block text-xs text-muted mt-0.5">{cleanSite.advised ? 'This test signs in, so it has to start signed out. ' : 'This browser still remembers you: signed in, things in the cart. '}{cleanFirst ? `Your sign-in and cart on ${cleanSite.site} are removed from this browser${cleanSite.site === 'localhost' ? ' (your other sites on localhost may sign you out too)' : ''}. Other sites are not touched.` : cleanSite.advised ? 'Unticked, it will not find the sign-in form if you are still signed in.' : 'Tick it to start as a new visitor.'}</span>
                </span>
              </label>
            ) : cleanSite.advised && (
              <p className="text-xs text-warning-fg" data-testid="run-clean-note">This test signs in. If you are still signed in to {cleanSite.host} in this browser, sign out there first: the test looks for the sign-in form.</p>
            ))}

            <div className={cx('grid gap-3', environments.length > 0 && 'sm:grid-cols-2')}>
              {environments.length > 0 && (
                <div className="order-1">
                  <label htmlFor="run-environment" className={LABEL}>Environment</label>
                  <Select id="run-environment" value={environmentId} onChange={e => setEnvironmentId(e.target.value)} className="w-full"
                    title="Steps that say {{NAME}} get this environment's values, and its BASE_URL, request headers and proxy apply">
                    {environments.map(env => (
                      <option key={env.id} value={env.id}>{env.name}{env.id === defaultEnvironmentId ? " (this test's default)" : ''}</option>
                    ))}
                    <option value={NO_ENVIRONMENT}>No environment</option>
                  </Select>
                </div>
              )}
              <div className="order-3 sm:order-2">
                <label htmlFor="run-device" className={LABEL}>{DEVICE_LABEL}</label>
                <Select id="run-device"
                  value={execution === 'browser' ? 'desktop' : device}
                  disabled={execution === 'browser'}
                  title={execution === 'browser' ? 'A run in this browser uses your real window; pick your computer or the cloud to emulate a device' : 'Replays the same steps as that device, or at that screen size'}
                  onChange={e => setDevice(e.target.value)} className="w-full">
                  {execution === 'browser' && <option value="desktop">Your browser’s own window</option>}
                  {execution !== 'browser' && recordedSize && <option value="">{recordedChoice(recordedSize)}</option>}
                  {execution !== 'browser' && (['desktop', 'phone', 'tablet'] as const).map(kind => (
                    <optgroup key={kind} label={kind === 'desktop' ? 'Desktop' : kind === 'phone' ? 'Phones' : 'Tablets'}>
                      {devices.filter(d => d.kind === kind).map(d => (
                        <option key={d.id} value={d.id} disabled={mobileBlocked && !!d.playwright}>{deviceChoice(d)}</option>
                      ))}
                    </optgroup>
                  ))}
                </Select>
                {/* Said before the run starts (both reviews of 2026-12-21: a phone-size step cannot be done in a real Chrome window). */}
                {execution === 'browser' && narrowWindow != null && (
                  <p className="mt-1 text-xs text-warning-fg" data-testid="run-narrow-note">This test makes the window {narrowWindow} wide. A browser window cannot be that narrow, so in this browser the design checks after that step are not compared. A computer with the Replayable app, or the cloud, runs it at the exact size.</p>
                )}
              </div>
              {dataForRun.length > 0 && execution !== 'browser' && (
                <fieldset className="order-2 sm:col-span-2 text-xs" data-testid="run-data">
                  <legend className={LABEL}>Data</legend>
                  <p className="text-muted mb-1.5">Tick the rows for this run: the test runs once for each. {rowCountOn > 0 ? <b className="font-medium text-ink">{rowCountOn === 1 ? '1 run' : `${rowCountOn} runs`}</b> : <b className="font-medium text-ink">None ticked: it runs once, as recorded</b>}</p>
                  {namesSaid && dataForRun.some(e => offeredIds.includes(e.datasetId)) && <p className="text-muted mb-1.5">This test uses <span className="font-mono text-ink">{namesSaid}</span>{namesIn && <> (in the helper {namesIn})</>}. The row you tick gives the value.</p>}
                  <div className="space-y-2">
                    {dataForRun.map(e => {
                      const rows = dataRows[e.datasetId], on = rowsOn(e).length, all = rows?.length ?? e.rowIds?.length ?? e.rowCount ?? 0;
                      const ticked = !dataOff.includes(e.datasetId), some = ticked && !!rows && on < rows.length;
                      return (
                        <div key={e.datasetId} className="border border-line rounded-md">
                          <label className="flex items-center gap-2 px-2.5 py-1.5 font-medium text-ink">
                            <input type="checkbox" checked={ticked && !some} ref={el => { if (el) el.indeterminate = some; }} onChange={() => tickDataset(e, !ticked || some)} />
                            <span className="truncate">{e.datasetName}{e.helper && <span className="font-normal text-muted"> · from the helper “{e.helper}”</span>}</span>
                            <span className="ml-auto shrink-0 font-normal text-muted">{rows ? `${on} of ${all} ${all === 1 ? 'row' : 'rows'}` : `${all} ${all === 1 ? 'row' : 'rows'}`}</span>
                          </label>
                          {ticked && <UnusedColumns names={unusedColumns[e.datasetId]} helpers={[...new Set([...dataNames.map(n => n.helper), e.helper].filter((h): h is string => !!h))]} className="px-2.5 pb-1.5" />}
                          {!!rows?.length && (
                            <ul className="max-h-36 overflow-y-auto border-t border-line py-1">
                              {rows.map(r => (
                                <li key={r.id}><label className="flex items-center gap-2 pl-7 pr-2.5 py-1 text-ink hover:bg-raised">
                                  <input type="checkbox" checked={ticked && !rowsOff.includes(r.id)} onChange={ev => tickRow(e, r.id, ev.target.checked)} />
                                  <span className="truncate">{r.identifier}</span>
                                </label></li>
                              ))}
                            </ul>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  <p className="text-subtle mt-1.5">Only for this run. To change what the test always uses, go to Data on the test’s page.</p>
                </fieldset>
              )}
              {execution === 'browser' && rowsHere && !!browserOptions?.rows.length && (
                <div className="order-2 sm:col-span-2" data-testid="run-browser-rows">
                  <label htmlFor="run-browser-row" className={LABEL}>Data</label>
                  <Select id="run-browser-row" value={browserRow} onChange={e => setBrowserRow(e.target.value)} className="w-full">
                    {[...new Set(browserOptions.rows.map(r => r.dataset))].map(name => (
                      <optgroup key={name} label={name || 'Dataset'}>
                        {browserOptions.rows.filter(r => r.dataset === name).map(r => <option key={r.id} value={r.id}>{r.identifier}{severalSets && ` · ${name}`}</option>)}
                      </optgroup>
                    ))}
                    <option value="none">No data: runs as recorded</option>
                  </Select>
                  <p className="mt-1 text-xs text-muted">{!browserOptions.row && browserRow === 'none' && browserOptions.rows.some(r => r.listed) && 'No step that is turned on uses this test’s data. '}This browser runs one row at a time. To run several at once, run it on a computer with the desktop app or in the cloud.</p>
                </div>
              )}
              {dataForRun.length > 0 && execution === 'browser' && !rowsHere && (
                <p className="order-2 sm:col-span-2 text-xs text-muted" data-testid="run-browser-data">{hereWith.note || 'This test has no data of its own for this environment. To run it here with a row of a dataset, add the dataset under Data on the test’s page.'}</p>
              )}
              {/* Said only when it applies: the form stays short for the ordinary run. */}
              {environments.length > 0 && environmentId === NO_ENVIRONMENT && (
                <p className="order-2 sm:order-3 sm:col-span-2 text-xs text-muted -mt-1.5">{(execution === 'browser' ? rowsHere && !['', 'none'].includes(browserRow) : rowCountOn > 0) ? 'Steps use the addresses recorded with the test, and the values of the data chosen.' : 'Steps use the addresses and values recorded with the test.'}</p>
              )}
              {emulated && execution !== 'browser' && (
                <p className="order-4 sm:col-span-2 text-xs text-muted -mt-1.5">The run behaves like that phone or tablet: its screen size and touch. Design checks still compare against the frames the steps were recorded with.</p>
              )}
              {mobileBlocked && execution !== 'browser' && (
                <p className="order-5 sm:col-span-2 text-xs text-warning-fg -mt-1.5">Phones and tablets cannot be chosen with {[...new Set(noMobile)].join(', ')}: a phone’s or tablet’s screen needs Chrome or Edge. Desktop sizes work in every browser.</p>
              )}
            </div>

            {ready && execution !== 'browser' && (
              <div>
                <div className={LABEL}>Browser</div>
                <div className="flex flex-wrap gap-1.5">
                  {engines.map(e => (
                    <label key={e.id} className={chip(enginePick.includes(e.id), false)}
                      title={!e.cdp ? 'Checks of what the page sent or received need Chrome; in this browser they are reported as not checked' : 'Built in: needs no other account'}>
                      <input type="checkbox" checked={enginePick.includes(e.id)} onChange={() => toggleEngine(e.id)} />
                      {engineName(e.id) || e.label}
                    </label>
                  ))}
                </div>
                {extraEngines && <p className="text-xs text-muted mt-1.5">{engineSaid ? `${engineSaid} ` : ''}Checks of what the page sent or received are made in Chrome and Edge only; in Firefox and Safari they are reported as not checked.</p>}
                {extraEngines && <p className="text-[11px] text-subtle mt-1" data-testid="engine-small-print">{ENGINE_SMALL_PRINT}</p>}
                {runCount === 0 && <p className="text-xs text-danger-fg mt-1.5">Pick at least one browser.</p>}
              </div>
            )}

            <div className="border-t border-line pt-3">
              <button type="button" aria-expanded={more} aria-controls="run-more-options" onClick={() => setMore(v => !v)}
                className="w-full flex items-center gap-2 text-sm font-medium text-ink rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300" data-testid="run-more">
                <ChevronRight className={cx('w-4 h-4 text-subtle transition-transform', more && 'rotate-90')} aria-hidden />
                More options
                <span className="flex-1 flex flex-wrap justify-end gap-1.5">
                  {moreSet.length > 0
                    ? moreSet.map(m => <Badge key={m} tone="brand">{m}</Badge>)
                    : !more && <span className="hidden sm:inline text-xs font-normal text-subtle">How fast it runs, more browsers, a site behind a sign-in box</span>}
                </span>
              </button>
              {more && (
                <div id="run-more-options" className="mt-3 space-y-4">
                  {(speeds.length > 0 || speedWhyNot) && (
                    <div data-testid="run-speed">
                      <label htmlFor="run-speed-select" className={LABEL}>How fast it runs</label>
                      {speeds.length > 0 ? (
                        <>
                          <Select id="run-speed-select" value={chosenSpeed} onChange={e => setSpeed(e.target.value as RunSpeed)} className="w-full sm:w-80" aria-label="How fast it runs">
                            {speeds.map(sp => <option key={sp.value} value={sp.value}>{sp.label}</option>)}
                          </Select>
                          {chosenSpeed !== 'normal' && (
                            <p className="text-xs text-muted mt-1.5">
                              {chosenSpeed === 'step' ? 'The run waits after each step until you press Next step on the bar at the top of the page.'
                                : 'The pauses are not counted in the time each step took.'}
                              {execution === 'local' && ' In the desktop app, turn on "Show the browser while tests run" to see it.'}
                            </p>
                          )}
                        </>
                      ) : <p className="text-xs text-muted">{speedWhyNot}</p>}
                    </div>
                  )}

                  {ready && execution !== 'browser' && (
                    <div>
                      <div className="flex items-center gap-3 mb-1">
                        <div className="flex-1 text-xs font-medium text-muted" title="BrowserStack is a service that lends real browsers on real Windows and Mac computers">More browsers, on real computers (BrowserStack)</div>
                        {gridAvailable && (
                          <label className="inline-flex items-center gap-2 text-xs text-ink cursor-pointer">
                            <input type="checkbox" checked={gridOn} onChange={e => toggleGrid(e.target.checked)} /> Use my BrowserStack account
                          </label>
                        )}
                      </div>
                      {privateSite
                        ? <p className="text-xs text-muted">{GRID_PRIVATE_ADDRESS_MESSAGE}</p>
                        : gridWhyNot
                          ? <p className="text-xs text-muted">{gridWhyNot.text}{gridWhyNot.to && <> <Link to={gridWhyNot.to} className="underline">{gridWhyNot.linkLabel}</Link>.</>}</p>
                          : gridAvailable && !gridOn && <p className="text-xs text-muted">Real browsers on real Windows and Mac machines, such as Edge on Windows, on your own BrowserStack account.</p>}
                      {gridAvailable && gridOn && (
                        <>
                          <div className="flex flex-wrap gap-1.5 mt-1.5">
                            {gridBrowsers.map(b => (
                              <label key={b.id} className={chip(gridPick.includes(b.id))}
                                title={b.suggested === false ? 'The same engine as the built-in Chrome, on a BrowserStack machine' : !b.cdp ? 'Checks of what the page sent or received need Chrome or Edge; in this browser they are reported as not checked' : undefined}>
                                <input type="checkbox" checked={gridPick.includes(b.id)} onChange={() => toggleGridBrowser(b.id)} />
                                <span>{browserWords(b.label)} <span className="text-xs text-muted">· {b.os} {b.osVersion}</span></span>
                              </label>
                            ))}
                          </div>
                          <p className="text-xs text-muted mt-2">
                            Sessions open on your BrowserStack account.{' '}
                            Our cloud drives the session, so your BrowserStack key never leaves our servers.
                            {' '}Only as many sessions as your BrowserStack plan has parallels run at once; the others wait their turn.
                          </p>
                        </>
                      )}
                    </div>
                  )}

                  {execution !== 'browser' && (
                    <div>
                      <div className={LABEL} title="Called HTTP basic authentication">A site behind a sign-in box <span className="font-normal text-subtle">(optional: only when the browser itself asks for a name and password before it shows the site)</span></div>
                      <div className="grid sm:grid-cols-2 gap-2">
                        <Input value={username} onChange={e => setUsername(e.target.value)} placeholder="Name" aria-label="Name for the browser's sign-in box" autoComplete="off" />
                        <Input value={password} onChange={e => setPassword(e.target.value)} placeholder="Password" type="password" aria-label="Password for the browser's sign-in box" autoComplete="new-password" />
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-3 px-5 py-3 border-t border-line bg-raised rounded-b-xl shrink-0">
            <span className="flex-1 min-w-0 text-xs text-muted">{execution !== 'browser' && runCount > 1 ? `${runCount} runs, one per browser, shown side by side.` : ''}</span>
            <Button variant="secondary" onClick={onCancel}>Cancel</Button>
            <Button type="submit" disabled={cannotStart}>
              <Play aria-hidden /> {execution !== 'browser' && runCount > 1 ? `Start ${runCount} runs` : 'Start run'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}

function AddVisualCheckDialog({ sessionId, projectId, onAdded, onCancel }: { sessionId: string; projectId?: string; onAdded: () => void; onCancel: () => void }) {
  const [figmaUrl, setFigmaUrl] = useState('');
  const [selector, setSelector] = useState('');
  const dialogRef = useDialog<HTMLDivElement>(onCancel);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!figmaUrl.trim() || !selector.trim()) return;
    if (!figmaUrl.match(/figma\.com\/(?:design|file)\//)) { setError('This is not a Figma link. In Figma: right-click the frame, Copy link.'); return; }
    if (!figmaUrl.match(/node-id=/)) { setError('The link must be to one frame (it has node-id in it). In Figma: right-click the frame, Copy link.'); return; }
    setSaving(true);
    try {
      await addVisualCheck(sessionId, { figmaUrl: figmaUrl.trim(), elementSelector: selector.trim() });
      onAdded();
    } catch (err: any) {
      setError(err.message || 'The design check could not be added');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 qa-backdrop z-50 flex items-center justify-center p-4" onClick={onCancel}>
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-label="Add design check (Figma)" tabIndex={-1} className="bg-card rounded-xl shadow-2xl w-full max-w-lg outline-none" onClick={e => e.stopPropagation()}>
        <div className="px-6 py-4 border-b bg-brand-50 rounded-t-xl">
          <h3 className="text-lg font-semibold text-brand-700 flex items-center gap-2">
            <Eye className="w-5 h-5 text-brand-700" /> Add design check (Figma)
          </h3>
          <p className="text-sm text-brand-700 mt-1">Compare one part of the page with its Figma design</p>
        </div>
        <form onSubmit={handleSubmit} className="px-6 py-5 space-y-3">
          {error && <div className="bg-danger-bg border border-danger-border text-danger-fg text-sm rounded-lg px-4 py-2">{error}</div>}
          <div>
            <label className="block text-xs font-medium text-muted mb-1">Figma link to the design</label>
            <input value={figmaUrl} onChange={e => setFigmaUrl(e.target.value)} required
              placeholder="https://www.figma.com/design/FILE_KEY/...?node-id=408-15505"
              className="w-full px-3 py-2 border rounded-md text-sm outline-none focus:ring-2 focus:ring-brand-300" />
          </div>
          <p className="text-xs text-subtle">The design is read with this project's Figma token. Any member saves the token once in the project's settings: <Link to={projectId ? `/projects?settings=${projectId}` : '/projects'} className="underline">Projects</Link> → Add a Figma token.</p>
          <div>
            <label className="block text-xs font-medium text-muted mb-1">The part of the page (CSS selector)</label>
            <input value={selector} onChange={e => setSelector(e.target.value)} required
              placeholder=".header-title, #main-content, div.card > h2"
              className="w-full px-3 py-2 border rounded-md text-sm font-mono outline-none focus:ring-2 focus:ring-brand-300" />
            <p className="text-xs text-subtle mt-1">For technical people. Easier: add this check while recording, by clicking the thing on the page.</p>
          </div>
          <div className="flex gap-3 pt-2">
            <button type="submit" disabled={saving}
              className="flex-1 px-4 py-2.5 bg-purple-600 text-white rounded-lg text-sm font-medium hover:bg-purple-700 disabled:opacity-50">
              {saving ? 'Adding…' : 'Add design check'}
            </button>
            <button type="button" onClick={onCancel} className="px-4 py-2.5 border border-line-strong rounded-lg text-sm text-muted hover:bg-raised">Cancel</button>
          </div>
        </form>
      </div>
    </div>
  );
}

function AddSpacingCheckDialog({ sessionId, onAdded, onCancel }: { sessionId: string; onAdded: () => void; onCancel: () => void }) {
  const [el1, setEl1] = useState('');
  const [el2, setEl2] = useState('');
  const [expectedH, setExpectedH] = useState('');
  const [expectedV, setExpectedV] = useState('');
  const [tolerance, setTolerance] = useState('4');
  const dialogRef = useDialog<HTMLDivElement>(onCancel);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!el1.trim() || !el2.trim()) { setError('Fill in both things to measure between'); return; }
    if (!expectedH.trim() && !expectedV.trim()) { setError('At least one expected spacing value (H or V) is required'); return; }
    setSaving(true);
    try {
      await addSpacingCheck(sessionId, {
        element1Selector: el1.trim(),
        element2Selector: el2.trim(),
        expectedH: expectedH.trim() ? Number(expectedH) : null,
        expectedV: expectedV.trim() ? Number(expectedV) : null,
        tolerance: Number(tolerance) || 4,
      });
      onAdded();
    } catch (err: any) {
      setError(err.message || 'Failed to add spacing check');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 qa-backdrop z-50 flex items-center justify-center p-4" onClick={onCancel}>
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-label="Add spacing check" tabIndex={-1} className="bg-card rounded-xl shadow-2xl w-full max-w-lg outline-none" onClick={e => e.stopPropagation()}>
        <div className="px-6 py-4 border-b bg-brand-50 rounded-t-xl">
          <h3 className="text-lg font-semibold text-brand-700 flex items-center gap-2">
            <Ruler className="w-5 h-5 text-brand-700" /> Add spacing check
          </h3>
          <p className="text-sm text-brand-700 mt-1">Measure spacing between two DOM elements</p>
        </div>
        <form onSubmit={handleSubmit} className="px-6 py-5 space-y-3">
          {error && <div className="bg-danger-bg border border-danger-border text-danger-fg text-sm rounded-lg px-4 py-2">{error}</div>}
          <div>
            <label className="block text-xs font-medium text-muted mb-1">First thing: its CSS selector</label>
            <input value={el1} onChange={e => setEl1(e.target.value)} required
              placeholder="#btn-submit, .nav-item, div.card"
              className="w-full px-3 py-2 border rounded-md text-sm font-mono outline-none focus:ring-2 focus:ring-brand-300" />
          </div>
          <div>
            <label className="block text-xs font-medium text-muted mb-1">Second thing: its CSS selector</label>
            <input value={el2} onChange={e => setEl2(e.target.value)} required
              placeholder=".label-text, #header, span.title"
              className="w-full px-3 py-2 border rounded-md text-sm font-mono outline-none focus:ring-2 focus:ring-brand-300" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-muted mb-1">Expected H (px)</label>
              <input value={expectedH} onChange={e => setExpectedH(e.target.value)} type="number" min="0"
                placeholder="44"
                className="w-full px-3 py-2 border rounded-md text-sm outline-none focus:ring-2 focus:ring-brand-300" />
            </div>
            <div>
              <label className="block text-xs font-medium text-muted mb-1">Expected V (px)</label>
              <input value={expectedV} onChange={e => setExpectedV(e.target.value)} type="number" min="0"
                placeholder="16"
                className="w-full px-3 py-2 border rounded-md text-sm outline-none focus:ring-2 focus:ring-brand-300" />
            </div>
            <div>
              <label className="block text-xs font-medium text-muted mb-1">Tolerance (px)</label>
              <input value={tolerance} onChange={e => setTolerance(e.target.value)} type="number" min="0"
                placeholder="4"
                className="w-full px-3 py-2 border rounded-md text-sm outline-none focus:ring-2 focus:ring-brand-300" />
            </div>
          </div>
          <p className="text-xs text-subtle">Leave H or V blank to skip that direction.</p>
          <div className="flex gap-3 pt-2">
            <button type="submit" disabled={saving}
              className="flex-1 px-4 py-2.5 bg-violet-600 text-white rounded-lg text-sm font-medium hover:bg-violet-700 disabled:opacity-50">
              {saving ? 'Adding...' : 'Add spacing check'}
            </button>
            <button type="button" onClick={onCancel} className="px-4 py-2.5 border border-line-strong rounded-lg text-sm text-muted hover:bg-raised">Cancel</button>
          </div>
        </form>
      </div>
    </div>
  );
}

const NETWORK_ASSERTION_TYPES = new Set(['assert-network-request', 'assert-network-not-called']);
// Step types whose value means something (typed text, key, expected text, …): their Value
// row shows even while empty so it can be filled in. Other steps show it only when set.
const VALUE_TYPES = new Set(['fill', 'select', 'press', 'wait', 'assert-text-visible', 'assert-text-not-visible', 'assert-element-visible', 'assert-url-contains', 'assert-cookie', 'assert-storage', 'wait-for-url', 'upload', 'dialog', 'check']);

// Inline editor for the network assertion spec JSON stored in action.value.
// Only exposes the temporal/occurrence controls — urlPattern and checks are
// still edited via the raw EditableCell because they rarely need changing.
function NetworkSpecEditor({ action, functionalActions, onSave, timeZone = null }: {
  action: Action;
  functionalActions: Action[];
  onSave: (value: string) => void;
  /** the time zone of the test's environment: a clock step in the list reads as on the rest of the page */
  timeZone?: string | null;
}) {
  const parsed = (() => { try { return JSON.parse(action.value || '{}'); } catch { return {}; } })();
  const [windowMode, setWindowMode] = useState<string>(parsed.windowMode ?? 'since');
  const [occurrence, setOccurrence] = useState<string>(
    parsed.occurrence == null ? 'any' :
    parsed.occurrence === 'all' ? 'all' :
    String(parsed.occurrence)
  );
  const [anchorStep, setAnchorStep] = useState<string>(
    parsed.anchorStep != null ? String(parsed.anchorStep) : ''
  );
  const isNotCalled = action.action_type === 'assert-network-not-called';
  // How long the runner waits for the request (default 10 s), or for a "not called" check
  // how long it waits before asserting absence (default 1.5 s). Seconds in the UI.
  const [waitSeconds, setWaitSeconds] = useState<string>(
    isNotCalled
      ? (parsed.graceMs != null ? String(parsed.graceMs / 1000) : '')
      : (parsed.timeoutMs != null ? String(parsed.timeoutMs / 1000) : '')
  );
  // Expected number of matching calls: { op: equals|gte|lte, value }.
  const [callsOp, setCallsOp] = useState<string>(parsed.expectedCalls?.op ?? 'equals');
  const [callsValue, setCallsValue] = useState<string>(parsed.expectedCalls?.value != null ? String(parsed.expectedCalls.value) : '');
  const [checks, setChecks] = useState<any[]>(Array.isArray(parsed.checks) ? parsed.checks : []);
  const [dirty, setDirty] = useState(false);

  // Non-assertion steps available as anchor choices.
  const triggerSteps = functionalActions.filter(a =>
    !NETWORK_ASSERTION_TYPES.has(a.action_type) && a.sequence < action.sequence
  );

  function buildSpec() {
    const base = { ...parsed };
    if (Array.isArray(parsed.checks)) base.checks = checks;
    base.windowMode = windowMode;
    base.occurrence = occurrence === 'any' ? null : occurrence === 'all' ? 'all' : parseInt(occurrence, 10);
    base.anchorStep = anchorStep ? parseInt(anchorStep, 10) : null;
    // A deliberately chosen trigger step survives later renumbering (the backend only
    // recomputes unpinned anchors); "Auto" lets the runner use the preceding step.
    if (anchorStep) base.anchorPinned = true; else delete base.anchorPinned;
    const secs = parseFloat(waitSeconds);
    if (isNotCalled) {
      if (Number.isFinite(secs) && secs >= 0) base.graceMs = Math.round(secs * 1000); else delete base.graceMs;
    } else {
      if (Number.isFinite(secs) && secs > 0) base.timeoutMs = Math.round(secs * 1000); else delete base.timeoutMs;
      const n = parseInt(callsValue, 10);
      if (Number.isFinite(n) && n >= 0) base.expectedCalls = { op: callsOp, value: n }; else delete base.expectedCalls;
    }
    return JSON.stringify(base);
  }

  function save() {
    onSave(buildSpec());
    setDirty(false);
  }

  function mark() { setDirty(true); }

  const windowLabel: Record<string, string> = {
    since: 'Looks from that step on',
    strict: 'Looks only during that step',
    'page-load': 'Looks while the page loads',
  };
  const occurrenceLabel: Record<string, string> = {
    any: 'any time',
    all: 'every time',
    '1': 'the 1st time', '-1': 'the last time',
    '2': 'the 2nd time', '3': 'the 3rd time',
  };

  return (
    <div className="mt-2 p-2 bg-brand-50 border border-brand-200 rounded-lg space-y-2">
      {/* What should be true: the expected value of each rule, editable in place; a rule can be taken out. */}
      {!isNotCalled && checks.length > 0 && (
        <div className="space-y-1.5" data-testid="network-rule-editor">
          <div className="text-xs font-semibold text-brand-800">What should be true</div>
          {checks.map((c, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2 text-sm text-ink">
              <span className="min-w-0 break-words">{(w => w.charAt(0).toUpperCase() + w.slice(1))(c.field === 'status' ? 'the result code is' : callRuleWords({ ...c, value: '…' }).replace(/ ?“?…”?$/, '').replace(/ within .*$/, ' within (milliseconds)'))}</span>
              {c.value !== undefined && c.value !== null && !['exists', 'notExists', 'isEmpty', 'isNotEmpty', 'sortedAsc', 'sortedDesc', 'unique'].includes(c.op) && (
                <Input value={String(c.value)} onChange={e => { const v = e.target.value; setChecks(cs => cs.map((x, k) => (k === i ? { ...x, value: v } : x))); mark(); }} aria-label={`What you expect, line ${i + 1}`} className="!w-44 text-sm" />
              )}
              {checks.length > 1 && <button type="button" onClick={() => { setChecks(cs => cs.filter((_, k) => k !== i)); mark(); }} className="text-xs text-muted hover:text-danger-fg hover:underline">Remove</button>}
            </div>
          ))}
        </div>
      )}
      <div className="text-xs font-semibold text-brand-800">When and how often</div>
      <div className="flex flex-wrap gap-2">
        <div className="flex flex-col gap-0.5">
          <span className="text-xs text-brand-700">Where to look</span>
          <Select
            value={windowMode}
            onChange={e => { setWindowMode(e.target.value); mark(); }}
            title="Which part of the test to look at" className="text-xs">
            <option value="since">From that step on</option>
            <option value="strict">Only during that step</option>
            <option value="page-load">While the page loads</option>
          </Select>
        </div>
        {windowMode !== 'page-load' && (
          <div className="flex flex-col gap-0.5">
            <span className="text-xs text-brand-700">The step that causes it</span>
            <Select
              value={anchorStep}
              onChange={e => { setAnchorStep(e.target.value); mark(); }}
              title="The step that makes the page contact the server" className="text-xs">
              <option value="">The step before this one</option>
              {triggerSteps.map(s => (
                <option key={s.id} value={String(s.sequence)}>
                  {s.sequence}. {(w => (w.length > 50 ? `${w.slice(0, 49)}…` : w))(plainStep(s, { timeZone }))}
                </option>
              ))}
            </Select>
          </div>
        )}
        <div className="flex flex-col gap-0.5">
          <span className="text-xs text-brand-700">{isNotCalled ? 'Watch for (seconds)' : 'Wait up to (seconds)'}</span>
          <input
            type="number" min={0} step={0.5}
            value={waitSeconds}
            placeholder={isNotCalled ? '1.5' : String((action.recorded_wait_ms ?? 10000) / 1000)}
            onChange={e => { setWaitSeconds(e.target.value); mark(); }}
            className="w-20 text-xs border border-brand-300 rounded px-1.5 py-1 bg-card outline-none focus:ring-1 focus:ring-brand-300"
            title={isNotCalled ? 'How long to watch before being sure it does not happen' : 'How long to wait before the test fails'}
          />
        </div>
        {!isNotCalled && (
          <div className="flex flex-col gap-0.5">
            <span className="text-xs text-brand-700">How many times</span>
            <div className="flex gap-1">
              <Select
                value={callsOp}
                onChange={e => { setCallsOp(e.target.value); mark(); }}
                title="How many times it should happen" className="text-xs">
                <option value="equals">exactly</option>
                <option value="gte">at least</option>
                <option value="lte">at most</option>
              </Select>
              <input
                type="number" min={0} step={1}
                value={callsValue}
                placeholder="any"
                onChange={e => { setCallsValue(e.target.value); mark(); }}
                className="w-16 text-xs border border-brand-300 rounded px-1.5 py-1 bg-card outline-none focus:ring-1 focus:ring-brand-300"
                title="Leave empty if the number does not matter"
              />
            </div>
          </div>
        )}
        <div className="flex flex-col gap-0.5">
          <span className="text-xs text-brand-700">Which time</span>
          <Select
            value={occurrence}
            onChange={e => { setOccurrence(e.target.value); mark(); }}
            title="If it happens several times, which one to check" className="text-xs">
            <option value="any">Any time</option>
            <option value="1">The 1st time</option>
            <option value="2">The 2nd time</option>
            <option value="3">The 3rd time</option>
            {/* A check from code may read a later one ("nth": "next" at the 4th wait): shown as it is. */}
            {/^\d+$/.test(occurrence) && Number(occurrence) > 3 && <option value={occurrence}>The {ordinal(Number(occurrence))} time</option>}
            <option value="-1">The last time</option>
            <option value="all">Every time</option>
          </Select>
        </div>
      </div>
      <SaveStep dirty={dirty} onSave={save} />
      <div className="text-xs text-brand-600 leading-snug">
        {windowLabel[windowMode] ?? windowMode}
        {windowMode !== 'page-load' && anchorStep && ` (step ${anchorStep})`}
        {windowMode !== 'page-load' && !anchorStep && ' (the step before)'}
        {' · '}{occurrenceLabel[occurrence] ?? (/^\d+$/.test(occurrence) ? `the ${ordinal(Number(occurrence))} time` : `time ${occurrence}`)}
        {waitSeconds && ` · ${isNotCalled ? 'watches' : 'waits'} ${waitSeconds} s`}
        {!waitSeconds && action.recorded_wait_ms && ` · waits ${action.recorded_wait_ms / 1000} s, because it came late when it was recorded`}
        {!isNotCalled && callsValue && ` · ${callsOp === 'gte' ? 'at least' : callsOp === 'lte' ? 'at most' : 'exactly'} ${callsValue} time(s)`}
      </div>
    </div>
  );
}

function HeaderEditor({ headers, onSave }: { headers: Record<string, string>; onSave: (h: Record<string, string>) => void }) {
  const [rows, setRows] = useState<[string, string][]>(() => {
    const existing = Object.entries(headers);
    return existing.length ? [...existing, ['', '']] : [['', '']];
  });

  function update(i: number, side: 0 | 1, val: string) {
    setRows(prev => {
      const next = prev.map((r, idx) => idx === i ? (side === 0 ? [val, r[1]] : [r[0], val]) as [string, string] : r);
      // auto-add blank row when last row has content
      const last = next[next.length - 1];
      if (last[0].trim() || last[1].trim()) next.push(['', '']);
      return next;
    });
  }

  function remove(i: number) {
    setRows(prev => prev.filter((_, idx) => idx !== i || prev.length === 1));
  }

  function save() {
    const result: Record<string, string> = {};
    for (const [k, v] of rows) { if (k.trim() && v.trim()) result[k.trim()] = v.trim(); }
    onSave(result);
  }

  return (
    <div className="space-y-1.5">
      {rows.map(([k, v], i) => (
        <div key={i} className="flex items-center gap-2">
          <input
            value={k} onChange={e => update(i, 0, e.target.value)}
            placeholder="Header name (e.g. Authorization)"
            className="flex-1 min-w-0 px-2 py-1 text-xs font-mono border border-brand-200 rounded outline-none focus:ring-1 focus:ring-brand-300 bg-card"
          />
          <input
            value={v} onChange={e => update(i, 1, e.target.value)}
            placeholder="Value"
            className="flex-1 min-w-0 px-2 py-1 text-xs font-mono border border-brand-200 rounded outline-none focus:ring-1 focus:ring-brand-300 bg-card"
          />
          <button onClick={() => remove(i)} className="p-0.5 text-subtle hover:text-danger-fg">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
      <Button size="sm" onClick={save}>Save</Button>
    </div>
  );
}

function findInversions(newOrder: Action[]): string[] {
  const oldSeqToNewIndex = new Map(newOrder.map((a, i) => [a.sequence, i]));
  const msgs: string[] = [];
  newOrder.forEach((a, idx) => {
    if (!NETWORK_ASSERTION_TYPES.has(a.action_type) || !a.value) return;
    let spec: any;
    try { spec = JSON.parse(a.value); } catch { return; }
    if (spec.anchorStep == null) return;
    const anchorNewIndex = oldSeqToNewIndex.get(spec.anchorStep);
    if (anchorNewIndex == null) return;
    if (anchorNewIndex > idx) {
      msgs.push(`Step ${a.sequence} (network) now precedes its trigger (step ${spec.anchorStep}).`);
    }
  });
  return msgs;
}


// A fill the recorder saw typed is replayed with the keys pressed one by one; any other fill
// has its text set in one go. Pages can tell: a button their script turns on when a key is
// released stays disabled after text that arrived without one.
const TYPED_HINT = 'Typed with the keyboard, one key at a time, as it was recorded. A page that reacts to key presses needs this.';

/** "Only if shown" applies to steps that act on an element (lib/stepClipboard canBeOnlyIfShown). */
/** The step menu's tick box for a step that is left out when its thing is not there (review 2026-12-06, B8). */
const ONLY_IF_SHOWN_LABEL = 'Run this step only if what it needs is on the page';

function canBeOnlyIfShownRow(a: Action): boolean {
  return canBeOnlyIfShown({ action_type: a.action_type, locator_value_1: a.locator_value_1, code: a.code });
}

// Checks that only look at the page: two of them can become "either … or".
const EITHER_OR = new Set(['assert-element-visible', 'assert-element-not-visible', 'assert-element-has', 'assert-text-visible', 'assert-text-not-visible', 'assert-page', 'assert-list', 'assert-browser', 'assert-any', 'wait-for-url']);

/** A step deleted during this visit, with what puts it back. */
interface DeletedStep { id: string; sequence: number; name: string; again: Record<string, any>; requestChecks: { id: string; value: string | null }[] }

export function SessionDetail() {
  const confirm = useConfirm();
  const { sessionId } = useParams();
  const navigate = useNavigate();
  const [session, setSession] = useState<Session | null>(null);
  usePageTitle(session?.title || 'Test');
  const [actions, setActions] = useState<Action[]>([]);
  const [loading, setLoading] = useState(true);
  const [runTriggered, setRunTriggered] = useState(false);
  const [showRunConfig, setShowRunConfig] = useState(false);
  const [showAddVisualCheck, setShowAddVisualCheck] = useState(false);
  const [showAddSpacingCheck, setShowAddSpacingCheck] = useState(false);
  const [showSplit, setShowSplit] = useState(false);
  const [showCopySteps, setShowCopySteps] = useState(false);
  // The page element of each step (lib/pageElements.ts), and the one being changed.
  const [elements, setElements] = useState<Record<string, PageElement>>({});
  const [changingElement, setChangingElement] = useState<{ element: PageElement; actionId: string; startWith?: string[]; paste?: boolean } | null>(null);
  const [showAddStep, setShowAddStep] = useState(false);
  const [addStepAfter, setAddStepAfter] = useState<number | null>(null);
  // "Add a check of this element" and "Remember a value from this element": Add step opened set to what that step finds.
  const [checkOf, setCheckOf] = useState<string | null>(null);
  const [keepOf, setKeepOf] = useState<string | null>(null);
  // "Compare it with another value": Add step opened set to a comparison of what that step remembers.
  const [compareFrom, setCompareFrom] = useState<{ names: string[] } | null>(null);
  const [projectEnvironments, setProjectEnvironments] = useState<{ id: string; name: string }[]>([]);
  const [envBindingSaving, setEnvBindingSaving] = useState(false);
  const [showDatasetGen, setShowDatasetGen] = useState(false);
  // This test's runs, newest first: the last result and the strip of recent runs.
  const [sessionRuns, setSessionRuns] = useState<Run[]>([]);
  // What the last run kept of each step's answer (an API call's body, a database answer's
  // columns): their editors offer its fields to choose from, instead of a path to write.
  // (With the other state, above the page's early returns: a hook after one of them breaks the page.)
  const [lastResults, setLastResults] = useState<{ action_id: string | null; visual_comparison?: Record<string, any> | null; status?: string; locator_log?: unknown }[]>([]);
  const lastRunId = sessionRuns[0]?.id ?? null;
  useEffect(() => {
    let live = true;
    if (!lastRunId) { setLastResults([]); return; }
    fetchRunResults(lastRunId).then(d => { if (live) setLastResults(d.results || []); }).catch(() => { if (live) setLastResults([]); });
    return () => { live = false; };
  }, [lastRunId]);
  // How each step did in the latest finished run, by action id, shown on the step cards.
  // The step whose known fault is being written (the field under it), if any.
  const [faultFor, setFaultFor] = useState<string | null>(null);
  // Steps deleted during this visit, newest first: each can be put back from the More menu.
  const [deleted, setDeleted] = useState<DeletedStep[]>([]);
  // Editors that hold a change not saved yet, as "<step id>:<editor>": the step's title says so.
  const [unsaved, setUnsaved] = useState<Set<string>>(new Set());
  const reporters = useRef(new Map<string, (editor: string, dirty: boolean) => void>());
  const reporterFor = (stepId: string) => {
    let r = reporters.current.get(stepId);
    if (!r) {
      r = (editor: string, dirty: boolean) => setUnsaved(prev => {
        const key = `${stepId}:${editor}`;
        if (prev.has(key) === dirty) return prev;
        const next = new Set(prev); dirty ? next.add(key) : next.delete(key); return next;
      });
      reporters.current.set(stepId, r);
    }
    return r;
  };
  const hasUnsaved = (stepId: string) => { for (const k of unsaved) if (k.startsWith(`${stepId}:`)) return true; return false; };
  const [lastOutcome, setLastOutcome] = useState<{ runId: string; byAction: Map<string, { status: string; error: string | null; ms: number | null }> } | null>(null);
  // Names a step can use as {{NAME}}: the default environment's variables and the recorded secrets.
  const sessionVariables = useSessionVariables(session);
  // Environment quick-runs start at once, wherever the platform sends them (a computer of
  // the organization's, the cloud). When nothing can take a run now the menu says so
  // instead; this browser is offered by the run dialog only.
  const { route: quickRoute } = useRunRoute({ sessionId }, { pollMs: 0 });
  const canQueue = !quickRoute || quickRoute.place !== 'none';
  const [runningEnvIds, setRunningEnvIds] = useState<Set<string>>(new Set());
  const [reorderMode, setReorderMode] = useState(false);
  // A step reads as one plain sentence. Its details (selector, raw value, request rules)
  // show when the person opens that step, or under every step with "Technical details",
  // which is remembered in this browser: the people who want selectors want them every time.
  const [openSteps, setOpenSteps] = useState<Set<string>>(new Set());
  const toggleStep = (id: string) => setOpenSteps(prev => { const next = new Set(prev); next.has(id) ? next.delete(id) : next.add(id); return next; });
  const [showTechnical, chooseTechnical] = useTechnicalDetails();
  const [reorderDragIndex, setReorderDragIndex] = useState<number | null>(null);
  const [reorderWarning, setReorderWarning] = useState<string | null>(null);
  const [reorderError, setReorderError] = useState('');
  const [expandedHeaders, setExpandedHeaders] = useState<Set<string>>(new Set());
  const { org, viewOnly } = useAuth();
  // Adding steps from elsewhere at a gap (components/StepsIntoTest.tsx): a paste (text set
  // when it came from Cmd/Ctrl+V), steps from another recording, or the recorder recording
  // straight into this test.
  const [pasteAt, setPasteAt] = useState<{ after: number; text: string | null } | null>(null);
  const [fromRecordingAt, setFromRecordingAt] = useState<number | null>(null);
  const [recordAt, setRecordAt] = useState<number | null>(null);
  const [recordingInto, setRecordingInto] = useState<number | null>(null);
  // Steps just added: highlighted for a moment and scrolled to.
  const [highlight, setHighlight] = useState<Set<string>>(new Set());

  function reload() {
    if (!sessionId) return;
    fetchSession(sessionId).then(data => { setSession(data.session); setActions(data.actions); }).catch(console.error);
  }

  useEffect(() => {
    if (!sessionId) return;
    fetchSession(sessionId).then(data => {
      setSession(data.session);
      setActions(data.actions);
      fetchEnvironments().then(d => setProjectEnvironments(d.environments)).catch(() => {});
    }).catch(console.error).finally(() => setLoading(false));
  }, [sessionId]);

  const [projectName, setProjectName] = useState('');
  // Whether the project has a Figma token: null until known (no warning is shown on a guess).
  const [figmaToken, setFigmaToken] = useState<boolean | null>(null);
  useEffect(() => { if (!session?.project_id) return; let live = true; fetchProjects().then((d: any) => { if (!live) return; const own = (d.projects || []).find((x: any) => x.id === session.project_id); setProjectName(own?.name || ''); setFigmaToken(own ? !!(own.figma?.configured ?? own.has_figma_token) : null); }).catch(() => {}); return () => { live = false; }; }, [session?.project_id]);
  const [searchParams] = useSearchParams();
  useEffect(() => {
    if (searchParams.get('split') === 'true' && session) {
      setShowSplit(true);
    }
  }, [session, searchParams]);

  // "Run test" on a list opens /tests/<id>?run=1 when nothing can take the run: the run window says why.
  const [runAsked, setRunAsked] = useState(false);
  useEffect(() => {
    if (runAsked || !session || !searchParams.get('run')) return;
    setRunAsked(true);
    setShowRunConfig(true);
  }, [session, searchParams, runAsked]);

  // "Change this step" on a run's page opens /sessions/<id>?step=<action id>: that step, opened.
  const stepParam = searchParams.get('step');
  const [stepShown, setStepShown] = useState<string | null>(null);
  useEffect(() => {
    if (!stepParam || stepShown === stepParam || !actions.length) return;
    setStepShown(stepParam);
    if (!actions.some(a => a.id === stepParam)) { toast.info('That step is no longer in this test.'); return; }
    setOpenSteps(old => new Set(old).add(stepParam));
    showAdded([stepParam]);
  }, [stepParam, actions]); // eslint-disable-line react-hooks/exhaustive-deps

  // The recorder's Stop in "record into" mode opens /sessions/<id>?added=<first>-<last>.
  const addedParam = searchParams.get('added');
  const [addedShown, setAddedShown] = useState<string | null>(null);
  useEffect(() => {
    const range = parseAddedRange(addedParam);
    if (!range || !actions.length || addedShown === addedParam) return;
    const ids = actions.filter(a => a.sequence >= range.first && a.sequence <= range.last).map(a => a.id);
    if (!ids.length) return;
    setAddedShown(addedParam);
    showAdded(ids);
  }, [addedParam, actions]); // eslint-disable-line react-hooks/exhaustive-deps

  // While the recorder adds steps here, the list follows along.
  useEffect(() => {
    if (recordingInto == null || !sessionId) return;
    const t = setInterval(reload, 3000);
    return () => clearInterval(t);
  }, [recordingInto, sessionId]); // eslint-disable-line react-hooks/exhaustive-deps

  function showAdded(ids: string[]) {
    setHighlight(new Set(ids));
    requestAnimationFrame(() => document.getElementById(`step-${ids[0]}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
    setTimeout(() => setHighlight(new Set()), 6000);
  }

  async function insertAt(after: number, steps: Record<string, any>[], onlyIfShown?: boolean[]) {
    if (!sessionId) return;
    const { actions: added } = await insertActions(sessionId, after, steps, onlyIfShown);
    const data = await fetchSession(sessionId);
    setSession(data.session); setActions(data.actions);
    const n = added.length;
    toast.success(`${n === 1 ? 'Step' : `${n} steps`} added ${positionText(after)}`);
    showAdded(added.map(a => a.id));
  }

  // Cmd/Ctrl+V while the step list or one of its gaps has focus: paste there (the gap's
  // place, else at the end). Typing in a field keeps its own paste.
  function handleStepsPaste(e: React.ClipboardEvent<HTMLElement>, end: number) {
    const target = e.target as HTMLElement;
    if (target.closest('input, textarea, select, [contenteditable="true"]')) return;
    const text = e.clipboardData.getData('text/plain');
    if (!looksLikeSteps(text)) return;
    e.preventDefault();
    const gap = target.closest<HTMLElement>('[data-gap-after]');
    setPasteAt({ after: gap ? Number(gap.dataset.gapAfter) : end, text });
  }

  useEffect(() => {
    if (!sessionId) return;
    apiFetch<{ runs: Run[] }>(`/runs?sessionId=${sessionId}`).then(d => {
      const list = d.runs || [];
      setSessionRuns(list);
      const finished = list.find(r => r.status === 'completed' || r.status === 'failed');
      if (!finished) return;
      fetchRunResults(finished.id).then(res => {
        const byAction = new Map<string, { status: string; error: string | null; ms: number | null }>();
        for (const x of res.results || []) if (x.action_id) byAction.set(x.action_id, { status: x.status, error: x.error_message ?? null, ms: x.execution_time_ms ?? null });
        setLastOutcome({ runId: finished.id, byAction });
      }).catch(() => {});
    }).catch(() => {});
  }, [sessionId]);

  async function handleRun(options: any) {
    if (!sessionId) return;
    setShowRunConfig(false);
    // The dialog is gone while the request runs; say so, or a slow start looks like nothing happened.
    const pending = toast.loading(options.execution === 'browser' ? 'Asking the Replayable Recorder extension to start the run…' : 'Starting the run…');
    try {
      if (options.execution === 'browser') {
        // The extension creates the run itself (with its own sign-in) and replays it in a new tab.
        const { runId } = await runInBrowser(sessionId, { environmentId: options.environmentId, speed: options.speed, row: options.row, clean: options.clean });
        toast.dismiss(pending);
        setRunTriggered(true);
        navigate(`/runs/${runId}/results`);
        return;
      }
      const data = await triggerRun(sessionId, options);
      toast.dismiss(pending);
      setRunTriggered(true);
      // Several browsers at once: land on the matrix instead of the first run.
      // One row chosen: its own page says more than a table of one.
      navigate(data.matrixId && data.runs?.length !== 1 ? `/runs/matrix/${data.matrixId}` : `/runs/${data.run.id}/results`);
    } catch (err: any) {
      toast.dismiss(pending);
      toastError(err, 'Could not start the run', { duration: 8000 });
    }
  }

  async function handleRunOnEnv(envId: string) {
    if (!sessionId) return;
    setRunningEnvIds(prev => new Set(prev).add(envId));
    try {
      const data = await triggerRun(sessionId, { environmentId: envId });
      navigate(`/runs/${data.run.id}/results`);
    } finally {
      setRunningEnvIds(prev => { const s = new Set(prev); s.delete(envId); return s; });
    }
  }

  async function handleRunAllEnvs() {
    if (!sessionId || projectEnvironments.length === 0) return;
    const ids = projectEnvironments.map(e => e.id);
    setRunningEnvIds(new Set(ids));
    try {
      await Promise.all(ids.map(envId => triggerRun(sessionId, { environmentId: envId })));
      navigate(`/projects/${session!.project_id}/runs`);
    } finally {
      setRunningEnvIds(new Set());
    }
  }

  // Which element each step uses: asked again whenever a step came, went or finds its element another way.
  const finds = actions.map(a => `${a.id}:${LOCATOR_FIELDS.map(f => a[f] || '').join('|')}`).join('\n');
  function loadElements() { if (sessionId && actions.length) elementsOfTest(sessionId).then(setElements).catch(() => {}); }
  useEffect(() => { const t = setTimeout(loadElements, 150); return () => clearTimeout(t); }, [sessionId, finds]); // eslint-disable-line react-hooks/exhaustive-deps
  function reloadSteps() {
    if (!sessionId) return;
    fetchSession(sessionId).then(data => { setSession(data.session); setActions(data.actions); }).catch(console.error);
    loadElements();
  }
  // One selector of a step, saved in its line: used elsewhere too, the person is asked where it goes.
  async function handleSelector(step: Action, field: LocatorField, value: string) {
    const element = elements[step.id];
    const next = LOCATOR_FIELDS.map(f => (f === field ? value : step[f]) || '').map(v => v.trim()).filter(Boolean);
    if (!element || !next.length) { await handleUpdateAction(step.id, field, value); return; }
    // Used elsewhere too, or the step keeps the words of what it used: the dialog asks where, and for its name.
    if (element.steps > 1 || keepsItsWords(step)) { setChangingElement({ element, actionId: step.id, startWith: next }); return; }
    try { sayChanged(await changeElement(element.id, { locators: next, scope: 'step', actionId: step.id, version: element.version }), reloadSteps); reloadSteps(); }
    catch (err: any) { toast.error(err?.message || 'The change could not be saved. Try again.'); }
  }

  // A remembered value: under another name, the later steps that use it follow (the server changes them together).
  async function handleSaveRemembered(actionId: string, value: string) {
    try {
      const { action: updated, alsoChanged = [] } = await updateAction(actionId, { value, renameUses: true }) as { action: any; alsoChanged?: string[] };
      setActions(prev => prev.map(a => a.id === actionId ? { ...a, ...updated } : a));
      if (alsoChanged.length) reloadSteps();
      toast.success(alsoChanged.length ? `${SAVED_TOAST}. ${alsoChanged.length === 1 ? 'The step that uses it says' : `The ${alsoChanged.length} steps that use it say`} the new name too.` : SAVED_TOAST);
    } catch (err) { toast.error((err as Error).message || 'The change could not be saved. Try again.'); }
  }

  async function handleUpdateAction(actionId: string, field: string, value: string | number | null) {
    try {
      const { action: updated } = await updateAction(actionId, { [field]: value });
      setActions(prev => prev.map(a => a.id === actionId ? { ...a, ...updated } : a));
      // Every change to a step says that it was kept (the usability review of 2026-12-06, B7).
      toast.success(SAVED_TOAST);
    } catch (err) {
      console.error('Failed to update action:', err);
      toast.error((err as Error).message || 'The change could not be saved. Try again.');
    }
  }

  // "Turn this step off": the step stays in the test and a run leaves it out (the engine's turnedOff.js).
  async function handleToggleTurnedOff(actionId: string, current: boolean) {
    try {
      const { action: updated } = await updateAction(actionId, { turned_off: !current });
      setActions(prev => prev.map(a => a.id === actionId ? { ...a, ...updated } : a));
      toast.success(current ? 'The step is on again: the next run does it' : 'The step is turned off: runs leave it out');
    } catch (err) {
      toast.error((err as Error).message || 'The step could not be saved');
    }
  }

  async function handleToggleWarnOnly(actionId: string, current: boolean) {
    try {
      const { action: updated } = await updateAction(actionId, { warn_only: !current });
      setActions(prev => prev.map(a => a.id === actionId ? { ...a, ...updated } : a));
      toast.success(SAVED_TOAST);
    } catch (err) {
      toast.error((err as Error).message || 'The step could not be saved');
    }
  }

  // A known fault (backend lib/expectedFailure.js): said on a step that failed in the latest run, taken off when it is fixed.
  async function handleSetKnownFault(actionId: string, why: string) {
    const { action: updated } = await updateAction(actionId, { known_fault: { why } });
    setActions(prev => prev.map(a => a.id === actionId ? { ...a, ...updated } : a));
    setFaultFor(null);
    toast.success('Saved: the run passes while this step fails');
  }
  async function handleRemoveKnownFault(actionId: string, all: boolean) {
    try {
      const { removed } = await removeKnownFault(actionId, all);
      const gone = new Set(removed);
      setActions(prev => prev.map(a => gone.has(a.id) ? { ...a, known_fault: null } : a));
      toast.success(removed.length > 1 ? `The known issue is removed from ${removed.length} steps` : 'The known issue is removed');
    } catch (err) {
      toast.error((err as Error).message || 'That did not work. Try again.');
    }
  }

  async function handleToggleOnlyIfShown(actionId: string, current: boolean) {
    try {
      const { action: updated } = await updateAction(actionId, { only_if_shown: !current });
      setActions(prev => prev.map(a => a.id === actionId ? { ...a, ...updated } : a));
      toast.success(SAVED_TOAST);
    } catch (err: any) {
      toast.error(err?.message || 'The step could not be saved');
    }
  }

  async function handleFirstSelectorOnly(actionId: string, on: boolean) {
    try {
      const { action: updated } = await updateAction(actionId, { first_selector_only: on });
      setActions(prev => prev.map(a => a.id === actionId ? { ...a, ...updated } : a));
      toast.success(SAVED_TOAST);
    } catch (err: any) {
      toast.error(err?.message || 'The step could not be saved');
    }
  }

  async function handleToggleOnlyThisOne(actionId: string, current: boolean) {
    try {
      const { action: updated } = await updateAction(actionId, { only_this_one: !current });
      setActions(prev => prev.map(a => a.id === actionId ? { ...a, ...updated } : a));
      toast.success(SAVED_TOAST);
    } catch (err: any) {
      toast.error(err?.message || 'The step could not be saved');
    }
  }

  // A fill is entered key by key (as the recorder saw it typed) or set in one go. The switch
  // is for steps recorded before the recorder noted it, and for steps added by hand.
  async function handleToggleTyped(actionId: string, current: boolean) {
    try {
      const { action: updated } = await updateAction(actionId, { typed: !current });
      setActions(prev => prev.map(a => a.id === actionId ? { ...a, ...updated } : a));
      toast.success(SAVED_TOAST);
    } catch (err: any) {
      toast.error(err?.message || 'The step could not be saved');
    }
  }

  // A fill typed key by key types over what the field holds instead of emptying it first
  // (`typed_over`, desktop app 1.1.39): a page that reacts to an empty field stays as it is.
  // `current`: how the step types now (lib/typingOver.ts: its own mark, or the code's word for it on a
  // step from code, which the server takes away with the mark).
  async function handleToggleTypedOver(actionId: string, current: boolean) {
    try {
      const { action: updated } = await updateAction(actionId, { typed_over: !current });
      setActions(prev => prev.map(a => a.id === actionId ? { ...a, ...updated } : a));
      toast.success(SAVED_TOAST);
    } catch (err: any) {
      toast.error(err?.message || 'The step could not be saved');
    }
  }

  // A "Go to" whose page may be an error page (lib/failWhen.ts; desktop app 1.1.40): the step does not
  // fail for the error page it opens on purpose.
  async function handleToggleMayBeErrorPage(actionId: string, current: boolean) {
    try {
      const { action: updated } = await updateAction(actionId, { input_type: current ? null : MAY_BE_ERROR_PAGE });
      setActions(prev => prev.map(a => a.id === actionId ? { ...a, ...updated } : a));
      toast.success(mayBeErrorPageToast(!current));
    } catch (err: any) {
      toast.error(err?.message || 'The step could not be saved');
    }
  }

  // A page load that happens although the page is open: what a reload is recorded as. The
  // switch is for tests recorded before the recorder noted it, and for steps added by hand.
  async function handleToggleLoadAgain(actionId: string, current: boolean) {
    try {
      const { action: updated } = await updateAction(actionId, { value: current ? null : 'reload' });
      setActions(prev => prev.map(a => a.id === actionId ? { ...a, ...updated } : a));
      toast.success(SAVED_TOAST);
    } catch (err: any) {
      toast.error(err?.message || 'The step could not be saved');
    }
  }

  async function handleSaveExtraHeaders(actionId: string, headers: Record<string, string>) {
    const cleaned = Object.fromEntries(
      Object.entries(headers).filter(([k, v]) => k.trim() && v.trim())
    );
    try {
      const { action: updated } = await updateAction(actionId, { extra_headers: Object.keys(cleaned).length ? cleaned : null });
      setActions(prev => prev.map(a => a.id === actionId ? { ...a, ...updated } : a));
      toast.success(SAVED_TOAST);
    } catch (err) {
      toast.error((err as Error).message || 'The change could not be saved. Try again.');
    }
  }

  async function handleUpdateSpacingCheck(actionId: string, field: keyof SpacingCheckData, value: string | number | null) {
    const action = actions.find(a => a.id === actionId);
    if (!action?.visual_check_data) return;
    const updatedVcd = { ...action.visual_check_data, [field]: value };
    try {
      const { action: updated } = await updateAction(actionId, { visual_check_data: updatedVcd });
      setActions(prev => prev.map(a => a.id === actionId ? { ...a, ...updated } : a));
      toast.success(SAVED_TOAST);
    } catch (err) {
      toast.error((err as Error).message || 'The check could not be saved');
    }
  }

  // What a design check compares (`compareGroups`) and the sides of a padding check
  // (`expectedPadding`): fields added to the check's data, everything else kept as it is.
  async function handleUpdateCheckData(actionId: string, patch: Record<string, unknown>) {
    const action = actions.find(a => a.id === actionId);
    if (!action?.visual_check_data) return;
    try {
      const { action: updated } = await updateAction(actionId, { visual_check_data: { ...action.visual_check_data, ...patch } });
      setActions(prev => prev.map(a => a.id === actionId ? { ...a, ...updated } : a));
      toast.success(SAVED_TOAST);
    } catch (err: any) {
      toast.error(err?.message || 'The check could not be saved');
    }
  }

  // A design check's whole data saved at once (a part switched, a tick, the selector): shown at once, put back when the server refuses.
  async function handleSaveDesignCheck(actionId: string, next: Record<string, unknown>) {
    const before = actions.find(a => a.id === actionId)?.visual_check_data;
    if (!before) return;
    setActions(prev => prev.map(a => a.id === actionId ? { ...a, visual_check_data: next } : a));
    try {
      const { action: updated } = await updateAction(actionId, { visual_check_data: next });
      setActions(prev => prev.map(a => a.id === actionId ? { ...a, ...updated } : a));
    } catch (err: any) {
      setActions(prev => prev.map(a => a.id === actionId ? { ...a, visual_check_data: before } : a));
      toast.error(err?.message || 'The design check could not be saved');
    }
  }

  // What the test compares (null = the standard set): shown at once, put back when the server refuses.
  async function handleSaveDesignCompare(next: string[] | null) {
    if (!session) return;
    const before = session.design_compare ?? null;
    setSession((prev: any) => prev ? { ...prev, design_compare: next } : prev);
    try { await patchSession(session.id, { design_compare: next }); }
    catch (err: any) { setSession((prev: any) => prev ? { ...prev, design_compare: before } : prev); toast.error(err?.message || 'What the test compares could not be saved'); }
  }

  // Two checks become one that passes when either of them does.
  async function handleEitherOr(actionId: string) {
    const list = functionalActions, i = list.findIndex(x => x.id === actionId), before = list[i - 1], own = list[i];
    if (!before || !own) return;
    // Named by their numbers and their own sentences (review 2026-12-07, N10: "Which two? What is 'so'?").
    const tz = { timeZone: sessionVariables.timeZone }, cut = (t: string) => (t.length > 80 ? `${t.slice(0, 79)}…` : t);
    if (!(await confirm({ title: eitherTitle(before.sequence, own.sequence), message: `Step ${before.sequence}: ${cut(plainStep(before as any, tz))}. Step ${own.sequence}: ${cut(plainStep(own as any, tz))}. The two become one step, and a run passes it when at least one of them is true. To have them apart again, delete the combined step and add the two checks anew.`, confirmLabel: EITHER_CONFIRM }))) return;
    const asCheck = (x: any) => ({ action_type: x.action_type, ...(x.value != null ? { value: x.value } : {}), ...(x.url && x.action_type === 'wait-for-url' ? { url: x.url } : {}), ...(x.locator_type ? { locator_type: x.locator_type } : {}), ...Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map(n => [`locator_value_${n}`, x[`locator_value_${n}`]]).filter(([, v]) => v)), ...(x.code ? { code: x.code } : {}) });
    const checksOf = (x: any) => { if (x.action_type !== 'assert-any') return [asCheck(x)]; try { return JSON.parse(x.value || '{}').checks || []; } catch { return []; } };
    const checks = [...checksOf(before), ...checksOf(own)];
    if (checks.length > 8) { toast.error('At most eight checks can stand in one “either … or”'); return; }
    try {
      await insertAction(sessionId!, own.sequence, { actionType: 'assert-any', value: JSON.stringify({ checks }) });
      await deleteAction(own.id); await deleteAction(before.id);
      toast.success('The two checks are one step now: it passes when either is true');
    } catch (err: any) { toast.error(err.message || 'That did not work'); }
    reload();
  }

  // Put a deleted step back where it was (the toast's "Undo", and "Recently deleted steps" in the More menu).
  async function putBack(d: DeletedStep) {
    try {
      await insertActions(sessionId!, d.sequence - 1, [d.again]);
      // Deleting it moved the checks of what it sent to the step before it: their values are put back as they were.
      const now = new Map((await fetchSession(sessionId!)).actions.map(a => [a.id, a.value]));
      for (const c of d.requestChecks) if (now.has(c.id) && now.get(c.id) !== c.value) await updateAction(c.id, { value: c.value });
      setDeleted(prev => prev.filter(x => x.id !== d.id));
      toast.dismiss(`deleted-${d.id}`);
      reload(); toast.success('The step is back');
    } catch (err: any) { toast.error(err.message || 'The step could not be put back'); }
  }

  async function handleDeleteAction(actionId: string) {
    const gone = actions.find(a => a.id === actionId);
    // Undo is offered only when an inserted step can hold all of it: not a block's own two steps,
    // request headers of its own, a typed password, or design data the clipboard leaves out.
    const again = gone ? rowToInsertAction(gone as any) : null;
    const back = !!gone && !!again && !/^block-/.test(gone.action_type) && !Object.keys((gone as any).extra_headers || {}).length
      && (again.value ?? null) === (gone.value ?? null) && Object.keys((again.visualCheckData as any) || {}).length === Object.keys((gone.visual_check_data as any) || {}).length;
    // A design or spacing check is a step of the test like any other (review 2026-12-07): the question says "step" throughout.
    const isStep = !!gone;
    const name = gone ? plainStep(gone as any, { timeZone: sessionVariables.timeZone }) : '';
    // A later check of what the page sent counts from a step: said only when the test has such a check.
    const sentChecks = isStep && actions.some(a => a.action_type === 'assert-network-request' && a.id !== actionId && a.sequence > (gone?.sequence ?? 0));
    const message = [
      isStep ? 'The steps after it move up by one.' : '',
      sentChecks ? 'A later check that looks at what this step sent to the site will look at the step before it instead.' : '',
      back ? 'You can put it back: press “Undo” in the message that follows, or open “More” at the top of this page and choose it under “Recently deleted steps”. That list is kept until you leave this page.'
        : 'This step cannot be put back once it is deleted.',
    ].filter(Boolean).join(' ');
    // The step's sentence has quotes of its own ("Click “Add to cart”"): it is not quoted a second time.
    if (!(await confirm({ title: gone ? `Delete step ${gone.sequence}: ${name.length > 70 ? `${name.slice(0, 69)}…` : name}?` : 'Delete this step?', message, confirmLabel: 'Delete step', danger: true }))) return;
    try {
      await deleteAction(actionId);
      reload();
      const requestChecks = actions.filter(a => a.action_type === 'assert-network-request' && a.id !== actionId).map(a => ({ id: a.id, value: a.value }));
      const d: DeletedStep | null = back && gone ? { id: gone.id, sequence: gone.sequence, name, again: again!, requestChecks } : null;
      if (d) setDeleted(prev => [d, ...prev].slice(0, 20));
      // The message goes after about eight seconds, like the others (review 2026-12-07: left up, its Undo read as if it
      // belonged to a later change); the step stays under "More", "Recently deleted steps". The library holds a
      // message while the pointer rests near it or the window is in the background, so it is also taken away by hand.
      if (d) window.setTimeout(() => toast.dismiss(`deleted-${d.id}`), 8000);
      toast.success(`Step ${gone?.sequence ?? ''} deleted`.replace('  ', ' '), d ? { id: `deleted-${d.id}`, duration: 8000, closeButton: true, description: 'Also under “More”, “Recently deleted steps”, until you leave this page.', action: { label: 'Undo', onClick: () => putBack(d) } } : undefined);
    } catch (err: any) {
      toast.error(err.message || 'The step could not be deleted');
    }
  }

  // A copy made from the step's row holds all of its design data (the clipboard leaves out what may be a secret): only then is
  // "Duplicate step" offered on a design or spacing check.
  // (The recorder's own id of the check, `checkKey`, is left out on purpose: a copy is another check; no engine reads it.)
  const keepsAllOfIt = (a: Action) => { const again = rowToInsertAction(a as any); if (!again) return false; const kept = new Set(Object.keys((again.visualCheckData as any) || {})); return Object.keys((a.visual_check_data as any) || {}).every(k => kept.has(k) || k === 'checkKey' || k === 'stepToken'); };

  // "Duplicate step": the same step once more, right after it.
  async function handleDuplicate(a: Action) {
    const copy = rowToInsertAction(a as any);
    if (!copy || !sessionId) return;
    try {
      const { actions: added } = await insertActions(sessionId, a.sequence, [copy], [!!a.only_if_shown]);
      reload();
      showAdded(added.map(x => x.id));
      toast.success(`Step ${a.sequence} duplicated: the copy is step ${a.sequence + 1}`);
    } catch (err: any) { toast.error(err.message || 'The step could not be duplicated'); }
  }

  async function handleInsertAction(afterSequence: number | null, action: any) {
    if (!sessionId) return;
    await insertAction(sessionId, afterSequence, action);
    reload();
  }

  async function handleReorderDrop(toIndex: number) {
    if (reorderDragIndex === null || reorderDragIndex === toIndex) {
      setReorderDragIndex(null);
      return;
    }
    await moveStep(reorderDragIndex, toIndex);
  }

  // Moves one step (drag and drop, or the arrow buttons in reorder mode) and saves the order.
  async function moveStep(fromIndex: number, toIndex: number) {
    // Every step of the test, design and spacing checks among them, at the place it has.
    if (toIndex < 0 || toIndex >= actions.length || fromIndex === toIndex) return;
    const newOrder = [...actions];
    const [moved] = newOrder.splice(fromIndex, 1);
    newOrder.splice(toIndex, 0, moved);

    const inversions = findInversions(newOrder);
    setReorderWarning(inversions.length > 0 ? inversions.join(' ') : null);

    const previousActions = actions;
    setActions(newOrder.map((a, i) => ({ ...a, sequence: i + 1 })));
    setReorderDragIndex(null);
    setReorderError('');
    if (sessionId) {
      try {
        const { steps: changed } = await reorderActions(sessionId, newOrder.map(a => a.id));
        // A value stored before the first page: the move marked it, or took the mark away.
        if (changed?.length) setActions(prev => prev.map(a => { const c = changed.find(x => x.id === a.id); return c ? { ...a, value: c.value } : a; }));
      } catch (err: any) {
        setActions(previousActions);
        setReorderWarning(null);
        setReorderError(err.message || 'Reorder failed — order was not saved.');
      }
    }
  }

  if (loading) {
    return (
      <div className="space-y-3" aria-busy="true" aria-label="Loading the test">
        <div className="h-4 w-40 rounded bg-raised animate-pulse" />
        <div className="h-8 w-80 max-w-full rounded bg-raised animate-pulse" />
        <div className="grid lg:grid-cols-[minmax(0,1fr)_320px] gap-6 pt-4">
          <div className="space-y-3">{[0, 1, 2, 3].map(i => <div key={i} className="h-20 rounded-lg bg-raised animate-pulse" />)}</div>
          <div className="h-64 rounded-lg bg-raised animate-pulse" />
        </div>
      </div>
    );
  }
  if (!session) return <EmptyState title="This test was not found" hint="It may have been deleted, or it belongs to another workspace." action={<Link to="/projects" className="text-brand-600 hover:underline">Go to projects</Link>} />;

  const visualChecks = actions.filter(a => a.action_type === 'visual-check');
  const spacingChecks = actions.filter(a => a.action_type === 'spacing-check');
  const functionalActions = actions.filter(a => a.action_type !== 'visual-check' && a.action_type !== 'spacing-check');
  // How deep in blocks each step is (a block's own two steps are at the depth around it).
  const blockDepth = (() => {
    const depth = new Map<string, number>();
    let d = 0;
    for (const a of [...functionalActions].sort((x, y) => x.sequence - y.sequence)) {
      if (a.action_type === 'block-end') d = Math.max(0, d - 1);
      depth.set(a.id, d);
      if (a.action_type === 'block-start') d += 1;
    }
    return depth;
  })();
  const designCheckCount = visualChecks.length + spacingChecks.length;
  // A viewer reads the test and changes nothing: none of the controls that change it are shown.
  const editable = session.status === 'completed' && !viewOnly;
  const latestRun = sessionRuns[0];
  const lastAnswerOf = (actionId: string) => lastResults.find(r => r.action_id === actionId)?.visual_comparison ?? null;
  const finishedRuns = sessionRuns.filter(r => r.status === 'completed' || r.status === 'failed').slice(0, 10);
  // A run that passed with a known issue passed (the same rule as the pass rate of the runs list and Home).
  const passedRuns = finishedRuns.filter(countsAsPassed).length;
  const defaultEnvName = projectEnvironments.find(e => e.id === session.default_environment_id)?.name;

  // Add step, as it is or set to something: a check of a step's element, a value saved from it, a comparison of what a step remembers.
  function openAddStep(after: number | null, set: { check?: string; keep?: string; names?: string[] } = {}) { setCompareFrom(set.names ? { names: set.names } : null); setCheckOf(set.check ?? null); setKeepOf(set.keep ?? null); setAddStepAfter(after); setShowAddStep(true); }
  const openCompare = (after: number, names: string[]) => openAddStep(after, { names });
  const lastSequence = actions.length ? Math.max(...actions.map(a => a.sequence)) : 0;
  // Where "Record steps here" starts: the page of the nearest step at or before the place.
  function startUrlFor(after: number): string | null {
    const before = functionalActions.filter(a => a.sequence <= after && a.url && /^https?:/i.test(a.url));
    return before.length ? before[before.length - 1].url : (functionalActions.find(a => a.url && /^https?:/i.test(a.url))?.url ?? null);
  }
  // The actions of one gap: the quiet pills between two steps and the row at the end.
  return (
    <div className="pb-16">
      {showDatasetGen && session && (
        <DatasetRunDialog session={session} actions={functionalActions} environments={projectEnvironments} onClose={() => setShowDatasetGen(false)} />
      )}
      {showRunConfig && sessionId && <RunConfigDialog sessionId={sessionId} projectId={session.project_id} narrowWindow={narrowestWindow(actions)} browserRun={session.browser_run ?? null} recordedSize={session.viewport ?? null} firstUrl={actions.find(a => a.action_type === 'navigate' && a.url)?.url ?? null} defaultEnvironmentId={session.default_environment_id} onRun={handleRun} onCancel={() => setShowRunConfig(false)} />}
      {showAddVisualCheck && sessionId && (
        <AddVisualCheckDialog sessionId={sessionId} projectId={session.project_id} onAdded={() => { setShowAddVisualCheck(false); reload(); }} onCancel={() => setShowAddVisualCheck(false)} />
      )}
      {showAddSpacingCheck && sessionId && (
        <AddSpacingCheckDialog sessionId={sessionId} onAdded={() => { setShowAddSpacingCheck(false); reload(); }} onCancel={() => setShowAddSpacingCheck(false)} />
      )}
      {showSplit && session && sessionId && (
        <SplitSessionDrawer
          sessionId={sessionId}
          projectId={session.project_id}
          sessionTitle={session.title}
          actions={actions}
          onClose={() => setShowSplit(false)}
        />
      )}
      {showCopySteps && session && sessionId && (
        <CopyStepsDrawer
          sessionId={sessionId}
          sessionTitle={session.title}
          actions={actions}
          onChanged={() => { if (sessionId) fetchSession(sessionId).then(data => { setSession(data.session); setActions(data.actions); }).catch(console.error); }}
          onClose={() => setShowCopySteps(false)}
        />
      )}
      {changingElement && sessionId && (
        <ElementDialog element={changingElement.element} step={{ actionId: changingElement.actionId, sessionId }} startWith={changingElement.startWith} paste={changingElement.paste}
          onClose={() => setChangingElement(null)} onSaved={reloadSteps} />
      )}
      {pasteAt && (
        <PasteStepsDialog initialText={pasteAt.text} afterSequence={pasteAt.after}
          onInsert={(steps: ClipboardStep[], flags) => insertAt(pasteAt.after, steps, flags)}
          onClose={() => setPasteAt(null)} />
      )}
      {fromRecordingAt != null && sessionId && (
        <PasteFromRecordingDrawer projectId={session.project_id} currentSessionId={sessionId} afterSequence={fromRecordingAt}
          onInsert={(steps) => insertAt(fromRecordingAt, steps)} onClose={() => setFromRecordingAt(null)} />
      )}
      {recordAt != null && (
        <RecordIntoDialog session={session} orgId={org?.id} afterSequence={recordAt}
          suggestedUrl={startUrlFor(recordAt)}
          onStarted={() => { setRecordingInto(recordAt); toast.success('Recording: do the steps in the recorder’s tab'); }}
          onClose={() => setRecordAt(null)} />
      )}
      {showAddStep && session && (
        <AddStepDialog
          projectId={session?.project_id}
          sessionId={sessionId}
          // every step, design and spacing checks too: each has its number, and a step can go after it
          actions={actions}
          lastRunId={latestRun?.id ?? null}
          timeZone={sessionVariables.timeZone}
          afterSequence={addStepAfter}
          onConfirm={handleInsertAction}
          onClose={() => { setShowAddStep(false); setCompareFrom(null); setCheckOf(null); setKeepOf(null); }}
          compare={compareFrom}
          checkOf={checkOf}
          keepOf={keepOf}
          environmentNames={sessionVariables.plainEnvironmentNames}
          givenNames={[...sessionVariables.environmentNames, ...sessionVariables.recordedNames]}
        />
      )}

      <Crumbs projectId={session.project_id} items={crumbsOf({ projectId: session.project_id, projectName: projectName || null, sessionId: session.id, testTitle: session.title })} />

      {/* Header: what the test is, then its actions. Wraps under the title on a narrow window. */}
      <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4 mb-5 qa-fade-up">
        <div className="min-w-0 max-w-3xl">
          <TestTitle title={session.title} editable={editable} onSave={async title => { const { session: saved } = await patchSession(session.id, { title }); setSession((old: any) => ({ ...old, title: saved.title })); }} />
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-muted">
            {session.is_helper && <Badge tone="brand" title="A helper test: other tests start with it. Change it once, and every test that uses it follows.">Helper</Badge>}
            <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border text-xs ${session.status === 'recording' ? 'border-danger-border bg-danger-bg' : session.status === 'paused' ? 'border-warning-border bg-warning-bg' : 'border-line bg-raised'}`} title={session.status === 'completed' ? 'The recording is finished. How its runs did is said below.' : undefined}>
              <SessionLiveIndicator status={session.status} />
            </span>
            <span className="inline-flex items-center gap-1.5"><ListOrdered className="w-3.5 h-3.5 text-subtle" aria-hidden /><span data-testid="test-counts" title={COUNT_RULE}>{withTurnedOff(stepsLine(countSteps(actions)), actions)}</span></span>
            {showTechnical && session.viewport && <span className="inline-flex items-center gap-1.5" title="The size of the page area when this test was recorded. A run that names no device replays at this size."><Monitor className="w-3.5 h-3.5 text-subtle" aria-hidden />Recorded at {session.viewport.width} × {session.viewport.height}</span>}
            {defaultEnvName && <span className="inline-flex items-center gap-1.5" title="Used when a run names no environment"><Database className="w-3.5 h-3.5 text-subtle" aria-hidden />{defaultEnvName}</span>}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Everything but running the test sits in one menu, so the page leads with the test. */}
          <Menu label="More actions for this test" width="w-80" buttonClassName={HEADER_BTN}
            trigger={<><MoreHorizontal className="w-4 h-4" aria-hidden /> More <ChevronDown className="w-3.5 h-3.5 text-subtle" aria-hidden /></>}>
            {close => <>
              {editable && <>
                <MenuLabel>Change this test</MenuLabel>
                <MenuItem icon={<Scissors />} note="Make two tests of this one, cut at a step you choose" onClick={() => { close(); setShowSplit(true); }}>Split into two tests</MenuItem>
                <MenuItem icon={<Copy />} note="Put some of these steps into another test" onClick={() => { close(); setShowCopySteps(true); }}>Copy steps</MenuItem>
                <MenuItem icon={<Layers />} note="Run this test once for each row of a dataset, for example once for each login" onClick={() => { close(); setShowDatasetGen(true); }}>Run once per row</MenuItem>
                <MenuDivider />
                <MenuLabel>Add a design check</MenuLabel>
                <MenuItem icon={<Eye />} note="Compare a part of the page with its frame in Figma" onClick={() => { close(); setShowAddVisualCheck(true); }}>Design check (Figma)</MenuItem>
                <MenuItem icon={<Ruler />} note="Check the space between two parts of the page" onClick={() => { close(); setShowAddSpacingCheck(true); }}>Spacing check</MenuItem>
                <MenuDivider />
              </>}
              {editable && deleted.length > 0 && <>
                <MenuLabel>Recently deleted steps</MenuLabel>
                {deleted.slice(0, 8).map(d => <MenuItem key={d.id} icon={<Undo2 />} onClick={() => { close(); putBack(d); }}>Put back step {d.sequence}: {d.name}</MenuItem>)}
                <MenuDivider />
              </>}
              <MenuLabel>Download the steps</MenuLabel>
              <MenuItem icon={<FileSpreadsheet />} href={getExportUrl(session.id, 'excel')} hint=".xlsx" note="The steps as a table, to read or share">Excel spreadsheet</MenuItem>
              <MenuItem icon={<FileJson />} href={getExportUrl(session.id, 'json')} hint=".json" note="The steps as data, for a program">JSON file</MenuItem>
            </>}
          </Menu>

          {editable && (
            <>
              {/* Split run button: the main part opens the run dialog, the arrow runs on an environment. */}
              <div className="relative flex">
                <button
                  onClick={() => setShowRunConfig(true)}
                  disabled={runTriggered}
                  className="inline-flex items-center gap-1.5 h-9 pl-3.5 pr-3 bg-brand-600 text-white rounded-l-md text-sm font-medium hover:bg-brand-hover disabled:opacity-50 qa-btn-primary focus-visible:ring-2 focus-visible:ring-brand-300"
                >
                  <Play className="w-4 h-4" aria-hidden /> {runTriggered ? 'Run queued' : 'Run test'}
                </button>
                <Menu label="Run on a specific environment" width="w-64" className="flex"
                  buttonClassName="inline-flex items-center h-9 px-2 bg-brand-600 text-white rounded-r-md border-l border-white/20 hover:bg-brand-hover disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-brand-300"
                  trigger={<ChevronDown className="w-4 h-4" aria-hidden />}>
                  {close => <>
                    <MenuLabel>Run on environment</MenuLabel>
                    {!canQueue ? (
                      <div className="px-3 py-2 text-xs text-muted">
                        To run this test, open the
                        {' '}<Link to="/workers" className="underline" onClick={close}>Replayable app</Link> on your computer
                        {' '}(a page on your own computer or private network can only run there).
                        {' '}<span className="font-medium">Run test</span> can also run it in this browser with the extension.
                      </div>
                    ) : projectEnvironments.length === 0 ? (
                      <div className="px-3 py-2 text-xs text-muted">No environments configured</div>
                    ) : (
                      <>
                        {projectEnvironments.map(env => (
                          <MenuItem key={env.id} icon={<Globe />} disabled={runningEnvIds.has(env.id) || runTriggered}
                            hint={runningEnvIds.has(env.id) ? 'queued' : env.id === session.default_environment_id ? 'default' : undefined}
                            onClick={() => { close(); handleRunOnEnv(env.id); }}>{env.name}</MenuItem>
                        ))}
                        {projectEnvironments.length > 1 && (
                          <>
                            <MenuDivider />
                            <MenuItem icon={<Layers />} disabled={runningEnvIds.size > 0 || runTriggered} hint={`${projectEnvironments.length} runs`} onClick={() => { close(); handleRunAllEnvs(); }}>Run on all environments</MenuItem>
                          </>
                        )}
                      </>
                    )}
                    <MenuDivider />
                    <MenuItem icon={<Settings2 />} disabled={runTriggered} onClick={() => { close(); setShowRunConfig(true); }}>Configure and run…</MenuItem>
                  </>}
                </Menu>
              </div>
            </>
          )}
        </div>
      </header>

      {/* A test that came from code: what of it did not come over, and one that checks nothing. */}
      {(session.no_checks || (session.code?.lost?.length ?? 0) > 0) && (
        <div className="mb-4 space-y-2">
          {session.no_checks && <Callout tone="warning" title="This test checks nothing">Its steps can be done, but it cannot fail when the page is wrong. Add a check below or in the recorder.</Callout>}
          {(session.code?.lost?.length ?? 0) > 0 && <Opens tone="warning" title={`${count(session.code!.lost!.length, 'thing')} of its code did not come over`}><NotBrought list={[]} lost={[{ title: session.title, lost: session.code!.lost! }]} /></Opens>}
        </div>
      )}
      {/* Last result: the latest run, the strip of recent runs and where it ran. */}
      <div className="mb-6 flex flex-wrap items-center gap-x-5 gap-y-3 rounded-lg border border-line bg-card px-4 py-3 shadow-sm">
        {latestRun ? (
          <Link to={`/runs/${latestRun.id}/results`} className="group inline-flex items-center gap-2.5 min-w-0">
            {latestRun.outdated ? <CircleDashed className="w-5 h-5 text-subtle shrink-0" aria-hidden />
              : latestRun.status === 'failed' ? <CircleX className="w-5 h-5 text-danger-fg shrink-0" aria-hidden />
              : shownRunStatus(latestRun) === 'warned' ? <CircleAlert className="w-5 h-5 text-warning-fg shrink-0" aria-hidden />
              : latestRun.status === 'completed' ? <CircleCheck className="w-5 h-5 text-success-fg shrink-0" aria-hidden />
              : <span className="w-2.5 h-2.5 m-1 rounded-full bg-info-solid animate-pulse shrink-0" aria-hidden />}
            <span className="text-sm">
              <span className="font-medium text-ink">{latestRun.outdated ? `Changed since its last run, which ${latestRun.status === 'failed' ? 'failed' : shownRunStatus(latestRun) === 'warned' ? (latestRun.known_fault ? 'passed with a known issue' : latestRun.no_checks ? 'checked nothing' : 'passed with warnings') : 'passed'}` : latestRun.status === 'failed' ? 'Last run failed' : shownRunStatus(latestRun) === 'warned' ? `Last run: ${runLabel(latestRun).toLowerCase()}` : latestRun.status === 'completed' ? 'Last run passed' : latestRun.status === 'running' ? 'Running now' : 'Queued'}</span>
              {/* One sentence with the runs before it ("Last run failed, 2 of the last 4 runs passed"): the two stood apart as two sentences (review 2026-12-07). */}
              {(latestRun.status === 'completed' || latestRun.status === 'failed') && finishedRuns.length > 0 && <span className="text-muted tabular-nums" data-testid="runs-passed" title="Of the last runs of this test that finished, at most 10. A run that passed with a known issue counts as passed.">{amongRuns(passedRuns, finishedRuns.length, sessionRuns.length)}</span>}
              {latestRun.status === 'completed' && !latestRun.outdated && otherItems(lastResults).steps > 0 && <span className="text-muted" data-testid="last-run-other"> · {otherItems(lastResults).steps === 1 ? '1 step used' : `${otherItems(lastResults).steps} steps used`} another item</span>}
              <span className="text-muted"> · <DateTime value={latestRun.started_at || latestRun.completed_at} /></span>
              {/* Why it failed, in one clause: a run can fail while every check passed (a known issue that no longer happens). */}
              {latestRun.status === 'failed' && !latestRun.outdated && failedBecause(latestRun) && <span className="text-danger-fg" data-testid="last-run-why"> · {failedBecause(latestRun)}</span>}
              {/* How its checks did, counted apart from its other steps (lib/runCounts.ts). */}
              {(latestRun.status === 'completed' || latestRun.status === 'failed') && !latestRun.outdated && countsOfRun(latestRun as any) && <span className="text-muted" data-testid="last-run-checks" title={COUNT_RULE}> · {checksLine(countsOfRun(latestRun as any)!)}</span>}
            </span>
            <span className="inline-flex items-center gap-0.5 text-xs font-medium text-brand-600 group-hover:underline whitespace-nowrap">Open run <ArrowRight className="w-3 h-3" aria-hidden /></span>
          </Link>
        ) : (
          <span className="inline-flex items-center gap-2.5 text-sm text-muted">
            <CircleDashed className="w-5 h-5 text-subtle" aria-hidden />
            {viewOnly && session.status === 'completed' ? 'Not run yet.' : editable ? 'Not run yet. Press Run test to replay the steps in a real browser.' : 'The recording is still going. The test can run once it is stopped.'}
            {!editable && !viewOnly && session.status !== 'completed' && <button type="button" className="text-brand-600 hover:underline" onClick={async () => { if (!(await confirm({ title: 'Finish this recording?', message: 'Do this when the recorder was closed without pressing Stop. The steps saved so far become the test.', confirmLabel: 'Finish recording' }))) return; try { await apiFetch(`/sessions/${session.id}/complete`, { method: 'PUT', body: '{}' }); reload(); toast.success('The recording is finished'); } catch (err: any) { toast.error(err.message); } }}>Finish it here</button>}
          </span>
        )}
        {sessionRuns.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 sm:ml-auto">
            <RunHistory runs={sessionRuns} />
            {/* While a run is going, the count of the finished ones stands here; otherwise it is part of the sentence on the left. */}
            {finishedRuns.length > 0 && latestRun && latestRun.status !== 'completed' && latestRun.status !== 'failed' && <span className="text-xs text-muted tabular-nums whitespace-nowrap" data-testid="runs-passed">{finishedRuns.length === 1 ? (passedRuns ? 'The run before it passed' : 'The run before it did not pass') : `${passedRuns} of the last ${finishedRuns.length} finished runs passed`}</span>}
            {latestRun?.device_profile && <DeviceBadge id={latestRun.device_profile} run={latestRun} />}
            {latestRun && <RanOnBadge execution={latestRun.execution} short />}
            <Link to={`/projects/${session.project_id}/runs?test=${encodeURIComponent(session.title)}`} className="text-xs text-brand-600 hover:underline whitespace-nowrap">All runs of this test</Link>
          </div>
        )}
      </div>

      <div className="grid lg:grid-cols-[minmax(0,1fr)_320px] gap-6 items-start">
        <div className="min-w-0 space-y-6">
          {/* Steps */}
          <section aria-labelledby="steps-title" onPaste={editable && !reorderMode ? e => handleStepsPaste(e, lastSequence) : undefined}>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h2 id="steps-title" className="text-sm font-semibold text-ink">Steps <span className="ml-1 text-subtle font-normal tabular-nums">{actions.length}</span></h2>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                {/* A step reads as what it does. This shows, under every step, how it is carried out. */}
                {!reorderMode && actions.length > 0 && (
                  <TechnicalSwitch on={showTechnical} onChange={chooseTechnical} title="For technical people: show how each step finds things on the page and what exactly is sent" />
                )}
                {editable && (
                  <div className="flex items-center gap-1.5">
                    <Button size="sm" variant={reorderMode ? 'primary' : 'ghost'} onClick={() => setReorderMode(v => !v)} aria-pressed={reorderMode}>
                      <GripVertical className="w-3.5 h-3.5" aria-hidden /> {reorderMode ? 'Done reordering' : 'Reorder'}
                    </Button>
                    {!reorderMode && (
                      <Button size="sm" variant="secondary" onClick={() => openAddStep(null)}>
                        <Plus className="w-3.5 h-3.5" aria-hidden /> Add step
                      </Button>
                    )}
                  </div>
                )}
              </div>
            </div>

            {reorderMode && (
              <div className="mb-3 flex items-start gap-2 rounded-lg border border-brand-200 bg-brand-50 px-3 py-2 text-xs text-brand-700">
                <GripVertical className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden />
                <span>Drag a step by its handle, or use the arrows, to change the order. Each move is saved at once.</span>
              </div>
            )}
            {reorderMode && reorderWarning && (
              <div className="mb-3 flex items-start gap-2 bg-warning-bg border border-warning-border text-warning-fg text-xs rounded-lg px-3 py-2">
                <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                <span>{reorderWarning}</span>
              </div>
            )}
            {reorderError && (
              <div className="mb-3 bg-danger-bg border border-danger-border text-danger-fg text-sm rounded-lg px-4 py-2">{reorderError}</div>
            )}
            {recordingInto != null && (
              <div role="status" className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-danger-border bg-danger-bg px-3 py-2 text-xs text-danger-fg">
                <CircleDot className="w-3.5 h-3.5 shrink-0 animate-pulse" aria-hidden />
                <span className="flex-1 min-w-0">The recorder is adding the steps you take {positionText(recordingInto)}. They show up here as you go; press Stop in the recorder when you are done.</span>
                <Button size="sm" variant="ghost" onClick={() => { setRecordingInto(null); reload(); }}>Done</Button>
              </div>
            )}

            {actions.length === 0 ? (
              <div className="rounded-lg border border-dashed border-line-strong bg-card py-10 text-center">
                <ListOrdered className="w-6 h-6 text-subtle mx-auto mb-2" aria-hidden />
                <p className="text-sm text-ink font-medium">No steps yet</p>
                <p className="text-xs text-muted mt-1">{editable ? 'Add a step by hand, or record the flow again with the extension.' : 'Steps appear here as the recording goes.'}</p>
                {editable && <Button size="sm" className="mt-3" onClick={() => openAddStep(null)}><Plus className="w-3.5 h-3.5" aria-hidden /> Add step</Button>}
              </div>
            ) : (
              <ol className="relative outline-none focus-visible:ring-2 focus-visible:ring-brand-300 rounded-lg" tabIndex={editable && !reorderMode ? 0 : undefined}
                aria-label={editable ? 'Steps. Press Cmd+V or Ctrl+V to paste a copied step at the end.' : 'Steps'}>
                {actions.map((a, idx) => {
                  const tone = stepTone(a.action_type);
                  const isLast = idx === actions.length - 1;
                  // A design or spacing check: a step at its place in the list, like every other (the list used
                  // to skip its number). What it measures is set in "Design checks" below.
                  if (a.action_type === 'visual-check' || a.action_type === 'spacing-check') {
                    const did = lastOutcome?.byAction.get(a.id);
                    const failed = did?.status === 'failed';
                    return (
                      <li key={a.id} id={`step-${a.id}`} data-testid="design-step"
                        className={`relative pl-12 scroll-mt-24 ${reorderMode ? 'cursor-grab active:cursor-grabbing' : ''} ${reorderMode && reorderDragIndex === idx ? 'opacity-40' : ''}`}
                        draggable={reorderMode}
                        onDragStart={() => setReorderDragIndex(idx)}
                        onDragOver={reorderMode ? e => e.preventDefault() : undefined}
                        onDrop={reorderMode ? () => handleReorderDrop(idx) : undefined}
                        onDragEnd={() => setReorderDragIndex(null)}
                      >
                        {!isLast && <span className="absolute left-[15px] top-8 -bottom-0 w-px bg-line" aria-hidden />}
                        <span className={`absolute left-0 top-3 grid place-items-center w-8 h-8 rounded-full border text-xs font-semibold tabular-nums ${failed ? TONE.danger : TONE[tone]}`} aria-label={`Step ${a.sequence}`}>{a.sequence}</span>
                        <div className={`rounded-lg border bg-card shadow-sm ${failed ? 'border-danger-border' : 'border-line hover:border-line-strong'}`}>
                          <div className="flex items-start gap-2.5 pl-4 pr-1.5 py-3">
                            {reorderMode && <GripVertical className="w-4 h-4 mt-0.5 text-subtle shrink-0" aria-hidden />}
                            {a.action_type === 'spacing-check' ? <Ruler className="w-4 h-4 mt-0.5 text-muted shrink-0" aria-hidden /> : <Eye className="w-4 h-4 mt-0.5 text-muted shrink-0" aria-hidden />}
                            <span className="min-w-0 flex-1">
                              <span className="block text-sm text-ink break-words" data-testid="step-sentence">{plainStep(a)}</span>
                              <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                                <Badge tone="neutral" pill>Design check</Badge>
                                {a.turned_off && <span data-testid="turned-off"><Badge tone="neutral" pill title="This step is turned off: a run leaves it out and says so. Turn it on again in the step's menu.">Turned off</Badge></span>}
                                {!reorderMode && <a href="#design-checks-title" className="text-xs text-brand-600 hover:underline" onClick={e => { e.preventDefault(); document.getElementById(`design-check-${a.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }}>{a.action_type === 'spacing-check' ? 'Its measurements: “Design checks” ↓' : 'What it compares, and with which parts: “Design checks” ↓'}</a>}
                              </span>
                            </span>
                            {did && !a.turned_off && did.status !== 'skipped' && (
                              <span className={`shrink-0 inline-flex items-center gap-1 mt-0.5 text-xs ${failed ? 'text-danger-fg' : did.status === 'warned' ? 'text-warning-fg' : 'text-success-fg'}`} title="How this step did in the latest run">
                                {failed ? <CircleX className="w-3.5 h-3.5" aria-hidden /> : <CircleCheck className="w-3.5 h-3.5" aria-hidden />}<span className="hidden sm:inline">{failed ? 'Failed' : did.status === 'warned' ? (a.action_type === 'visual-check' && designStepLabel(lastAnswerOf(a.id))) || 'Warned' : 'Passed'}</span>
                              </span>
                            )}
                            {reorderMode ? (
                              <div className="flex items-center gap-0.5 shrink-0">
                                <IconButton size="sm" label={`Move step ${a.sequence} up`} disabled={idx === 0} onClick={() => moveStep(idx, idx - 1)}><ArrowUp /></IconButton>
                                <IconButton size="sm" label={`Move step ${a.sequence} down`} disabled={isLast} onClick={() => moveStep(idx, idx + 1)}><ArrowDown /></IconButton>
                              </div>
                            ) : editable && (
                              // The same menu as every other step, with the entries that apply to a design or spacing check
                              // (review 2026-12-07, N16: it had a trash icon only, so it could not be turned off or duplicated).
                              <Menu label={`Actions for step ${a.sequence}`} width="w-80" className="shrink-0"
                                buttonClassName="inline-grid place-items-center w-8 h-8 -mt-1.5 rounded-md text-muted hover:text-ink hover:bg-raised focus-visible:ring-2 focus-visible:ring-brand-300"
                                trigger={<MoreHorizontal className="w-4 h-4" aria-hidden />}>
                                {close => <>
                                  {keepsAllOfIt(a) && <MenuItem icon={<CopyPlus />} onClick={() => { close(); handleDuplicate(a); }}>Duplicate step</MenuItem>}
                                  <MenuCheck checked={!!a.turned_off} onChange={() => handleToggleTurnedOff(a.id, !!a.turned_off)}>Turn this step off (a run leaves it out)</MenuCheck>
                                  <MenuDivider />
                                  <MenuItem icon={<Trash2 />} danger onClick={() => { close(); handleDeleteAction(a.id); }}>Delete step</MenuItem>
                                </>}
                              </Menu>
                            )}
                          </div>
                        </div>
                      </li>
                    );
                  }
                  const isNetwork = NETWORK_ASSERTION_TYPES.has(a.action_type);
                  const isElementHas = a.action_type === 'assert-element-has';
                  const isAccessible = a.action_type === 'assert-accessible';
                  const isPageCheck = a.action_type === 'assert-page';
                  const isRemember = a.action_type === 'remember';
                  const isList = a.action_type === 'assert-list';
                  const isPageHealth = a.action_type === 'assert-page-health';
                  const isLooksSame = a.action_type === 'assert-looks-same';
                  const isCompare = a.action_type === 'assert-compare';
                  const isDownload = a.action_type === 'download';
                  const isApiCall = a.action_type === 'api-call';
                  const isRunTest = a.action_type === 'run-test';
                  const isForced = a.action_type === 'force-response';
                  const isDbQuery = a.action_type === 'db-query';
                  const isEmail = a.action_type === 'email';
                  const isBlock = a.action_type === 'block-start' || a.action_type === 'block-end';
                  // What this step may name as {{NAME}}: what the steps before it remember.
                  const rememberedHere = rememberedBefore(functionalActions, a.sequence);
                  const showUrl = !!a.url || a.action_type === 'navigate';
                  const showTarget = a.action_type !== 'navigate' && a.action_type !== 'wait' && a.action_type !== 'history' && a.action_type !== 'wait-for-url' && !isNetwork && a.action_type !== 'assert-url-contains' && !isPageCheck && !isPageHealth && !isDownload && !isApiCall && !isRunTest && !isForced && !isDbQuery && !isEmail && !isBlock && a.action_type !== 'browser' && a.action_type !== 'assert-browser' && a.action_type !== 'assert-any' && !(isAccessible && !a.locator_value_1);
                  const headerCount = a.extra_headers ? Object.keys(a.extra_headers).length : 0;
                  const typedFill = a.action_type === 'fill' && !!a.typed;
                  // An upload says its files (and whether they were dropped onto the page); a scroll made
                  // on the test page its direction and how far. The raw value is under "Technical details".
                  const upload = a.action_type === 'upload' ? uploadFiles(a.value) : null;
                  const madeScroll = a.action_type === 'scroll' ? scrollMade(a.value) : null;
                  const outcome = lastOutcome?.byAction.get(a.id);
                  const failedLast = outcome?.status === 'failed';
                  const fault = faultOf(a);
                  const notShown = outcome?.status === 'skipped' && /^Not shown/i.test(outcome.error || '');
                  // Details: asked for on this step, on every step ("Technical details"), or its headers were opened.
                  const open = showTechnical || openSteps.has(a.id) || expandedHeaders.has(a.id);
                  return (
                    <li key={a.id} id={`step-${a.id}`}
                      className={`relative pl-12 scroll-mt-24 ${reorderMode ? 'cursor-grab active:cursor-grabbing' : ''} ${reorderMode && reorderDragIndex === idx ? 'opacity-40' : ''}`}
                      draggable={reorderMode}
                      onDragStart={() => setReorderDragIndex(idx)}
                      onDragOver={reorderMode ? e => e.preventDefault() : undefined}
                      onDrop={reorderMode ? () => handleReorderDrop(idx) : undefined}
                      onDragEnd={() => setReorderDragIndex(null)}
                    >
                      {/* The rail and the step's node. */}
                      {!isLast && <span className="absolute left-[15px] top-8 -bottom-0 w-px bg-line" aria-hidden />}
                      <span className={`absolute left-0 top-3 grid place-items-center w-8 h-8 rounded-full border text-xs font-semibold tabular-nums ${failedLast ? (fault ? TONE.warning : TONE.danger) : TONE[tone]}`} aria-label={`Step ${a.sequence}`}>
                        {a.sequence}
                      </span>

                      <div style={blockDepth.get(a.id) ? { marginLeft: (blockDepth.get(a.id) || 0) * 20 } : undefined} className={`rounded-lg border bg-card shadow-sm transition-colors ${highlight.has(a.id) ? 'border-brand-300 ring-2 ring-brand-200' : failedLast && !fault ? 'border-danger-border' : a.warn_only || fault ? 'border-warning-border' : 'border-line hover:border-line-strong'}`}>
                        <div className="flex items-start gap-1 pl-3 pr-1.5 py-1.5">
                          {reorderMode && <GripVertical className="w-4 h-4 mt-2 text-subtle shrink-0" aria-hidden />}
                          {/* The step in plain words. Pressing it shows how the step is carried out
                              (the element's selector, the raw value, a request's rules), to read or change. */}
                          <button type="button" onClick={() => toggleStep(a.id)} disabled={reorderMode} aria-expanded={open} aria-controls={`step-details-${a.id}`}
                            title={reorderMode ? undefined : open ? 'Hide the details of this step' : 'Show the details of this step'}
                            className="min-w-0 flex-1 flex items-start gap-2.5 rounded-md px-1 py-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-brand-300 disabled:cursor-grab">
                            <StepIcon type={a.action_type} className="w-4 h-4 mt-0.5 text-muted shrink-0" />
                            <span className="min-w-0 flex-1">
                              <span className="block text-sm text-ink break-words" data-testid="step-sentence" title={stepLabel(a.action_type)}>{plainStep(a, { timeZone: sessionVariables.timeZone })}</span>
                              {(a.turned_off || a.warn_only || fault || a.only_if_shown || a.first_selector_only || kindOf(a)?.only || typedFill || highlight.has(a.id) || headerCount > 0 || notShown || hasUnsaved(a.id)) && (
                                <span className="mt-1 flex flex-wrap items-center gap-1.5">
                                  {hasUnsaved(a.id) && <span data-testid="unsaved-change"><Badge tone="warning" pill title="A change to this step is not saved yet. Press Save in its details to keep it.">{UNSAVED_LABEL}</Badge></span>}
                                  {a.turned_off && <span data-testid="turned-off"><Badge tone="neutral" pill title="This step is turned off: a run leaves it out and says so. Turn it on again in the step's menu.">Turned off</Badge></span>}
                                  {fault && <Badge tone="warning" pill title={detailsLine(fault)}>{KNOWN_FAULT_TAG}</Badge>}
                                  {a.warn_only && <Badge tone="warning" pill title="If this step fails, the run carries on and still passes, with a warning">Run passes if this fails</Badge>}
                                  {a.only_if_shown && <Badge tone="info" pill title={ONLY_IF_SHOWN_HINT}>Only if shown</Badge>}
                                  {a.first_selector_only && <Badge tone="info" pill title="A run finds this step's element with its first selector, or the step fails. Change it under the step's selectors (Technical details).">Selector 1 only</Badge>}
                                  {kindOf(a)?.only && !a.first_selector_only && <Badge tone="info" pill title="A run looks for the recorded item and fails if it is not there. Change it in the step's menu.">{ONLY_THIS_TAG}</Badge>}
                                  {typedFill && showTechnical && <Badge tone="neutral" pill title={TYPED_HINT}>Key by key</Badge>}
                                  {highlight.has(a.id) && stepParam !== a.id && <Badge tone="brand" pill>New</Badge>}
                                  {headerCount > 0 && <Badge tone="brand" title="Extra request headers are sent with this navigation">{headerCount} {headerCount === 1 ? 'header' : 'headers'}</Badge>}
                                  {notShown && (
                                    <span className="inline-flex items-center gap-1 text-xs text-subtle" title="It did not appear in the latest run, so it was skipped without failing">
                                      <CircleDashed className="w-3.5 h-3.5" aria-hidden />Not shown, left out
                                    </span>
                                  )}
                                </span>
                              )}
                            </span>
                            {outcome && !a.turned_off && !failedLast && outcome.status !== 'skipped' && (
                              <span className={`shrink-0 inline-flex items-center gap-1 mt-0.5 text-xs ${outcome.status === 'warned' ? 'text-warning-fg' : 'text-success-fg'}`} title="How this step did in the latest run">
                                <CircleCheck className="w-3.5 h-3.5" aria-hidden /><span className="hidden sm:inline">{outcome.status === 'warned' ? (a.action_type === 'visual-check' && designStepLabel(lastAnswerOf(a.id))) || 'Warned' : 'Passed'}</span>
                              </span>
                            )}
                            {!reorderMode && (open ? <ChevronDown className="w-4 h-4 mt-0.5 text-subtle shrink-0" aria-hidden /> : <ChevronRight className="w-4 h-4 mt-0.5 text-subtle shrink-0" aria-hidden />)}
                          </button>
                          {/* One menu for everything that can be done to a step. */}
                          {reorderMode ? (
                            <div className="flex items-center gap-0.5 shrink-0 mt-0.5">
                              <IconButton size="sm" label={`Move step ${a.sequence} up`} disabled={idx === 0} onClick={() => moveStep(idx, idx - 1)}><ArrowUp /></IconButton>
                              <IconButton size="sm" label={`Move step ${a.sequence} down`} disabled={isLast} onClick={() => moveStep(idx, idx + 1)}><ArrowDown /></IconButton>
                            </div>
                          ) : editable && (
                            <Menu label={`Actions for step ${a.sequence}`} width="w-96" className="shrink-0"
                              buttonClassName="inline-grid place-items-center w-8 h-8 mt-px rounded-md text-muted hover:text-ink hover:bg-raised focus-visible:ring-2 focus-visible:ring-brand-300"
                              trigger={<MoreHorizontal className="w-4 h-4" aria-hidden />}>
                              {close => <>
                                {/* What this step's own element, or its value, can be used for: first, where it is seen (2026-12-26). */}
                                {!isBlock && elementOfStep(a) && (
                                  <>
                                    <MenuItem icon={<ListChecks />} onClick={() => { close(); openAddStep(a.sequence, { check: a.id }); }}>Add a check of this element</MenuItem>
                                    <MenuItem icon={<Bookmark />} onClick={() => { close(); openAddStep(a.sequence, { keep: a.id }); }}>Remember a value from this element</MenuItem>
                                  </>
                                )}
                                {comparableNamesOf(a).length > 0 && (
                                  <MenuItem icon={<Equal />} onClick={() => { close(); openCompare(a.sequence, comparableNamesOf(a)); }}>Compare it with another value</MenuItem>
                                )}
                                {((!isBlock && elementOfStep(a)) || comparableNamesOf(a).length > 0) && <MenuDivider />}
                                <MenuItem icon={<Plus />} onClick={() => { close(); openAddStep(a.sequence); }}>Add a step after this</MenuItem>
                                <MenuItem icon={<ClipboardPaste />} onClick={() => { close(); setPasteAt({ after: a.sequence, text: null }); }}>Paste a copied step after this</MenuItem>
                                <MenuItem icon={<History />} onClick={() => { close(); setFromRecordingAt(a.sequence); }}>Paste from a recording</MenuItem>
                                <MenuItem icon={<CircleDot />} onClick={() => { close(); setRecordAt(a.sequence); }}>Record steps after this</MenuItem>
                                <MenuDivider />
                                {rowToInsertAction(a as any) && !isBlock && <MenuItem icon={<CopyPlus />} onClick={() => { close(); handleDuplicate(a); }}>Duplicate step</MenuItem>}
                                <MenuDivider />
                                {!isBlock && <MenuCheck checked={!!a.turned_off} onChange={() => handleToggleTurnedOff(a.id, !!a.turned_off)}>Turn this step off (a run leaves it out)</MenuCheck>}
                                {warnOnlyLabel(a) && <MenuCheck checked={!!a.warn_only} onChange={() => handleToggleWarnOnly(a.id, a.warn_only)}>{warnOnlyLabel(a)}</MenuCheck>}
                                {/* Always there, not only after the step has failed once (review 2026-12-07, N11). */}
                                {!fault && !isBlock && <MenuItem icon={<Bug />} onClick={() => { close(); setFaultFor(a.id); }}>{MARK_MENU_LABEL}</MenuItem>}
                                {fault && (() => { const r = removeLabel(actions, fault); return <MenuItem icon={<Check />} onClick={() => { close(); handleRemoveKnownFault(a.id, r.all); }}>{r.label}</MenuItem>; })()}
                                {canBeOnlyIfShownRow(a) && (
                                  <MenuCheck checked={!!a.only_if_shown} onChange={() => handleToggleOnlyIfShown(a.id, !!a.only_if_shown)}>{ONLY_IF_SHOWN_LABEL}</MenuCheck>
                                )}
                                {kindOf(a) && !a.only_if_shown && !a.first_selector_only && (
                                  <MenuCheck checked={!!kindOf(a)!.only} onChange={() => handleToggleOnlyThisOne(a.id, !!kindOf(a)!.only)} hint={ONLY_THIS_HINT}>{onlyThisLabel(kindOf(a)!)}</MenuCheck>
                                )}
                                {a.action_type === 'fill' && (
                                  <MenuCheck checked={!!a.typed} onChange={() => handleToggleTyped(a.id, !!a.typed)} hint="Off: the text is put in all at once">Type it key by key</MenuCheck>
                                )}
                                {offersMayBeErrorPage(a, session.fail_when) && (
                                  <MenuItem icon={<AlertTriangle />} onClick={() => { close(); handleToggleMayBeErrorPage(a.id, mayBeErrorPage(a)); }}>{mayBeErrorPageLabel(mayBeErrorPage(a))}</MenuItem>
                                )}
                                {typedFill && (
                                  <MenuCheck checked={typesOver(a)} onChange={() => handleToggleTypedOver(a.id, typesOver(a))}>{TYPE_OVER_LABEL}</MenuCheck>
                                )}
                                {EITHER_OR.has(a.action_type) && EITHER_OR.has(functionalActions[functionalActions.findIndex(x => x.id === a.id) - 1]?.action_type || '') && (
                                  <MenuItem icon={<Scale />} onClick={() => { close(); handleEitherOr(a.id); }}>{EITHER_MENU_LABEL}</MenuItem>
                                )}
                                {a.action_type === 'navigate' && idx > 0 && (
                                  <MenuItem icon={<RefreshCw />} onClick={() => { close(); handleToggleLoadAgain(a.id, LOADS_AGAIN.has(a.value || '')); }}>{LOADS_AGAIN.has(a.value || '') ? 'Skip it when the page is open' : 'Load the page even if it is open'}</MenuItem>
                                )}
                                {a.action_type === 'navigate' && (
                                  <MenuItem icon={<Braces />} hint={headerCount > 0 ? String(headerCount) : undefined}
                                    onClick={() => { close(); setExpandedHeaders(prev => { const next = new Set(prev); next.has(a.id) ? next.delete(a.id) : next.add(a.id); return next; }); }}>
                                    {expandedHeaders.has(a.id) ? 'Hide request headers' : 'Request headers'}
                                  </MenuItem>
                                )}
                                <MenuDivider />
                                <MenuItem icon={<Trash2 />} danger onClick={() => { close(); handleDeleteAction(a.id); }}>Delete step</MenuItem>
                              </>}
                            </Menu>
                          )}
                        </div>
                        {failedLast && lastOutcome && (
                          <div className={cx('mx-3 mb-2.5 rounded-md border px-3 py-2 text-xs', fault ? 'border-warning-border bg-warning-bg text-warning-fg' : 'border-danger-border bg-danger-bg text-danger-fg')}>
                            <Link to={`/runs/${lastOutcome.runId}/results`} className="flex items-start gap-2 hover:underline">
                              <CircleX className="w-3.5 h-3.5 mt-px shrink-0" aria-hidden />
                              <span className="min-w-0 break-words"><span className="font-medium">{fault ? 'Failed in the latest run, as expected: a known issue.' : 'Failed in the latest run.'}</span> {(showTechnical ? outcome?.error : humanizeStepError(outcome?.error, a as any)?.summary) || 'Open the run to see why.'}</span>
                            </Link>
                            {/* The test's own "Fail a step when the page…" made it fail: said, with where it is set. */}
                            {(() => { const key = pageWentWrongOf(outcome?.error); return key && <p className="mt-1 ml-[22px] text-ink" data-testid="own-setting">{ownSettingLine(key)} <Link to={failWhenSettingHref(session.id)} className="text-brand-600 hover:underline">{OPEN_THAT_SETTING}</Link></p>; })()}
                            {editable && !fault && faultFor !== a.id && (
                              <Button size="sm" variant="secondary" className="mt-2 ml-[22px]" onClick={() => setFaultFor(a.id)}><Bug className="w-3.5 h-3.5" aria-hidden />{MARK_LABEL}</Button>
                            )}
                          </div>
                        )}
                        {(() => { const wrong = wrongInStep(a); return wrong && (
                          <p className="border-t border-line px-4 py-2 text-[13px] text-warning-fg" data-testid="variable-written-wrong">
                            This variable is not written right: <span className="font-mono text-xs">{wrong.text}</span>. Write it as <span className="font-mono text-xs">{`{{${wrong.name}}}`}</span>, or the run cannot put its value in.
                          </p>
                        ); })()}
                        {editable && faultFor === a.id && <KnownFaultField passedLast={!failedLast} onSave={why => handleSetKnownFault(a.id, why)} onCancel={() => setFaultFor(null)} />}
                        {/* Closed with a change in it that is not saved: kept, out of sight, and still said (its Save waits at the foot of the window). */}
                        {(open || hasUnsaved(a.id)) && !reorderMode && (
                          <UnsavedContext.Provider value={reporterFor(a.id)}><StepNameContext.Provider value={`step ${a.sequence}`}>
                          <fieldset id={`step-details-${a.id}`} hidden={!open} disabled={viewOnly} className={`min-w-0 border-t border-line pt-2 ${viewOnly ? '[&_button]:hidden' : ''}`} data-testid="step-details">
                            {outcome && outcome.status !== 'skipped' && outcome.ms != null && (
                              <p className="px-4 pb-1 text-xs text-subtle">In the latest run this step took {(outcome.ms / 1000).toFixed(1)} s.</p>
                            )}
                            {fault && <p className="px-4 pb-1 text-xs text-warning-fg">{detailsLine(fault)}</p>}
                            <dl className="px-4 pb-2.5 pt-1.5 grid grid-cols-[56px_minmax(0,1fr)] gap-x-3 gap-y-1 text-[13px]">
                              {showUrl && (
                                <>
                                  <dt className="text-xs text-subtle pt-0.5">Page</dt>
                                  <dd className="min-w-0 text-muted break-all"><EditableCell label="Edit page address" value={a.url || ''} onSave={v => handleUpdateAction(a.id, 'url', v)} /></dd>
                                </>
                              )}
                              {/* A step of the whole page (scroll the page, set its clock…) has no element to speak of. */}
                              {showTarget && !showTechnical && hasElement(a) && (
                                <>
                                  <dt className="text-xs text-subtle pt-0.5">Acts on</dt>
                                  <dd className="min-w-0 text-muted text-xs pt-0.5">{elements[a.id] ? <StepElement element={elements[a.id]} editable={editable} onChange={paste => setChangingElement({ element: elements[a.id], actionId: a.id, paste })} onReload={reloadSteps} /> : a.code?.locator && !a.code.always && !a.code.learned ? 'The next run finds it the way your code does, and remembers how for the runs after it.' : 'The test finds it on the page by itself. How it does that is under “Technical details”.'}</dd>
                                </>
                              )}
                              {showTarget && showTechnical && (
                                <>
                                  <dt className="text-xs text-subtle pt-0.5" title="How the test finds what this step acts on (also called locators)">Selectors</dt>
                                  <dd className="min-w-0 text-ink">
                                    {elements[a.id] && <div className="mb-1.5"><StepElement element={elements[a.id]} editable={editable} onChange={paste => setChangingElement({ element: elements[a.id], actionId: a.id, paste })} onReload={reloadSteps} /></div>}
                                    <StepLocators step={a} editable={editable} canStick={!!kindOf(a)} onStick={a.code?.locator ? undefined : on => handleFirstSelectorOnly(a.id, on)} edit={(field, value, label, startOpen) => <EditableCell label={label} value={value} onSave={v => handleSelector(a, field, v)} mono wrap startOpen={startOpen} />} />
                                    {a.frame_chain && a.frame_chain.length > 0 && <div className="mt-0.5 text-xs text-subtle break-all" title={a.frame_chain.map(h => h.url || h.selectors[0] || 'frame').join(' → ')}>Inside a frame: {a.frame_chain.map(h => h.name || h.selectors[0] || h.url || 'frame').join(' → ')}</div>}
                                  </dd>
                                </>
                              )}
                              {!!a.code?.locator && !a.code.each && a.code.learned?.[0] !== 'edited' && (
                                <>
                                  <dt className="text-xs text-subtle pt-0.5">Which one</dt>
                                  <dd className="min-w-0"><WhichOne value={typeof a.code.locator.nth === 'number' ? a.code.locator.nth : null} disabled={!editable} onSave={n => handleUpdateAction(a.id, 'which', n)} /></dd>
                                </>
                              )}
                              {showTechnical && !!a.code?.locator && (
                                <>
                                  <dt className="text-xs text-subtle pt-0.5">In your code</dt>
                                  <dd className="min-w-0 text-muted"><span className="font-mono text-xs break-all">{a.code.shown}</span><span className="block text-xs text-subtle">{a.code.always ? 'Looked for this way in every run.' : a.code.learned ? 'The target above was read from the page when the test first ran.' : 'The next run reads the target from the page with this.'}</span></dd>
                                </>
                              )}
                              {a.code && ((a.code.src?.length ?? 0) > 0 && showTechnical || a.code.note) && (
                                <>
                                  <dt className="text-xs text-subtle pt-0.5">From code</dt>
                                  <dd className="min-w-0 text-muted text-xs pt-0.5">{a.code.note && <span className="block break-words">{a.code.note}</span>}{showTechnical && a.code.src && <span className="block font-mono break-all">{a.code.src.join(', ')}</span>}</dd>
                                </>
                              )}
                              {isNetwork && (() => { let spec: any = {}; try { spec = JSON.parse(a.value || '{}') || {}; } catch { /* shown as stored below */ } const rules = networkRuleWords(spec); return rules.length > 0 && a.action_type !== 'assert-network-not-called' ? (
                                <>
                                  <dt className="text-xs text-subtle pt-0.5">Checked</dt>
                                  <dd className="min-w-0 text-ink"><ul className="space-y-0.5" data-testid="network-rules">{rules.map((w, k) => <li key={k}>{w.charAt(0).toUpperCase() + w.slice(1)}</li>)}</ul></dd>
                                </>
                              ) : null; })()}
                              {mayBeErrorPage(a) && (
                                <>
                                  <dt className="text-xs text-subtle pt-0.5">Error page</dt>
                                  <dd className="min-w-0 text-muted text-xs pt-0.5" data-testid="error-page-line">{MAY_BE_ERROR_PAGE_LINE}</dd>
                                </>
                              )}
                              {typedFill && (
                                <>
                                  <dt className="text-xs text-subtle pt-0.5">Typing</dt>
                                  <dd className="min-w-0 text-muted text-xs pt-0.5" data-testid="typing-line">{typingLine(a)}</dd>
                                </>
                              )}
                              {upload && (
                                <>
                                  <dt className="text-xs text-subtle pt-0.5">{upload.names.length === 1 ? 'File' : 'Files'}</dt>
                                  <dd className="min-w-0 text-ink break-words" data-testid="upload-files">
                                    {upload.names.length > 0 ? upload.names.join(', ') : 'A file'}
                                    {upload.dropped && <span className="block text-xs text-muted">Dropped onto the page</span>}
                                  </dd>
                                </>
                              )}
                              {(isNetwork ? showTechnical : (!!a.value || VALUE_TYPES.has(a.action_type))) && !((upload || madeScroll) && !showTechnical) && !(a.action_type === 'navigate' && LOADS_AGAIN.has(a.value || '')) && a.action_type !== 'history' && (showTechnical || !['browser', 'element', 'assert-browser', 'assert-any'].includes(a.action_type)) && !isElementHas && !isAccessible && !isPageCheck && !isRemember && !isList && !isPageHealth && !isLooksSame && !isCompare && !isDownload && !isApiCall && !isRunTest && !isForced && !isDbQuery && !isEmail && !isBlock && (
                                <>
                                  <dt className="text-xs text-subtle pt-0.5">{isNetwork ? 'As stored' : a.action_type === 'wait' ? 'How long' : 'Value'}</dt>
                                  <dd className={`min-w-0 text-ink break-all ${isNetwork ? 'font-mono text-xs' : ''}`}>
                                    {a.action_type === 'wait' ? <WaitCell value={a.value || ''} onSave={v => handleUpdateAction(a.id, 'value', v)} /> : <StepValueCell value={a.value || ''} onSave={v => handleUpdateAction(a.id, 'value', v)} vars={sessionVariables} secretHint={a.input_type === 'password'} remembered={rememberedHere} fieldKind={a.action_type === 'fill' ? a.input_type : null} />}
                                  </dd>
                                </>
                              )}
                              {a.action_type === 'assert-element-visible' && (
                                <>
                                  <dt className="text-xs text-subtle pt-1.5">What is checked</dt>
                                  <dd>
                                    <Select
                                      value={a.input_type === 'validate' ? 'validate' : 'assert'}
                                      onChange={e => handleUpdateAction(a.id, 'input_type', e.target.value)}
                                      title={a.input_type === 'validate' ? 'It must be shown, and say the text above' : 'Only that it is shown: the text above is its name, and is not compared'} className="text-xs w-56 max-w-full">
                                      <option value="assert">That it is shown</option>
                                      <option value="validate">That it is shown and says this text</option>
                                    </Select>
                                  </dd>
                                </>
                              )}
                            </dl>
                            {isAccessible && (
                              <div className="px-4 pb-3 -mt-1">
                                <AccessibilityEditor key={a.value || ''} value={a.value} onSave={v => handleUpdateAction(a.id, 'value', v)} />
                              </div>
                            )}
                            {isElementHas && (
                              <div className="px-4 pb-3 -mt-1">
                                <ElementHasEditor others={othersOfTest(actions, a.id)} frame={a.frame_chain} remembered={sizesAmong(functionalActions, rememberedHere)} value={a.value} onSave={v => handleUpdateAction(a.id, 'value', v)} variables={[...rememberedHere, ...sessionVariables.environmentNames.filter(n => !rememberedHere.includes(n)), 'TODAY', 'TOMORROW', 'YESTERDAY']} />
                              </div>
                            )}
                            {a.action_type === 'block-start' && (
                              <div className="px-4 pb-3 -mt-1">
                                <BlockEditor key={`${a.value || ''}|${a.locator_value_1 || ''}`} value={a.value} selector={a.locator_value_1 ?? null} byCode={a.code?.locator ? a.code.shown ?? null : null} elements={knownElementsOf(functionalActions.filter(o => o.id !== a.id), plainTarget)} names={conditionNames(comparableInTest(functionalActions).filter(r => r.sequence < a.sequence).map(r => r.name), sessionVariables.plainEnvironmentNames)} onSave={async fields => {
                                  try { const { action: updated } = await updateAction(a.id, fields); setActions(prev => prev.map(x => (x.id === a.id ? { ...x, ...updated } : x))); toast.success(SAVED_TOAST); }
                                  catch (err: any) { toast.error(err.message || 'Could not save the block'); }
                                }} />
                              </div>
                            )}
                            {a.action_type === 'block-end' && (
                              <p className="px-4 pb-3 -mt-1 text-xs text-muted">The steps above, back to the start of this block, are the ones it holds. Remove this step together with the block's start.</p>
                            )}
                            {isEmail && (
                              <div className="px-4 pb-3 -mt-1">
                                <EmailEditor key={a.value || ''} value={a.value} onSave={v => handleUpdateAction(a.id, 'value', v)} variables={rememberedHere} />
                              </div>
                            )}
                            {isDbQuery && (
                              <div className="px-4 pb-3 -mt-1">
                                <DbQueryEditor key={a.value || ''} value={a.value} lastAnswer={lastAnswerOf(a.id)} onSave={v => handleUpdateAction(a.id, 'value', v)} variables={rememberedHere} />
                              </div>
                            )}
                            {(a.action_type === 'browser' || a.action_type === 'element' || a.action_type === 'assert-browser') && (
                              <div className="px-4 pb-3 -mt-1">
                                <BrowserStepEditor key={a.value || ''} kind={a.action_type} value={a.value} onSave={v => handleUpdateAction(a.id, 'value', v)} firstPage={beforeFirstPage(functionalActions, a.sequence)} timeZone={sessionVariables.timeZone} />
                              </div>
                            )}
                            {isForced && (
                              <div className="px-4 pb-3 -mt-1">
                                <ForceResponseEditor key={a.value || ''} value={a.value} lastRunId={latestRun?.id ?? null} onSave={v => handleUpdateAction(a.id, 'value', v)} />
                              </div>
                            )}
                            {madeScroll && (
                              <div className="px-4 pb-3 -mt-1">
                                <ScrollEditor key={a.value || ''} value={a.value} onSave={v => handleUpdateAction(a.id, 'value', v)} />
                              </div>
                            )}
                            {isRunTest && (
                              <div className="px-4 pb-3 -mt-1">
                                <RunTestEditor key={a.value || ''} value={a.value} projectId={session?.project_id} ownId={sessionId} onSave={v => handleUpdateAction(a.id, 'value', v)} />
                              </div>
                            )}
                            {isApiCall && (
                              <div className="px-4 pb-3 -mt-1">
                                <ApiCallEditor key={a.value || ''} value={a.value} lastAnswer={lastAnswerOf(a.id)} onSave={v => handleUpdateAction(a.id, 'value', v)} variables={rememberedHere} onCompare={editable ? names => openCompare(a.sequence, names) : undefined} />
                              </div>
                            )}
                            {isDownload && (
                              <div className="px-4 pb-3 -mt-1">
                                <DownloadEditor key={a.value || ''} value={a.value} onSave={v => handleUpdateAction(a.id, 'value', v)} variables={rememberedHere} />
                              </div>
                            )}
                            {isCompare && (
                              <div className="px-4 pb-3 -mt-1">
                                <CompareEditor key={a.value || ''} remembered={rememberedHere} value={a.value} onSave={v => handleUpdateAction(a.id, 'value', v)} />
                              </div>
                            )}
                            {isLooksSame && (
                              <div className="px-4 pb-3 -mt-1">
                                <LooksSameEditor key={a.value || ''} value={a.value} wholePage={!a.locator_value_1 && !a.code?.locator} onSave={v => handleUpdateAction(a.id, 'value', v)} />
                              </div>
                            )}
                            {isPageHealth && (
                              <div className="px-4 pb-3 -mt-1">
                                <PageHealthEditor key={a.value || ''} value={a.value} onSave={v => handleUpdateAction(a.id, 'value', v)} />
                              </div>
                            )}
                            {isList && (
                              <div className="px-4 pb-3 -mt-1">
                                <ListCheckEditor key={a.value || ''} value={a.value} byCode={!!a.code} onSave={v => handleUpdateAction(a.id, 'value', v)} variables={[...rememberedHere, ...sessionVariables.environmentNames.filter(n => !rememberedHere.includes(n)), 'TODAY']} />
                              </div>
                            )}
                            {isPageCheck && (
                              <div className="px-4 pb-3 -mt-1">
                                <PageCheckEditor key={a.value || ''} value={a.value} onSave={v => handleUpdateAction(a.id, 'value', v)} variables={[...rememberedHere, ...sessionVariables.environmentNames.filter(n => !rememberedHere.includes(n))]} />
                              </div>
                            )}
                            {isRemember && (() => {
                              const own = rememberedByStep(a)[0];
                              const usedBy = own ? functionalActions.filter(o => o.sequence > a.sequence && new RegExp(`\\{\\{\\s*${own}\\s*\\}\\}`).test(`${o.value || ''} ${o.url || ''} ${JSON.stringify(o.extra_headers || '')}`)).map(o => o.sequence) : [];
                              const taken = rememberedInTest(functionalActions).filter(r => r.sequence !== a.sequence).map(r => r.name);
                              return (
                                <div className="px-4 pb-3 -mt-1">
                                  <RememberEditor key={a.value || ''} value={a.value} onSave={v => handleSaveRemembered(a.id, v)} usedBy={usedBy} taken={taken} others={othersOfTest(actions, a.id)} frame={a.frame_chain}
                                    alsoGiven={n => nameAlsoGiven(n, [...sessionVariables.environmentNames, ...sessionVariables.recordedNames], functionalActions, a.sequence, !!(a.only_if_shown || a.warn_only))} />
                                </div>
                              );
                            })()}
                            {isNetwork && (
                              <div className="px-4 pb-3 -mt-1">
                                <NetworkSpecEditor action={a} functionalActions={functionalActions} onSave={v => handleUpdateAction(a.id, 'value', v)} timeZone={sessionVariables.timeZone} />
                              </div>
                            )}
                            {a.action_type === 'navigate' && expandedHeaders.has(a.id) && (
                              <div className="mx-4 mb-3 rounded-md border border-brand-200 bg-brand-50 p-3">
                                <div className="text-xs font-semibold text-brand-700 mb-2">Request headers for this navigation</div>
                                <HeaderEditor headers={a.extra_headers ? { ...a.extra_headers } : {}} onSave={h => handleSaveExtraHeaders(a.id, h)} />
                              </div>
                            )}
                          </fieldset>
                          </StepNameContext.Provider></UnsavedContext.Provider>
                        )}
                      </div>

                      {/* Between two steps: the place a pasted step lands (Cmd/Ctrl+V while the pointer is here). */}
                      {!isLast && <div className="h-2.5" data-gap-after={a.sequence} />}
                    </li>
                  );
                })}
                {editable && !reorderMode && (
                  <li className="relative pl-12 pt-4">
                    <span className="absolute left-0 top-4 grid place-items-center w-8 h-8 rounded-full border border-dashed border-line-strong text-subtle" aria-hidden><Plus className="w-3.5 h-3.5" /></span>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1" data-gap-after={lastSequence}>
                      <button type="button" onClick={() => openAddStep(null)} className="h-8 px-1 text-sm text-muted hover:text-brand-700">Add a step at the end</button>
                      <Menu label="More ways to add steps at the end" width="w-60" align="left"
                        buttonClassName="inline-flex items-center gap-1 h-8 px-1 text-sm text-muted hover:text-brand-700 rounded focus-visible:ring-2 focus-visible:ring-brand-300"
                        trigger={<>More ways <ChevronDown className="w-3.5 h-3.5" aria-hidden /></>}>
                        {close => <>
                          <MenuItem icon={<ClipboardPaste />} onClick={() => { close(); setPasteAt({ after: lastSequence, text: null }); }}>Paste a copied step</MenuItem>
                          <MenuItem icon={<History />} onClick={() => { close(); setFromRecordingAt(lastSequence); }}>Paste from a recording</MenuItem>
                          <MenuItem icon={<CircleDot />} onClick={() => { close(); setRecordAt(lastSequence); }}>Record steps here</MenuItem>
                        </>}
                      </Menu>
                    </div>
                  </li>
                )}
              </ol>
            )}
          </section>

          {/* Design checks: what each Figma comparison and spacing step of the list above measures. */}
          <section aria-labelledby="design-checks-title" className="rounded-lg border border-line bg-card shadow-sm">
            <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-line">
              <div>
                <h2 id="design-checks-title" className="text-sm font-semibold text-ink">Design checks <span className="ml-1 text-subtle font-normal tabular-nums">{designCheckCount}</span></h2>
                <p className="text-xs text-muted mt-0.5">{designCheckCount > 0 ? 'Each one is a step of the test, at its number in the list above. What it compares or measures is set here.' : 'Compare a part of the page with its Figma frame, or measure the space between two parts.'}</p>
              </div>
              {editable && (
                <Menu label="Add a design check" width="w-56" buttonClassName="inline-flex items-center gap-1 h-7 px-2.5 rounded-md text-xs font-medium text-muted hover:text-ink hover:bg-raised focus-visible:ring-2 focus-visible:ring-brand-300"
                  trigger={<><Plus className="w-3.5 h-3.5" aria-hidden /> Add</>}>
                  {close => <>
                    <MenuItem icon={<Eye />} onClick={() => { close(); setShowAddVisualCheck(true); }}>Design check (Figma)</MenuItem>
                    <MenuItem icon={<Ruler />} onClick={() => { close(); setShowAddSpacingCheck(true); }}>Spacing check</MenuItem>
                  </>}
                </Menu>
              )}
            </div>

            {designCheckCount === 0 ? (
              <div className="px-4 py-8 text-center">
                <div className="mx-auto mb-2 flex justify-center gap-1.5 text-subtle"><Eye className="w-5 h-5" aria-hidden /><Ruler className="w-5 h-5" aria-hidden /></div>
                <p className="text-sm text-ink font-medium">No design checks yet</p>
                <p className="text-xs text-muted mt-1 max-w-sm mx-auto">Add them from the extension's Add check menu while recording, or here.</p>
                {editable && (
                  <div className="mt-3 flex justify-center gap-2">
                    <Button size="sm" variant="secondary" onClick={() => setShowAddVisualCheck(true)}><Eye className="w-3.5 h-3.5" aria-hidden /> Add design check (Figma)</Button>
                    <Button size="sm" variant="secondary" onClick={() => setShowAddSpacingCheck(true)}><Ruler className="w-3.5 h-3.5" aria-hidden /> Add spacing check</Button>
                  </div>
                )}
              </div>
            ) : (
              <ul className="divide-y divide-line">
                {visualChecks.length > 0 && (
                  <li className="px-4 py-4">
                    <DesignChecksPanel checks={visualChecks} testChoice={session.design_compare} readOnly={!editable} lastAnswerOf={lastAnswerOf} projectId={session.project_id} tokenMissing={figmaToken === false}
                      onSaveTest={handleSaveDesignCompare} onSaveCheck={handleSaveDesignCheck} onDelete={handleDeleteAction}
                      selectorEditor={(value, onSave) => <EditableCell value={value} onSave={onSave} mono />} />
                  </li>
                )}
                {spacingChecks.map(a => {
                  const scd = a.visual_check_data as any;
                  return (
                    <li key={a.id} id={`design-check-${a.id}`} className="flex items-start gap-3 px-4 py-3 hover:bg-raised/60 scroll-mt-24">
                      <span className="grid place-items-center w-7 h-7 rounded-md bg-brand-50 text-brand-700 ring-1 ring-brand-100 shrink-0 text-xs font-semibold tabular-nums" title={`Step ${a.sequence}`} aria-label={`Step ${a.sequence}`}>{a.sequence}</span>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap text-sm">
                          {/* The two elements by a name a person can match to the page; the selector is the tooltip
                              (and the text itself with "Technical details"). */}
                          <span className="text-ink">{isPaddingCheck(scd) ? 'Padding of' : 'Space between'}</span>
                          <span className={`text-xs px-1.5 py-0.5 rounded bg-raised border border-line text-ink truncate max-w-[200px] ${showTechnical ? 'font-mono' : ''}`} title={scd?.element1Selector}>{designElementName(scd?.element1Text, scd?.element1Selector, showTechnical)}</span>
                          <span className="text-ink">{isPaddingCheck(scd) ? 'inside' : 'and'}</span>
                          <span className={`text-xs px-1.5 py-0.5 rounded bg-raised border border-line text-ink truncate max-w-[200px] ${showTechnical ? 'font-mono' : ''}`} title={scd?.element2Selector}>{designElementName(scd?.element2Text, scd?.element2Selector, showTechnical)}</span>
                        </div>
                        {/* A padding check: the sides of the element measured against its container. */}
                        {isPaddingCheck(scd) && (
                          <div className="mt-1.5">
                            <PaddingSidesEditor expected={scd.expectedPadding} onChange={next => handleUpdateCheckData(a.id, { expectedPadding: next })} />
                          </div>
                        )}
                        <div className="flex gap-3 mt-1.5 text-xs text-muted flex-wrap">
                          {scd?.expectedH !== null && scd?.expectedH !== undefined && (
                            <span className="flex items-center gap-1">
                              <span className="text-subtle">Across</span>
                              <EditableCell value={String(scd.expectedH)} onSave={v => handleUpdateSpacingCheck(a.id, 'expectedH', Number(v))} mono />
                              <span>px</span>
                            </span>
                          )}
                          {scd?.expectedV !== null && scd?.expectedV !== undefined && (
                            <span className="flex items-center gap-1">
                              <span className="text-subtle">Down</span>
                              <EditableCell value={String(scd.expectedV)} onSave={v => handleUpdateSpacingCheck(a.id, 'expectedV', Number(v))} mono />
                              <span>px</span>
                            </span>
                          )}
                          <span className="flex items-center gap-1 text-subtle">
                            ± <EditableCell value={String(scd?.tolerance ?? 4)} onSave={v => handleUpdateSpacingCheck(a.id, 'tolerance', Number(v))} mono /> px
                          </span>
                        </div>
                      </div>
                      <IconButton size="sm" tone="danger" label={`Delete step ${a.sequence}`} onClick={() => handleDeleteAction(a.id)}><Trash2 /></IconButton>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>

        {/* Settings: tags, environment, secrets, AI, lineage. Under the steps on a phone. */}
        <aside className="space-y-4 lg:sticky lg:top-4" aria-label="Test settings">
          <SidePanel title="Tags and links" icon={<Tag className="w-3.5 h-3.5" aria-hidden />}>
            <SessionMeta
              sessionId={session.id}
              initialTags={session.tags ?? []}
              readOnly={!editable}
            />
            <TestLinksPanel key={session.id} sessionId={session.id} readOnly={!editable} />
          </SidePanel>

          {projectEnvironments.length > 0 && (
            <SidePanel title="When it runs" icon={<Settings2 className="w-3.5 h-3.5" aria-hidden />}>
              <div className="space-y-4">
              {projectEnvironments.length > 0 && (
                <div>
                  <label htmlFor="default-env" className="flex items-center gap-1.5 text-xs font-medium text-muted mb-1.5">
                    <Database className="w-3.5 h-3.5" aria-hidden /> Default environment
                    {envBindingSaving && <span className="text-subtle font-normal">saving…</span>}
                  </label>
                  <Select
                    id="default-env"
                    defaultValue={session.default_environment_id ?? ''}
                    disabled={!editable}
                    onChange={async e => {
                      const val = e.target.value || null;
                      setEnvBindingSaving(true);
                      try {
                        await patchSession(session.id, { default_environment_id: val });
                        setSession(prev => prev ? { ...prev, default_environment_id: val } : prev);
                      } catch (err) { console.error(err); }
                      finally { setEnvBindingSaving(false); }
                    }} className="w-full text-sm">
                    <option value="">No default environment</option>
                    {projectEnvironments.map(env => (
                      <option key={env.id} value={env.id}>{env.name}</option>
                    ))}
                  </Select>
                  <p className="mt-1 text-xs text-subtle">{session.default_environment_id ? 'Used when a run names no environment.' : 'A run uses the variables of the environment it names.'}</p>
                </div>
              )}
              </div>
            </SidePanel>
          )}

          <SidePanel title="Data" icon={<Database className="w-3.5 h-3.5" aria-hidden />}>
            <TestDataList sessionId={session.id} environments={projectEnvironments} readOnly={!editable} isHelper={!!session.is_helper} steps={actions.map(a => `${a.id}${a.value || ''}`).join()} />
          </SidePanel>

          {((session.secret_names?.length ?? 0) > 0 || ((session.meta as any)?.secretsToEnter?.length ?? 0) > 0) && (
            <SidePanel title="Recorded secrets" icon={<KeyRound className="w-3.5 h-3.5" aria-hidden />}>
              <RecordedSecrets sessionId={session.id} names={session.secret_names || []} toEnter={((session.meta as any)?.secretsToEnter || []).filter((n: string) => !(session.secret_names || []).includes(n))} readOnly={viewOnly} onChanged={(names) => setSession(prev => prev ? { ...prev, secret_names: names } : prev)} />
            </SidePanel>
          )}

          {/* Seldom needed: one press away, so the column stays about this test's labels and environment. */}
          <MorePanel title="More settings" summary={[session.is_helper ? 'A helper' : '', failWhenSummary(session.fail_when)].filter(Boolean).join(' · ')} startOpen={searchParams.get('settings') === 'fail-when'}>
            <div className="space-y-4">
              {/* Which runs of this test get an AI summary by themselves (backend lib/runAi.js `wanted`). */}
              <div>
                <label htmlFor="ai-summary" className="flex items-center gap-1.5 text-xs font-medium text-muted mb-1.5"><Sparkles className="w-3.5 h-3.5" aria-hidden /> AI summary of runs</label>
                <Select
                  id="ai-summary"
                  value={session.ai_analysis ?? ''}
                  aria-label="AI summary of this test's runs"
                  onChange={async e => {
                    const val = (e.target.value || null) as 'on' | 'off' | null;
                    const before = session.ai_analysis ?? null;
                    setSession(prev => prev ? { ...prev, ai_analysis: val } : prev);
                    try { await patchSession(session.id, { ai_analysis: val }); toast.success(val === 'on' ? 'Every run of this test gets an AI summary' : val === 'off' ? 'No AI summary for this test' : 'This test follows the workspace setting'); }
                    catch (err: any) { setSession(prev => prev ? { ...prev, ai_analysis: before } : prev); toast.error(err.message || 'Could not save'); }
                  }} className="w-full text-sm">
                  <option value="">Follow the workspace setting</option>
                  <option value="on">On for every run</option>
                  <option value="off">Off</option>
                </Select>
                <p className="mt-1 text-xs text-subtle">Automatic summaries use your workspace's own AI key.</p>
              </div>
              {/* A helper test: made to be reused at the start of other tests, listed apart (migration 003). */}
              <div>
                <label className="flex items-start gap-2 text-sm text-ink">
                  <input type="checkbox" data-testid="helper-switch" checked={!!session.is_helper} disabled={viewOnly}
                    onChange={async e => {
                      const val = e.target.checked;
                      setSession(prev => prev ? { ...prev, is_helper: val } : prev);
                      try { await patchSession(session.id, { helper: val }); toast.success(val ? 'This is a helper now: other tests can start with it' : 'This is a test of its own again'); }
                      catch (err: any) { setSession(prev => prev ? { ...prev, is_helper: !val } : prev); toast.error(err.message || 'Could not save'); }
                    }} className="mt-0.5 rounded border-line-strong text-brand-600 focus:ring-brand-300" />
                  <span>Make this a helper<span className="block text-xs text-subtle">A helper is reused at the start of other tests, such as signing in or making a user. It is listed under Helpers, apart from your tests.</span></span>
                </label>
              </div>
              {/* A failed run of this test is tried again, the whole test from its first step (backend lib/runRetry.js). */}
              <div>
                <label htmlFor="retries" className="flex items-center gap-1.5 text-xs font-medium text-muted mb-1.5"><RotateCcw className="w-3.5 h-3.5" aria-hidden /> When a run fails</label>
                <Select
                  id="retries"
                  value={String(session.retries ?? 0)}
                  aria-label="What happens when a run of this test fails"
                  onChange={async e => {
                    const val = Number(e.target.value) || 0;
                    const before = session.retries ?? 0;
                    setSession(prev => prev ? { ...prev, retries: val } : prev);
                    try { await patchSession(session.id, { retries: val }); toast.success(val === 0 ? 'A failed run of this test is not tried again' : `A failed run of this test is tried ${val === 1 ? 'once more' : `up to ${val} more times`}`); }
                    catch (err: any) { setSession(prev => prev ? { ...prev, retries: before } : prev); toast.error(err.message || 'Could not save'); }
                  }} className="w-full text-sm">
                  <option value="0">It fails</option>
                  <option value="1">Try once more</option>
                  <option value="2">Try up to 2 more times</option>
                  <option value="3">Try up to 3 more times</option>
                </Select>
                <p className="mt-1 text-xs text-subtle">Each try is the whole test from its first step. The run says when it passed only on a later try. A try in the cloud uses cloud minutes; a run in your own browser is not tried again.</p>
              </div>
              {/* What the page does by itself fails the step in which it happens (lib/failWhen.ts). */}
              <FailWhenSetting sessionId={session.id} value={session.fail_when} readOnly={viewOnly || session.status !== 'completed'}
                focus={searchParams.get('settings') === 'fail-when'}
                onChange={next => setSession(prev => prev ? { ...prev, fail_when: next as Session['fail_when'] } : prev)} />
              {sessionId && <LineagePanel sessionId={sessionId} className="" />}
            </div>
          </MorePanel>
        </aside>
      </div>
    </div>
  );
}

/** An element of a spacing check as a person would name it: the words it shows, else its
 *  test id or id; the selector itself with "Technical details". */
function designElementName(text: string | null | undefined, selector: string | null | undefined, technical: boolean): string {
  if (technical) return selector || '?';
  const words = String(text || '').replace(/\s+/g, ' ').trim();
  if (words) return words.length > 32 ? `${words.slice(0, 31)}…` : words;
  // Without an id or a test id the selector's own last word is the nearest thing to a name (".total-row" → "total-row").
  return plainTarget({ action_type: 'spacing-check', locator_value_1: selector || null }) || String(selector || '').trim().split(/\s+/).pop()!.replace(/^[.#]/, '') || '?';
}

const HEADER_BTN = 'inline-flex items-center gap-1.5 h-9 px-3 rounded-md border border-line bg-card text-sm font-medium text-ink shadow-sm hover:bg-raised hover:border-line-strong transition-colors focus-visible:ring-2 focus-visible:ring-brand-300';

/** A side panel that starts closed: its title is the button that opens it. `summary`: what in it is
 *  not as it is by default, said beside the title while it is closed. */
function MorePanel({ title, summary = '', startOpen = false, children }: { title: string; summary?: string; startOpen?: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(startOpen);
  // Asked for again from this page ("Open that setting" under a failed step).
  useEffect(() => { if (startOpen) setOpen(true); }, [startOpen]);
  return (
    <section className="rounded-lg border border-line bg-card shadow-sm">
      <h2>
        <button type="button" onClick={() => setOpen(v => !v)} aria-expanded={open}
          className="w-full flex items-center justify-between gap-2 px-4 py-3 text-xs font-semibold text-muted hover:text-ink rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-brand-300">
          <span className="inline-flex items-center gap-1.5 min-w-0 text-left"><Settings2 className="w-3.5 h-3.5 shrink-0" aria-hidden /><span>{title}{!open && summary ? <span className="font-normal" data-testid="more-settings-summary"> · {summary}</span> : null}</span></span>
          {open ? <ChevronDown className="w-4 h-4" aria-hidden /> : <ChevronRight className="w-4 h-4" aria-hidden />}
        </button>
      </h2>
      {open && <div className="px-4 pb-4">{children}</div>}
    </section>
  );
}

function SidePanel({ title, icon, children }: { title: string; icon?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-line bg-card shadow-sm">
      <h2 className="flex items-center gap-1.5 px-4 pt-3 pb-2 text-xs font-semibold text-muted">{icon}{title}</h2>
      <div className="px-4 pb-4">{children}</div>
    </section>
  );
}
