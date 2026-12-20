// Reading a design from Figma during a run.
//
// A check names its own Figma file (`visual_check_data.figmaFileKey`: the link the person
// pasted in the recorder); the token is the project's and comes with the job. One reader per
// run: the designs of one file are read in ONE request, once, however many checks use them
// (a request per check ran into Figma's limit on a test with a dozen checks).

// FIGMA_API_URL exists for tests and local stand-ins; Figma's own address otherwise.
export function figmaApiBase(env = process.env) {
  return String(env.FIGMA_API_URL || 'https://api.figma.com').replace(/\/+$/, '');
}

// Why a design could not be read, in words for the run's report. `code`: 'limit' | 'refused'
// | 'no-file' | 'no-design' | 'unreachable'.
export class FigmaReadError extends Error {
  constructor(code, message) { super(message); this.name = 'FigmaReadError'; this.code = code; }
}

const normalId = (id) => String(id || '').trim().replace(/-/g, ':');
const MAX_WAIT_MS = 20_000, TRIES = 3, PER_REQUEST = 40;

async function get(url, token, { fetchImpl, sleep }) {
  for (let i = 0; ; i++) {
    let res;
    try { res = await fetchImpl(url, { headers: { 'X-Figma-Token': token }, signal: AbortSignal.timeout(30_000) }); }
    catch { throw new FigmaReadError('unreachable', 'Figma could not be reached, so nothing was compared. Run the test again.'); }
    if (res.ok) return res.json();
    if (res.status === 429) {
      // Figma says how long to wait. A short wait is worth it; a long one is said instead.
      const after = Number(res.headers?.get?.('retry-after'));
      const wait = Number.isFinite(after) && after > 0 ? after * 1000 : 2 ** i * 1000;
      if (i < TRIES - 1 && wait <= MAX_WAIT_MS) { await sleep(wait); continue; }
      throw new FigmaReadError('limit', `Figma is limiting how often this token may read designs${Number.isFinite(after) && after > 60 ? ` (it asks to wait ${Math.ceil(after / 60)} minutes)` : ''}, so nothing was compared. Run the test again later.`);
    }
    if (res.status === 401 || res.status === 403) throw new FigmaReadError('refused', 'Figma refused the project\'s token for this design\'s file, so nothing was compared. The token may have expired, or its owner cannot open the file. Save a new token on the project (Projects, Figma).');
    if (res.status === 404) throw new FigmaReadError('no-file', 'Figma has no file at this design\'s link for the project\'s token, so nothing was compared. The file may have been deleted, or the token\'s owner cannot open it.');
    if (i < TRIES - 1 && res.status >= 500) { await sleep(2 ** i * 500); continue; }
    throw new FigmaReadError('unreachable', `Figma answered ${res.status}, so nothing was compared. Run the test again.`);
  }
}

// → { prime(fileKey, nodeIds), node(fileKey, nodeId), styles(fileKey, nodeId), requests }
// `prime` says which designs of a file the run will need, so that the first read brings
// them all. Nothing is fetched until a check asks.
export function createFigmaReader({ token, fetchImpl = fetch, sleep = (ms) => new Promise(r => setTimeout(r, ms)), env = process.env } = {}) {
  const wanted = new Map();   // fileKey → Set of node ids still to read
  const got = new Map();      // fileKey → Map(node id → node | null)
  const reading = new Map();  // fileKey → the read in flight
  const reader = { requests: 0 };

  reader.prime = (fileKey, nodeIds) => {
    if (!fileKey) return;
    if (!wanted.has(fileKey)) wanted.set(fileKey, new Set());
    for (const id of nodeIds || []) if (id) wanted.get(fileKey).add(normalId(id));
  };

  async function read(fileKey) {
    const have = got.get(fileKey) || new Map();
    got.set(fileKey, have);
    const ids = [...(wanted.get(fileKey) || [])].filter(id => !have.has(id));
    for (let i = 0; i < ids.length; i += PER_REQUEST) {
      const part = ids.slice(i, i + PER_REQUEST);
      reader.requests++;
      const data = await get(`${figmaApiBase(env)}/v1/files/${encodeURIComponent(fileKey)}/nodes?ids=${encodeURIComponent(part.join(','))}`, token, { fetchImpl, sleep });
      for (const id of part) have.set(id, data?.nodes?.[id]?.document || null);
    }
  }

  reader.node = async (fileKey, nodeId) => {
    const id = normalId(nodeId);
    if (!token) throw new FigmaReadError('refused', 'This project has no Figma token. Any member can save one in the project’s settings (Projects, Settings, “Design checks”); until then a run compares nothing with Figma.');
    if (!fileKey || !id) throw new FigmaReadError('no-design', 'This check does not say which Figma design to compare with. Add it again in the recorder.');
    reader.prime(fileKey, [id]);
    if (!got.get(fileKey)?.has(id)) {
      // One read at a time per file: checks that arrive together share it.
      const going = (reading.get(fileKey) || Promise.resolve()).catch(() => {}).then(() => read(fileKey));
      reading.set(fileKey, going);
      await going;
    }
    const node = got.get(fileKey)?.get(id);
    if (!node) throw new FigmaReadError('no-design', 'This design is no longer in its Figma file (deleted, or moved to another file), so nothing was compared. Pick the design again in the recorder.');
    return node;
  };

  reader.styles = async (fileKey, nodeId) => extractStyles(await reader.node(fileKey, nodeId));
  return reader;
}

// One design, read on its own (a caller without a run's reader).
export async function fetchFigmaNodeProperties(token, fileKey, nodeId, opts = {}) {
  return createFigmaReader({ token, ...opts }).styles(fileKey, nodeId);
}

// ── shared core (keep identical in both repos) ──────────────────────────────────────────
// The flat { property: value } map a design check compares. Same property set as the
// extension's inspector (services/FigmaService.js extractStyles): size, auto-layout
// padding and gap, typography, fill, stroke, radii, opacity. Values are in CSS terms
// (text case → text-transform, etc). `autoProps` (non-enumerable Set) names properties
// whose Figma value is automatic; today that is `lineHeight` when the line height is left
// to the font, which is what CSS `line-height: normal` means.
const LAYOUT_TYPES = ['FRAME', 'COMPONENT', 'INSTANCE', 'COMPONENT_SET'];

export function extractStyles(node) {
  const styles = {};
  const autoProps = new Set();
  Object.defineProperty(styles, 'autoProps', { value: autoProps, enumerable: false });

  // Layout (informational, excluded from score). A hug/fill dimension follows the content,
  // so it is not a design value to compare.
  const width = node.absoluteBoundingBox?.width ?? node.size?.x;
  const height = node.absoluteBoundingBox?.height ?? node.size?.y;
  if (!(node.layoutSizingHorizontal && node.layoutSizingHorizontal !== 'FIXED')) styles.width = width;
  if (!(node.layoutSizingVertical && node.layoutSizingVertical !== 'FIXED')) styles.height = height;

  const autoLayout = !!node.layoutMode && node.layoutMode !== 'NONE';
  if (LAYOUT_TYPES.includes(node.type) && autoLayout) {
    styles.paddingLeft = node.paddingLeft ?? 0;
    styles.paddingRight = node.paddingRight ?? 0;
    styles.paddingTop = node.paddingTop ?? 0;
    styles.paddingBottom = node.paddingBottom ?? 0;
  }
  // "Space between" distributes the children; itemSpacing is then not the gap on screen.
  if (autoLayout && node.itemSpacing !== undefined && node.primaryAxisAlignItems !== 'SPACE_BETWEEN') {
    styles.gap = node.itemSpacing;
  }

  // Typography
  if (node.type === 'TEXT' && node.style) {
    styles.fontFamily = node.style.fontFamily;
    styles.fontSize = node.style.fontSize;
    styles.fontWeight = node.style.fontWeight;
    styles.fontStyle = node.style.italic ? 'italic' : 'normal';
    styles.lineHeight = node.style.lineHeightPx;
    if (node.style.lineHeightUnit === 'INTRINSIC_%') autoProps.add('lineHeight');
    styles.letterSpacing = node.style.letterSpacing;
    styles.textAlign = node.style.textAlignHorizontal?.toLowerCase();
    // The API omits these when they are the default, which is a design value too.
    styles.textDecoration = node.style.textDecoration?.toLowerCase() || 'none';
    styles.textTransform = mapTextCase(node.style.textCase);
  }

  // Colours
  if (node.fills?.length > 0) {
    const solidFill = node.fills.find(f => f.type === 'SOLID' && f.visible !== false);
    if (solidFill) {
      const color = solidFill.color;
      const colorObj = { r: color.r, g: color.g, b: color.b, a: solidFill.opacity ?? color.a ?? 1 };
      if (node.type === 'TEXT') styles.color = colorObj;
      else styles.backgroundColor = colorObj;
    }
  }

  // Border
  if (node.strokes?.length > 0) {
    const solidStroke = node.strokes.find(s => s.type === 'SOLID' && s.visible !== false);
    if (solidStroke) {
      styles.borderWidth = node.strokeWeight;
      styles.borderColor = { r: solidStroke.color.r, g: solidStroke.color.g, b: solidStroke.color.b, a: solidStroke.opacity ?? solidStroke.color.a ?? 1 };
    }
  }
  if (node.cornerRadius !== undefined && node.cornerRadius > 0) {
    styles.borderRadius = node.cornerRadius;
  } else if (Array.isArray(node.rectangleCornerRadii)) {
    styles.borderTopLeftRadius = node.rectangleCornerRadii[0];
    styles.borderTopRightRadius = node.rectangleCornerRadii[1];
    styles.borderBottomRightRadius = node.rectangleCornerRadii[2];
    styles.borderBottomLeftRadius = node.rectangleCornerRadii[3];
  }

  styles.opacity = node.opacity ?? 1;

  return styles;
}

// null: no CSS text-transform equivalent (small caps), so the property is not compared.
function mapTextCase(textCase) {
  switch (textCase) {
    case undefined: case null: case 'ORIGINAL': return 'none';
    case 'UPPER': return 'uppercase';
    case 'LOWER': return 'lowercase';
    case 'TITLE': return 'capitalize';
    default: return null;
  }
}
// ── end shared core ──────────────────────────────────────────────────────────────────────
