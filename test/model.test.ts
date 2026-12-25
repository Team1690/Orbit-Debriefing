import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exportTopic } from '../shared/export.ts';
import { buildModel, type ModelInput } from '../shared/model.ts';
import type { Goal, Note, Session, Status } from '../shared/types.ts';

const session = (id: number, date: string, topicId = 1): Session => ({ id, date, topicId, title: `S${id}` });
const note = (id: number, sessionId: number | null, extra: Partial<Note> = {}): Note => ({
  id, sessionId, topicId: 1, categoryId: null, title: `N${id}`, resolve: '', date: '2026-01-01', ...extra,
});
const review = (noteId: number, sessionId: number, status: Status) => ({ noteId, sessionId, status });
const input = (part: Partial<ModelInput>): ModelInput => ({
  topics: [], goals: [], goalMarks: [], categories: [], sessions: [], notes: [], permanentNotes: [], reviews: [], ...part,
});
const ids = (notes: Note[]) => notes.map((n) => n.id);

const d1 = session(1, '2026-01-01');
const d2 = session(2, '2026-01-08');
const d3 = session(3, '2026-01-15');

test('a debriefing starts with the notes of the one before, not its own', () => {
  const model = buildModel(input({ sessions: [d1, d2], notes: [note(1, 1), note(2, 2)] }));
  assert.deepEqual(ids(model.carriedInto(d1)), []);
  assert.deepEqual(ids(model.carriedInto(d2)), [1]);
});

const d4 = session(4, '2026-01-22');
const marked = (...marks: (Status | null)[]) =>
  buildModel(input({
    sessions: [d1, d2, d3, d4, session(5, '2026-01-29')],
    notes: [note(1, 1)],
    reviews: marks.flatMap((status, i) => (status ? [review(1, i + 2, status)] : [])),
  }));
/** The debriefings, by id, that show the note as something to go over. */
const shownIn = (model: ReturnType<typeof marked>) =>
  [...model.sessionById.values()].filter((s) => model.carriedInto(s).length).map((s) => s.id);

test('a note leaves only after two debriefings in a row marked it improved', () => {
  const once = marked('improved');
  assert.deepEqual(shownIn(once), [2, 3, 4, 5]);
  assert.equal(once.isLive(note(1, 1)), true);

  const twice = marked('improved', 'improved');
  assert.deepEqual(shownIn(twice), [2, 3], 'still visible where it was marked');
  assert.equal(twice.isLive(note(1, 1)), false);
  assert.equal(twice.doneIn(note(1, 1), d2), false);
  assert.equal(twice.doneIn(note(1, 1), d3), true);
});

test('anything but improved in between starts the count again', () => {
  for (const between of ['partial', 'not', null] as const) {
    assert.equal(marked('improved', between, 'improved').isLive(note(1, 1)), true, String(between));
  }
  assert.equal(marked('improved', 'not', 'improved', 'improved').isLive(note(1, 1)), false);
});

test('a later mark that is not improved brings a done note back', () => {
  const model = marked('improved', 'improved', 'not');
  assert.equal(model.isLive(note(1, 1)), true);
  assert.deepEqual(shownIn(model), [2, 3, 4, 5]);
});

test('a debriefing knows only the marks that came before it', () => {
  const model = marked('not', 'improved');
  assert.deepEqual(model.historyBefore(note(1, 1), d1), []);
  assert.deepEqual(model.historyBefore(note(1, 1), d2), []);
  const known = (session: Session) => model.historyBefore(note(1, 1), session).map((h) => h.status);
  assert.deepEqual(known(d3), ['not']);
  assert.deepEqual(known(d4), ['not', 'improved']);
});

test('the latest mark by date decides, whatever order it was saved in', () => {
  const model = buildModel(input({
    sessions: [d1, d2, d3],
    notes: [note(1, 1)],
    reviews: [review(1, 3, 'improved'), review(1, 2, 'not')],
  }));
  assert.equal(model.statusOf(note(1, 1)), 'improved');
  assert.deepEqual(model.historyOf(note(1, 1)).map((h) => h.status), ['not', 'improved']);
});

test('same-day sessions run in the order they were created', () => {
  const later = session(5, '2026-01-01');
  const model = buildModel(input({ sessions: [later, d1], notes: [note(1, 1), note(2, 5)] }));
  assert.deepEqual(ids(model.carriedInto(later)), [1]);
  assert.deepEqual(ids(model.carriedInto(d1)), []);
});

test('notes added straight to a topic count from the day they were written', () => {
  const direct = note(1, null, { date: '2026-01-08' });
  const model = buildModel(input({ sessions: [d1, d2], notes: [direct] }));
  assert.deepEqual(ids(model.carriedInto(d1)), []);
  assert.deepEqual(ids(model.carriedInto(d2)), [1]);
});

test('topics never leak into each other', () => {
  const other = session(7, '2026-02-01', 2);
  const model = buildModel(input({ sessions: [d1, other], notes: [note(1, 1)] }));
  assert.deepEqual(ids(model.carriedInto(other)), []);
});

const goal: Goal = { id: 1, topicId: 1, title: 'No loose bolts' };
const goalModel = (...marks: [sessionId: number, accomplished: boolean | null, resolve?: string][]) =>
  buildModel(input({
    sessions: [d1, d2, d3],
    goals: [goal],
    goalMarks: marks.map(([sessionId, accomplished, resolve = '']) => ({ goalId: 1, sessionId, accomplished, resolve })),
  }));

test('a goal is marked in one debriefing without carrying over to the next', () => {
  const model = goalModel([1, false, 'Check twice']);
  assert.equal(model.goalMarkIn(goal, d1)?.accomplished, false);
  assert.equal(model.goalMarkIn(goal, d2), null);
});

test('a missed goal stands until a later debriefing marks it accomplished', () => {
  assert.equal(goalModel().missedMark(goal), null);
  assert.equal(goalModel([1, false, 'A']).missedMark(goal)?.resolve, 'A');
  assert.equal(goalModel([1, false, 'A'], [2, null, 'x']).missedMark(goal)?.resolve, 'A', 'not marking it changes nothing');
  assert.equal(goalModel([2, false, 'B'], [1, false, 'A']).missedMark(goal)?.resolve, 'B', 'the latest one counts');
  assert.equal(goalModel([1, false, 'A'], [2, true]).missedMark(goal), null);
  assert.equal(goalModel([1, true], [2, false, 'B']).missedMark(goal)?.resolve, 'B');
});

test('export has a row for each goal and each live note, with resolves and without statuses', () => {
  const model = buildModel(input({
    categories: [{ id: 1, topicId: 1, name: 'Bumpers' }],
    sessions: [d1, d2, d3],
    goals: [{ id: 2, topicId: 1, title: 'Battery swap under 60s' }, goal, { id: 3, topicId: 1, title: 'Stay calm' }],
    goalMarks: [
      { goalId: 1, sessionId: 3, accomplished: false, resolve: 'Check them\nbefore every match' },
      { goalId: 2, sessionId: 3, accomplished: true, resolve: 'Hidden, it went well' },
      { goalId: 3, sessionId: 2, accomplished: false, resolve: '' },
    ],
    notes: [
      note(1, 1),
      note(2, 1, { categoryId: 1, title: 'N2\nSecond line', resolve: 'Buy more' }),
      note(3, 1, { resolve: 'Done long ago' }),
    ],
    permanentNotes: [{ id: 1, topicId: null, title: 'Safety glasses' }],
    reviews: [review(1, 3, 'partial'), review(3, 2, 'improved'), review(3, 3, 'improved')],
  }));
  assert.equal(exportTopic(1, model), `Goals:
- Battery swap under 60s
- No loose bolts ❌ - Check them before every match
- Stay calm ❌

Live notes:
- N2 Second line - Buy more
- N1
`);
  assert.equal(exportTopic(2, model), 'Goals:\nNone\n\nLive notes:\nNone\n');
});

test('an export with Hebrew runs right to left, and English in it keeps its order', () => {
  const model = buildModel(input({
    sessions: [d1],
    goals: [{ ...goal, title: 'לסיים בזמן' }],
    goalMarks: [{ goalId: 1, sessionId: 1, accomplished: false, resolve: 'להתחיל מוקדם' }],
    notes: [note(1, 1, { title: 'הבורג השתחרר', resolve: 'לבדוק לפני משחק' }), note(2, 1, { title: '3 ball auto!', resolve: 'לכוון' })],
  }));
  const [rtl, ltr] = ['\u200F', '\u200E'];
  assert.equal(
    exportTopic(1, model),
    [
      `${rtl}${ltr}Goals:${ltr}`,
      `- ${rtl}לסיים בזמן ❌ - להתחיל מוקדם`,
      '',
      `${rtl}${ltr}Live notes:${ltr}`,
      `- ${rtl}הבורג השתחרר - לבדוק לפני משחק`,
      `- ${rtl}${ltr}3 ball auto!${ltr} - לכוון`,
      '',
    ].join('\n'),
  );
});
