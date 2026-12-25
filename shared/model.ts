import type { Category, Goal, GoalMark, Note, PermanentNote, Review, Session, Status, Topic } from './types.ts';

export interface ModelInput {
  topics: Topic[];
  goals: Goal[];
  goalMarks: GoalMark[];
  categories: Category[];
  sessions: Session[];
  notes: Note[];
  permanentNotes: PermanentNote[];
  reviews: Review[];
}

export interface HistoryEntry {
  session: Session;
  status: Status;
}

export interface NoteGroup {
  category: Category | null;
  notes: Note[];
}

/** A note is done once this many debriefings in a row marked it improved. */
export const DONE_AFTER = 2;

/** Debriefings happen in date order; on the same day, in the order they were created. */
export function compareSessions(a: Session, b: Session): number {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  return a.id - b.id;
}

/**
 * Answers the questions the screens ask: which notes are live, what each one's
 * track record is, which notes a debriefing starts with, and how the goals went.
 *
 * A note is live until it is done: marked improved in DONE_AFTER debriefings in a
 * row. A debriefing that marked it anything else, or not at all, starts the count again.
 */
export function buildModel(data: ModelInput) {
  const sessionById = new Map(data.sessions.map((s) => [s.id, s]));
  const history = new Map<number, HistoryEntry[]>();
  for (const review of data.reviews) {
    const session = sessionById.get(review.sessionId);
    if (!session) continue;
    const entries = history.get(review.noteId) ?? [];
    entries.push({ session, status: review.status });
    history.set(review.noteId, entries);
  }
  for (const entries of history.values()) entries.sort((a, b) => compareSessions(a.session, b.session));

  const debriefings = new Map<number, Session[]>();
  for (const session of [...data.sessions].sort(compareSessions)) {
    debriefings.set(session.topicId, [...(debriefings.get(session.topicId) ?? []), session]);
  }

  const historyOf = (note: Note): HistoryEntry[] => history.get(note.id) ?? [];
  const statusOf = (note: Note): Status | null => historyOf(note).at(-1)?.status ?? null;

  /** Was the note already written when this debriefing took place? */
  const existsBefore = (note: Note, session: Session): boolean => {
    const origin = note.sessionId === null ? undefined : sessionById.get(note.sessionId);
    return origin ? compareSessions(origin, session) < 0 : note.date <= session.date;
  };

  const markIn = (note: Note, session: Session): Status | null =>
    historyOf(note).find((e) => e.session.id === session.id)?.status ?? null;

  /** Goes through the topic's debriefings in order, counting only those that `counts` lets in. */
  const isDone = (note: Note, counts: (debriefing: Session) => boolean): boolean => {
    let inARow = 0;
    let done = false;
    for (const debriefing of debriefings.get(note.topicId) ?? []) {
      if (!counts(debriefing) || !existsBefore(note, debriefing)) continue;
      const mark = markIn(note, debriefing);
      if (mark === 'improved') {
        inARow++;
        done ||= inARow >= DONE_AFTER;
      } else {
        inARow = 0;
        // A done note is no longer asked about, so only a real mark can bring it back.
        if (mark) done = false;
      }
    }
    return done;
  };
  const isLive = (note: Note): boolean => !isDone(note, () => true);
  const doneBefore = (note: Note, session: Session) => isDone(note, (d) => compareSessions(d, session) < 0);
  const doneIn = (note: Note, session: Session) => isDone(note, (d) => compareSessions(d, session) <= 0);

  /** What was known when a debriefing started. Later marks stay out of it. */
  const historyBefore = (note: Note, session: Session): HistoryEntry[] =>
    historyOf(note).filter((e) => compareSessions(e.session, session) < 0);

  /** Notes carried into a debriefing: everything not done at that point. */
  const carriedInto = (session: Session): Note[] =>
    data.notes.filter(
      (note) =>
        note.topicId === session.topicId &&
        existsBefore(note, session) &&
        // Keep a note visible where it was marked, so the mark can be seen and changed.
        (markIn(note, session) !== null || !doneBefore(note, session)),
    );

  const sessionsOf = (topicId: number): Session[] =>
    data.sessions.filter((s) => s.topicId === topicId).sort(compareSessions);

  const categoriesOf = (topicId: number): Category[] => data.categories.filter((c) => c.topicId === topicId);

  /** Splits notes by category, in category order, with uncategorized notes last. */
  const groupByCategory = (topicId: number, notes: Note[]): NoteGroup[] =>
    [...categoriesOf(topicId), null]
      .map((category) => ({ category, notes: notes.filter((n) => n.categoryId === (category?.id ?? null)) }))
      .filter((group) => group.notes.length > 0);

  /** How the goal went in this debriefing alone. */
  const goalMarkIn = (goal: Goal, session: Session): GoalMark | null =>
    data.goalMarks.find((m) => m.goalId === goal.id && m.sessionId === session.id && m.accomplished !== null) ?? null;

  /** The goal's latest mark, if it says the goal was not accomplished. It stands until a later debriefing says it was. */
  const missedMark = (goal: Goal): GoalMark | null => {
    const latest = (debriefings.get(goal.topicId) ?? []).map((d) => goalMarkIn(goal, d)).findLast((m) => m !== null);
    return latest && !latest.accomplished ? latest : null;
  };

  /** Permanent notes for a topic: the ones for every topic first, then its own. */
  const permanentFor = (topicId: number): PermanentNote[] => [
    ...data.permanentNotes.filter((n) => n.topicId === null),
    ...data.permanentNotes.filter((n) => n.topicId === topicId),
  ];

  return {
    sessionById,
    historyOf,
    historyBefore,
    statusOf,
    isLive,
    doneIn,
    existsBefore,
    carriedInto,
    markIn,
    sessionsOf,
    categoriesOf,
    groupByCategory,
    permanentFor,
    goalsOf: (topicId: number) => data.goals.filter((g) => g.topicId === topicId),
    goalMarkIn,
    missedMark,
    notesOf: (topicId: number) => data.notes.filter((n) => n.topicId === topicId),
  };
}

export type Model = ReturnType<typeof buildModel>;
