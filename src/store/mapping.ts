import type { TargetCol, Term } from '../excel/classRecord';
import type { AnswerKey } from '../scoring';
import { get, put } from './db';

export type Mapping = { workbookId: string; quizId: string; term: Term; col: TargetCol };

const mappingKey = (workbookId: string, quizId: string) => JSON.stringify([workbookId, quizId]);

export async function saveKey(id: string, key: AnswerKey): Promise<void> {
  await put('keys', id, key);
}
export const loadKey = (id: string) => get<AnswerKey>('keys', id);

export async function saveMapping(m: Mapping): Promise<void> {
  await put('mappings', mappingKey(m.workbookId, m.quizId), m);
}
export const getMapping = (workbookId: string, quizId: string) => get<Mapping>('mappings', mappingKey(workbookId, quizId));
