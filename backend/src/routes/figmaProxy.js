import { Router } from 'express';
import * as figmaProxyService from '../services/figmaProxyService.js';

const router = Router({ mergeParams: true });

// The file and token are the project's own, always. A request can no longer bring its own
// token (the X-Figma-Override-Token / X-Figma-Override-File-Key headers are ignored).
function handleError(err, res) {
  const status = err.code === 'PROJECT_NOT_FOUND' ? 404 : err.code === 'FIGMA_NOT_CONFIGURED' ? 400 : 500;
  res.status(status).json({ ok: false, error: err.message });
}

router.get('/nodes/:nodeId', async (req, res) => {
  try {
    const data = await figmaProxyService.getNodeData(req.params.projectId, req.params.nodeId);
    res.json({ ok: true, data });
  } catch (err) { handleError(err, res); }
});

router.get('/nodes/:nodeId/children', async (req, res) => {
  try {
    const data = await figmaProxyService.fetchContentChildren(req.params.projectId, req.params.nodeId);
    res.json({ ok: true, data });
  } catch (err) { handleError(err, res); }
});

router.get('/nodes/:nodeId/image', async (req, res) => {
  try {
    const data = await figmaProxyService.getNodeImage(req.params.projectId, req.params.nodeId);
    res.json({ ok: true, data });
  } catch (err) { handleError(err, res); }
});

router.post('/images', async (req, res) => {
  try {
    const { nodeIds } = req.body;
    const data = await figmaProxyService.getNodeImages(req.params.projectId, nodeIds || []);
    res.json({ ok: true, data });
  } catch (err) { handleError(err, res); }
});

export default router;
