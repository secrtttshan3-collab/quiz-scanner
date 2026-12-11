// In-memory session shared by the screens. The quiz survives a reload; captured sheets do not.
import type { Term } from '../excel/classRecord';
import { normalizeName, type WriteItem } from '../excel/classRecord';
import type { SheetConfig } from '../geometry';
import type { GradeResult } from '../omr/pipeline';
import type { Gray } from '../omr/read';
import { score, type AnswerKey, type Mark } from '../scoring';
import { loadKey } from '../store/mapping';

export type Quiz = { id: string; key: AnswerKey; orderB?: number[] };
export type SessionSheet = {
  label: string;
  result: GradeResult;
  thumb?: Gray; // shown when the sheet could not be detected
  student?: string;
  resolved: Set<number>; // flagged items the teacher has settled, by index
};
export type Workbook = { handle: FileSystemFileHandle; name: string; term: Term; roster: { row: number; name: string }[] };

export const state = {
  quiz: null as Quiz | null,
  sheets: [] as SessionSheet[],
  workbook: null as Workbook | null,
  unsaved: false, // captured sheets not yet written to the class record
};

/** Reading is the same for both paper sizes: positions are relative to the corner marks. */
export const readConfig = (questions: number): SheetConfig => ({ questions, choices: 5, paper: 'short', perPage: 4 });

const STORAGE = 'omr-quiz';

export function setQuiz(quiz: Quiz): void {
  const sameSheets =
    state.quiz?.id === quiz.id && state.quiz.key.length === quiz.key.length && String(state.quiz.orderB) === String(quiz.orderB);
  if (!sameSheets) state.sheets = []; // scans of another quiz must never be written under this one
  state.quiz = quiz;
  localStorage.setItem(STORAGE, quiz.id);
  for (const { result } of state.sheets) if (!('error' in result)) result.grade = score(result.answers, quiz.key);
}

export async function restoreQuiz(): Promise<void> {
  const id = localStorage.getItem(STORAGE);
  const saved = id ? await loadKey(id) : undefined;
  if (id && saved) state.quiz = { id, ...saved };
}

export function resolveItem(sheet: SessionSheet, index: number, mark: Mark): void {
  if (!state.quiz || 'error' in sheet.result) return;
  sheet.result.answers[index] = mark;
  sheet.result.grade = score(sheet.result.answers, state.quiz.key);
  sheet.resolved.add(index);
}

export function openFlags(sheet: SessionSheet): number[] {
  if ('error' in sheet.result) return [];
  return sheet.result.grade.perItem.flatMap((p, i) => (p === 'flagged' && !sheet.resolved.has(i) ? [i] : []));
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
    if (openFlags(sheet).length) unresolved.push(sheet.student);
    items.push({ name: sheet.student, score: sheet.result.grade.score });
  }
  return { items, unassigned, unresolved, duplicates };
}
