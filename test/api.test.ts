import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import type { AppData } from '../shared/types.ts';
import { createApp } from '../server/app.ts';
import { localDb } from '../server/local-db.ts';

const PASSWORD = 'test-only-password';

/** Starts a server on its own empty in-memory database. */
async function start(adminPassword?: string) {
  const db = await localDb();
  const server: Server = await new Promise((resolve) => {
    const s = createApp({ db, adminPassword }).listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  const client = () => {
    let cookie = '';
    return async (method: string, url: string, body?: object, headers: Record<string, string> = {}) => {
      const response = await fetch(base + url, {
        method,
        headers: { cookie, ...(body && { 'Content-Type': 'application/json' }), ...headers },
        body: body && JSON.stringify(body),
      });
      const set = response.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0]!;
      return { status: response.status, body: await response.json(), setCookie: set };
    };
  };
  const stop = async () => {
    server.closeAllConnections();
    server.close();
    await db.close();
  };
  return { client, db, stop };
}

type Client = ReturnType<Awaited<ReturnType<typeof start>>['client']>;
let app: Awaited<ReturnType<typeof start>>;
let admin: Client;
let user: Client;
const dataOf = async (c: Client) => (await c('GET', '/data')).body as AppData;
const create = async (url: string, body: object): Promise<number> => {
  const result = await admin('POST', url, body);
  assert.equal(result.status, 201, JSON.stringify(result.body));
  return result.body.id;
};
const newTopic = () => create('/topics', { name: 'Topic' });
const newDebriefing = (topicId: number, date = '2026-01-01') =>
  create(`/topics/${topicId}/sessions`, { title: 'D', date });

before(async () => {
  app = await start(PASSWORD);
  admin = app.client();
  user = app.client();
  const login = await admin('POST', '/login', { password: PASSWORD });
  assert.equal(login.status, 200);
  assert.match(login.setCookie ?? '', /HttpOnly/);
  assert.match(login.setCookie ?? '', /SameSite=Strict/);
});
after(() => app.stop());

test('without the password, every change except a suggestion is refused', async () => {
  const topicId = await newTopic();
  const sessionId = await newDebriefing(topicId);
  const noteId = await create(`/topics/${topicId}/notes`, { title: 'N' });
  const categoryId = await create(`/topics/${topicId}/categories`, { name: 'C' });
  const permanentId = await create('/permanent-notes', { title: 'P' });
  const goalId = await create(`/topics/${topicId}/goals`, { title: 'G' });
  await user('POST', `/sessions/${sessionId}/suggestions`, { title: 'S' });
  const suggestionId = (await dataOf(admin)).suggestions[0]!.id;
  const beforeData = await dataOf(admin);

  const attempts: [string, string, object?][] = [
    ['POST', '/topics', { name: 'X' }],
    ['PATCH', `/topics/${topicId}`, { name: 'X' }],
    ['POST', `/topics/${topicId}/goals`, { title: 'X' }],
    ['PATCH', `/goals/${goalId}`, { title: 'X' }],
    ['PUT', `/goals/${goalId}/mark`, { sessionId, accomplished: true }],
    ['DELETE', `/goals/${goalId}`],
    ['POST', `/topics/${topicId}/categories`, { name: 'X' }],
    ['PATCH', `/categories/${categoryId}`, { name: 'X' }],
    ['POST', `/topics/${topicId}/sessions`, { title: 'X', date: '2026-01-01' }],
    ['PATCH', `/sessions/${sessionId}`, { title: 'X' }],
    ['POST', `/topics/${topicId}/notes`, { title: 'X' }],
    ['PATCH', `/notes/${noteId}`, { title: 'X' }],
    ['PUT', `/notes/${noteId}/review`, { sessionId, status: 'improved' }],
    ['POST', '/permanent-notes', { title: 'X' }],
    ['PATCH', `/permanent-notes/${permanentId}`, { title: 'X' }],
    ['POST', `/suggestions/${suggestionId}/approve`],
    ['DELETE', `/topics/${topicId}`],
    ['DELETE', `/categories/${categoryId}`],
    ['DELETE', `/sessions/${sessionId}`],
    ['DELETE', `/notes/${noteId}`],
    ['DELETE', `/permanent-notes/${permanentId}`],
    ['DELETE', `/suggestions/${suggestionId}`],
  ];
  for (const [method, url, body] of attempts) {
    assert.equal((await user(method, url, body)).status, 401, `${method} ${url}`);
  }
  assert.equal((await user('GET', '/data', undefined, { cookie: 'orbit_admin=forged' })).body.isAdmin, false);
  assert.deepEqual(await dataOf(admin), beforeData);
});

test('users see notes but not suggestions; approving turns one into a note', async () => {
  const topicId = await newTopic();
  const sessionId = await newDebriefing(topicId);
  const sent = await user('POST', `/sessions/${sessionId}/suggestions`, { title: 'Label cables' });
  assert.equal(sent.status, 201);
  assert.deepEqual((await dataOf(user)).suggestions, []);

  const suggestion = (await dataOf(admin)).suggestions.find((s) => s.sessionId === sessionId)!;
  assert.equal(suggestion.title, 'Label cables');
  assert.equal((await admin('POST', `/suggestions/${suggestion.id}/approve`, { title: 'Label every cable' })).status, 201);
  assert.equal((await admin('POST', `/suggestions/${suggestion.id}/approve`)).status, 404, 'cannot approve twice');

  const after = await dataOf(user);
  const note = after.notes.find((n) => n.sessionId === sessionId)!;
  assert.equal(note.title, 'Label every cable');
});

test('text from the old description and name fields is kept but not sent out', async () => {
  const topicId = await newTopic();
  const id = await create(`/topics/${topicId}/notes`, { title: 'N' });
  await app.db.query('update debrief.notes set "description" = $2, "suggestedBy" = $3 where "id" = $1', [id, 'Old', 'Noa']);
  await admin('PATCH', `/notes/${id}`, { title: 'N2' });
  const sent = (await dataOf(admin)).notes.find((n) => n.id === id)!;
  assert.deepEqual(Object.keys(sent).sort(), ['categoryId', 'date', 'id', 'resolve', 'sessionId', 'title', 'topicId']);
  const [stored] = await app.db.query('select "title", "description" from debrief.notes where "id" = $1', [id]);
  assert.deepEqual(stored, { title: 'N2', description: 'Old' });
});

test('changing one part of a note leaves the rest alone', async () => {
  const topicId = await newTopic();
  const categoryId = await create(`/topics/${topicId}/categories`, { name: 'C' });
  const id = await create(`/topics/${topicId}/notes`, { title: 'N', categoryId });
  const saved = async () => (await dataOf(user)).notes.find((n) => n.id === id)!;
  await admin('PATCH', `/notes/${id}`, { title: 'N2' });
  assert.equal((await saved()).categoryId, categoryId);
  await admin('PATCH', `/notes/${id}`, { resolve: ' Do it ' });
  await admin('PATCH', `/notes/${id}`, { categoryId: null });
  const { title, resolve, categoryId: category } = await saved();
  assert.deepEqual([title, resolve, category], ['N2', 'Do it', null]);
  assert.equal((await admin('PATCH', `/notes/${id}`, { resolve: 'x'.repeat(1001) })).status, 400);
  await admin('PATCH', `/notes/${id}`, { resolve: '' });
  assert.equal((await saved()).resolve, '', 'a resolve can be cleared');
});

test('a deleted suggestion never becomes a note', async () => {
  const topicId = await newTopic();
  const sessionId = await newDebriefing(topicId);
  await user('POST', `/sessions/${sessionId}/suggestions`, { title: 'No' });
  const { id } = (await dataOf(admin)).suggestions.find((s) => s.sessionId === sessionId)!;
  assert.equal((await admin('DELETE', `/suggestions/${id}`)).status, 200);
  const data = await dataOf(admin);
  assert.equal(data.suggestions.some((s) => s.id === id), false);
  assert.equal(data.notes.some((n) => n.sessionId === sessionId), false);
});

test('notes can be marked only in a later debriefing of the same topic', async () => {
  const topicId = await newTopic();
  const first = await newDebriefing(topicId, '2026-01-01');
  const second = await newDebriefing(topicId, '2026-01-08');
  const elsewhere = await newDebriefing(await newTopic(), '2026-02-01');
  const id = await create(`/topics/${topicId}/notes`, { title: 'N', sessionId: first });
  const mark = async (sessionId: number, status: unknown) =>
    (await admin('PUT', `/notes/${id}/review`, { sessionId, status })).status;

  for (const wrong of [first, elsewhere]) assert.equal(await mark(wrong, 'improved'), 400);
  assert.equal(await mark(second, 'great'), 400);
  assert.equal(await mark(second, 'not'), 200);
  assert.equal(await mark(second, 'partial'), 200);
  const reviews = async () => (await dataOf(user)).reviews.filter((r) => r.noteId === id);
  assert.deepEqual(await reviews(), [{ noteId: id, sessionId: second, status: 'partial' }]);
  assert.equal(await mark(second, null), 200);
  assert.deepEqual(await reviews(), []);
});

test('goals are marked per debriefing, and taking a mark back keeps the resolve', async () => {
  const topicId = await newTopic();
  const first = await newDebriefing(topicId, '2026-01-01');
  const second = await newDebriefing(topicId, '2026-01-08');
  const elsewhere = await newDebriefing(await newTopic());
  const goalId = await create(`/topics/${topicId}/goals`, { title: 'G' });
  const mark = async (sessionId: number, body: object) =>
    (await admin('PUT', `/goals/${goalId}/mark`, { sessionId, ...body })).status;
  const marks = async () => (await dataOf(user)).goalMarks.filter((m) => m.goalId === goalId);

  assert.equal(await mark(elsewhere, { accomplished: true }), 400);
  assert.equal(await mark(first, { accomplished: 'yes' }), 400);
  assert.equal(await mark(first, {}), 400);
  assert.deepEqual(await marks(), []);

  assert.equal(await mark(first, { accomplished: false }), 200);
  assert.equal(await mark(first, { resolve: 'Try again' }), 200);
  assert.equal(await mark(second, { accomplished: true }), 200);
  assert.deepEqual(await marks(), [
    { goalId, sessionId: first, accomplished: false, resolve: 'Try again' },
    { goalId, sessionId: second, accomplished: true, resolve: '' },
  ]);
  assert.equal(await mark(first, { accomplished: null }), 200);
  assert.deepEqual((await marks())[0], { goalId, sessionId: first, accomplished: null, resolve: 'Try again' });

  assert.equal((await admin('DELETE', `/goals/${goalId}`)).status, 200);
  assert.deepEqual(await marks(), []);
});

test('briefings from the earlier version are kept in the database but no longer shown', async () => {
  const topicId = await newTopic();
  const [old] = await app.db.query<{ id: number }>(
    `insert into debrief.sessions ("topicId", "type", "title", "date") values ($1, 'briefing', 'B', '2026-01-01') returning "id"`,
    [topicId],
  );
  assert.equal((await dataOf(admin)).sessions.some((s) => s.id === old!.id), false);
  assert.equal((await admin('PATCH', `/sessions/${old!.id}`, { title: 'X' })).status, 404);
  assert.equal((await admin('POST', `/topics/${topicId}/notes`, { title: 'N', sessionId: old!.id })).status, 404);
});

test('deleting a category keeps its notes; deleting a topic removes everything in it', async () => {
  const topicId = await newTopic();
  const sessionId = await newDebriefing(topicId);
  const categoryId = await create(`/topics/${topicId}/categories`, { name: 'C' });
  const id = await create(`/topics/${topicId}/notes`, { title: 'N', sessionId, categoryId });
  await admin('DELETE', `/categories/${categoryId}`);
  assert.equal((await dataOf(user)).notes.find((n) => n.id === id)!.categoryId, null);
  await admin('DELETE', `/topics/${topicId}`);
  const data = await dataOf(user);
  assert.equal(data.notes.some((n) => n.id === id), false);
  assert.equal(data.sessions.some((s) => s.id === sessionId), false);
});

test('bad input is refused with a readable message', async () => {
  const topicId = await newTopic();
  const other = await newTopic();
  const foreign = await create(`/topics/${other}/categories`, { name: 'C' });
  for (const [url, body] of [
    ['/topics', { name: '   ' }],
    [`/topics/${topicId}/notes`, { title: 'x'.repeat(501) }],
    [`/topics/${topicId}/notes`, { title: 'N', categoryId: foreign }],
    [`/topics/${topicId}/sessions`, { title: 'D', date: '2026-02-31' }],
    [`/topics/${topicId}/goals`, { title: ' ' }],
  ] as [string, object][]) {
    const result = await admin('POST', url, body);
    assert.equal(result.status, 400, url);
    assert.ok(result.body.error);
  }
});

test('the version goes up with every saved change, and only then', async () => {
  const version = async () => (await user('GET', '/version')).body.version as number;
  const start = await version();
  const topicId = await newTopic();
  const afterTopic = await version();
  assert.ok(afterTopic > start);
  const sessionId = await newDebriefing(topicId);
  await user('POST', `/sessions/${sessionId}/suggestions`, { title: 'S' });
  const afterSuggestion = await version();
  assert.ok(afterSuggestion > afterTopic);

  await user('DELETE', `/topics/${topicId}`);
  await admin('POST', '/topics', { name: '' });
  await user('POST', '/login', { password: 'wrong' });
  assert.equal(await version(), afterSuggestion);
  assert.equal((await dataOf(user)).version, afterSuggestion);

  await admin('DELETE', `/topics/${topicId}`);
  assert.ok((await version()) > afterSuggestion);
});

test("the app's database login reaches its own tables and nothing else", async () => {
  await assert.rejects(app.db.query('select * from public.migrations'), /permission denied/);
  await assert.rejects(app.db.query('create table debrief.extra (id integer)'), /permission denied/);
});

test('two admins approving the same suggestion at once make one note', async () => {
  const sessionId = await newDebriefing(await newTopic());
  await user('POST', `/sessions/${sessionId}/suggestions`, { title: 'Once' });
  const { id } = (await dataOf(admin)).suggestions.find((s) => s.sessionId === sessionId)!;
  const results = await Promise.all([1, 2, 3].map(() => admin('POST', `/suggestions/${id}/approve`)));
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 404, 404]);
  assert.equal((await dataOf(user)).notes.filter((n) => n.sessionId === sessionId).length, 1);
});

test('signing out ends the login, and a new password ends every login', async () => {
  const other = app.client();
  await other('POST', '/login', { password: PASSWORD });
  assert.equal((await dataOf(other)).isAdmin, true);
  await other('POST', '/logout');
  assert.equal((await dataOf(other)).isAdmin, false);
  assert.equal((await dataOf(admin)).isAdmin, true);

  const cookies = { cookie: 'orbit_admin=0123' };
  const digest = (password: string) => createHmac('sha256', password).update('0123').digest('hex');
  const add = (hash: string) =>
    app.db.query(`insert into debrief.logins values ($1, now() + interval '1 day')`, [hash]);
  await add(digest('the-old-password'));
  assert.equal((await user('GET', '/data', undefined, cookies)).body.isAdmin, false);
  await add(digest(PASSWORD));
  assert.equal((await user('GET', '/data', undefined, cookies)).body.isAdmin, true);
});

test('without a configured password nobody can sign in, not even with an empty one', async () => {
  const open = await start();
  try {
    const visitor = open.client();
    assert.equal((await visitor('POST', '/login', { password: '' })).status, 409);
    const emptyKey = createHmac('sha256', '').update('0123').digest('hex');
    await open.db.query(`insert into debrief.logins values ($1, now() + interval '1 day')`, [emptyKey]);
    const data = await visitor('GET', '/data', undefined, { cookie: 'orbit_admin=0123' });
    assert.equal(data.body.isAdmin, false);
  } finally {
    await open.stop();
  }
});

test('guessing passwords is cut off', async () => {
  const fresh = await start('right-password');
  try {
    const guesser = fresh.client();
    for (let i = 0; i < 10; i++) assert.equal((await guesser('POST', '/login', { password: `no-${i}` })).status, 403);
    assert.equal((await guesser('POST', '/login', { password: 'right-password' })).status, 429);
  } finally {
    await fresh.stop();
  }
});
