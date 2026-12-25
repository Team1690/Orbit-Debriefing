import express, { type NextFunction, type Request, type Response } from 'express';
import { buildModel } from '../shared/model.ts';
import { STATUSES, type AppData, type Category, type Goal, type Note, type Session } from '../shared/types.ts';
import { createAuth } from './auth.ts';
import type { Db } from './db.ts';
import { HttpError } from './errors.ts';

const MAX_PENDING_SUGGESTIONS = 300;
const GONE = 'That no longer exists. It may have been deleted.';

const TABLES = ['topics', 'goals', 'categories', 'sessions', 'notes', 'permanentNotes', 'suggestions'] as const;
type Table = (typeof TABLES)[number];
type Row = Record<string, string | number | boolean | null>;

/** Columns from an earlier version that the app no longer shows. Old text in them is kept, but not sent out. */
const RETIRED_COLUMNS = `array['description', 'suggestedBy', 'author']`;

export interface AppOptions {
  db: Db;
  adminPassword?: string;
  /** Set when a proxy in front of the server reports the visitor's real address. */
  trustProxy?: boolean;
}

function text(value: unknown, label: string, max: number, required = false): string {
  const result = typeof value === 'string' ? value.trim() : '';
  if (required && !result) throw new HttpError(400, `${label} is required.`);
  if (result.length > max) throw new HttpError(400, `${label} is too long (${max} characters at most).`);
  // Postgres text cannot hold this character.
  if (result.includes('\0')) throw new HttpError(400, `${label} has a character that can't be saved.`);
  return result;
}

function dateOf(value: unknown): string {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const parsed = new Date(`${value}T00:00:00Z`);
    if (!Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value)) return value;
  }
  throw new HttpError(400, 'Choose a valid date.');
}

/** The team's date. The server's own clock runs on UTC. */
const today = (): string => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jerusalem' });

export function createApp({ db, adminPassword, trustProxy }: AppOptions) {
  const app = express();
  app.disable('x-powered-by');
  if (trustProxy) app.set('trust proxy', 1);
  const auth = createAuth(db, adminPassword);

  const find = async <T>(table: Table, value: unknown): Promise<T> => {
    const id = Number(value);
    const valid = Number.isInteger(id) && id > 0 && id < 2 ** 31;
    const [row] = valid ? await db.query<T>(`select * from debrief."${table}" where "id" = $1`, [id]) : [];
    if (!row) throw new HttpError(404, GONE);
    return row;
  };
  const insert = async (table: Table, row: Row): Promise<number> => {
    const columns = Object.keys(row).map((key) => `"${key}"`).join(', ');
    const values = Object.keys(row).map((_, i) => `$${i + 1}`).join(', ');
    const [created] = await db.query<{ id: number }>(
      `insert into debrief."${table}" (${columns}) values (${values}) returning "id"`,
      Object.values(row),
    );
    return created!.id;
  };
  const update = async (table: Table, id: number, row: Row) => {
    const sets = Object.keys(row).map((key, i) => `"${key}" = $${i + 2}`).join(', ');
    if (sets) await db.query(`update debrief."${table}" set ${sets} where "id" = $1`, [id, ...Object.values(row)]);
  };

  /** A category from the request, checked to belong to the topic. */
  const categoryIn = async (topicId: number, value: unknown): Promise<number | null> => {
    if (value === null || value === undefined || value === '') return null;
    const category = await find<Category>('categories', value);
    if (category.topicId !== topicId) throw new HttpError(400, 'That category belongs to another topic.');
    return category.id;
  };
  const noteText = (value: unknown) => text(value, 'The note', 500, true);
  const goalText = (value: unknown) => text(value, 'The goal', 500, true);
  const resolveText = (value: unknown) => text(value, 'The resolve', 1000);
  const debriefing = async (id: unknown): Promise<Session> => {
    const session = await find<Session & { type: string }>('sessions', id);
    if (session.type !== 'debriefing') throw new HttpError(404, GONE);
    return session;
  };

  /** A route that changes something. The database itself counts the change; see debrief.version. */
  const saves = (change: (req: Request) => Promise<object | void>) => async (req: Request, res: Response) => {
    const result = await change(req);
    res.status(req.method === 'POST' ? 201 : 200).json(result ?? {});
  };

  const api = express.Router();
  api.use(express.json({ limit: '100kb' }));
  api.use((req, res, next) => {
    req.body ??= {};
    res.set('Cache-Control', 'private, no-cache');
    next();
  });

  // ---- Open to everyone ----

  /** Everything in one query, so a screen never shows half of a change. */
  const ORDER: Record<string, string> = { reviews: '"noteId", "sessionId"', goalMarks: '"goalId", "sessionId"' };
  const everything = `select ${[...TABLES, 'reviews', 'goalMarks']
    .map((table) => {
      const rows = `json_agg(to_jsonb(t) - ${RETIRED_COLUMNS} order by ${ORDER[table] ?? '"id"'})`;
      // Briefings from an earlier version are kept, but no longer shown.
      const only = table === 'sessions' ? `where "type" = 'debriefing'` : '';
      return `(select coalesce(${rows}, '[]') from debrief."${table}" t ${only}) as "${table}"`;
    })
    .join(', ')}, (select "number" from debrief.version) as "version"`;
  type Everything = Omit<AppData, 'isAdmin'>;

  api.get('/data', async (req, res) => {
    const [isAdmin, rows] = await Promise.all([auth.isAdmin(req), db.query<Everything>(everything)]);
    const data: AppData = { ...rows[0]!, isAdmin };
    if (!isAdmin) data.suggestions = [];
    res.json(data);
  });

  /** Asked by every open screen every few seconds, so the host may reuse an answer for a moment. */
  api.get('/version', async (_req, res) => {
    const [row] = await db.query<{ number: number }>('select "number" from debrief.version');
    res.set('Cache-Control', 'public, max-age=0, s-maxage=2').json({ version: row!.number });
  });

  api.post('/login', async (req, res) => {
    await auth.login(req, res);
    res.json({});
  });
  api.post('/logout', async (req, res) => {
    await auth.logout(req, res);
    res.json({});
  });

  api.post(
    '/sessions/:id/suggestions',
    saves(async (req) => {
      const session = await debriefing(req.params.id);
      const [pending] = await db.query<{ count: number }>(
        'select count(*)::int as count from debrief.suggestions where "sessionId" = $1',
        [session.id],
      );
      if (pending!.count >= MAX_PENDING_SUGGESTIONS) {
        throw new HttpError(429, 'This debriefing has too many suggestions waiting. Ask an admin to go through them.');
      }
      await insert('suggestions', {
        sessionId: session.id,
        categoryId: await categoryIn(session.topicId, req.body.categoryId),
        title: noteText(req.body.title),
      });
    }),
  );

  // ---- Admins only: every route below this line ----

  api.use(async (req, _res, next) => {
    if (!(await auth.isAdmin(req))) throw new HttpError(401, 'Only admins can do this. Sign in as an admin first.');
    next();
  });

  api.post(
    '/topics',
    saves(async (req) => ({
      id: await insert('topics', { name: text(req.body.name, 'A name', 100, true) }),
    })),
  );
  api.patch(
    '/topics/:id',
    saves(async (req) => {
      const { id } = await find<{ id: number }>('topics', req.params.id);
      await update('topics', id, { name: text(req.body.name, 'A name', 100, true) });
    }),
  );

  api.post(
    '/topics/:id/goals',
    saves(async (req) => {
      const topic = await find<{ id: number }>('topics', req.params.id);
      return { id: await insert('goals', { topicId: topic.id, title: goalText(req.body.title) }) };
    }),
  );
  api.patch(
    '/goals/:id',
    saves(async (req) => {
      const { id } = await find<Goal>('goals', req.params.id);
      await update('goals', id, { title: goalText(req.body.title) });
    }),
  );

  /** Says how a goal went in one debriefing, what to do about it, or both. */
  api.put(
    '/goals/:id/mark',
    saves(async (req) => {
      const goal = await find<Goal>('goals', req.params.id);
      const session = await debriefing(req.body.sessionId);
      if (session.topicId !== goal.topicId) throw new HttpError(400, 'That debriefing belongs to another topic.');
      const row: Row = {};
      if ('accomplished' in req.body) {
        const { accomplished } = req.body;
        if (accomplished !== null && typeof accomplished !== 'boolean') {
          throw new HttpError(400, 'Choose whether the goal was accomplished.');
        }
        row.accomplished = accomplished;
      }
      if ('resolve' in req.body) row.resolve = resolveText(req.body.resolve);
      const columns = Object.keys(row);
      if (!columns.length) throw new HttpError(400, 'Choose whether the goal was accomplished.');
      await db.query(
        `insert into debrief."goalMarks" ("goalId", "sessionId", ${columns.map((c) => `"${c}"`).join(', ')})
         values ($1, $2, ${columns.map((_, i) => `$${i + 3}`).join(', ')})
         on conflict ("goalId", "sessionId") do update set ${columns.map((c) => `"${c}" = excluded."${c}"`).join(', ')}`,
        [goal.id, session.id, ...Object.values(row)],
      );
    }),
  );

  api.post(
    '/topics/:id/categories',
    saves(async (req) => {
      const topic = await find<{ id: number }>('topics', req.params.id);
      return { id: await insert('categories', { topicId: topic.id, name: text(req.body.name, 'A name', 60, true) }) };
    }),
  );
  api.patch(
    '/categories/:id',
    saves(async (req) => {
      const { id } = await find<Category>('categories', req.params.id);
      await update('categories', id, { name: text(req.body.name, 'A name', 60, true) });
    }),
  );

  api.post(
    '/topics/:id/sessions',
    saves(async (req) => {
      const topic = await find<{ id: number }>('topics', req.params.id);
      const id = await insert('sessions', {
        topicId: topic.id,
        type: 'debriefing',
        title: text(req.body.title, 'A title', 100, true),
        date: dateOf(req.body.date),
      });
      return { id };
    }),
  );
  api.patch(
    '/sessions/:id',
    saves(async (req) => {
      const { id } = await debriefing(req.params.id);
      const row: Row = {};
      if ('title' in req.body) row.title = text(req.body.title, 'A title', 100, true);
      if ('date' in req.body) row.date = dateOf(req.body.date);
      await update('sessions', id, row);
    }),
  );

  api.post(
    '/topics/:id/notes',
    saves(async (req) => {
      const topic = await find<{ id: number }>('topics', req.params.id);
      const session = req.body.sessionId == null ? null : await debriefing(req.body.sessionId);
      if (session && session.topicId !== topic.id) {
        throw new HttpError(400, 'That debriefing belongs to another topic.');
      }
      const id = await insert('notes', {
        topicId: topic.id,
        sessionId: session?.id ?? null,
        categoryId: await categoryIn(topic.id, req.body.categoryId),
        title: noteText(req.body.title),
        date: today(),
      });
      return { id };
    }),
  );
  api.patch(
    '/notes/:id',
    saves(async (req) => {
      const note = await find<Note>('notes', req.params.id);
      const row: Row = {};
      if ('title' in req.body) row.title = noteText(req.body.title);
      if ('resolve' in req.body) row.resolve = resolveText(req.body.resolve);
      if ('categoryId' in req.body) row.categoryId = await categoryIn(note.topicId, req.body.categoryId);
      await update('notes', note.id, row);
    }),
  );

  /** Marks a note improved, partially improved or not improved in one debriefing; null clears the mark. */
  api.put(
    '/notes/:id/review',
    saves(async (req) => {
      const note = await find<Note>('notes', req.params.id);
      const session = await debriefing(req.body.sessionId);
      const { status } = req.body;
      if (status !== null && !STATUSES.includes(status)) throw new HttpError(400, 'Choose how much this improved.');
      const sessions = [session];
      if (note.sessionId !== null) sessions.push(await debriefing(note.sessionId));
      const model = buildModel({
        topics: [], goals: [], goalMarks: [], categories: [], permanentNotes: [], reviews: [], sessions, notes: [note],
      });
      if (session.topicId !== note.topicId || !model.existsBefore(note, session)) {
        throw new HttpError(400, 'A note can only be marked in a later debriefing of its own topic.');
      }
      if (status === null) {
        await db.query('delete from debrief.reviews where "noteId" = $1 and "sessionId" = $2', [note.id, session.id]);
      } else {
        await db.query(
          `insert into debrief.reviews ("noteId", "sessionId", "status") values ($1, $2, $3)
           on conflict ("noteId", "sessionId") do update set "status" = excluded."status"`,
          [note.id, session.id, status],
        );
      }
    }),
  );

  api.post(
    '/permanent-notes',
    saves(async (req) => {
      const topicId = req.body.topicId == null ? null : (await find<{ id: number }>('topics', req.body.topicId)).id;
      return { id: await insert('permanentNotes', { topicId, title: noteText(req.body.title) }) };
    }),
  );
  api.patch(
    '/permanent-notes/:id',
    saves(async (req) => {
      const { id } = await find<{ id: number }>('permanentNotes', req.params.id);
      await update('permanentNotes', id, { title: noteText(req.body.title) });
    }),
  );

  /** Turns a suggestion into a real note, with any edits the admin made on the way. */
  api.post(
    '/suggestions/:id/approve',
    saves(async (req) => {
      const suggestion = await find<Row & { sessionId: number }>('suggestions', req.params.id);
      const session = await debriefing(suggestion.sessionId);
      const body = { ...suggestion, ...req.body };
      const title = noteText(body.title);
      const categoryId = await categoryIn(session.topicId, body.categoryId);
      // One statement, so two admins approving at once can't create the note twice.
      const created = await db.query(
        `with taken as (delete from debrief.suggestions where "id" = $1 returning "sessionId")
         insert into debrief.notes ("topicId", "sessionId", "categoryId", "title", "date")
         select $2, "sessionId", $3, $4, $5 from taken returning "id"`,
        [suggestion.id, session.topicId, categoryId, title, today()],
      );
      if (!created.length) throw new HttpError(404, 'Someone already went through this suggestion.');
    }),
  );

  for (const table of TABLES) {
    const route = table === 'permanentNotes' ? 'permanent-notes' : table;
    api.delete(
      `/${route}/:id`,
      saves(async (req) => {
        const { id } = await find<{ id: number }>(table, req.params.id);
        await db.query(`delete from debrief."${table}" where "id" = $1`, [id]);
      }),
    );
  }

  api.use(() => {
    throw new HttpError(404, 'Not found.');
  });
  app.use('/api', api);

  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof HttpError) {
      res.status(error.status).json({ error: error.message });
      return;
    }
    const status = (error as { status?: number }).status;
    if (status && status >= 400 && status < 500) {
      res.status(status).json({ error: 'That request could not be read.' });
      return;
    }
    console.error(error);
    res.status(500).json({ error: 'Something went wrong on the server. Nothing was saved.' });
  });

  return app;
}
