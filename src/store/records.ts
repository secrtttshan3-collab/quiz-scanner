// Attendance, class lists and used bonus points. Kept on this device only.
import type { Meeting, Roster } from '../attendance';
import type { Change } from '../excel/classList';
import { TERMS, normalizeName, readRoster, type TargetCol, type Term } from '../excel/classRecord';
import type { Plan } from '../schedule';
import type { Mark } from '../scoring';
import { del, getAll, put } from './db';
import { scoped } from './profile';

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

const touch = () => globalThis.localStorage?.setItem(scoped('attendance-changed'), new Date().toISOString());
export const markBackedUp = () => globalThis.localStorage?.setItem(scoped('attendance-backup'), new Date().toISOString());
export function backupStatus(): { last: string | null; stale: boolean } {
  const last = globalThis.localStorage?.getItem(scoped('attendance-backup')) ?? null;
  const changed = globalThis.localStorage?.getItem(scoped('attendance-changed')) ?? null;
  return { last, stale: !!changed && (!last || changed > last) };
}

export const saveRoster = async (r: Roster) => void (await put('rosters', JSON.stringify([r.classId, r.term]), r));
export const allRosters = () => getAll<Roster>('rosters');

/** Saves the names of every term sheet that has any; `found` counts those terms. */
export async function importRoster(file: Pick<File, 'name' | 'arrayBuffer'>): Promise<{ classId: string; found: number }> {
  const buf = await file.arrayBuffer();
  let found = 0;
  for (const term of TERMS) {
    const names = await readRoster(buf, term).then((r) => r.map((s) => s.name)).catch(() => []);
    if (!names.length) continue;
    await saveRoster({ classId: file.name, term, names });
    found++;
  }
  return { classId: file.name, found };
}

/** Asks the browser not to clear the data on its own when space runs low or the app is unused. */
export const keepStorage = async () => void (await globalThis.navigator?.storage?.persist?.());

// Meetings deleted on this device, so a file from another device does not quietly bring them back.
const deleted = (): string[] => JSON.parse(globalThis.localStorage?.getItem(scoped('deleted-meetings')) ?? '[]');
const noteDeleted = (key: string, gone: boolean) =>
  globalThis.localStorage?.setItem(scoped('deleted-meetings'),JSON.stringify([...deleted().filter((k) => k !== key), ...(gone ? [key] : [])]));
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

/**
 * Moves one class's attendance and bonus records to the students' new names, all at once so swapped names work.
 * `keep` holds names two students shared: their records cannot be told apart, so they stay.
 */
export async function renameStudents(classId: string, changes: Change[], keep: string[]): Promise<void> {
  const moves = new Map(
    changes
      .filter((c) => c.from && !keep.includes(normalizeName(c.from)))
      .map((c) => [normalizeName(c.from), normalizeName(c.to)] as const),
  );

  for (const m of await allMeetings()) {
    if (m.classId !== classId) continue;
    const renamed = [...moves].filter(([from, to]) => to && from !== to);
    if (!renamed.some(([from, to]) => from in m.marks || to in m.marks)) continue;
    const marks = { ...m.marks };
    for (const [from, to] of renamed) {
      delete marks[from];
      delete marks[to];
    }
    for (const [from, to] of renamed) if (Object.hasOwn(m.marks, from)) marks[to] = m.marks[from];
    await saveMeeting({ ...m, marks });
  }

  const old = (await allBonuses()).filter((b) => b.classId === classId && moves.has(b.student));
  const moved = old.filter((b) => moves.get(b.student)).map((b) => ({ ...b, student: moves.get(b.student)! }));
  await saveBonuses(moved, old);
}

/** A quiz's results for one section: answers only, no names. */
export type Analysis = { title: string; section: string; date: string; key: Mark[]; answers: Mark[][] };
const analysisKey = (a: Pick<Analysis, 'title' | 'section'>) => JSON.stringify([a.title, a.section]);
export const saveAnalysis = async (a: Analysis) => void (await put('analyses', analysisKey(a), a));
export const allAnalyses = () => getAll<Analysis>('analyses');
export const deleteAnalysis = async (a: Pick<Analysis, 'title' | 'section'>) => void (await del('analyses', analysisKey(a)));

export const savePlan = async (p: Plan) => void (await put('plans', p.id, p));
export const allPlans = () => getAll<Plan>('plans');
export const deletePlan = async (id: string) => void (await del('plans', id));
