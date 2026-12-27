import { Router } from 'express';
import { sanitizeHeaders } from '../lib/requestHeaders.js';
import * as projectService from '../services/projectService.js';
import * as audit from '../services/auditService.js';
import { parseFigmaFile, parseFigmaLink, cleanToken, verifyFigmaAccess, verifyFigmaToken } from '../lib/figma.js';

const router = Router();

function redactProject(project) {
  if (!project) return project;
  // The token never leaves in any form: `figma` says whether one is saved, its last four
  // characters and when. (`has_figma_token` is the older field for the same yes/no.)
  const { figma_token, figma_token_encrypted, figma_token_last4, figma_token_saved_at, request_headers_encrypted, ...rest } = project;
  const figma = projectService.figmaStatus(project);
  return { ...rest, has_figma_token: figma.tokenSaved, figma, request_header_names: projectService.requestHeaderNames(project) };
}

// The project's Figma token: any member who works in the project may save or remove it,
// signed in as a person (whoever has access to the Figma file can get a token and add
// it). A viewer changes nothing (middleware/viewOnly.js); a key of an
// app or a pipeline does not either. (The system key and the legacy dashboard key keep full
// access, as for environments.)
function mayManageFigma(auth) {
  if (!auth) return false;
  if (auth.type === 'system' || auth.type === 'legacy') return true;
  return auth.type === 'user' && !auth.scope && auth.role !== 'viewer';
}
function requireFigmaManager(req, res, next) {
  if (mayManageFigma(req.auth)) return next();
  return res.status(403).json({ ok: false, code: 'ROLE_REQUIRED', error: 'A Figma token is saved by a member of the workspace who is signed in. Sign in to the dashboard and save it on the project.' });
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

// The project's Figma personal access token (any member).
//   PUT    /projects/:id/figma { token, link? }  `token`: a new token. It is checked with
//          Figma before anything is saved: by opening the file of `link` (any Figma link)
//          when one is sent, else by asking Figma whether it knows the token
//          (400 FIGMA_TOKEN_REFUSED / FIGMA_FILE_NOT_FOUND, 502 FIGMA_UNAVAILABLE).
//          `file` (the link of ONE file for the whole project, '' removes it) is what
//          projects had before a design check named its own file; still stored when sent.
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
    if (!fileGiven && !tokenGiven) return res.status(400).json({ ok: false, code: 'BAD_INPUT', error: 'Send a Figma personal access token.' });
    const badLink = 'That is not a Figma link. Open the file in Figma and copy the address from the browser, for example https://www.figma.com/design/AbC123/Name.';
    let fileKey;
    if (fileGiven) {
      fileKey = String(body.file).trim() === '' ? null : parseFigmaFile(body.file);
      if (fileKey === null && String(body.file).trim() !== '') return res.status(400).json({ ok: false, code: 'BAD_FILE', error: badLink });
    }
    let token;
    if (tokenGiven) {
      token = cleanToken(body.token);
      if (!token) return res.status(400).json({ ok: false, code: 'BAD_TOKEN', error: 'That does not look like a Figma personal access token. Copy it whole, without spaces.' });
    }
    // A link to try the token with: the one sent for that, else a file sent with it.
    const linkGiven = body.link !== undefined && body.link !== null && String(body.link).trim() !== '';
    const tryFile = linkGiven ? parseFigmaLink(body.link)?.fileKey || null : fileKey || null;
    if (linkGiven && !tryFile) return res.status(400).json({ ok: false, code: 'BAD_FILE', error: badLink });
    let fileName = null, sure = true;
    if (token || (fileKey && fileKey !== before.figma_file_key && projectService.figmaTokenOf(before))) {
      const check = tryFile
        ? await verifyFigmaAccess({ token: token || projectService.figmaTokenOf(before), fileKey: tryFile, fetchImpl: deps.fetch })
        : await verifyFigmaToken({ token, fetchImpl: deps.fetch });
      if (!check.ok) return res.status(check.code === 'FIGMA_UNAVAILABLE' ? 502 : 400).json({ ok: false, code: check.code, error: check.message });
      fileName = check.fileName || null;
      sure = check.sure !== false;
    }
    const project = await projectService.setFigma(req.params.id, { fileKey, token });
    // What changed, never the value.
    await audit.record(req, { action: 'project.figma_changed', target: { type: 'project', id: project.id, name: project.name },
      details: { access: token ? 'saved' : undefined, file: fileKey === undefined || fileKey === before.figma_file_key ? undefined : fileKey ? 'set' : 'removed' } });
    // `unchecked`: Figma would not say whether it knows the token (one made only for reading
    // files); the first design that is opened will tell.
    res.json({ ok: true, project: redactProject(project), ...(fileName ? { fileName } : {}), ...(token && !sure ? { unchecked: true } : {}) });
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
    const deleted = await projectService.deleteProject(req.params.id, { by: req.auth?.userId || null });
    if (!deleted) return res.status(404).json({ ok: false, error: 'Project not found' });
    await audit.record(req, { action: 'project.deleted', target: { type: 'project', id: req.params.id, name }, details: { tests } });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

export default router;
