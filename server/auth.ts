import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Request, Response } from 'express';
import type { Db } from './db.ts';
import { HttpError } from './errors.ts';

const COOKIE = 'orbit_admin';
const LOGIN_DAYS = 30;
const MAX_FAILURES = 10;

/**
 * One shared admin password, taken from the server's settings. Logins are stored
 * hashed with the password as key, so changing it signs every admin out.
 */
export function createAuth(db: Db, adminPassword: string | undefined) {
  const hash = (value: string) => createHmac('sha256', adminPassword ?? '').update(value);

  const tokenFrom = (req: Request): string | undefined =>
    req.headers.cookie
      ?.split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith(`${COOKIE}=`))
      ?.slice(COOKIE.length + 1);

  return {
    async isAdmin(req: Request): Promise<boolean> {
      const token = tokenFrom(req);
      if (!token || !adminPassword) return false;
      const rows = await db.query('select 1 from debrief.logins where "tokenHash" = $1 and "expiresAt" > now()', [
        hash(token).digest('hex'),
      ]);
      return rows.length > 0;
    },

    async login(req: Request, res: Response) {
      if (!adminPassword) {
        throw new HttpError(409, 'No admin password is set. Add ADMIN_PASSWORD to the server settings and redeploy.');
      }
      const address = req.ip ?? '';
      await db.query(`delete from debrief."loginFailures" where "at" < now() - interval '5 minutes'`);
      const [failures] = await db.query<{ count: number }>(
        'select count(*)::int as count from debrief."loginFailures" where "address" = $1',
        [address],
      );
      if (failures!.count >= MAX_FAILURES) {
        throw new HttpError(429, 'Too many wrong passwords. Try again in 5 minutes.');
      }

      const guess = typeof req.body.password === 'string' ? req.body.password : '';
      if (!timingSafeEqual(hash(guess).digest(), hash(adminPassword).digest())) {
        await db.query('insert into debrief."loginFailures" ("address") values ($1)', [address]);
        throw new HttpError(403, 'Wrong password.');
      }
      await db.query('delete from debrief."loginFailures" where "address" = $1', [address]);

      const token = randomBytes(32).toString('hex');
      await db.query('delete from debrief.logins where "expiresAt" < now()');
      await db.query(
        `insert into debrief.logins ("tokenHash", "expiresAt") values ($1, now() + make_interval(days => $2))`,
        [hash(token).digest('hex'), LOGIN_DAYS],
      );
      res.cookie(COOKIE, token, {
        httpOnly: true,
        sameSite: 'strict',
        secure: req.secure,
        maxAge: LOGIN_DAYS * 24 * 60 * 60 * 1000,
      });
    },

    async logout(req: Request, res: Response) {
      const token = tokenFrom(req);
      if (token) await db.query('delete from debrief.logins where "tokenHash" = $1', [hash(token).digest('hex')]);
      res.clearCookie(COOKIE);
    },
  };
}
