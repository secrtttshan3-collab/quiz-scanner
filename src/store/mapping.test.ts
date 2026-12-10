import 'fake-indexeddb/auto';
import { describe, expect, test } from 'vitest';
import { getMapping, loadKey, saveKey, saveMapping, type Mapping } from './mapping';

describe('local store', () => {
  test('round-trips an answer key', async () => {
    expect(await loadKey('Quiz 1')).toBeUndefined();
    await saveKey('Quiz 1', ['A', 'E', 'C']);
    expect(await loadKey('Quiz 1')).toEqual(['A', 'E', 'C']);
  });

  test('round-trips a mapping per workbook and quiz', async () => {
    const m: Mapping = { workbookId: 'Class Record.xlsx', quizId: 'Quiz 1', term: 'prelim', col: 'C' };
    expect(await getMapping(m.workbookId, m.quizId)).toBeUndefined();
    await saveMapping(m);
    await saveMapping({ ...m, workbookId: 'Other.xlsx', col: 'D' });
    expect(await getMapping(m.workbookId, m.quizId)).toEqual(m);
  });
});
