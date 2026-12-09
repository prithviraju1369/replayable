import * as projectService from './projectService.js';
import { figmaApiBase } from '../lib/figma.js';

// Always the project's own file and token (stored encrypted, set by an owner or admin
// under the project's settings). A token sent by the page is never used: the
// X-Figma-Override-Token path that once allowed it is gone, and such a header is ignored.
async function getProjectFigmaConfig(projectId) {
  const project = await projectService.getProjectById(projectId);
  if (!project) throw Object.assign(new Error('Project not found'), { code: 'PROJECT_NOT_FOUND' });
  const token = projectService.figmaTokenOf(project);
  if (!token || !project.figma_file_key) {
    throw Object.assign(new Error('Figma is not set up for this project. An owner or admin adds the Figma file and token on the project\'s card in the dashboard (Projects → Figma).'), { code: 'FIGMA_NOT_CONFIGURED' });
  }
  return { token, fileKey: project.figma_file_key };
}

export async function getNodeData(projectId, nodeId) {
  const { token, fileKey } = await getProjectFigmaConfig(projectId);
  const url = `${figmaApiBase()}/v1/files/${fileKey}/nodes?ids=${encodeURIComponent(nodeId)}`;
  const res = await fetch(url, { headers: { 'X-Figma-Token': token } });
  if (!res.ok) throw new Error(`Figma API: ${res.status}`);
  const data = await res.json();
  const normalizedId = nodeId.replace('-', ':');
  const node = data.nodes[normalizedId]?.document;
  if (!node) throw new Error(`Node ${nodeId} not found`);
  return node;
}

export async function getNodeImage(projectId, nodeId) {
  const { token, fileKey } = await getProjectFigmaConfig(projectId);
  const url = `${figmaApiBase()}/v1/images/${fileKey}?ids=${encodeURIComponent(nodeId)}&format=png&scale=2`;
  const res = await fetch(url, { headers: { 'X-Figma-Token': token } });
  if (!res.ok) return null;
  const data = await res.json();
  return data.images?.[nodeId] || null;
}

export async function getNodeImages(projectId, nodeIds) {
  if (!nodeIds.length) return {};
  const { token, fileKey } = await getProjectFigmaConfig(projectId);
  const ids = nodeIds.join(',');
  const url = `${figmaApiBase()}/v1/images/${fileKey}?ids=${encodeURIComponent(ids)}&format=png&scale=1`;
  const res = await fetch(url, { headers: { 'X-Figma-Token': token } });
  if (!res.ok) return {};
  const data = await res.json();
  return data.images || {};
}

function isContentNode(node) {
  if (node.type === 'TEXT' && node.characters?.trim()) return true;
  if (node.type === 'IMAGE') return true;
  if (node.fills?.some(f => f.type === 'IMAGE')) return true;
  if (['VECTOR', 'ELLIPSE', 'BOOLEAN_OPERATION', 'LINE', 'STAR'].includes(node.type)) return true;
  if (['RECTANGLE'].includes(node.type) && node.name?.toLowerCase().includes('icon')) return true;
  return false;
}

export async function fetchContentChildren(projectId, parentNodeId) {
  const rootNode = await getNodeData(projectId, parentNodeId);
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
