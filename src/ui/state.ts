// In-memory session shared by the screens. The quiz survives a reload; captured sheets do not.
import type { Term } from '../excel/classRecord';
import { normalizeName, type WriteItem } from '../excel/classRecord';
import type { SheetConfig } from '../geometry';
import type { GradeResult } from '../omr/pipeline';
import type { Gray } from '../omr/read';
import { score, type AnswerKey, type Mark } from '../scoring';
import { scoped } from '../store/profile';
import { printedAt, toA, type SetId } from '../sets';
import { loadKey } from '../store/mapping';

export type Quiz = { id: string; key: AnswerKey; orderB?: number[]; bonus?: number[] };
export type SessionSheet = {
  label: string;
  result: GradeResult;
  thumb?: Gray; // shown when the sheet could not be detected
  student?: string;
  resolved: Set<number>; // flagged items the teacher has settled, by index
  written?: boolean; // its score landed in the class record this session
};
export type Workbook = {
  handle: FileSystemFileHandle;
  name: string;
  term: Term;
  roster: { row: number; name: string }[];
  restored?: boolean; // remembered from last time; not readable until the teacher reconnects
  unseen?: boolean; // loading at start: listeners have not yet been told its roster arrived
};

export const state = {
  quiz: null as Quiz | null,
  sheets: [] as SessionSheet[],
  workbooks: [] as Workbook[],
  current: '', // name of the record the teacher is working on; '' = none chosen
  term: 'prelim' as Term,
  unsaved: false, // captured sheets not yet written to the class record
  scored: new Set<string>(), // normalized names written to the record this session
};

/** Both paper sizes read in one frame: positions are relative to the corner marks. */
export const readConfig = (questions: number): SheetConfig => ({ questions, choices: 4, paper: 'long', perPage: 4 });

const STORAGE = scoped('omr-quiz');

export function setQuiz(quiz: Quiz): void {
  const sameSheets =
    state.quiz?.id === quiz.id && state.quiz.key.length === quiz.key.length && String(state.quiz.orderB) === String(quiz.orderB);
  if (!sameSheets) {
    state.sheets = []; // scans of another quiz must never be written under this one
    state.scored = new Set();
  }
  state.quiz = quiz;
  localStorage.setItem(STORAGE, quiz.id);
  for (const { result } of state.sheets) if (!('error' in result)) result.grade = score(result.answers, quiz.key, quiz.bonus);
}

export function clearQuiz(): void {
  state.quiz = null;
  state.sheets = [];
  state.unsaved = false;
  state.scored = new Set();
  localStorage.removeItem(STORAGE);
}

/** Make a saved exam the current one. Returns true only when the current exam actually changed. */
export async function switchQuiz(id: string): Promise<boolean> {
  if (!id || id === state.quiz?.id) return false;
  const saved = await loadKey(id);
  if (!saved) return false;
  if (state.sheets.length && !window.confirm(`This removes the ${state.sheets.length} scanned sheets of the previous quiz. Continue?`))
    return false;
  setQuiz({ id, ...saved });
  return true;
}

export async function restoreQuiz(): Promise<void> {
  const id = localStorage.getItem(STORAGE);
  const saved = id ? await loadKey(id) : undefined;
  if (id && saved) state.quiz = { id, ...saved };
}

export const connectedRecords = () => state.workbooks.filter((w) => !w.restored);

/** The record every screen works on: the chosen one, else the first. Never an unconnected one. */
export function currentRecord(): Workbook | undefined {
  const books = connectedRecords();
  return books.find((w) => w.name === state.current) ?? books[0];
}

/** Which record a single-record screen acts on: the named one, else the first, skipping unconnected ones. */
export function recordIndex(name: string | undefined): number {
  const named = state.workbooks.findIndex((w) => w.name === name && !w.restored);
  return named >= 0 ? named : Math.max(0, state.workbooks.findIndex((w) => !w.restored));
}

export function resolveItem(sheet: SessionSheet, index: number, mark: Mark): void {
  if (!state.quiz || 'error' in sheet.result) return;
  sheet.result.answers[index] = mark;
  sheet.result.grade = score(sheet.result.answers, state.quiz.key, state.quiz.bonus);
  sheet.resolved.add(index);
}

export function openFlags(sheet: SessionSheet): number[] {
  if ('error' in sheet.result) return [];
  return sheet.result.grade.perItem.flatMap((p, i) => (p === 'flagged' && !sheet.resolved.has(i) ? [i] : []));
}

/** A two-set sheet whose set could not be read: it has no score yet. */
export const needsSet = (sheet: SessionSheet): boolean => !('error' in sheet.result) && sheet.result.set === null;

/** The marks belong to printed positions; changing the set changes which question each one answers. */
export function chooseSet(sheet: SessionSheet, set: SetId): void {
  const { quiz } = state;
  const { result } = sheet;
  if (!quiz?.orderB || 'error' in result) return;
  const order = quiz.orderB, from = result.set;
  const answers = [...result.answers];
  answers.forEach((_, i) => (answers[toA(i, set, order)] = result.answers[toA(i, from, order)]));
  sheet.resolved = new Set([...sheet.resolved].map((a) => toA(printedAt(a, from, order), set, order)));
  Object.assign(result, { set, answers, grade: score(answers, quiz.key, quiz.bonus) });
}

/** What would be written, and everything that has to be settled first. */
export function writePlan(sheets: SessionSheet[]) {
  const items: WriteItem[] = [];
  const unassigned: string[] = [];
  const unresolved: string[] = [];
  const duplicates: string[] = [];
  const seen = new Set<string>();
  for (const sheet of sheets) {
    if (!sheet.student || 'error' in sheet.result) {
      unassigned.push(sheet.label);
      continue;
    }
    const key = normalizeName(sheet.student);
    if (seen.has(key)) duplicates.push(sheet.student);
    seen.add(key);
    const noSet = needsSet(sheet);
    if (noSet || openFlags(sheet).length) unresolved.push(sheet.student);
    if (!noSet) items.push({ name: sheet.student, score: sheet.result.grade.score });
  }
  return { items, unassigned, unresolved, duplicates };
}
