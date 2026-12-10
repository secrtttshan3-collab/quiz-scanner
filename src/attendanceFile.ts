// The file that carries attendance from phone to laptop, and serves as the backup.
// An opened file is untrusted: every field is checked and rebuilt.
import { POINTS, type Meeting, type Roster, type Status } from './attendance';
import { TERMS, type TargetCol, type Term } from './excel/classRecord';
import type { BonusEntry } from './store/records';

export type AttendanceFile = { app: 'omr-attendance'; version: 1; rosters: Roster[]; meetings: Meeting[]; bonuses: BonusEntry[] };
export type Conflict = { classId: string; term: Term; date: string; student: string; mine: Status; theirs: Status };

const MAX_CHARS = 5_000_000;
const BONUS_COLUMNS = ['C', 'D', 'E', 'F', 'G', 'S'];

function check<T>(ok: boolean, value: unknown): T {
  if (!ok) throw new Error('invalid');
  return value as T;
}
const text = (v: unknown) => check<string>(typeof v === 'string' && v.length > 0 && v.length <= 300, v);
const whole = (v: unknown) => check<number>(Number.isInteger(v) && (v as number) >= 0, v);
const term = (v: unknown) => check<Term>(TERMS.includes(v as Term), v);
const object = (v: unknown) => check<Record<string, unknown>>(!!v && typeof v === 'object' && !Array.isArray(v), v);
const list = (v: unknown) => check<unknown[]>(Array.isArray(v), v).map(object);

export function parseAttendanceFile(source: string): AttendanceFile {
  try {
    check(source.length <= MAX_CHARS, null);
    const data = object(JSON.parse(source));
    check(data.app === 'omr-attendance' && data.version === 1, null);
    return {
      app: 'omr-attendance',
      version: 1,
      rosters: list(data.rosters).map((r) => ({
        classId: text(r.classId),
        term: term(r.term),
        names: check<unknown[]>(Array.isArray(r.names), r.names).map(text),
      })),
      meetings: list(data.meetings).map((m) => ({
        classId: text(m.classId),
        term: term(m.term),
        date: check<string>(/^\d{4}-\d{2}-\d{2}$/.test(String(m.date)), m.date),
        marks: Object.fromEntries(
          Object.entries(object(m.marks)).map(([name, status]) => [text(name), check<Status>(Object.hasOwn(POINTS, String(status)), status)]),
        ),
      })),
      bonuses: list(data.bonuses).map((b) => ({
        classId: text(b.classId),
        term: term(b.term),
        col: check<TargetCol>(BONUS_COLUMNS.includes(b.col as string), b.col),
        student: text(b.student),
        base: whole(b.base),
        bonus: whole(b.bonus),
        written: whole(b.written),
      })),
    };
  } catch {
    throw new Error('This is not an attendance file from this app');
  }
}

/** `changed` holds the meetings to save. Where both disagree, mine is kept and reported. */
export function mergeMeetings(mine: Meeting[], theirs: Meeting[]): { changed: Meeting[]; conflicts: Conflict[] } {
  const key = (m: Meeting) => JSON.stringify([m.classId, m.term, m.date]);
  const all = new Map(mine.map((m) => [key(m), m]));
  const changed = new Map<string, Meeting>();
  const conflicts: Conflict[] = [];
  for (const their of theirs) {
    const have = all.get(key(their));
    const marks = { ...have?.marks };
    let added = !have;
    for (const [student, status] of Object.entries(their.marks)) {
      if (!Object.hasOwn(marks, student)) {
        marks[student] = status;
        added = true;
      } else if (marks[student] !== status) {
        const { classId, term, date } = their;
        conflicts.push({ classId, term, date, student, mine: marks[student], theirs: status });
      }
    }
    if (!added) continue;
    const merged = { classId: their.classId, term: their.term, date: their.date, marks };
    all.set(key(their), merged);
    changed.set(key(their), merged);
  }
  return { changed: [...changed.values()], conflicts };
}
