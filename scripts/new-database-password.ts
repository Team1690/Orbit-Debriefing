// Gives the app's database login (debrief_app) a new random password.
//
// The password goes straight to Vercel and is never shown or saved anywhere else.
// What is left to run on Supabase is a statement with its scrambled form, from
// which the password can't be worked out.
import { spawnSync } from 'node:child_process';
import { createHash, createHmac, pbkdf2Sync, randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import path from 'node:path';

/** The form Postgres itself stores, as described in RFC 5803. */
export function scramVerifier(password: string, salt = randomBytes(16), iterations = 4096): string {
  const salted = pbkdf2Sync(password, salt, iterations, 32, 'sha256');
  const hmac = (text: string) => createHmac('sha256', salted).update(text).digest();
  const storedKey = createHash('sha256').update(hmac('Client Key')).digest('base64');
  const serverKey = hmac('Server Key').toString('base64');
  return `SCRAM-SHA-256$${iterations}:${salt.toString('base64')}$${storedKey}:${serverKey}`;
}

if (import.meta.main) {
  const project = path.resolve(import.meta.dirname, '..');
  const password = randomBytes(32).toString('base64url');
  const saved = spawnSync(
    'npx --yes vercel env add DATABASE_PASSWORD --environment production --sensitive --force --yes',
    { cwd: project, input: password, stdio: ['pipe', 'inherit', 'inherit'], shell: true },
  );
  if (saved.status !== 0) {
    console.error('\nVercel did not save the password, so nothing changed. Run "npx vercel login" and try again.');
    process.exit(1);
  }
  const file = path.join(project, '.vercel/database-login.sql');
  writeFileSync(file, `alter role debrief_app with login password '${scramVerifier(password)}';\n`);
  console.log(`
The new password is saved in Vercel. Two steps are left:
  1. Run the statement in .vercel/database-login.sql on Supabase (SQL Editor).
  2. Put the site online again: npx vercel deploy --prod`);
}
