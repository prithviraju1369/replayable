// One-off: Figma tokens from before they were encrypted sit in projects.figma_token as plain
// text. This encrypts each into projects.figma_token_encrypted and empties the plain
// column. The backend does the same when it starts, so this is for doing it at once, or
// for checking that nothing is left. Safe to run again. --dry-run only counts.
//   npm run encrypt:figma -w @replayable/backend -- --dry-run     (reads ../.env)
//   node src/scripts/encryptFigmaTokens.js                          (environment already set)
import { query, closePool } from '../db/connection.js';
import { encryptPlainFigmaTokens } from '../services/projectService.js';

const dryRun = process.argv.includes('--dry-run');
const result = await encryptPlainFigmaTokens({ dryRun });
const { rows: [left] } = await query(`SELECT COUNT(*)::int AS n FROM projects WHERE figma_token IS NOT NULL`);
console.log(`${dryRun ? '[dry run] would encrypt' : 'Encrypted'} ${result.encrypted} Figma token(s); ${dryRun ? 'would empty' : 'emptied'} ${result.cleared} plain value(s) that were already encrypted or blank. Plain tokens left: ${left.n}.`);
await closePool();
