import { fileURLToPath } from 'url';
import { decryptWithKey, encryptWithKey } from '../lib/crypto.js';
import { query, closePool } from '../db/connection.js';

export function reencryptValue(oldKeyHex, newKeyHex, storedValue) {
  const plaintext = decryptWithKey(storedValue, Buffer.from(oldKeyHex, 'hex'));
  return encryptWithKey(plaintext, Buffer.from(newKeyHex, 'hex'));
}

async function main() {
  const args = process.argv.slice(2);
  const getArg = (flag) => { const i = args.indexOf(flag); return i !== -1 ? args[i + 1] : null; };
  const oldKeyHex = getArg('--old-key');
  const newKeyHex = getArg('--new-key');
  if (!oldKeyHex || !newKeyHex) {
    console.error('Usage: node src/scripts/rotateEncryptionKey.js --old-key <hex> --new-key <hex>');
    process.exit(1);
  }

  const { rows: envVars } = await query(
    `SELECT id, value_encrypted FROM environment_variables WHERE is_secret = true AND value_encrypted IS NOT NULL`
  );
  for (const row of envVars) {
    const reencrypted = reencryptValue(oldKeyHex, newKeyHex, row.value_encrypted);
    await query('UPDATE environment_variables SET value_encrypted = $1 WHERE id = $2', [reencrypted, row.id]);
  }
  console.log(`Re-encrypted ${envVars.length} environment_variables row(s).`);

  const { rows: datasetRows } = await query(
    `SELECT id, password_encrypted FROM dataset_rows WHERE password_encrypted IS NOT NULL`
  );
  for (const row of datasetRows) {
    const reencrypted = reencryptValue(oldKeyHex, newKeyHex, row.password_encrypted);
    await query('UPDATE dataset_rows SET password_encrypted = $1 WHERE id = $2', [reencrypted, row.id]);
  }
  console.log(`Re-encrypted ${datasetRows.length} dataset_rows row(s).`);

  await closePool();
}

const isMainModule = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMainModule) {
  main().catch((err) => { console.error('Rotation failed:', err.message); process.exit(1); });
}
