// Syllabus topics laid onto class days, with progress against today's date.
import { localDate } from './attendance';

export type Topic = { title: string; meetings: number; done: boolean };
export type Plan = { id: string; start: string; days: number[]; skip: string[]; topics: Topic[] }; // days: 0 = Sunday
export type Row = Topic & { from: string; to: string };

const DATE = /\d{4}-\d{2}-\d{2}/g;
const MAX_DAYS = 800; // shortcut: two years of calendar is searched, raise it if plans ever run longer

/** One topic per line; "Title | 3" takes 3 meetings, otherwise 1. Blank lines are ignored. */
export function parseTopics(text: string): Topic[] {
  return text.split('\n').flatMap((line) => {
    const [title, n] = line.split('|').map((s) => s.trim());
    return title ? [{ title, meetings: Math.max(1, Math.floor(Number(n)) || 1), done: false }] : [];
  });
}

export const parseDates = (text: string): string[] => text.match(DATE) ?? [];

export function schedule(p: Plan): Row[] {
  const [y, m, d] = p.start.split('-').map(Number);
  const slots: string[] = [];
  for (let i = 0; i < MAX_DAYS; i++) {
    const day = new Date(y, m - 1, d + i);
    const date = localDate(day);
    if (p.days.includes(day.getDay()) && !p.skip.includes(date)) slots.push(date);
  }
  let at = 0;
  return p.topics.map((t) => {
    const mine = slots.slice(at, at + t.meetings);
    at += t.meetings;
    return { ...t, from: mine[0] ?? '', to: mine[mine.length - 1] ?? '' };
  });
}

/** Topics past their last meeting but not taught, and topics taught before their last meeting. */
export function progress(rows: Row[], today = localDate()) {
  return {
    done: rows.filter((r) => r.done).length,
    behind: rows.filter((r) => !r.done && r.to && r.to < today).length,
    ahead: rows.filter((r) => r.done && r.to > today).length,
  };
}

export const toCsv = (rows: Row[]) =>
  ['Topic,Meetings,From,To,Taught', ...rows.map((r) => [`"${r.title.replaceAll('"', '""')}"`, r.meetings, r.from, r.to, r.done ? 'yes' : ''].join(','))].join('\n');
