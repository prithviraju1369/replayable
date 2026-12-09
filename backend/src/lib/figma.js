// A project's Figma connection: the file its design checks compare against and the
// personal access token the server reads that file with. The token is a project setting
// (owner or admin), stored encrypted, never returned, never part of a step.

// FIGMA_API_URL exists for tests and local stand-ins; Figma's own address otherwise.
export function figmaApiBase(env = process.env) {
  return String(env.FIGMA_API_URL || 'https://api.figma.com').replace(/\/+$/, '');
}

// The fields a step's design data once carried a token in (the dashboard's old "Add
// visual check" dialog wrote `figmaToken`). Migration 088 removes the same names from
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
