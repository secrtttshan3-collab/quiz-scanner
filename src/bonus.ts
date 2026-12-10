// How attendance points are added to a score column. Always from the score without bonus,
// so running it again never stacks points.
import { normalizeName, type CellValue, type TargetCol, type Term, type WriteItem } from './excel/classRecord';
import type { BonusEntry } from './store/records';

export const BONUS_COLS: TargetCol[] = ['C', 'D', 'E', 'F', 'G', 'S'];

export type BonusRow = {
  name: string;
  current: CellValue;
  left: number; // points available to this column
  bonus: number;
  written: number | null;
  base: number | null;
  status: 'ok' | 'no-score' | 'not-whole' | 'over-max' | 'changed' | 'duplicate';
};

export function planBonus(input: {
  cells: { name: string; value: CellValue }[];
  max: number;
  col: TargetCol;
  limit: number | null;
  earned: (name: string) => number;
  entries: BonusEntry[]; // this class and term, every column
  fresh?: Set<string>; // changed scores the teacher says carry no bonus
}): BonusRow[] {
  const { cells, max, col, limit, earned, entries, fresh } = input;
  const times = new Map<string, number>();
  for (const { name } of cells) times.set(normalizeName(name), (times.get(normalizeName(name)) ?? 0) + 1);

  return cells.map(({ name, value }) => {
    const student = normalizeName(name);
    const own = entries.filter((e) => e.student === student);
    const left = earned(name) - own.filter((e) => e.col !== col).reduce((sum, e) => sum + e.bonus, 0);
    const skip = (status: BonusRow['status']): BonusRow => ({ name, current: value, left, bonus: 0, written: null, base: null, status });

    if (times.get(student)! > 1) return skip('duplicate');
    const entry = own.find((e) => e.col === col);
    if (entry && value !== entry.written && !fresh?.has(name)) return skip('changed');
    if (typeof value !== 'number') return skip('no-score');
    if (!Number.isInteger(value)) return skip('not-whole');
    const base = entry && value === entry.written ? entry.base : value;
    if (base < 0 || base > max) return skip('over-max');
    const bonus = Math.max(0, Math.min(left, max - base, limit ?? Infinity));
    return { name, current: value, left, bonus, written: base + bonus, base, status: 'ok' };
  });
}

export function applyPlan(rows: BonusRow[], where: { classId: string; term: Term; col: TargetCol }) {
  const ok = rows.filter((r) => r.status === 'ok');
  const items: WriteItem[] = ok.filter((r) => r.written !== r.current).map((r) => ({ name: r.name, score: r.written! }));
  const keep: BonusEntry[] = ok
    .filter((r) => r.bonus > 0)
    .map((r) => ({ ...where, student: normalizeName(r.name), base: r.base!, bonus: r.bonus, written: r.written! }));
  const drop = ok.filter((r) => r.bonus === 0).map((r) => ({ ...where, student: normalizeName(r.name) }));
  return { items, keep, drop };
}
