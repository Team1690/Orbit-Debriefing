export type Status = 'improved' | 'partial' | 'not';
export const STATUSES: readonly Status[] = ['improved', 'partial', 'not'];

export interface Topic {
  id: number;
  name: string;
}

export interface Goal {
  id: number;
  topicId: number;
  title: string;
}

/** How a goal went in one debriefing. */
export interface GoalMark {
  goalId: number;
  sessionId: number;
  /** null while it is not marked. */
  accomplished: boolean | null;
  /** What to do about it. Shown only while the goal is marked as not accomplished. */
  resolve: string;
}

export interface Category {
  id: number;
  topicId: number;
  name: string;
}

/** A debriefing. */
export interface Session {
  id: number;
  topicId: number;
  title: string;
  /** YYYY-MM-DD */
  date: string;
}

export interface Note {
  id: number;
  topicId: number;
  /** The debriefing it was written in, or null when added straight to the topic. */
  sessionId: number | null;
  categoryId: number | null;
  title: string;
  /** What the team decided to do about it. Can be empty. */
  resolve: string;
  /** YYYY-MM-DD the note was written. */
  date: string;
}

export interface PermanentNote {
  id: number;
  /** null means it is shown in every topic. */
  topicId: number | null;
  title: string;
}

/** How a note was marked in one debriefing. */
export interface Review {
  noteId: number;
  sessionId: number;
  status: Status;
}

export interface Suggestion {
  id: number;
  sessionId: number;
  categoryId: number | null;
  title: string;
}

export interface AppData {
  isAdmin: boolean;
  /** Goes up with every change. */
  version: number;
  topics: Topic[];
  goals: Goal[];
  goalMarks: GoalMark[];
  categories: Category[];
  sessions: Session[];
  notes: Note[];
  permanentNotes: PermanentNote[];
  reviews: Review[];
  /** Always empty for non-admins. */
  suggestions: Suggestion[];
}
