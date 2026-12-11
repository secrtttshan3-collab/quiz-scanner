import 'fake-indexeddb/auto';
import { describe, expect, test } from 'vitest';
import { put } from './db';
import { deleteKey, getMapping, listKeys, loadKey, saveKey, saveMapping, type Mapping } from './mapping';

describe('local store', () => {
  test('round-trips an answer key', async () => {
    expect(await loadKey('Quiz 1')).toBeUndefined();
    await saveKey('Quiz 1', ['A', 'E', 'C']);
    expect(await loadKey('Quiz 1')).toEqual({ key: ['A', 'E', 'C'] });
  });

  test('round-trips a mapping per workbook and quiz', async () => {
    const m: Mapping = { workbookId: 'Class Record.xlsx', quizId: 'Quiz 1', term: 'prelim', col: 'C' };
    expect(await getMapping(m.workbookId, m.quizId)).toBeUndefined();
    await saveMapping(m);
    await saveMapping({ ...m, workbookId: 'Other.xlsx', col: 'D' });
    expect(await getMapping(m.workbookId, m.quizId)).toEqual(m);
  });
});

test('opens a key stored as a bare list', async () => {
  await put('keys', 'Old', ['A', 'B']);
  expect(await loadKey('Old')).toEqual({ key: ['A', 'B'] });
});

test('keeps the Set B order, lists and deletes', async () => {
  await saveKey('Two', ['A', 'B'], [2, 1]);
  expect(await loadKey('Two')).toEqual({ key: ['A', 'B'], orderB: [2, 1] });
  expect((await listKeys()).map((k) => k.id)).toContain('Two');
  await deleteKey('Two');
  expect(await loadKey('Two')).toBeUndefined();
});
