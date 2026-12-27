import pg from 'pg';
import { config } from '../config.js';

const { Pool } = pg;

let pool;

export function getPool() {
  if (!pool) {
    pool = new Pool({ connectionString: config.databaseUrl });
    // pg emits 'error' on idle client disconnect; without a handler Node crashes.
    pool.on('error', (err) => {
      console.error('pg pool idle client error:', err.message);
    });
  }
  return pool;
}

export async function query(text, params = []) {
  const client = await getPool().connect();
  try {
    return await client.query(text, params);
  } finally {
    client.release();
  }
}

/** Again when the database ended the work because two were waiting for each other (a delete while a batch
 * is still being sent out): nothing of it was written, and the other one is through by then. */
export async function retryDeadlock(fn, tries = 4) {
  for (let i = 1; ; i++) {
    try { return await fn(); } catch (err) { if (err.code !== '40P01' || i >= tries) throw err; await new Promise(r => setTimeout(r, 50 * i)); }
  }
}

export async function withTransaction(fn) {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function closePool() {
  if (pool) {
    await pool.end();
    pool = null;
  }
}
