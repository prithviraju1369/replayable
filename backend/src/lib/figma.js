// A project's Figma connection is ONE thing: the personal access token the server reads
// designs with. It is stored encrypted, never returned, never
// part of a step, and any member of the workspace may save it. Which file a design is in
// comes with each design check: the link the person pasted in the recorder
// (`visual_check_data.figmaFileKey`), any file the token opens. `projects.figma_file_key` is
// the file of checks made before that and is no longer asked for.

// FIGMA_API_URL exists for tests and local stand-ins; Figma's own address otherwise.
export function figmaApiBase(env = process.env) {
  return String(env.FIGMA_API_URL || 'https://api.figma.com').replace(/\/+$/, '');
}

// The fields a step's design data once carried a token in (the dashboard's old "Add
// visual check" dialog wrote `figmaToken`). The database was once cleared of the same names, in
// stored steps and results; keep the two lists the same.
export const STEP_TOKEN_FIELDS = ['figmaToken', 'figma_token', 'figmaAccessToken', 'accessToken'];

// A step's design data without any token. The same object when there is nothing to remove.
export function withoutStepToken(visualCheckData) {
  if (!visualCheckData || typeof visualCheckData !== 'object' || Array.isArray(visualCheckData)) return visualCheckData ?? null;
  if (!STEP_TOKEN_FIELDS.some(f => f in visualCheckData)) return visualCheckData;
  const out = { ...visualCheckData };
  for (const f of STEP_TOKEN_FIELDS) delete out[f];
  return out;
}

// Steps as they leave the backend (a job, an answer): no step-level token on any of them.
export function stepsWithoutTokens(actions) {
  if (!Array.isArray(actions)) return actions;
  return actions.map(a => {
    if (!a || typeof a !== 'object') return a;
    const key = 'visual_check_data' in a ? 'visual_check_data' : 'visualCheckData' in a ? 'visualCheckData' : null;
    if (!key) return a;
    const clean = withoutStepToken(a[key]);
    return clean === a[key] ? a : { ...a, [key]: clean };
  });
}

const KEY = /^[A-Za-z0-9]{6,128}$/;
// A Figma file from what a person pastes: the file's link (figma.com/design/<key>/…, also
// /file/, /proto/, /board/) or the key itself. null when it is neither.
export function parseFigmaFile(input) {
  const raw = String(input ?? '').trim();
  if (!raw) return null;
  if (KEY.test(raw)) return raw;
  let url;
  try { url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`); } catch { return null; }
  if (!/(^|\.)figma\.com$/i.test(url.hostname)) return null;
  const m = url.pathname.match(/^\/(?:file|design|proto|board|slides)\/([A-Za-z0-9]+)(?:\/|$)/);
  return m && KEY.test(m[1]) ? m[1] : null;
}

// What a pasted Figma link points at: the file, and the frame or page when the link names
// one ("node-id=12-34" → "12:34"; a branch link is the branch's own file).
// → { fileKey, nodeId | null, name | null } | null. `name` is the file's name as the link
// spells it, a stand-in until Figma has been asked.
export function parseFigmaLink(input) {
  const raw = String(input ?? '').trim();
  if (!raw) return null;
  if (KEY.test(raw)) return { fileKey: raw, nodeId: null, name: null };
  let url;
  try { url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`); } catch { return null; }
  if (!/(^|\.)figma\.com$/i.test(url.hostname)) return null;
  const m = url.pathname.match(/^\/(?:file|design|proto|board|slides)\/([A-Za-z0-9]+)(?:\/branch\/([A-Za-z0-9]+))?(?:\/([^/?#]*))?/);
  if (!m) return null;
  const fileKey = m[2] || m[1];
  if (!KEY.test(fileKey)) return null;
  const node = String(url.searchParams.get('node-id') || '').trim();
  let name = null;
  try { name = decodeURIComponent(m[3] || '').replace(/-/g, ' ').trim().slice(0, 200) || null; } catch { name = null; }
  return { fileKey, nodeId: cleanNodeId(node), name };
}

// A Figma layer's id as the API spells it ("12:34", an instance's "I12:34;56:78"), from a
// link's "12-34" too; null for anything that is not one.
export function cleanNodeId(input) {
  const id = String(input ?? '').trim().replace(/-/g, ':');
  return /^I?\d+:\d+(?:;I?\d+:\d+)*$/.test(id) ? id : null;
}

// A personal access token as typed: one run of printable characters, no spaces.
export function cleanToken(input) {
  const t = String(input ?? '').trim();
  return /^[\x21-\x7e]{10,400}$/.test(t) ? t : null;
}

export const last4 = (token) => String(token || '').slice(-4);

// Is this token good for this file? Asked of Figma by opening the file with it, which is
// exactly what a design check will do (a token made for reading files may not be allowed
// to answer "who am I", so that is not the question).
// → { ok: true, fileName } | { ok: false, code, message }
export async function verifyFigmaAccess({ token, fileKey, fetchImpl = fetch, env = process.env }) {
  let res;
  try {
    res = await fetchImpl(`${figmaApiBase(env)}/v1/files/${encodeURIComponent(fileKey)}?depth=1`, { headers: { 'X-Figma-Token': token }, signal: AbortSignal.timeout(15_000) });
  } catch {
    return { ok: false, code: 'FIGMA_UNAVAILABLE', message: 'Figma could not be reached to check the token. Nothing was saved; try again in a moment.' };
  }
  if (res.ok) {
    let name = null;
    try { name = String((await res.json())?.name || '').slice(0, 200) || null; } catch { /* a name is a nicety */ }
    return { ok: true, fileName: name };
  }
  if (res.status === 401 || res.status === 403) return { ok: false, code: 'FIGMA_TOKEN_REFUSED', message: 'Figma refused this token for this file. Check that the token is copied whole, has not expired, may read file content, and that its owner can open the file.' };
  if (res.status === 404) return { ok: false, code: 'FIGMA_FILE_NOT_FOUND', message: 'Figma has no file at this link for this token. Check the link, and that the token\'s owner can open the file.' };
  if (res.status === 429) return { ok: false, code: 'FIGMA_UNAVAILABLE', message: 'Figma is limiting requests right now. Nothing was saved; try again in a minute.' };
  return { ok: false, code: 'FIGMA_UNAVAILABLE', message: `Figma answered ${res.status} while checking the token. Nothing was saved; try again in a moment.` };
}

// Is this a token Figma knows? Asked without a file (a project no longer has one): "who am
// I". A token made only for reading files may not be allowed to answer that; Figma then says
// so about the permission, not about the token, and the token is taken as real (the first
// design read will tell). Only "Invalid token" is a refusal.
// → { ok: true, sure: boolean } | { ok: false, code, message }
export async function verifyFigmaToken({ token, fetchImpl = fetch, env = process.env }) {
  let res;
  try {
    res = await fetchImpl(`${figmaApiBase(env)}/v1/me`, { headers: { 'X-Figma-Token': token }, signal: AbortSignal.timeout(15_000) });
  } catch {
    return { ok: false, code: 'FIGMA_UNAVAILABLE', message: 'Figma could not be reached to check the token. Nothing was saved; try again in a moment.' };
  }
  if (res.ok) return { ok: true, sure: true };
  if (res.status === 401 || res.status === 403) {
    let err = '';
    // Figma has said it in `err` and, since at least 2026-12, in `message`.
    try { const said = await res.json(); err = `${said?.err || ''} ${said?.message || ''}`; } catch { err = ''; }
    if (/scope|permission/i.test(err)) return { ok: true, sure: false };
    return { ok: false, code: 'FIGMA_TOKEN_REFUSED', message: 'Figma does not know this token. Check that it is copied whole and has not expired.' };
  }
  if (res.status === 429) return { ok: false, code: 'FIGMA_UNAVAILABLE', message: 'Figma is limiting requests right now. Nothing was saved; try again in a minute.' };
  return { ok: false, code: 'FIGMA_UNAVAILABLE', message: `Figma answered ${res.status} while checking the token. Nothing was saved; try again in a moment.` };
}

// ── What a design compares, as the step leaves for a run ─────────────────────────────────
// The things a person can tick (the same ids, in the same order, as the engine's
// comparisonService COMPARE_THINGS; a test pins the two).
export const THING_GROUPS = {
  color: ['color', 'backgroundColor', 'opacity'],
  typography: ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing', 'fontStyle', 'textAlign', 'textDecoration', 'textTransform'],
  border: ['borderRadius', 'borderWidth', 'borderColor'],
  size: ['width', 'height'],
  spacing: ['padding', 'gap'],
};
export const THING_IDS = Object.values(THING_GROUPS).flat();
export const DEFAULT_THINGS = [...THING_GROUPS.color, ...THING_GROUPS.typography, ...THING_GROUPS.border];
// A stored choice → the known things in the fixed order; null for "no choice".
export function cleanThings(value) {
  if (!Array.isArray(value)) return null;
  const chosen = THING_IDS.filter(t => value.includes(t));
  return chosen.length ? chosen : null;
}
const GROUP_IDS = Object.keys(THING_GROUPS);
const ownChoice = (d) => !!cleanThings(d?.compareThings) || (Array.isArray(d?.compareGroups) && d.compareGroups.some(g => GROUP_IDS.includes(g)));

// Each design check gets the things it compares written into it: its own choice stays
// ('design'); one without a choice takes the test's (`sessions.design_compare`, 'test'), or
// the standard set ('default'). The engine then needs to know nothing about the test.
export function withDesignChoice(actions, testChoice) {
  if (!Array.isArray(actions)) return actions;
  const ofTest = cleanThings(testChoice);
  return actions.map(a => {
    if (!a || a.action_type !== 'visual-check') return a;
    const d = a.visual_check_data;
    if (!d || typeof d !== 'object' || Array.isArray(d)) return a;
    if (ownChoice(d)) return cleanThings(d.compareThings) ? { ...a, visual_check_data: { ...d, compareThings: cleanThings(d.compareThings), compareChoice: 'design' } } : a;
    return { ...a, visual_check_data: { ...d, compareThings: ofTest || DEFAULT_THINGS, compareChoice: ofTest ? 'test' : 'default' } };
  });
}

// The engine of a desktop app from before a check named its own file compares every check
// with ONE file, the job's. A project without such a file gets the file its steps use
// most, so that those checks still run there.
export function withCheckFile(figmaConfig, actions) {
  if (!figmaConfig || figmaConfig.fileKey || !Array.isArray(actions)) return figmaConfig;
  const count = new Map();
  for (const a of actions) {
    const key = a?.action_type === 'visual-check' ? a.visual_check_data?.figmaFileKey : null;
    if (key) count.set(key, (count.get(key) || 0) + 1);
  }
  const most = [...count.entries()].sort((x, y) => y[1] - x[1])[0]?.[0] || null;
  return most ? { ...figmaConfig, fileKey: most } : figmaConfig;
}
