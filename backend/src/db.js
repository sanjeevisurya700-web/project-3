import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const here = path.dirname(fileURLToPath(import.meta.url));
const url = process.env.DATABASE_URL || '';
const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);

// Supabase (and most hosted Postgres) requires TLS; local Docker Postgres does not.
export const pool = new pg.Pool({
  connectionString: url,
  ssl: local ? false : { rejectUnauthorized: false },
  max: 5,
});

export async function initDb() {
  const sql = fs.readFileSync(path.join(here, '../../database/schema.sql'), 'utf8');
  await pool.query(sql);
}
