import fs from 'node:fs/promises';
import path from 'node:path';
import { Pool } from 'pg';
import type { Env } from '../config/env';

export async function migrate(env: Env): Promise<string[]> {
  const pool = new Pool({
    connectionString: env.DATABASE_URL,
    ssl: env.PGSSL === 'true' ? true : undefined,
  });
  const directory = path.resolve(process.cwd(), 'migrations');
  const files = (await fs.readdir(directory))
    .filter((file) => file.endsWith('.sql'))
    .sort();

  await pool.query(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
       name TEXT PRIMARY KEY,
       applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
     )`,
  );

  const applied: string[] = [];
  for (const file of files) {
    const existing = await pool.query(
      'SELECT 1 FROM schema_migrations WHERE name = $1',
      [file],
    );
    if (existing.rowCount) {
      continue;
    }
    const sql = await fs.readFile(path.join(directory, file), 'utf8');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(sql);
      await client.query(
        'INSERT INTO schema_migrations (name) VALUES ($1)',
        [file],
      );
      await client.query('COMMIT');
      applied.push(file);
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
  await pool.end();
  return applied;
}
