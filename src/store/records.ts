// Attendance, class lists and used bonus points. Kept on this device only.
import type { Meeting, Roster } from '../attendance';
import type { TargetCol, Term } from '../excel/classRecord';
import type { Mark } from '../scoring';
import { del, getAll, put } from './db';

export type BonusEntry = {
  classId: string;
  term: Term;
  col: TargetCol;
  student: string; // normalizeName
  base: number; // the score before the bonus
  bonus: number;
  written: number;
};
type BonusKey = Pick<BonusEntry, 'classId' | 'term' | 'col' | 'student'>;
type MeetingKey = Pick<Meeting, 'classId' | 'term' | 'date'>;

const meetingKey = (m: MeetingKey) => JSON.stringify([m.classId, m.term, m.date]);
const bonusKey = (b: BonusKey) => JSON.stringify([b.classId, b.term, b.col, b.student]);

const touch = () => globalThis.localStorage?.setItem('attendance-changed', new Date().toISOString());
export const markBackedUp = () => globalThis.localStorage?.setItem('attendance-backup', new Date().toISOString());
export function backupStatus(): { last: string | null; stale: boolean } {
  const last = globalThis.localStorage?.getItem('attendance-backup') ?? null;
  const changed = globalThis.localStorage?.getItem('attendance-changed') ?? null;
  return { last, stale: !!changed && (!last || changed > last) };
}

export const saveRoster = async (r: Roster) => void (await put('rosters', JSON.stringify([r.classId, r.term]), r));
export const allRosters = () => getAll<Roster>('rosters');

/** Asks the browser not to clear the data on its own when space runs low or the app is unused. */
export const keepStorage = async () => void (await globalThis.navigator?.storage?.persist?.());

// Meetings deleted on this device, so a file from another device does not quietly bring them back.
const deleted = (): string[] => JSON.parse(globalThis.localStorage?.getItem('deleted-meetings') ?? '[]');
const noteDeleted = (key: string, gone: boolean) =>
  globalThis.localStorage?.setItem('deleted-meetings', JSON.stringify([...deleted().filter((k) => k !== key), ...(gone ? [key] : [])]));
export const wasDeleted = (m: MeetingKey) => deleted().includes(meetingKey(m));

export async function saveMeeting(m: Meeting): Promise<void> {
  await put('meetings', meetingKey(m), m);
  noteDeleted(meetingKey(m), false);
  touch();
}
export async function deleteMeeting(m: MeetingKey): Promise<void> {
  await del('meetings', meetingKey(m));
  noteDeleted(meetingKey(m), true);
  touch();
}
export const allMeetings = () => getAll<Meeting>('meetings');

export async function saveBonuses(keep: BonusEntry[], drop: BonusKey[]): Promise<void> {
  for (const b of drop) await del('bonuses', bonusKey(b));
  for (const b of keep) await put('bonuses', bonusKey(b), b);
  if (keep.length || drop.length) touch();
}
export const allBonuses = () => getAll<BonusEntry>('bonuses');

/** A quiz's results for one section: answers only, no names. */
export type Analysis = { title: string; section: string; date: string; key: Mark[]; answers: Mark[][] };
const analysisKey = (a: Pick<Analysis, 'title' | 'section'>) => JSON.stringify([a.title, a.section]);
export const saveAnalysis = async (a: Analysis) => void (await put('analyses', analysisKey(a), a));
export const allAnalyses = () => getAll<Analysis>('analyses');
export const deleteAnalysis = async (a: Pick<Analysis, 'title' | 'section'>) => void (await del('analyses', analysisKey(a)));
