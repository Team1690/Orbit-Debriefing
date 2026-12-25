import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';

const folder = path.resolve(import.meta.dirname, '../supabase/migrations');

test('goals written as lines of text become goals of their own, in order', async () => {
  const db = await PGlite.create();
  const [first, ...later] = readdirSync(folder).sort();
  await db.exec(readFileSync(path.join(folder, first!), 'utf8'));
  const goals = ['  Win\r\n\nHave fun ', '', 'מטרה ראשונה\nמטרה שנייה'];
  for (const text of goals) await db.query('insert into debrief.topics ("name", "goals") values ($1, $2)', ['T', text]);
  for (const name of later) await db.exec(readFileSync(path.join(folder, name), 'utf8'));
  const { rows } = await db.query('select "topicId", "title" from debrief.goals order by "id"');
  assert.deepEqual(rows, [
    { topicId: 1, title: 'Win' },
    { topicId: 1, title: 'Have fun' },
    { topicId: 3, title: 'מטרה ראשונה' },
    { topicId: 3, title: 'מטרה שנייה' },
  ]);
  const kept = await db.query<{ goals: string }>('select "goals" from debrief.topics order by "id"');
  assert.deepEqual(kept.rows.map((r) => r.goals), goals);
  await db.close();
});
