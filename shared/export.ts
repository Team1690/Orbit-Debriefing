import type { Model } from './model.ts';
import type { Status } from './types.ts';

export const STATUS_LABEL: Record<Status, string> = {
  improved: 'Improved',
  partial: 'Partially improved',
  not: 'Not improved',
};

/** "2026-12-23" to "23 Dec 2026", without any timezone shifting. */
export function formatDate(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

const MISSED = '❌';
const HEBREW = /[\u0590-\u05FF]/;
/** Invisible marks. Plain text has no direction of its own, so these tell the app it is pasted into. */
const RIGHT_TO_LEFT = '\u200F';
const LEFT_TO_RIGHT = '\u200E';

interface Row {
  title: string;
  missed?: boolean;
  resolve: string;
}

/**
 * A topic's goals and live notes as plain text, ready to paste into a message:
 * one row each, as "note - resolve". With any Hebrew in it, every line runs right to left.
 */
export function exportTopic(topicId: number, model: Model): string {
  const goals = model.goalsOf(topicId).map((goal): Row => {
    const missed = model.missedMark(goal);
    return { title: goal.title, missed: missed !== null, resolve: missed?.resolve ?? '' };
  });
  const notes: Row[] = model
    .groupByCategory(topicId, model.notesOf(topicId).filter(model.isLive))
    .flatMap((group) => group.notes);

  const hebrew = [...goals, ...notes].some((row) => HEBREW.test(row.title + row.resolve));
  const start = hebrew ? RIGHT_TO_LEFT : '';
  /** Stays on one line, even if it was written on several. English inside a Hebrew export keeps its own order. */
  const piece = (text: string) => {
    const line = text.replace(/\s*\n\s*/g, ' ');
    return hebrew && !HEBREW.test(line) ? LEFT_TO_RIGHT + line + LEFT_TO_RIGHT : line;
  };
  // The mark comes after the dash, so apps that turn "- " into a list still do.
  const print = ({ title, missed, resolve }: Row) =>
    `- ${start}${piece(title)}${missed ? ` ${MISSED}` : ''}${resolve && ` - ${piece(resolve)}`}`;
  const section = (heading: string, rows: Row[]) =>
    [start + piece(`${heading}:`), ...(rows.length ? rows.map(print) : [start + piece('None')])].join('\n');
  return `${section('Goals', goals)}\n\n${section('Live notes', notes)}\n`;
}
