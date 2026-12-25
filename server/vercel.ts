// The live site's API: one Vercel function that answers every /api address.
import login from '../supabase/login.json' with { type: 'json' };
import { createApp } from './app.ts';
import { supabaseDb } from './supabase.ts';

const { DATABASE_PASSWORD, ADMIN_PASSWORD } = process.env;
if (!DATABASE_PASSWORD) throw new Error('DATABASE_PASSWORD is not set in Vercel. Run: npm run new-database-password');

export default createApp({
  db: supabaseDb(login, DATABASE_PASSWORD),
  adminPassword: ADMIN_PASSWORD,
  trustProxy: true,
});
