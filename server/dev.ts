// The server for working on the app on your own computer. The live site uses vercel.ts.
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { createApp } from './app.ts';
import { localDb } from './local-db.ts';

const root = path.resolve(import.meta.dirname, '..');
const envFile = path.join(root, '.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);
const { ADMIN_PASSWORD, DATA_DIR = path.join(root, 'data') } = process.env;

mkdirSync(DATA_DIR, { recursive: true });
const db = await localDb(path.join(DATA_DIR, 'postgres'));
const server = createApp({ db, adminPassword: ADMIN_PASSWORD }).listen(1690, '127.0.0.1', (error) => {
  if (error) throw error;
  console.log('API ready. Open http://localhost:5173');
  if (!ADMIN_PASSWORD) console.log('To sign in as an admin, copy .env.example to .env, choose a password and restart.');
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    server.closeAllConnections();
    server.close(() => void db.close().then(() => process.exit(0)));
  });
}
