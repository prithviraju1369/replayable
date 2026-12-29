import { markLinks } from '../services/traceabilityService.js';
import { markTests } from '../services/codeChecks.js';
import { testsUsing } from '../services/includedTestsService.js';
import { retriesOf, MAX_RETRIES } from '../lib/runRetry.js';
import { failWhenChange, FAIL_WHEN_KEYS } from '../lib/failWhen.js';
import { cleanThings, THING_IDS } from '../lib/figma.js';
import * as lookService from '../services/lookService.js';
import * as audit from '../services/auditService.js';
import { startedOn } from '../lib/runRoute.js';
import { Router } from 'express';
import * as sessionSecrets from '../services/sessionSecrets.js';
import { sanitizeHeaders, capturedHeadersForSession } from '../lib/requestHeaders.js';
import * as projectService from '../services/projectService.js';
import * as sessionService from '../services/sessionService.js';
import { getPropagationCandidates, propagateLocator } from '../services/locatorPropagationService.js';
import { reorderSessionActions } from '../services/reorderService.js';

import { browserRunAccess } from '../services/browserRunAccess.js';
const router = Router();

router.post('/', async (req, res) => {
  try {
    const { projectId, title } = req.body;
    if (!projectId || !title) {
      return res.status(400).json({ ok: false, error: 'projectId and title are required' });
    }
    // viewport ({ width, height }): the page area the recorder starts at; optional.
    // The person recording (never a key): who may later replay this test's recorded
    // secrets in their own browser (lib/browserRunSecrets.js).
    const createdBy = req.auth?.type === 'user' ? req.auth.userId : null;
    const session = await sessionService.createSession({ projectId, title, viewport: req.body.viewport, createdBy });
    res.status(201).json({ ok: true, session });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.get('/', async (req, res) => {
  try {
    const { projectId } = req.query;
    if (!projectId) return res.status(400).json({ ok: false, error: 'projectId query param required' });
    const sessions = await sessionService.getSessionsByProject(projectId);
    await markTests(sessions);
    await markLinks(sessions);
    res.json({ ok: true, sessions });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.get('/tags', async (req, res) => {
  try {
    const tags = await sessionService.getDistinctTags(req.orgId);
    res.json({ ok: true, tags });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.get('/stories', async (req, res) => {
  try {
    const stories = await sessionService.getDistinctStories(req.orgId);
    res.json({ ok: true, stories });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.patch('/:id', async (req, res) => {
  try {
    const { tags, meta, default_environment_id, ai_analysis } = req.body;
    // `retries`: how many more times a failed run of this test is tried, 0 to 3.
    const retries = req.body.retries === undefined ? undefined : retriesOf(req.body.retries);
    if (retries === null) return res.status(400).json({ ok: false, error: `retries must be a whole number from 0 to ${MAX_RETRIES}` });
    if (ai_analysis !== undefined && ai_analysis !== null && !['on', 'off'].includes(ai_analysis)) return res.status(400).json({ ok: false, error: "ai_analysis must be 'on', 'off' or null" });
    // Renaming a test: a name a person can read, on one line.
    const title = req.body.title === undefined ? undefined : typeof req.body.title === 'string' ? req.body.title.replace(/\s+/g, ' ').trim() : '';
    if (title !== undefined && (!title || title.length > 200)) return res.status(400).json({ ok: false, error: 'Give the test a name of 1 to 200 characters' });
    // `fail_when`: "Fail a step when the page…" (lib/failWhen.js); the keys named change, null unticks all three.
    const failWhen = req.body.fail_when === undefined ? undefined : failWhenChange(req.body.fail_when);
    if (failWhen?.error) return res.status(400).json({ ok: false, error: failWhen.error });
    // `helper`: true makes it a helper test (reused at the start of other tests), false a test again.
    if (req.body.helper !== undefined && typeof req.body.helper !== 'boolean') return res.status(400).json({ ok: false, error: 'helper must be true or false' });
    // `design_compare`: "What this test compares" for its design checks: a list of the things
    // ticked (lib/figma.js THING_IDS), or null for the standard set (colour, typography, border).
    let designCompare;
    if (req.body.design_compare !== undefined) {
      designCompare = req.body.design_compare === null ? null : cleanThings(req.body.design_compare);
      if (req.body.design_compare !== null && !designCompare) return res.status(400).json({ ok: false, error: `design_compare is a list with at least one of: ${THING_IDS.join(', ')}; or null for the standard set` });
    }
    const session = await sessionService.patchSession(req.params.id, { tags, meta, default_environment_id, ai_analysis, retries, title, failWhen, helper: req.body.helper, designCompare });
    if (!session) return res.status(404).json({ ok: false, error: 'Session not found' });
    res.json({ ok: true, session });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const before = await sessionService.getSessionById(req.params.id);
    const deleted = await sessionService.deleteSession(req.params.id, { by: req.auth?.userId || null });
    if (!deleted) return res.status(404).json({ ok: false, error: 'Session not found' });
    // Not the draft a cloud AI run throws away with its run-only session: nobody's test.
    // `bulk`: the tests list deletes a selection one request at a time and says so.
    if (!req.auth?.scope) await audit.record(req, { action: 'test.deleted', target: { type: 'test', id: req.params.id, name: before?.title }, details: { project: before?.project_id ? await audit.nameOf('project', before.project_id) : undefined, bulk: req.query.bulk === '1' ? true : undefined } });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// The test's data list (services/testDataService.js): datasets, each for some environments or all,
// with all their rows or the ones chosen. PUT replaces it: { entries: [{ datasetId, rowIds, environmentIds }] }.
router.get('/:id/data', async (req, res) => {
  try {
    const { listFor, offeredFor } = await import('../services/testDataService.js');
    const entries = await listFor(req.params.id);
    if (!entries) return res.status(404).json({ ok: false, error: 'Session not found' });
    res.json({ ok: true, entries, ...(await offeredFor(req.params.id)) });
  } catch (err) { res.status(500).json({ ok: false, error: err.message }); }
});
// What a run of this test in the person's own browser may be started with, and the sites it opens with
// those choices (services/browserOptionsService.js): ?environmentId=<id|none>&row=<id|none>.
router.get('/:id/browser-options', async (req, res) => {
  try {
    const { browserOptions } = await import('../services/browserOptionsService.js');
    const one = (v) => (typeof v === 'string' && v ? v.toLowerCase() : null);
    const options = await browserOptions({ sessionId: req.params.id, environmentId: one(req.query.environmentId), row: one(req.query.row), auth: req.auth, orgId: req.orgId, everyRow: req.query.everyRow === '1' });
    if (!options) return res.status(404).json({ ok: false, error: 'Session not found' });
    res.json({ ok: true, ...options });
  } catch (err) { res.status(err.status || 500).json({ ok: false, ...(err.code ? { code: err.code } : {}), error: err.message }); }
});
router.put('/:id/data', async (req, res) => {
  try {
    const { saveList } = await import('../services/testDataService.js');
    const session = await sessionService.getSessionById(req.params.id);
    if (!session) return res.status(404).json({ ok: false, error: 'Session not found' });
    const entries = await saveList(req.orgId, session.id, req.body?.entries);
    const { offeredFor } = await import('../services/testDataService.js');
    res.json({ ok: true, entries, ...(await offeredFor(session.id)) });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ ok: false, code: err.code, error: err.message });
    res.status(500).json({ ok: false, error: err.message });
  }
});

// The tests that run this one's steps: asked before it is deleted.
router.get('/:id/used-by', async (req, res) => {
  try { res.json({ ok: true, tests: await testsUsing(req.params.id) }); } catch (err) { res.status(500).json({ ok: false, error: err.message }); }
});

// "Fail a step when the page…" for the other tests of this test's project. The first time a box is
// ticked in a project the test page offers it once for all of them: how many there are, and how
// many of them have each box ticked already; then, when the person says so, the box ticked on every
// test of the project (a copy now, not a default of the project).
router.get('/:id/fail-when/project', async (req, res) => {
  try {
    const counts = await sessionService.failWhenOfProject(req.params.id);
    if (!counts) return res.status(404).json({ ok: false, error: 'Session not found' });
    res.json({ ok: true, ...counts });
  } catch (err) { res.status(500).json({ ok: false, error: err.message }); }
});
router.post('/:id/fail-when/project', async (req, res) => {
  try {
    const key = req.body?.key;
    if (!FAIL_WHEN_KEYS.includes(key)) return res.status(400).json({ ok: false, error: `key is one of ${FAIL_WHEN_KEYS.join(', ')}` });
    const tests = await sessionService.tickFailWhenForProject(req.params.id, key);
    if (tests == null) return res.status(404).json({ ok: false, error: 'Session not found' });
    res.json({ ok: true, tests });
  } catch (err) { res.status(500).json({ ok: false, error: err.message }); }
});

router.get('/:id', async (req, res) => {
  try {
    const session = await sessionService.getSessionById(req.params.id);
    if (!session) return res.status(404).json({ ok: false, error: 'Session not found' });
    const actions = await sessionService.getActionsBySession(req.params.id);
    await markTests([session]);
    await markLinks([session]);
    // Names only: the values are encrypted and never returned.
    // `browser_run.refused`: for which environments ("none" = without one) the server would
    // refuse THIS caller a run in their own browser, so the run dialog can say so first.
    const browser_run = await browserRunAccess({ sessionId: req.params.id, actions, auth: req.auth, orgId: req.orgId });
    res.json({ ok: true, session: { ...session, secret_names: await sessionSecrets.secretNames(req.params.id), browser_run }, actions });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Replace (or add) a recorded secret, e.g. after the test account's password changed.
router.put('/:id/secrets/:name', async (req, res) => {
  try {
    if (req.auth?.type === 'apikey' && req.auth.kind !== 'org') return res.status(403).json({ ok: false, error: 'Not allowed with this key' });
    const name = await sessionSecrets.setSecret(req.params.id, req.params.name, req.body?.value);
    // A value somebody else entered: the test no longer has one recorder who typed all of it.
    await sessionSecrets.keepRecorder(req.params.id, req.auth?.type === 'user' ? req.auth.userId : null);
    // The secret's NAME; its value is never written anywhere but the encrypted column.
    await audit.record(req, { action: 'test.secret_replaced', target: { type: 'test', id: req.params.id, name: await audit.nameOf('test', req.params.id) }, details: { variable: name } });
    res.json({ ok: true, name, secret_names: await sessionSecrets.secretNames(req.params.id) });
  } catch (err) { res.status(err.code === 'BAD_INPUT' ? 400 : 500).json({ ok: false, error: err.message }); }
});

router.post('/:id/actions/insert', async (req, res) => {
  try {
    const { afterSequence, action, onlyIfShown } = req.body || {};
    if (!action?.actionType) {
      return res.status(400).json({ ok: false, error: 'action.actionType is required' });
    }
    const inserted = await sessionService.insertAction(req.params.id, afterSequence ?? null, action, { onlyIfShown: typeof onlyIfShown === 'boolean' ? onlyIfShown : undefined, actorUserId: req.auth?.type === 'user' ? req.auth.userId : null });
    res.status(201).json({ ok: true, action: inserted });
  } catch (err) {
    const status = err.code === 'BAD_INPUT' ? 400 : /not found/i.test(err.message) ? 404 : 500;
    res.status(status).json({ ok: false, error: err.message });
  }
});

// Several steps at one place, in order (a pasted step clipboard, steps picked from another
// recording, the recorder adding steps into this test). One transaction.
router.post('/:id/actions/insert-many', async (req, res) => {
  try {
    const { afterSequence, actions, onlyIfShown } = req.body || {};
    if (!Array.isArray(actions) || actions.length === 0) return res.status(400).json({ ok: false, error: 'actions must be a non-empty array' });
    if (onlyIfShown !== undefined && !Array.isArray(onlyIfShown)) return res.status(400).json({ ok: false, error: 'onlyIfShown must be an array of booleans' });
    const inserted = await sessionService.insertActions(req.params.id, afterSequence ?? null, actions, { onlyIfShown: onlyIfShown || [], actorUserId: req.auth?.type === 'user' ? req.auth.userId : null });
    res.status(201).json({ ok: true, actions: inserted });
  } catch (err) {
    const status = err.code === 'BAD_INPUT' ? 400 : /not found/i.test(err.message) ? 404 : 500;
    res.status(status).json({ ok: false, error: err.message });
  }
});

router.put('/:id/actions', async (req, res) => {
  try {
    const { actions } = req.body;
    if (!actions || !Array.isArray(actions)) {
      return res.status(400).json({ ok: false, error: 'actions array is required' });
    }
    const stored = await sessionService.addActions(req.params.id, actions, { actorUserId: req.auth?.type === 'user' ? req.auth.userId : null });
    // `actions` lists every action of the request with the id of its stored step (matched
    // by the arrivalIndex / clientId it was sent with), so a design or spacing check can be
    // deleted or re-picked from the panel without a round trip through the dashboard. A
    // re-sent action (same clientId) is answered with the row it already has and is not
    // counted in `inserted`.
    res.json({
      ok: true,
      inserted: stored.filter(r => !r.existed).length,
      actions: stored.map(r => ({ id: r.id, sequence: r.sequence, actionType: r.action_type, arrivalIndex: r.arrivalIndex, clientId: r.clientId })),
    });
  } catch (err) {
    res.status(err.status || 500).json({ ok: false, error: err.message });
  }
});

router.delete('/actions/:actionId', async (req, res) => {
  try {
    const deleted = await sessionService.deleteAction(req.params.actionId);
    if (!deleted) return res.status(404).json({ ok: false, error: 'Action not found' });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.put('/actions/:actionId', async (req, res) => {
  try {
    // A remembered value under another name: the later steps that use it follow (sessionService.saveRemembered).
    if (req.body?.renameUses === true && typeof req.body.value === 'string') {
      const saved = await sessionService.saveRemembered(req.params.actionId, req.body.value);
      if (!saved) return res.status(404).json({ ok: false, error: 'Action not found or nothing to update' });
      return res.json({ ok: true, ...saved });
    }
    // A "Looks the same" step whose picture is of something else after this edit starts
    // over: its accepted pictures are forgotten (services/lookService.js).
    const touchesPicture = req.body && (req.body.value !== undefined || req.body.which !== undefined || req.body.locator_value_1 !== undefined);
    const pictureOf = touchesPicture ? await lookService.subjectOfStep(req.params.actionId) : null;
    const updated = await sessionService.updateAction(req.params.actionId, req.body);
    if (!updated) return res.status(404).json({ ok: false, error: 'Action not found or nothing to update' });
    const looksForgotten = await lookService.forgetWhenSubjectChanged(req.params.actionId, pictureOf);
    res.json({ ok: true, action: updated, ...(looksForgotten ? { looksForgotten: true } : {}) });
  } catch (err) {
    if (err.code === 'BAD_INPUT') return res.status(400).json({ ok: false, error: err.message });
    res.status(500).json({ ok: false, error: err.message });
  }
});

// "This is fixed: remove the known fault" (lib/expectedFailure.js): from this step, or with `{ all: true }`
// from every step of the test that carries the same fault. → { removed: [ids] }
router.post('/actions/:actionId/remove-known-fault', async (req, res) => {
  try {
    const removed = await sessionService.removeKnownFault(req.params.actionId, { all: req.body?.all === true });
    if (!removed) return res.status(404).json({ ok: false, error: 'Action not found' });
    res.json({ ok: true, removed });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// "Leave this part out of the scan", beside a problem an accessibility check found on a run's page
// (APP-SIDE.md feature 15): { selector: where the run found it, name: the words it is read by }.
// The step as it is now leaves that part out from the next run (a viewer cannot: middleware/viewOnly.js).
router.post('/actions/:actionId/leave-out', async (req, res) => {
  try {
    const updated = await sessionService.leaveOutOfScan(req.params.actionId, { selector: req.body?.selector, name: req.body?.name });
    if (!updated) return res.status(404).json({ ok: false, error: 'That step is no longer in the test' });
    res.json({ ok: true, action: updated });
  } catch (err) {
    if (err.code === 'BAD_INPUT') return res.status(400).json({ ok: false, error: err.message });
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.get('/actions/:actionId/propagation-candidates', async (req, res) => {
  try {
    const candidates = await getPropagationCandidates(req.params.actionId);
    res.json({ ok: true, candidates });
  } catch (err) {
    const status = err.code === 'ACTION_NOT_FOUND' ? 404 : 500;
    res.status(status).json({ ok: false, error: err.message });
  }
});

router.post('/actions/:actionId/propagate-locator', async (req, res) => {
  try {
    const { newValue, targetActionIds } = req.body;
    if (!Array.isArray(targetActionIds)) {
      return res.status(400).json({ ok: false, error: 'targetActionIds must be an array' });
    }
    const result = await propagateLocator(req.params.actionId, newValue, targetActionIds);
    res.json({ ok: true, ...result });
  } catch (err) {
    if (err.code === 'ACTION_NOT_FOUND') {
      return res.status(404).json({ ok: false, error: err.message });
    }
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.put('/:id/complete', async (req, res) => {
  try {
    const session = await sessionService.completeSession(req.params.id);
    if (!session) return res.status(404).json({ ok: false, error: 'Session not found' });
    // Headers the recording browser added on its own (bot-protection bypass and the like):
    // remembered on the project so every run of it sends them too.
    const captured = capturedHeadersForSession(req.body, await sessionService.getActionsBySession(session.id));
    if (Object.keys(captured).length) await projectService.mergeRequestHeaders(session.project_id, captured);
    res.json({ ok: true, session });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Run once per row: ONE test against every row of a dataset (or the rows named), one run
// per row, shown together at /runs/matrix/:matrixId. Body: { datasetId, rowIds?,
// environmentId? ('none' = no environment, omitted = the test's default), execution?
// (auto | local | hosted), device? }. Nothing is copied; see services/datasetRunService.js.
router.post('/:id/run-dataset', async (req, res) => {
  try {
    const body = req.body || {};
    const { runDataset } = await import('../services/datasetRunService.js');
    const result = await runDataset({
      sessionId: req.params.id, datasetId: body.datasetId, rowIds: Array.isArray(body.rowIds) ? body.rowIds : null,
      // `matrixId` + one row: that row's column of an existing comparison is run again.
      matrixId: body.matrixId,
      environmentId: body.environmentId, execution: body.execution, device: body.device,
      triggeredBy: body.triggeredBy || 'dataset', orgId: req.orgId, auth: req.auth, fromComputer: startedOn(body),
    });
    if (result.queuedForOfflineWorker) res.set('X-QA-Queued-For', 'offline-worker');
    res.status(201).json({ ok: true, ...result, run: result.runs[0] });
  } catch (err) {
    if (err.body) return res.status(err.status).json(err.body);
    res.status(err.status || 500).json({ ok: false, ...(err.code && err.status ? { code: err.code } : {}), error: err.message });
  }
});

// Separate copies of this test, one per row of each dataset ("Make a separate copy of this
// test for each row"). The copies are independent tests from then on; to run this one test
// against every row use /:id/run-dataset above.
router.post('/:id/generate-multi', async (req, res) => {
  const { datasetIds, targetProjectId, environmentId, fieldMappings } = req.body;
  if (!Array.isArray(datasetIds) || datasetIds.length === 0) {
    return res.status(400).json({ ok: false, error: 'datasetIds array required' });
  }
  const badName = Object.values(fieldMappings || {}).find(name => !/^[A-Za-z_][A-Za-z0-9_]*$/.test(String(name)));
  if (badName !== undefined) return res.status(400).json({ ok: false, code: 'INVALID_KEY', error: `"${badName}" is not a variable name.` });
  try {
    const { generateSessionsFromMultipleDatasets } = await import('../services/datasetService.js');
    // Copies that already exist for this test and these datasets are not doubled silently:
    // 409 COPIES_EXIST with `existing`, unless the body says `allowDuplicates: true`.
    const sessions = await generateSessionsFromMultipleDatasets(req.params.id, datasetIds, targetProjectId, environmentId, fieldMappings || {}, { allowDuplicates: req.body.allowDuplicates === true });
    res.json({ ok: true, sessions, count: sessions.length });
  } catch (err) {
    if (err.code === 'COPIES_EXIST') return res.status(409).json({ ok: false, code: err.code, existing: err.existing, error: err.message });
    res.status(500).json({ ok: false, error: err.message });
  }
});

// How many separate copies of this test already exist for a dataset (the dialog says so
// before more are made): ?datasetId=
router.get('/:id/dataset-copies', async (req, res) => {
  try {
    const { existingCopies } = await import('../services/datasetService.js');
    const datasetId = String(req.query.datasetId || '');
    if (!/^[0-9a-f-]{36}$/i.test(datasetId)) return res.status(400).json({ ok: false, error: 'datasetId is required' });
    res.json({ ok: true, existing: await existingCopies(req.params.id, [datasetId]) });
  } catch (err) { res.status(500).json({ ok: false, error: err.message }); }
});

router.patch('/:id/actions/reorder', async (req, res) => {
  try {
    const { order } = req.body;
    if (!Array.isArray(order) || order.length === 0) {
      return res.status(400).json({ ok: false, error: 'order must be a non-empty array of action IDs' });
    }
    const { steps } = await reorderSessionActions(req.params.id, order);
    // `steps`: [{ id, value }] of the steps whose value the move changed (a value stored before the
    // first page, lib/firstPage.js).
    res.json({ ok: true, steps });
  } catch (err) {
    const status = err.code === 'SESSION_NOT_FOUND' ? 404
                 : err.code === 'SESSION_NOT_COMPLETED' ? 400
                 : err.code === 'DUPLICATE_ACTION_ID' ? 400
                 : err.code === 'UNKNOWN_ACTION_ID' ? 400
                 : err.code === 'BUSY' ? 409
                 : 500;
    res.status(status).json({ ok: false, error: err.message });
  }
});

export default router;
