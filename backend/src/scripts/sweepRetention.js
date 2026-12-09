import { sweepRetention } from '../services/retentionService.js';
import { closePool } from '../db/connection.js';

const dryRun = process.argv.includes('--dry-run');
const summary = await sweepRetention({ dryRun });
console.log(JSON.stringify({ dryRun, summary }, null, 2));
await closePool();
