import { normalizeName, type Term } from './excel/classRecord';

export type Status = 'P' | 'L' | 'A';
export const POINTS: Record<Status, number> = { P: 2, L: 1, A: 0 };

/** One class, term and date. Marks are keyed by normalizeName(student). */
export type Meeting = { classId: string; term: Term; date: string; marks: Record<string, Status> };
export type Roster = { classId: string; term: Term; names: string[] };

export function localDate(at = new Date()): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
}

export function pointsEarned(meetings: Meeting[], classId: string, term: Term, name: string): number {
  const student = normalizeName(name);
  return meetings
    .filter((m) => m.classId === classId && m.term === term && Object.hasOwn(m.marks, student))
    .reduce((sum, m) => sum + POINTS[m.marks[student]], 0);
}
