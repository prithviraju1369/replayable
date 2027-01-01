import { query, retryDeadlock, withTransaction } from '../db/connection.js';
import { encrypt, decrypt } from '../lib/crypto.js';
import { last4 } from '../lib/figma.js';

// figma_token (plain) is the column from before tokens were encrypted. Nothing writes it any more;
// it is read only until `encryptPlainFigmaTokens` has moved its value into
// figma_token_encrypted (the backend does that when it starts), and the encrypted one wins.
const COLUMNS = 'id, name, description, figma_file_key, figma_token, figma_token_encrypted, figma_token_last4, figma_token_saved_at, request_headers_encrypted, created_at, updated_at';

export async function getAllProjects(orgId) {
  const result = await query(`
    SELECT ${COLUMNS}
    FROM projects
    WHERE org_id = COALESCE($1, default_org_id())
    ORDER BY created_at DESC
  `, [orgId ?? null]);
  return result.rows;
}

export async function getProjectById(id) {
  const result = await query(`SELECT ${COLUMNS} FROM projects WHERE id = $1`, [id]);
  return result.rows[0] || null;
}

// A token is never taken here: it is saved through setFigma, after Figma accepted it.
// Holds the organization's row for the rest of the transaction and counts its projects:
// requests at the same moment wait for each other here, so they cannot each find the last
// free place. `limit` is read BEFORE the transaction (capStatus): nothing inside one asks
// for a second connection of the pool while others wait on this row with theirs.
export async function refuseOverLimit(client, orgId, limit, needed = 1) {
  if (!orgId || limit == null || !needed) return;
  // NO KEY: rows that merely refer to the organization go on being written meanwhile. And
  // nobody waits long with a connection in hand: a few seconds, then "try again".
  try {
    await client.query("SET LOCAL lock_timeout = '3s'");
    await client.query('SELECT id FROM organizations WHERE id = $1 FOR NO KEY UPDATE', [orgId]);
  } catch (err) {
    if (err.code === '55P03') throw Object.assign(new Error('Projects are being added to this workspace right now. Try again in a moment.'), { status: 409, code: 'WORKSPACE_BUSY' });
    throw err;
  }
  const { rows: [{ n }] } = await client.query('SELECT COUNT(*)::int AS n FROM projects WHERE org_id = $1', [orgId]);
  if (n + needed > limit) throw Object.assign(new Error(`This server allows ${limit} projects.`), { status: 403, code: 'CAP_REACHED', cap: 'projects', limit, used: n, needed });
}

// `limit`: how many projects the plan allows (null = any number; the caller has checked).
export async function createProject({ orgId, name, description, figmaFileKey, limit = null }) {
  return withTransaction(async (client) => {
    await refuseOverLimit(client, orgId, limit);
    const result = await client.query(
      `INSERT INTO projects (org_id, name, description, figma_file_key)
       VALUES (COALESCE($1, default_org_id()), $2, $3, $4)
       RETURNING ${COLUMNS}`,
      [orgId ?? null, name, description || null, figmaFileKey || null]
    );
    return result.rows[0];
  });
}

// Name and description. The Figma file and token are changed through setFigma /
// removeFigmaToken (owner or admin), never here.
export async function updateProject(id, { name, description }) {
  const result = await query(
    `UPDATE projects
     SET name = COALESCE($2, name),
         description = COALESCE($3, description),
         updated_at = NOW()
     WHERE id = $1
     RETURNING ${COLUMNS}`,
    [id, name, description]
  );
  return result.rows[0] || null;
}

// ── Figma ────────────────────────────────────────────────────────────────────────────────
// The project's token in the clear, for the server's own calls to Figma and for a job's
// payload. Encrypted column first; the plain column only for a row not yet converted.
export function figmaTokenOf(project) {
  if (!project) return null;
  if (project.figma_token_encrypted) {
    try { return decrypt(project.figma_token_encrypted) || null; } catch { return null; }
  }
  return project.figma_token || null;
}

// What a run's design checks are sent out with: the project's token. Each check names its
// own Figma file; `fileKey` is the file of checks made before they did (lib/figma.js
// withCheckFile fills it for older engines when the project has none).
export function figmaConfigFor(project) {
  const token = figmaTokenOf(project);
  return token ? { fileKey: project?.figma_file_key || null, token } : null;
}

// What the API says about it: never the token.
export function figmaStatus(project) {
  const token = figmaTokenOf(project);
  return {
    // A token is all a project needs: the file comes with each design check.
    configured: !!token,
    fileKey: project?.figma_file_key || null,
    tokenSaved: !!token,
    tokenLast4: token ? (project.figma_token_encrypted ? project.figma_token_last4 || last4(token) : last4(token)) : null,
    tokenSavedAt: token ? project.figma_token_saved_at || null : null,
  };
}

// `fileKey`: undefined keeps it, null removes it. `token`: undefined keeps it; a value is
// stored encrypted (the caller has had Figma accept it) and the plain column is emptied.
export async function setFigma(projectId, { fileKey, token } = {}) {
  const sets = ['updated_at = NOW()'];
  const params = [projectId];
  if (fileKey !== undefined) { params.push(fileKey || null); sets.push(`figma_file_key = $${params.length}`); }
  if (token !== undefined && token) {
    params.push(encrypt(token)); sets.push(`figma_token_encrypted = $${params.length}`);
    params.push(last4(token)); sets.push(`figma_token_last4 = $${params.length}`);
    sets.push('figma_token_saved_at = NOW()', 'figma_token = NULL');
  }
  const { rows } = await query(`UPDATE projects SET ${sets.join(', ')} WHERE id = $1 RETURNING ${COLUMNS}`, params);
  return rows[0] || null;
}

export async function removeFigmaToken(projectId) {
  const { rows } = await query(
    `UPDATE projects SET figma_token = NULL, figma_token_encrypted = NULL, figma_token_last4 = NULL, figma_token_saved_at = NULL, updated_at = NOW()
      WHERE id = $1 RETURNING ${COLUMNS}`, [projectId]);
  return rows[0] || null;
}

// One-off conversion of tokens stored before they were encrypted (SQL cannot do our encryption):
// every plain token is encrypted into the new column and the plain column emptied. A row
// that already has an encrypted token only loses its plain one. Safe to run again, and by
// several processes at once (each row is one statement, guarded on the value it read).
export async function encryptPlainFigmaTokens({ dryRun = false } = {}) {
  const { rows } = await query(`SELECT id, figma_token, figma_token_encrypted FROM projects WHERE figma_token IS NOT NULL`);
  let encrypted = 0, cleared = 0;
  for (const row of rows) {
    const plain = String(row.figma_token);
    if (row.figma_token_encrypted || plain === '') {
      if (!dryRun) await query('UPDATE projects SET figma_token = NULL WHERE id = $1 AND figma_token = $2', [row.id, row.figma_token]);
      cleared++;
      continue;
    }
    if (!dryRun) {
      await query(
        `UPDATE projects SET figma_token_encrypted = $2, figma_token_last4 = $3, figma_token_saved_at = COALESCE(figma_token_saved_at, updated_at, NOW()), figma_token = NULL
          WHERE id = $1 AND figma_token = $4 AND figma_token_encrypted IS NULL`, [row.id, encrypt(plain), last4(plain), row.figma_token]);
    }
    encrypted++;
  }
  return { found: rows.length, encrypted, cleared };
}

export async function deleteProject(id, { by = null } = {}) {
  const removed = await import('./removedRunsService.js');
  await removed.stopOpenRuns('s.project_id = $1', id, by);
  const gone = await retryDeadlock(() => withTransaction(async (client) => {
    await removed.rememberRuns(client, 's.project_id = $1', id);
    return (await client.query('DELETE FROM projects WHERE id = $1 RETURNING id', [id])).rowCount > 0;
  }));
  if (gone) removed.cleanRemovedRuns().catch(err => console.error('[removed runs]', err.message));
  return gone;
}

// Request headers every run of this project sends (see lib/requestHeaders.js). Stored
// encrypted; `requestHeaderNames(project)` is what the API exposes.
export function decodeRequestHeaders(encrypted) {
  if (!encrypted) return {};
  try { const v = JSON.parse(decrypt(encrypted)); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
}

export function requestHeaderNames(project) {
  return Object.keys(decodeRequestHeaders(project?.request_headers_encrypted));
}

export async function getRequestHeaders(projectId) {
  const { rows } = await query('SELECT request_headers_encrypted FROM projects WHERE id = $1', [projectId]);
  return decodeRequestHeaders(rows[0]?.request_headers_encrypted);
}

export async function mergeRequestHeaders(projectId, headers) {
  const current = await getRequestHeaders(projectId);
  const next = { ...current, ...headers };
  await query('UPDATE projects SET request_headers_encrypted = $2, updated_at = NOW() WHERE id = $1', [projectId, Object.keys(next).length ? encrypt(JSON.stringify(next)) : null]);
  return Object.keys(next);
}

export async function removeRequestHeader(projectId, name) {
  const current = await getRequestHeaders(projectId);
  const next = Object.fromEntries(Object.entries(current).filter(([k]) => k.toLowerCase() !== String(name).toLowerCase()));
  await query('UPDATE projects SET request_headers_encrypted = $2, updated_at = NOW() WHERE id = $1', [projectId, Object.keys(next).length ? encrypt(JSON.stringify(next)) : null]);
  return Object.keys(next);
}
