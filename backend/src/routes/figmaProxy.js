import { Router } from 'express';
import * as figmaProxyService from '../services/figmaProxyService.js';

const router = Router({ mergeParams: true });

// The token is the project's own, always: a request can never bring one (the
// X-Figma-Override-Token header of old is ignored). The FILE is the one the request names
// with `file` (a file's key or any Figma link): the link a person pasted in the recorder, or
// the file a design check holds. Without `file` it is the one file the project had before.
const STATUS = { PROJECT_NOT_FOUND: 404, FIGMA_NOT_CONFIGURED: 400, FIGMA_NO_FILE: 400, BAD_LINK: 400, BAD_NODE: 400 };
function handleError(err, res) {
  const status = err.status || STATUS[err.code] || 500;
  res.status(status).json({ ok: false, ...(err.code ? { code: err.code } : {}), error: err.message });
}
const fileOf = (req) => (typeof req.query.file === 'string' && req.query.file.trim() ? req.query.file.trim() : null);

// What a pasted link shows, for the recorder's list of designs to tick:
//   GET /figma/designs?link=<a link to a file, a page or a frame>
//   GET /figma/designs?file=<key>&node=<id>     the designs inside one row of that list
router.get('/designs', async (req, res) => {
  try {
    const link = typeof req.query.link === 'string' ? req.query.link.trim() : '';
    const node = typeof req.query.node === 'string' ? req.query.node.trim() : '';
    if (!link && !fileOf(req)) return res.status(400).json({ ok: false, code: 'BAD_LINK', error: 'Paste a Figma link.' });
    const data = await figmaProxyService.listDesigns(req.params.projectId, link ? { link } : { file: fileOf(req), node: node || null });
    res.json({ ok: true, data });
  } catch (err) { handleError(err, res); }
});

// Several designs of one file in one read: { file, ids: [...], fresh? } → { id: node | null }.
router.post('/nodes', async (req, res) => {
  try {
    const { file = null, ids = [], fresh = false } = req.body || {};
    if (!Array.isArray(ids) || !ids.length) return res.status(400).json({ ok: false, code: 'BAD_NODE', error: 'Say which designs to read.' });
    const data = await figmaProxyService.getNodes(req.params.projectId, ids, { file: typeof file === 'string' && file.trim() ? file.trim() : null, fresh: fresh === true });
    res.json({ ok: true, data });
  } catch (err) { handleError(err, res); }
});

router.get('/nodes/:nodeId', async (req, res) => {
  try {
    const data = await figmaProxyService.getNodeData(req.params.projectId, req.params.nodeId, { file: fileOf(req), fresh: req.query.fresh === '1' });
    res.json({ ok: true, data });
  } catch (err) { handleError(err, res); }
});

router.get('/nodes/:nodeId/children', async (req, res) => {
  try {
    const data = await figmaProxyService.fetchContentChildren(req.params.projectId, req.params.nodeId, { file: fileOf(req) });
    res.json({ ok: true, data });
  } catch (err) { handleError(err, res); }
});

router.get('/nodes/:nodeId/image', async (req, res) => {
  try {
    const data = await figmaProxyService.getNodeImage(req.params.projectId, req.params.nodeId, { file: fileOf(req) });
    res.json({ ok: true, data });
  } catch (err) { handleError(err, res); }
});

router.post('/images', async (req, res) => {
  try {
    const { nodeIds, file = null } = req.body || {};
    const data = await figmaProxyService.getNodeImages(req.params.projectId, nodeIds || [], { file: typeof file === 'string' && file.trim() ? file.trim() : null });
    res.json({ ok: true, data });
  } catch (err) { handleError(err, res); }
});

export default router;
