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

/** One row each, even when the text was written on several lines. */
const row = (...parts: string[]) => `- ${parts.filter(Boolean).join(' ').replace(/\s*\n\s*/g, ' ')}`;
const section = (heading: string, rows: string[]) => [`${heading}:`, ...(rows.length ? rows : ['None'])].join('\n');

/** A topic's goals and live notes as plain text, ready to paste into a message. */
export function exportTopic(topicId: number, model: Model): string {
  const goals = model.goalsOf(topicId).map((goal) => {
    const missed = model.missedMark(goal);
    return missed ? row(goal.title, MISSED, missed.resolve && `Resolve: ${missed.resolve}`) : row(goal.title);
  });
  const notes = model
    .groupByCategory(topicId, model.notesOf(topicId).filter(model.isLive))
    .flatMap((group) => group.notes)
    .map((note) => row(note.title, note.resolve && `– Resolve: ${note.resolve}`));
  return `${section('Goals', goals)}\n\n${section('Live notes', notes)}\n`;
}
