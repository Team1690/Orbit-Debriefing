import { attachDatabasePool } from '@vercel/functions';
import pg from 'pg';
import type { Db } from './db.ts';
import { SUPABASE_CA } from './supabase-ca.ts';

export interface SupabaseLogin {
  host: string;
  port: number;
  user: string;
  database: string;
}

export function supabaseDb(login: SupabaseLogin, password: string): Db {
  const pool = new pg.Pool({
    ...login,
    password,
    ssl: { ca: SUPABASE_CA },
    max: 5,
    connectionTimeoutMillis: 10_000,
  });
  // Without a listener, a dropped idle connection would crash the whole function.
  pool.on('error', (error) => console.error('Idle database connection failed:', error.message));
  attachDatabasePool(pool);
  return {
    query: async <T>(sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows as T[],
  };
}
