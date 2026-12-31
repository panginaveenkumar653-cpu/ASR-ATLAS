import { Kysely, PostgresDialect } from 'kysely';
import { Pool } from 'pg';
import type { Env } from '../config/env';

export interface Database {
  mandals: {
    id: number;
  };
  gram_panchayats: {
    id: number;
    mandal_id: number | null;
  };
  users: {
    id: number;
    email: string;
    full_name: string;
    password_hash: string;
    role_id: number;
    is_active: boolean;
    token_version: number;
  };
}

export function createKysely(env: Env): Kysely<Database> {
  const pool = new Pool({
    connectionString: env.DATABASE_URL,
    ssl: env.PGSSL === 'true' ? true : undefined,
  });
  return new Kysely<Database>({
    dialect: new PostgresDialect({ pool }),
  });
}
