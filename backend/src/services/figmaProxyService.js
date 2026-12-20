import * as projectService from './projectService.js';
import { figmaApiBase, parseFigmaLink, cleanNodeId } from '../lib/figma.js';

// The server's own reads of Figma, for the recorder and the dashboard: always with the
// project's token (stored encrypted, saved by a member under the project's settings), and
// with the file the caller names: the link a person pasted, or the file a design check
// holds. A token sent by the page is never used. A caller that names no file gets the file
// the project had before a check named its own (`projects.figma_file_key`).

const fail = (code, message, status) => Object.assign(new Error(message), { code, status });
const KEY = /^[A-Za-z0-9]{6,128}$/;

async function accessOf(projectId, file = null) {
  const project = await projectService.getProjectById(projectId);
  if (!project) throw fail('PROJECT_NOT_FOUND', 'Project not found', 404);
  const token = projectService.figmaTokenOf(project);
  if (!token) throw fail('FIGMA_NOT_CONFIGURED', 'This project has no Figma token yet. Any member can save one on the project\'s card in the dashboard (Projects, the project\'s settings, Figma).', 400);
  const fileKey = file ? (KEY.test(String(file)) ? String(file) : parseFigmaLink(file)?.fileKey) : project.figma_file_key;
  if (!fileKey) throw fail(file ? 'BAD_LINK' : 'FIGMA_NO_FILE', file ? 'That is not a Figma link. In Figma: right-click a frame, Copy link.' : 'Which Figma file? Paste a Figma link.', 400);
  return { token, fileKey };
}

async function ask(path, token) {
  let res;
  try { res = await fetch(`${figmaApiBase()}${path}`, { headers: { 'X-Figma-Token': token }, signal: AbortSignal.timeout(30_000) }); }
  catch { throw fail('FIGMA_UNAVAILABLE', 'Figma could not be reached. Try again in a moment.', 502); }
  if (res.ok) return res.json();
  if (res.status === 401 || res.status === 403) throw fail('FIGMA_TOKEN_REFUSED', 'Figma refused the project\'s token for this file. The token may have expired, or its owner cannot open the file. Save a new token on the project (Projects, Figma), or ask to be given access to the file in Figma.', 400);
  if (res.status === 404) throw fail('FIGMA_FILE_NOT_FOUND', 'Figma has no file at this link for the project\'s token. Check the link, and that the token\'s owner can open the file.', 404);
  if (res.status === 429) {
    const after = Number(res.headers.get('retry-after'));
    throw fail('FIGMA_LIMIT', `Figma is limiting how often this token may read designs${Number.isFinite(after) && after > 60 ? ` (it asks to wait ${Math.ceil(after / 60)} minutes)` : ''}. Try again later.`, 429);
  }
  throw fail('FIGMA_UNAVAILABLE', `Figma answered ${res.status}. Try again in a moment.`, 502);
}

// ── A short memory of what was read ──────────────────────────────────────────────────────
// A design's own values (size, fills, text style, padding) are whole in every node Figma
// returns, however deep the answer was cut. So a list of designs that was just read also
// answers "the values of this design" for each row in it, with no second request: Figma
// allows only a few reads a minute per token. Kept for two minutes per project and file;
// `fresh` (a run) reads again.
const REMEMBER_MS = 2 * 60_000, MAX_FILES = 200;
const seen = new Map();   // `${projectId}:${fileKey}` → { at, nodes: Map(id → node) }
function memoryOf(projectId, fileKey) {
  const key = `${projectId}:${fileKey}`;
  let m = seen.get(key);
  if (!m || Date.now() - m.at > REMEMBER_MS) { m = { at: Date.now(), nodes: new Map() }; seen.delete(key); seen.set(key, m); }
  while (seen.size > MAX_FILES) seen.delete(seen.keys().next().value);
  return m;
}
// `whole`: the answer was not cut, so each node's children are all there.
function remember(memory, node, whole, depthLeft = Infinity) {
  if (!node || !node.id) return;
  const complete = whole || depthLeft > 0;
  const had = memory.nodes.get(node.id);
  if (!had || complete || !had.complete) memory.nodes.set(node.id, { node, complete });
  for (const child of node.children || []) remember(memory, child, whole, depthLeft - 1);
}
/** For tests: forget everything that was read. */
export function forgetFigmaReads() { seen.clear(); }

/**
 * Several designs of one file, in one request to Figma: { id → node | null }.
 * `fresh`: read again even when a recent read holds them (what a run does).
 */
export async function getNodes(projectId, nodeIds, { file = null, fresh = false } = {}) {
  const { token, fileKey } = await accessOf(projectId, file);
  const ids = [...new Set((nodeIds || []).map(cleanNodeId).filter(Boolean))].slice(0, 200);
  const memory = memoryOf(projectId, fileKey);
  const missing = fresh ? ids : ids.filter(id => !memory.nodes.has(id));
  for (let i = 0; i < missing.length; i += 40) {
    const part = missing.slice(i, i + 40);
    const data = await ask(`/v1/files/${encodeURIComponent(fileKey)}/nodes?ids=${encodeURIComponent(part.join(','))}`, token);
    for (const id of part) {
      const doc = data?.nodes?.[id]?.document || null;
      if (doc) remember(memory, doc, true); else memory.nodes.set(id, { node: null, complete: true });
    }
  }
  return Object.fromEntries(ids.map(id => [id, memory.nodes.get(id)?.node || null]));
}

export async function getNodeData(projectId, nodeId, { file = null, fresh = false } = {}) {
  const id = cleanNodeId(nodeId);
  if (!id) throw fail('BAD_NODE', `“${nodeId}” is not a Figma design. In Figma: right-click a frame, Copy link.`, 400);
  const node = (await getNodes(projectId, [id], { file, fresh }))[id];
  if (!node) throw fail('FIGMA_NODE_NOT_FOUND', 'This design is not in the Figma file (deleted, or moved to another file).', 404);
  return node;
}

export async function getNodeImage(projectId, nodeId, { file = null } = {}) {
  const { token, fileKey } = await accessOf(projectId, file);
  const id = cleanNodeId(nodeId) || nodeId;
  const data = await ask(`/v1/images/${encodeURIComponent(fileKey)}?ids=${encodeURIComponent(id)}&format=png&scale=2`, token).catch(() => null);
  return data?.images?.[id] || data?.images?.[nodeId] || null;
}

export async function getNodeImages(projectId, nodeIds, { file = null } = {}) {
  if (!nodeIds.length) return {};
  const { token, fileKey } = await accessOf(projectId, file);
  const data = await ask(`/v1/images/${encodeURIComponent(fileKey)}?ids=${encodeURIComponent(nodeIds.join(','))}&format=png&scale=1`, token).catch(() => null);
  return data?.images || {};
}

// ── What a pasted link shows: the designs a person can tick ──────────────────────────────
const LIST_DEPTH = 4, MAX_ROWS = 300;
const BOX = new Set(['FRAME', 'COMPONENT', 'COMPONENT_SET', 'INSTANCE', 'GROUP', 'SECTION']);
// A row of the list: what a design is called, what it is, how large, and the designs inside
// it (`children`), or `more: true` when there are some that were not read yet.
function row(node, depth, count) {
  const box = node.absoluteBoundingBox || null;
  const kids = (node.children || []).filter(c => c && c.visible !== false);
  const out = {
    id: node.id, name: String(node.name || '').slice(0, 200), type: node.type,
    width: box ? Math.round(box.width) : null, height: box ? Math.round(box.height) : null,
    ...(node.type === 'TEXT' && node.characters ? { text: String(node.characters).replace(/\s+/g, ' ').trim().slice(0, 80) } : {}),
  };
  if (!BOX.has(node.type)) return out;
  if (depth <= 0 || count.n >= MAX_ROWS) { if (kids.length || node.children === undefined) out.more = true; return out; }
  out.children = [];
  for (const child of kids) {
    if (count.n >= MAX_ROWS) { out.more = true; break; }
    count.n++;
    out.children.push(row(child, depth - 1, count));
  }
  return out;
}

/**
 * The designs behind a link, or inside one design of a file.
 *   { link }         a link to a file, a page or one frame
 *   { file, node }   the designs inside one design (a row of the list that was opened)
 * → { file: { key, name }, page: { id, name } | null, pages: [{ id, name }], from: 'file' | 'page' | 'design', designs: [row] }
 */
export async function listDesigns(projectId, { link = null, file = null, node = null } = {}) {
  const parsed = link ? parseFigmaLink(link) : null;
  if (link && !parsed) throw fail('BAD_LINK', 'That is not a Figma link. In Figma: right-click a frame, Copy link (or copy the address of the file from the browser).', 400);
  const { token, fileKey } = await accessOf(projectId, parsed ? parsed.fileKey : file);
  const nodeId = parsed ? parsed.nodeId : cleanNodeId(node);
  const memory = memoryOf(projectId, fileKey);
  const count = { n: 0 };

  if (!nodeId) {
    // A link to the file: its pages, and the frames of the first page that has any.
    const data = await ask(`/v1/files/${encodeURIComponent(fileKey)}?depth=2`, token);
    const pages = (data?.document?.children || []).filter(p => p?.type === 'CANVAS');
    for (const p of pages) remember(memory, p, false, 1);
    const page = pages.find(p => (p.children || []).some(c => c.visible !== false)) || pages[0] || null;
    return {
      file: { key: fileKey, name: String(data?.name || parsed?.name || '').slice(0, 200) || null },
      page: page ? { id: page.id, name: page.name } : null,
      pages: pages.map(p => ({ id: p.id, name: p.name })),
      from: 'file',
      designs: page ? (page.children || []).filter(c => c.visible !== false).slice(0, MAX_ROWS).map(c => row(c, 0, count)) : [],
    };
  }

  const data = await ask(`/v1/files/${encodeURIComponent(fileKey)}/nodes?ids=${encodeURIComponent(nodeId)}&depth=${LIST_DEPTH}`, token);
  const doc = data?.nodes?.[nodeId]?.document || null;
  if (!doc) throw fail('FIGMA_NODE_NOT_FOUND', 'Figma has no frame at this link (it may have been deleted). Copy the link again in Figma.', 404);
  remember(memory, doc, false, LIST_DEPTH);
  const isPage = doc.type === 'CANVAS';
  const top = row(isPage ? { ...doc, type: 'FRAME' } : doc, LIST_DEPTH, count);
  return {
    file: { key: fileKey, name: String(data?.name || parsed?.name || '').slice(0, 200) || null },
    page: isPage ? { id: doc.id, name: doc.name } : null,
    pages: [],
    from: isPage ? 'page' : 'design',
    // A page shows its frames; a frame shows itself, with what is inside it.
    designs: isPage ? (top.children || []) : [top],
  };
}

// ── The content layers of a frame (the recorder before it listed designs) ───────────────
function isContentNode(node) {
  if (node.type === 'TEXT' && node.characters?.trim()) return true;
  if (node.type === 'IMAGE') return true;
  if (node.fills?.some(f => f.type === 'IMAGE')) return true;
  if (['VECTOR', 'ELLIPSE', 'BOOLEAN_OPERATION', 'LINE', 'STAR'].includes(node.type)) return true;
  if (['RECTANGLE'].includes(node.type) && node.name?.toLowerCase().includes('icon')) return true;
  return false;
}

export async function fetchContentChildren(projectId, parentNodeId, { file = null } = {}) {
  // Always the whole frame: a read that was cut would miss the layers below the cut.
  const rootNode = await getNodeData(projectId, parentNodeId, { file, fresh: true });
  const contentNodes = [];

  function walkFlat(node, parentPath, depth) {
    if (depth > 15 || node.visible === false) return;
    const path = parentPath ? `${parentPath} > ${node.name}` : node.name;
    if (isContentNode(node)) {
      contentNodes.push({
        id: node.id, name: node.name, type: node.type, path, depth,
        characters: node.type === 'TEXT' ? node.characters : null,
        width: node.absoluteBoundingBox?.width, height: node.absoluteBoundingBox?.height,
        hasImage: node.type === 'IMAGE' || !!node.fills?.some(f => f.type === 'IMAGE'),
        hasContent: true,
      });
    }
    if (node.children) for (const child of node.children) walkFlat(child, path, depth + 1);
  }

  function walkHierarchy(node, depth) {
    if (depth > 15 || node.visible === false) return null;
    const entry = {
      id: node.id, name: node.name, type: node.type, hasContent: isContentNode(node),
      characters: node.type === 'TEXT' ? node.characters : null, children: [],
    };
    if (node.children) {
      for (const child of node.children) {
        const childEntry = walkHierarchy(child, depth + 1);
        if (childEntry) entry.children.push(childEntry);
      }
    }
    return entry;
  }

  walkFlat(rootNode, '', 0);
  const hierarchy = walkHierarchy(rootNode, 0);
  return { flat: contentNodes, hierarchy };
}
