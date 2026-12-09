import { Router } from 'express';
import { sanitizeHeaders } from '../lib/requestHeaders.js';
import * as projectService from '../services/projectService.js';
import * as audit from '../services/auditService.js';
import { parseFigmaFile, cleanToken, verifyFigmaAccess } from '../lib/figma.js';

const router = Router();

function redactProject(project) {
  if (!project) return project;
  // The token never leaves in any form: `figma` says whether one is saved, its last four
  // characters and when. (`has_figma_token` is the older field for the same yes/no.)
  const { figma_token, figma_token_encrypted, figma_token_last4, figma_token_saved_at, request_headers_encrypted, ...rest } = project;
  const figma = projectService.figmaStatus(project);
  return { ...rest, has_figma_token: figma.tokenSaved, figma, request_header_names: projectService.requestHeaderNames(project) };
}

// The Figma file and token decide what every design check of the project is compared
// with, and the token is a credential: an owner or admin changes them, signed in as a
// person. Everybody else reads whether it is set up. (The system key and the legacy
// dashboard key keep full access, as for environments.)
function mayManageFigma(auth) {
  if (!auth) return false;
  if (auth.type === 'system' || auth.type === 'legacy') return true;
  return auth.type === 'user' && !auth.scope && (auth.role === 'owner' || auth.role === 'admin');
}
function requireFigmaManager(req, res, next) {
  if (mayManageFigma(req.auth)) return next();
  return res.status(403).json({ ok: false, code: 'ROLE_REQUIRED', error: 'Only an owner or admin of the workspace can change a project\'s Figma file and token. Ask one of them, or to be made an admin.' });
}
export const deps = { fetch: (...a) => fetch(...a) };

// A project's name as it is stored: on one line, without spaces around it, 1 to 120 characters; null when it is none.
export const PROJECT_NAME_RULE = 'Give the project a name of 1 to 120 characters, for example the name of the website it tests.';
export function projectName(raw) {
  const name = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim() : '';
  return name && name.length <= 120 ? name : null;
}

router.get('/', async (req, res) => {
  try {
    const projects = await projectService.getAllProjects(req.orgId);
    res.json({ ok: true, projects: projects.map(redactProject) });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.get('/:id', async (req, res) => {
  try {
    const project = await projectService.getProjectById(req.params.id);
    if (!project) return res.status(404).json({ ok: false, error: 'Project not found' });
    res.json({ ok: true, project: redactProject(project) });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.post('/', async (req, res) => {
  try {
    // A `figmaToken` sent here is ignored: a token is saved through PUT /projects/:id/figma,
    // which checks it with Figma first.
    const { description } = req.body;
    const name = projectName(req.body.name);
    if (!name) return res.status(400).json({ ok: false, code: 'NAME_REQUIRED', error: PROJECT_NAME_RULE });
    const figmaFileKey = req.body.figmaFileKey ? parseFigmaFile(req.body.figmaFileKey) : null;
    const project = await projectService.createProject({ orgId: req.orgId, name, description, figmaFileKey, limit: req.capLimit ?? null });
    await audit.record(req, { action: 'project.created', target: { type: 'project', id: project.id, name: project.name } });
    res.status(201).json({ ok: true, project: redactProject(project) });
  } catch (err) {
    // Another request took the last free place between the check and this one.
    if (err.code === 'WORKSPACE_BUSY') return res.status(409).json({ ok: false, code: err.code, error: err.message });
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Renaming a project (and its description). The id belongs to the caller's workspace (middleware/scope.js)
// and a viewer changes nothing (middleware/viewOnly.js). A name that is sent must be a name: blank is
// refused in words instead of being kept as an empty title. Two projects may share a name (the recorder
// and imports create projects by name); the dashboard warns before it makes a second one.
router.put('/:id', async (req, res) => {
  try {
    const sent = req.body?.name !== undefined && req.body?.name !== null;
    const name = sent ? projectName(req.body.name) : undefined;
    if (sent && !name) return res.status(400).json({ ok: false, code: 'NAME_REQUIRED', error: PROJECT_NAME_RULE });
    const before = sent ? await projectService.getProjectById(req.params.id) : null;
    const project = await projectService.updateProject(req.params.id, { name, description: typeof req.body?.description === 'string' ? req.body.description.trim().slice(0, 500) : undefined });
    if (!project) return res.status(404).json({ ok: false, error: 'Project not found' });
    if (before && before.name !== project.name) await audit.record(req, { action: 'project.renamed', target: { type: 'project', id: project.id, name: project.name }, details: { from: before.name, to: project.name } }).catch(() => {});
    res.json({ ok: true, project: redactProject(project) });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// The project's Figma file and personal access token (owner or admin).
//   PUT    /projects/:id/figma { file?, token? }  `file`: the file's link or key ('' removes
//          it); `token`: a new token. A token is checked with Figma against the file before
//          anything is saved (400 FIGMA_TOKEN_REFUSED / FIGMA_FILE_NOT_FOUND, 502
//          FIGMA_UNAVAILABLE); a new file is checked with the saved token the same way.
//   DELETE /projects/:id/figma/token              removes the token
// Both answer `{ project }` with `project.figma` = { configured, fileKey, tokenSaved,
// tokenLast4, tokenSavedAt }. The token itself is never returned by any route.
router.put('/:id/figma', requireFigmaManager, async (req, res) => {
  try {
    const before = await projectService.getProjectById(req.params.id);
    if (!before) return res.status(404).json({ ok: false, error: 'Project not found' });
    const body = req.body || {};
    const fileGiven = body.file !== undefined && body.file !== null;
    const tokenGiven = body.token !== undefined && body.token !== null && String(body.token).trim() !== '';
    if (!fileGiven && !tokenGiven) return res.status(400).json({ ok: false, code: 'BAD_INPUT', error: 'Send the Figma file link, a token, or both.' });
    let fileKey;
    if (fileGiven) {
      fileKey = String(body.file).trim() === '' ? null : parseFigmaFile(body.file);
      if (fileKey === null && String(body.file).trim() !== '') return res.status(400).json({ ok: false, code: 'BAD_FILE', error: 'That is not a Figma file link. Open the file in Figma and copy the address from the browser, for example https://www.figma.com/design/AbC123/Name.' });
    }
    let token;
    if (tokenGiven) {
      token = cleanToken(body.token);
      if (!token) return res.status(400).json({ ok: false, code: 'BAD_TOKEN', error: 'That does not look like a Figma personal access token. Copy it whole, without spaces.' });
    }
    // Whatever changes, the pair that will be stored must work: the token opens the file.
    const nextFile = fileKey !== undefined ? fileKey : before.figma_file_key;
    const nextToken = token || projectService.figmaTokenOf(before);
    if (token && !nextFile) return res.status(400).json({ ok: false, code: 'FILE_REQUIRED', error: 'Add the Figma file link too: the token is checked by opening that file.' });
    let fileName = null;
    if (nextFile && nextToken && (token || nextFile !== before.figma_file_key)) {
      const check = await verifyFigmaAccess({ token: nextToken, fileKey: nextFile, fetchImpl: deps.fetch });
      if (!check.ok) return res.status(check.code === 'FIGMA_UNAVAILABLE' ? 502 : 400).json({ ok: false, code: check.code, error: check.message });
      fileName = check.fileName;
    }
    const project = await projectService.setFigma(req.params.id, { fileKey, token });
    // What changed, never the value.
    await audit.record(req, { action: 'project.figma_changed', target: { type: 'project', id: project.id, name: project.name },
      details: { access: token ? 'saved' : undefined, file: fileKey === undefined || fileKey === before.figma_file_key ? undefined : fileKey ? 'set' : 'removed' } });
    res.json({ ok: true, project: redactProject(project), ...(fileName ? { fileName } : {}) });
  } catch (err) { res.status(500).json({ ok: false, error: err.message }); }
});

router.delete('/:id/figma/token', requireFigmaManager, async (req, res) => {
  try {
    const before = await projectService.getProjectById(req.params.id);
    if (!before) return res.status(404).json({ ok: false, error: 'Project not found' });
    const had = !!projectService.figmaTokenOf(before) || !!before.figma_token_encrypted;
    const project = await projectService.removeFigmaToken(req.params.id);
    if (had) await audit.record(req, { action: 'project.figma_changed', target: { type: 'project', id: project.id, name: project.name }, details: { access: 'removed' } });
    res.json({ ok: true, project: redactProject(project) });
  } catch (err) { res.status(500).json({ ok: false, error: err.message }); }
});

// Request headers sent with every run of the project. Values are write-only.
router.put('/:id/request-headers', async (req, res) => {
  try {
    const headers = sanitizeHeaders(req.body?.headers);
    if (!Object.keys(headers).length) return res.status(400).json({ ok: false, error: 'headers must be a map of header name to value' });
    const names = await projectService.mergeRequestHeaders(req.params.id, headers);
    // Header NAMES only: the values are the bypass tokens.
    await audit.record(req, { action: 'project.request_headers_changed', target: { type: 'project', id: req.params.id, name: await audit.nameOf('project', req.params.id) }, details: { added: Object.keys(headers) } });
    res.json({ ok: true, request_header_names: names });
  } catch (err) { res.status(500).json({ ok: false, error: err.message }); }
});

router.delete('/:id/request-headers/:name', async (req, res) => {
  try {
    const names = await projectService.removeRequestHeader(req.params.id, req.params.name);
    await audit.record(req, { action: 'project.request_headers_changed', target: { type: 'project', id: req.params.id, name: await audit.nameOf('project', req.params.id) }, details: { removed: [String(req.params.name)] } });
    res.json({ ok: true, request_header_names: names });
  } catch (err) { res.status(500).json({ ok: false, error: err.message }); }
});

router.delete('/:id', async (req, res) => {
  try {
    const [name, tests] = await Promise.all([audit.nameOf('project', req.params.id), audit.countOf('SELECT COUNT(*)::int AS n FROM sessions WHERE project_id = $1', [req.params.id])]);
    const deleted = await projectService.deleteProject(req.params.id);
    if (!deleted) return res.status(404).json({ ok: false, error: 'Project not found' });
    await audit.record(req, { action: 'project.deleted', target: { type: 'project', id: req.params.id, name }, details: { tests } });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

export default router;
