import { browserSettingsFromVariables } from '../lib/requestHeaders.js';
import { query, withTransaction } from '../db/connection.js';
import { decrypt, encrypt } from '../lib/crypto.js';
import { cleanWebAddress, guessSecret, isTransportKey, isValidKey, normalizeKey, WEB_ADDRESS_EXAMPLE } from '../lib/variables.js';

const fail = (status, code, message, extra = {}) => Object.assign(new Error(message), { status, code, ...extra });

export async function getEnvironments(orgId) {
  const { rows } = await query(
    'SELECT id, name, created_at FROM environments WHERE org_id = COALESCE($1, default_org_id()) ORDER BY name', [orgId ?? null]
  );
  return rows;
}

export async function getEnvironmentById(id) {
  const { rows } = await query('SELECT id, name, org_id, created_at FROM environments WHERE id = $1', [id]);
  return rows[0] || null;
}

// Names are matched without regard to case ("staging" finds "Staging"): a batch names its
// environment, and a differently cased name used to skip every test. Where an organization
// already holds both spellings, the exact one wins.
export async function getEnvironmentByName(name, orgId) {
  const { rows } = await query(
    `SELECT id, name, created_at FROM environments
     WHERE LOWER(name) = LOWER($1) AND org_id = COALESCE($2, default_org_id())
     ORDER BY (name = $1) DESC, created_at LIMIT 1`,
    [name, orgId ?? null]
  );
  return rows[0] || null;
}

export function cleanEnvironmentName(name) {
  const clean = typeof name === 'string' ? name.trim() : '';
  if (!clean) throw fail(400, 'NAME_REQUIRED', 'An environment needs a name.');
  if (clean.length > 100) throw fail(400, 'NAME_TOO_LONG', 'An environment name can be at most 100 characters.');
  return clean;
}

// A name that differs from an existing one only by case is refused: the two could not be
// told apart where the environment is named (batches, the CLI).
async function refuseTakenName(name, orgId, { exceptId = null } = {}) {
  const { rows } = await query(
    `SELECT name FROM environments
     WHERE LOWER(name) = LOWER($1) AND org_id = COALESCE($2, default_org_id()) AND ($3::uuid IS NULL OR id <> $3) LIMIT 1`,
    [name, orgId ?? null, exceptId]
  );
  if (rows[0]) {
    throw fail(409, 'ENVIRONMENT_EXISTS', rows[0].name === name
      ? `An environment named "${name}" already exists.`
      : `An environment named "${rows[0].name}" already exists. Names that differ only by upper and lower case are treated as the same.`);
  }
}

const takenAsConflict = (err, name) => (err.code === '23505' ? fail(409, 'ENVIRONMENT_EXISTS', `An environment named "${name}" already exists.`) : err);

export async function createEnvironment(name, orgId) {
  const clean = cleanEnvironmentName(name);
  await refuseTakenName(clean, orgId);
  try {
    const { rows } = await query(
      'INSERT INTO environments (name, org_id) VALUES ($1, COALESCE($2, default_org_id())) RETURNING id, name, created_at',
      [clean, orgId ?? null]
    );
    return rows[0];
  } catch (err) { throw takenAsConflict(err, clean); }
}

export async function renameEnvironment(id, name) {
  const clean = cleanEnvironmentName(name);
  const env = await getEnvironmentById(id);
  if (!env) throw fail(404, 'NOT_FOUND', 'Environment not found');
  await refuseTakenName(clean, env.org_id, { exceptId: id });
  try {
    const { rows } = await query('UPDATE environments SET name = $2 WHERE id = $1 RETURNING id, name, created_at', [id, clean]);
    return rows[0];
  } catch (err) { throw takenAsConflict(err, clean); }
}

// A copy with every variable, secrets included (the stored ciphertext is copied; no value
// is read back). `userId` is recorded as who changed the copied variables.
export async function duplicateEnvironment(id, name, userId = null) {
  const source = await getEnvironmentById(id);
  if (!source) throw fail(404, 'NOT_FOUND', 'Environment not found');
  const copy = await createEnvironment(name, source.org_id);
  await query(
    `INSERT INTO environment_variables (environment_id, key, value_plain, value_encrypted, is_secret, updated_at, updated_by)
     SELECT $2, key, value_plain, value_encrypted, is_secret, NOW(), $3 FROM environment_variables WHERE environment_id = $1`,
    [id, copy.id, userId]
  );
  return copy;
}

// What deleting this environment touches: tests whose default it is (they lose the
// default), batches that ran against its name, and runs that used it (they stay, without it).
export async function environmentUsage(id) {
  const { rows } = await query(
    `SELECT (SELECT COUNT(*)::int FROM sessions WHERE default_environment_id = e.id) AS default_tests,
            (SELECT COUNT(*)::int FROM run_batches b WHERE b.org_id = e.org_id AND LOWER(b.environment_name) = LOWER(e.name)) AS batches,
            (SELECT COUNT(*)::int FROM runs WHERE environment_id = e.id) AS runs
     FROM environments e WHERE e.id = $1`, [id]);
  const r = rows[0] || {};
  const { rows: plans } = await query(
    `SELECT DISTINCT m.name FROM saved_batches b JOIN saved_batches m ON m.id = COALESCE(b.parent_id, b.id) WHERE b.environment_id = $1 ORDER BY 1`, [id]);
  return { defaultTests: r.default_tests || 0, batches: r.batches || 0, runs: r.runs || 0, plans: plans.map(p => p.name) };
}

export async function deleteEnvironment(id) {
  await withTransaction(async (client) => {
    // A batch plan that ran in it asks for another one; it never goes on as recorded by itself.
    await client.query('UPDATE saved_batches b SET environment_gone = e.name FROM environments e WHERE e.id = $1 AND b.environment_id = e.id', [id]);
    await client.query('DELETE FROM environments WHERE id = $1', [id]);
  });
}

const VARIABLE_COLUMNS = `v.id, v.key, v.value_plain AS value, v.is_secret, (v.is_secret AND v.value_encrypted IS NOT NULL) AS secret_set, v.updated_at, v.updated_by,
                          COALESCE(NULLIF(u.name, ''), u.email) AS updated_by_name`;

// Secret values are never returned: `value` is null for them.
export async function getVariables(environmentId) {
  const { rows } = await query(
    `SELECT ${VARIABLE_COLUMNS}
     FROM environment_variables v LEFT JOIN users u ON u.id = v.updated_by
     WHERE v.environment_id = $1
     ORDER BY v.key`,
    [environmentId]
  );
  return rows;
}

async function getVariable(environmentId, key) {
  const { rows } = await query(
    `SELECT ${VARIABLE_COLUMNS} FROM environment_variables v LEFT JOIN users u ON u.id = v.updated_by
     WHERE v.environment_id = $1 AND v.key = $2`, [environmentId, key]);
  return rows[0] || null;
}

// The default of the "Secret" checkbox, guessed from the name (lib/variables.js). Request
// headers (HEADER_*) and PROXY_URL are always stored encrypted, whatever is asked.
export function isSecretKey(key) { return guessSecret(key); }

export function refuseInvalidKey(key) {
  if (isValidKey(key)) return;
  const suggestion = normalizeKey(key);
  throw fail(400, 'INVALID_KEY',
    `"${key}" cannot be used as a name. Use capital letters, digits and _ only, starting with a letter${suggestion && isValidKey(suggestion) ? ` (for example ${suggestion})` : ', for example LOGIN_EMAIL'}.`,
    { suggestion: suggestion && isValidKey(suggestion) ? suggestion : null });
}

const PERMANENT = 'A secret cannot be turned back into a readable value. Replace its value, or delete it and add it again.';

// What the stored variable's secrecy becomes. A secret stays a secret: its value can be
// replaced, never read back or made readable. `asked` undefined = the caller did not say.
export function nextSecrecy({ key, existing = null, asked = undefined }) {
  if (isTransportKey(key)) return true;
  if (existing) {
    if (existing.is_secret && asked === false) throw fail(400, 'SECRET_IS_PERMANENT', PERMANENT);
    return existing.is_secret || asked === true;
  }
  return typeof asked === 'boolean' ? asked : guessSecret(key);
}

// The run browser's language and time zone. A run takes a value it does not know as if there were none
// (lib/requestHeaders.js browserSettingsFromVariables), so it is refused here instead. Empty = none.
export function browserSettingValue(key, value) {
  if (key !== 'BROWSER_LOCALE' && key !== 'BROWSER_TIMEZONE') return value;
  const text = String(value ?? '').trim();
  if (!text) return value;
  const read = browserSettingsFromVariables({ [key]: text });
  if (key === 'BROWSER_LOCALE' ? !read?.locale : !read?.timezoneId) {
    throw fail(400, 'INVALID_BROWSER_SETTING', key === 'BROWSER_LOCALE' ? `“${text}” is not a browser language. Write it like de-DE or en-IN.` : `“${text}” is not a timezone. Write it like Europe/Berlin or Asia/Kolkata.`);
  }
  return text;
}

// Creates the variable or replaces its value. A new name must be a valid variable name; a
// variable stored before that rule (lower case, a hyphen) can still be changed.
// BASE_URL is the environment's website address: a value written here must be one
// ("my shop" used to be stored, and every run on the environment then failed). An address
// without https:// is completed; an empty value is left alone (it means "no address").
// Addresses stored before this rule, and those an import brings, are not touched.
export function webAddressValue(key, value) {
  if (key !== 'BASE_URL' || String(value ?? '').trim() === '') return value;
  const address = cleanWebAddress(value);
  if (!address) throw fail(400, 'INVALID_WEB_ADDRESS', `${WEB_ADDRESS_EXAMPLE}.`);
  return address;
}

export async function upsertVariable(environmentId, key, rawValue, { secret = undefined, userId = null } = {}) {
  const existing = await getVariable(environmentId, key);
  if (!existing) refuseInvalidKey(key);
  const value = browserSettingValue(key, webAddressValue(key, rawValue));
  const isSecret = nextSecrecy({ key, existing, asked: secret });
  await query(
    `INSERT INTO environment_variables (environment_id, key, value_plain, value_encrypted, is_secret, updated_at, updated_by)
     VALUES ($1, $2, $3, $4, $5, NOW(), $6)
     ON CONFLICT (environment_id, key) DO UPDATE
       SET value_plain     = EXCLUDED.value_plain,
           value_encrypted = EXCLUDED.value_encrypted,
           is_secret       = EXCLUDED.is_secret,
           updated_at      = NOW(),
           updated_by      = EXCLUDED.updated_by`,
    [environmentId, key, isSecret ? null : value, isSecret ? encrypt(value) : null, isSecret, userId]
  );
  return getVariable(environmentId, key);
}

// Rename a variable and/or make it secret, without touching its value. Making it secret
// encrypts the stored value; the opposite does not exist.
export async function patchVariable(environmentId, key, { newKey = undefined, secret = undefined, userId = null } = {}) {
  const existing = await getVariable(environmentId, key);
  if (!existing) throw fail(404, 'NOT_FOUND', `There is no variable named ${key} on this environment.`);
  const target = newKey === undefined || newKey === null ? key : String(newKey);
  if (target !== key) {
    refuseInvalidKey(target);
    if (await getVariable(environmentId, target)) throw fail(409, 'VARIABLE_EXISTS', `A variable named ${target} already exists on this environment.`);
  }
  const isSecret = nextSecrecy({ key: target, existing, asked: secret });
  if (target !== key && existing.value != null) browserSettingValue(target, existing.value);
  if (target === key && isSecret === existing.is_secret) return existing;
  // Encrypt in the same statement that drops the readable copy.
  const encrypted = isSecret && !existing.is_secret ? encrypt(existing.value ?? '') : null;
  await query(
    `UPDATE environment_variables
     SET key = $3,
         is_secret = $4,
         value_encrypted = CASE WHEN $5::text IS NOT NULL THEN $5 ELSE value_encrypted END,
         value_plain = CASE WHEN $4 THEN NULL ELSE value_plain END,
         updated_at = NOW(), updated_by = $6
     WHERE environment_id = $1 AND key = $2`,
    [environmentId, key, target, isSecret, encrypted, userId]
  );
  return getVariable(environmentId, target);
}

export async function deleteVariable(environmentId, key) {
  await query(
    'DELETE FROM environment_variables WHERE environment_id = $1 AND key = $2',
    [environmentId, key]
  );
}

// `undecryptable` lists the secrets whose stored value could not be decrypted (the
// encryption key changed, the row is corrupt). They are left out of `variables` rather
// than resolved to '': an empty password typed into a login form is a wrong test, not a
// missing one.
export async function resolveVariablesDetailed(environmentId) {
  const { rows } = await query(
    'SELECT key, value_plain, value_encrypted, is_secret FROM environment_variables WHERE environment_id = $1',
    [environmentId]
  );
  return decryptRows(rows);
}

export function decryptRows(rows, decryptFn = decrypt) {
  const variables = {};
  const undecryptable = [];
  // Names of the secret ones: a browser run that would carry one is for owners and admins
  // (lib/browserRunSecrets.js).
  const secretKeys = [];
  for (const row of rows) {
    if (row.is_secret) {
      secretKeys.push(row.key);
      try { variables[row.key] = decryptFn(row.value_encrypted); }
      catch { undecryptable.push(row.key); }
    } else {
      variables[row.key] = row.value_plain ?? '';
    }
  }
  return { variables, undecryptable, secretKeys };
}

export async function resolveVariables(environmentId) {
  const { variables, undecryptable } = await resolveVariablesDetailed(environmentId);
  if (undecryptable.length) {
    throw Object.assign(new Error(`Secret variable ${undecryptable.join(', ')} could not be decrypted. Enter its value again on the environment page.`), { code: 'SECRET_DECRYPT_FAILED', keys: undecryptable });
  }
  return variables;
}
