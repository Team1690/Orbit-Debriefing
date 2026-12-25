import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import type { Db } from './db.ts';

const MIGRATIONS = path.resolve(import.meta.dirname, '../supabase/migrations');

/** Postgres inside this process, for tests and for working on the app. Without a folder it lives in memory. */
export async function localDb(folder?: string): Promise<Db & { close(): Promise<void> }> {
  const pglite = await PGlite.create(folder);
  await pglite.exec('create table if not exists public.migrations (name text primary key)');
  for (const name of readdirSync(MIGRATIONS).sort()) {
    const done = await pglite.query('select 1 from public.migrations where name = $1', [name]);
    if (done.rows.length) continue;
    await pglite.exec(readFileSync(path.join(MIGRATIONS, name), 'utf8'));
    await pglite.query('insert into public.migrations values ($1)', [name]);
  }
  // Same restricted role as the live site, so a missing permission shows up here first.
  await pglite.exec('set role debrief_app');
  return {
    query: async <T>(sql: string, params: unknown[] = []) => (await pglite.query<T>(sql, params)).rows,
    close: () => pglite.close(),
  };
}
