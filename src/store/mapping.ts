import type { TargetCol, Term } from '../excel/classRecord';
import type { AnswerKey } from '../scoring';
import { del, get, getAllKeys, put } from './db';

export type Mapping = { workbookId: string; quizId: string; term: Term; col: TargetCol };

const mappingKey = (workbookId: string, quizId: string) => JSON.stringify([workbookId, quizId]);

export type SavedKey = { key: AnswerKey; orderB?: number[]; bonus?: number[] };

// A one-set key is stored as a bare list, as keys saved before sets existed are.
export async function saveKey(id: string, key: AnswerKey, orderB?: number[], bonus?: number[]): Promise<void> {
  const extra = { ...(orderB && { orderB }), ...(bonus?.length && { bonus }) };
  await put('keys', id, Object.keys(extra).length ? { key, ...extra } : key);
}
export async function loadKey(id: string): Promise<SavedKey | undefined> {
  const saved = await get<AnswerKey | SavedKey>('keys', id);
  return Array.isArray(saved) ? { key: saved } : saved;
}
export const listKeys = async (): Promise<(SavedKey & { id: string })[]> =>
  Promise.all((await getAllKeys('keys')).map(async (id) => ({ id: String(id), ...(await loadKey(String(id)))! })));
export async function deleteKey(id: string): Promise<void> {
  await del('keys', id);
}

export async function saveMapping(m: Mapping): Promise<void> {
  await put('mappings', mappingKey(m.workbookId, m.quizId), m);
}
export const getMapping = (workbookId: string, quizId: string) => get<Mapping>('mappings', mappingKey(workbookId, quizId));
